import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateSync, inflateSync } from 'node:zlib';
import { convertEmbeddedBase64, convertJson, getHelperScripts, isProtected } from '../src/card.js';
import { convertFile } from '../src/convert-file.js';
import { detectImportType } from '../src/import-files.js';
import { createConverter, normalizeDictionaries } from '../src/opencc.js';
import { readPngCard } from '../src/png.js';
import { base64, chunk, png, readPng, settings } from './helpers.mjs';

const dict = (...content) => normalizeDictionaries([{ name: 'd', content }]);
const job = async (overrides = {}) => ({
    mode: 's2twp', settings: settings(overrides), convert: await createConverter('s2twp'), localizer: null, log() {}, warn() {}, progress() {},
});

test('各模式轉換', async () => {
    assert.equal(await (await createConverter('s2twp'))('软件 鼠标'), '軟體 滑鼠');
    assert.equal(await (await createConverter('t2s'))('軟體'), '软体');
    assert.equal(await (await createConverter('s2hk'))('里面'), '裏面');
});

test('自訂字典優先且長詞優先，單字母詞條不破壞其他結果', async () => {
    const convert = await createConverter('s2twp', dict(['C', '丙'], ['1', '一'], ['苹果', 'A'], ['苹果汁', '蘋果C汁']));
    assert.equal(await convert('苹果汁 苹果 C1 软件'), '蘋果C汁 A 丙一 軟體');
});

test('停用的字典不生效', async () => {
    const dictionaries = dict(['软件', 'X']);
    dictionaries[0].enabled = false;
    assert.equal(await (await createConverter('s2twp', dictionaries))('软件'), '軟體');
});

test('長文字分塊後結果一致且不切斷代理對', async () => {
    const convert = await createConverter('s2twp');
    assert.equal(await convert('𠀀简'.repeat(150001)), '𠀀簡'.repeat(150001));
    assert.equal(await convert('x' + '𠀀简'.repeat(150001)), 'x' + '𠀀簡'.repeat(150001));
});

test('保護規則涵蓋角色卡、獨立世界書與三種酒館助手格式', () => {
    const on = settings();
    const script = { id: 'mvu_loader', name: '', content: 'x' };
    for (const path of ['data.character_book.entries.0', 'character_book.entries.5', 'entries.0']) {
        assert(isProtected(path, { comment: '[InitVar]变量', content: '' }, on), path);
        assert(isProtected(path, { comment: 'x', key: ['[mvu_update]'] }, on), path);
        assert(!isProtected(path, { comment: '背景', keys: ['背景'] }, on), path);
    }
    for (const path of ['data.extensions.tavern_helper.scripts.1', 'data.extensions.tavern_helper.0.1.2', 'data.extensions.tavern_helper.scripts.0.scripts.3', 'data.extensions.TavernHelper_scripts.0.value']) {
        assert(isProtected(path, script, on), path);
        assert(!isProtected(path, { ...script, id: 'other' }, on), path);
    }
    assert(!isProtected('entries.0', { comment: '[state]' }, settings({ protectionEnabled: false })));
    assert(!isProtected('entries.0', { comment: '[state]' }, settings({ fullConsistentConversion: true })));
});

test('只轉換選定欄位，包含字串陣列', async () => {
    const convert = await createConverter('s2twp');
    const source = { name: '简', tags: ['简'], data: { name: '简', keys: ['简', '体'] }, other: '简' };
    const out = await convertJson(source, convert, settings({ jsonConversionScope: 'selected', jsonSelectedFields: 'data.name, keys' }));
    assert.deepEqual(out, { name: '简', tags: ['简'], data: { name: '簡', keys: ['簡', '體'] }, other: '简' });
});

