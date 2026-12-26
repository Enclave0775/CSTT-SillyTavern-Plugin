import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyLocalMount, mountedUrl, normalizeManifest } from '../src/local-mount.js';
import { collectOnlineUrls, createLocalizer } from '../src/online-scripts.js';
import { mockFetch } from './helpers.mjs';

const localizer = () => createLocalizer({ convert: null, log() {} });
const decode = uri => Buffer.from(uri.match(/base64,([\w+/=]+)/)[1], 'base64').toString();
const script = content => ({ data: { extensions: { tavern_helper: { scripts: [{ content }] } } } });
const contentOf = card => card.data.extensions.tavern_helper.scripts[0].content;

test('遞迴內嵌 import，識別字與模組同名時只改網址', async () => {
    const requested = mockFetch({
        'https://x.y/a.js': 'import mathjs from "mathjs"; import"./b.js"; export default mathjs',
        'https://x.y/b.js': 'import "./a.js"; 1',
        'https://cdn.jsdelivr.net/npm/mathjs/+esm': 'export default 7',
    });
    const card = script("import a from 'https://x.y/a.js'");
    await localizer().inline(card);
    const a = decode(contentOf(card));
    assert.match(a, /^import mathjs from "data:text\/javascript;base64,/);
    assert.equal(decode(a), 'export default 7');
    assert.equal(decode(a.slice(a.lastIndexOf('import'))).includes('import "https://x.y/a.js"') || a.includes('import"data:'), true);
    assert.equal(new Set(requested).size, requested.length);
});

test('下載失敗保留原文', async () => {
    mockFetch({});
    const card = script("import 'https://x.y/none.js'; import(`https://x.y/${v}.js`)");
    const before = contentOf(card);
    await localizer().inline(card);
    assert.equal(contentOf(card), before);
});

test('HTML：保留 type=module、內嵌樣式並修正相對資源', async () => {
    mockFetch({
        'https://x.y/m.js': 'let a="</script>"',
        'https://x.y/css/s.css': '@import "t.css" print; a{background:url(../i.png)}',
        'https://x.y/css/t.css': 'b{}',
    });
    const card = { html: '<link rel="stylesheet" href="https://x.y/css/s.css"><script type="module" src="https://x.y/m.js"></script>' };
    await localizer().inline(card);
    assert.equal(card.html, '<style>@media print {\nb{}\n} a{background:url(https://x.y/i.png)}</style><script type="module">let a="<\\/script>"</script>');
});

test('JS 字串內的 <link> 與 @import 不內嵌，避免語法錯誤', async () => {
    mockFetch({ 'https://x.y/s.css': 'a{}\nb{}' });
    const code = `$('head').append('<link rel="stylesheet" href="https://x.y/s.css">'); s = '@import url(https://x.y/s.css);'`;
    const card = { ...script(code), html: `<script>${code}</script>` };
    await localizer().inline(card);
    assert.equal(contentOf(card), code);
    assert.equal(card.html, `<script>${code}</script>`);
    assert.deepEqual(collectOnlineUrls(card), ['https://x.y/s.css']);
});

test('每份角色資料各有 2 MB 預算，共用下載結果', async () => {
    const requested = mockFetch({ 'https://x.y/big.js': `//${'x'.repeat(1.5 * 1024 * 1024)}`, 'https://x.y/huge.js': `//${'x'.repeat(2.1 * 1024 * 1024)}` });
    const shared = localizer();
    for (let i = 0; i < 2; i++) {
        const card = script("import 'https://x.y/big.js'; import 'https://x.y/huge.js'");
        await shared.inline(card);
        assert.match(contentOf(card), /^import 'data:.*import 'https:\/\/x\.y\/huge\.js'$/s);
    }
    assert.equal(requested.length, 2);
});

test('下載成檔案：相對與裸引用都改寫為同資料夾檔名', async () => {
    mockFetch({
        'https://x.y/a.js': 'import "./lib/util.js"; import m from "m"',
        'https://x.y/lib/util.js': 'export * from "../other/util.js"',
        'https://x.y/other/util.js': '1',
        'https://cdn.jsdelivr.net/npm/m/+esm': '2',
    });
    const { files, manifest } = await localizer().collectFiles(script("import 'https://x.y/a.js'"));
    assert.equal(files.length, 4);
    assert.equal(files[0].code, 'import "./util.js"; import m from "./m.js"');
    assert.equal(files.find(f => f.name === 'util.js').code, 'export * from "./util_1.js"');
    assert.equal(manifest['https://x.y/other/util.js'], 'util_1.js');
});

test('本地掛載：檔名消毒與網址邊界', () => {
    const manifest = normalizeManifest({ 'https://x.y/a.js': '..\\../a.js', 'not-url': 'b.js', 'https://x.y/c.js': 'C:/c.js' });
    assert.deepEqual(manifest, { 'https://x.y/a.js': 'a.js' });
    const card = { a: ["import 'https://x.y/a.js?v=1'", 'https://x.y/a.js.map', 'https://x.y/a.json'], n: null };
    assert.deepEqual(applyLocalMount(card, manifest), ['https://x.y/a.js']);
    assert.deepEqual(card.a, [`import '${mountedUrl('a.js')}?v=1'`, 'https://x.y/a.js.map', 'https://x.y/a.json']);
    assert.deepEqual(applyLocalMount(card, {}), []);
});