test('base64 內嵌中文介面轉換，其餘原樣保留', async () => {
    const convert = await createConverter('s2twp');
    const html = '<div>简体字</div>\n<p>这是一段足够长的中文测试内容</p>'.repeat(20);
    const decode = text => Buffer.from(text, 'base64').toString();
    assert.equal(decode(await convertEmbeddedBase64(base64(html), convert)), await convert(html));
    const code = `f('${base64(html)}', "${'x'.repeat(240)}");\n// 简体`;
    const out = await convertEmbeddedBase64(code, convert);
    assert.equal(decode(out.match(/'([^']+)'/)[1]), await convert(html));
    assert(out.endsWith(`', "${'x'.repeat(240)}");\n// 简体`));
    const binary = Buffer.from(Array.from({ length: 900 }, (_, i) => i * 7 % 256)).toString('base64');
    assert.equal(await convertEmbeddedBase64(binary, convert), binary);
});

test('長 base64 片段沒有結尾引號時不會卡死', async () => {
    const text = `'${'A'.repeat(200000)}-`;
    const start = Date.now();
    assert.equal(await convertEmbeddedBase64(text, async x => x), text);
    assert(Date.now() - start < 2000);
});

test('PNG：三種文字區塊、生圖中繼資料、CRC 與未改動區塊', async () => {
    const card = JSON.stringify({ data: { name: '简体' } });
    const image = Buffer.from([1, 2, 3, 4]);
    const workflow = 'workflow\0{"a":"简体"}';
    const file = png(
        chunk('IDAT', image), chunk('tEXt', workflow), chunk('tEXt', 'Software\x00123'),
        chunk('tEXt', `chara\0${card}`), chunk('tEXt', `ccv3\0${base64(card)}`),
        chunk('zTXt', Buffer.concat([Buffer.from('z\0\0'), deflateSync(card)])),
        chunk('iTXt', Buffer.concat([Buffer.from('i\0\x01\0zh\0鍵\0'), deflateSync(card)])),
    );
    const out = readPng(Buffer.from(await (await convertFile(file, await job())).arrayBuffer()));
    assert(out.every(item => item.crcValid));
    const expected = JSON.stringify({ data: { name: '簡體' } });
    assert.deepEqual(out[0].data, image);
    assert.equal(out[1].data.toString(), workflow);
    assert.equal(out[2].data.toString(), 'Software\x00123');
    assert.equal(out[3].data.toString(), `chara\0${base64(expected)}`); // ST 伺服器只接受 base64
    assert.equal(out[4].data.toString(), `ccv3\0${base64(expected)}`);
    assert.equal(inflateSync(out[5].data.subarray(3)).toString(), expected);
    const header = Buffer.from('i\0\x01\0zh\0鍵\0');
    assert.deepEqual(out[6].data.subarray(0, header.length), header);
    assert.equal(inflateSync(out[6].data.subarray(header.length)).toString(), expected);
});

test('PNG：非 PNG 回傳 null，截斷檔案保留剩餘資料，ccv3 優先', async () => {
    assert.equal(await convertFile(new File(['nope'], 'a.png'), await job()), null);
    const whole = Buffer.from(await png(chunk('IDAT', 'abcdef')).arrayBuffer());
    const cut = whole.subarray(0, 20);
    assert.deepEqual(Buffer.from(await (await convertFile(new File([cut], 'a.png'), await job())).arrayBuffer()), cut);
    assert.deepEqual(await readPngCard(png(chunk('tEXt', 'workflow\0{}'), chunk('tEXt', 'chara\0{"v":2}'), chunk('tEXt', 'ccv3\0{"v":3}'))), { v: 3 });
});

test('執行時轉換器注入各種腳本格式，且取代舊版內嵌', async () => {
    const online = { first_mes: "import 'https://a.b/c.js'" };
    const run = async extensions => {
        const file = new File([JSON.stringify({ data: { ...online, extensions } })], 'a.json');
        return JSON.parse(await (await convertFile(file, await job({ runtimeConvertOnlineScripts: true }))).text());
    };
    const own = { id: 'mine', name: 'mine', content: '1' };
    assert.equal(getHelperScripts(await run(undefined)).length, 1);
    assert.deepEqual(getHelperScripts(await run({ tavern_helper: [['scripts', [own]], ['variables', {}]] })).map(s => s.id), ['mine', 'cstt_runtime_converter']);
    const legacy = await run({ TavernHelper_scripts: [{ type: 'script', value: own }] });
    assert.equal(legacy.data.extensions.tavern_helper, undefined);
    assert.deepEqual(legacy.data.extensions.TavernHelper_scripts.map(s => s.value.id), ['mine', 'cstt_runtime_converter']);
    const replaced = getHelperScripts(await run({ tavern_helper: { scripts: [{ id: 'cstt_runtime_converter', content: 'old' }, own] } }));
    assert.deepEqual(replaced.map(s => s.id), ['cstt_runtime_converter', 'mine']);
    assert.match(replaced[0].content, /start\('cn', 'twp'\)/);
});

test('自動判斷匯入類型', async () => {
    const detect = (value, name = 'a.json') => detectImportType(new File([typeof value === 'string' ? value : JSON.stringify(value)], name));
    assert.equal(await detect('', 'A.PNG'), 'character');
    assert.equal(await detect({ spec: 'chara_card_v3', data: {} }), 'character');
    assert.equal(await detect({ name: 'x', first_mes: '', description: '' }), 'character');
    assert.equal(await detect({ entries: { 0: {} } }), 'world');
    assert.equal(await detect({ prompts: [], temperature: 1 }), 'preset');
    assert.equal(await detect({ scriptName: 'x', findRegex: '' }), 'regex');
    assert.equal(await detect([{ findRegex: 'a' }]), 'regex');
    assert.equal(await detect({ foo: 1 }), null);
    assert.equal(await detect('not json'), null);
});
