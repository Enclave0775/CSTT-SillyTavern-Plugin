// 以輕量假 DOM 驗證執行時轉換器的轉換範圍與防凍結上限。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createRuntimeConverter, simplifiedOnly } from '../src/runtime-converter.js';
import { getEngine, loadOpenCC } from '../src/opencc.js';

console.warn = () => {};

class Node {
    constructor(doc, tagName, text) {
        Object.assign(this, { ownerDocument: doc, tagName, nodeValue: text, nodeType: tagName ? 1 : 3, attributes: {}, parentElement: null, lastChild: null, previousSibling: null });
    }
    append(...nodes) { for (const node of nodes) { node.parentElement = this; node.previousSibling = this.lastChild; this.lastChild = node; } return this; }
    hasAttribute(name) { return name in this.attributes; }
    getAttribute(name) { return this.attributes[name] ?? null; }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener() {}
}
function createDocument() {
    const doc = {};
    doc.documentElement = new Node(doc, 'HTML');
    doc.body = new Node(doc, 'BODY');
    doc.documentElement.append(doc.body);
    doc.text = value => new Node(doc, null, value);
    doc.element = (tag, attributes = {}, ...children) => Object.assign(new Node(doc, tag), { attributes }).append(...children);
    return doc;
}
const isSkipped = node => node.hasAttribute('data-cstt-skip');

async function create(options = {}) {
    const calls = [];
    const engine = await getEngine('cn', 'twp');
    const simplified = simplifiedOnly((await loadOpenCC()).Locale, 'cn');
    return { calls, ...createRuntimeConverter({ convert: text => { calls.push(text); return engine(text); }, simplified, ...options }) };
}

test('轉換文字與顯示屬性，不碰輸入內容與標記略過的元素', async () => {
    const doc = createDocument();
    const texts = Array.from({ length: 5 }, () => doc.text('简体'));
    const input = doc.element('INPUT', { placeholder: '简体', value: '简体' });
    doc.body.append(
        doc.element('P', { title: '简体' }, texts[0]), doc.element('OPTION', { value: '简体' }, texts[1]),
        doc.element('TEXTAREA', {}, texts[2]), doc.element('DIV', { 'data-cstt-skip': '1' }, texts[3]), doc.element('SCRIPT', {}, texts[4]), input,
    );
    (await create()).observe(doc);
    assert.deepEqual(texts.map(node => node.nodeValue), ['簡體', '簡體', '简体', '简体', '简体']);
    assert.deepEqual(input.attributes, { placeholder: '簡體', value: '简体' });
});

test('已是正體的文字不送進轉換，相同文字只轉一次', async () => {
    const doc = createDocument();
    doc.body.append(doc.text('繁體中文'), doc.text('简体'), doc.text('简体'));
    const converter = await create();
    converter.observe(doc);
    assert.deepEqual(converter.calls, ['简体']);
});

test('關閉開關後立即停止', async () => {
    const doc = createDocument();
    const node = doc.text('简体');
    doc.body.append(node);
    (await create({ isEnabled: () => false })).observe(doc);
    assert.equal(node.nodeValue, '简体');
});

test('分批走訪，不一次阻塞', async () => {
    const doc = createDocument();
    const nodes = Array.from({ length: 1200 }, (_, i) => doc.text(`简体 ${i}`));
    doc.body.append(...nodes);
    (await create()).observe(doc);
    const converted = () => nodes.filter(node => node.nodeValue.startsWith('簡體')).length;
    assert(converted() < 400);
    await sleep(400);
    assert.equal(converted(), 1200);
});

test('巨型文字節點略過', async () => {
    const doc = createDocument();
    const node = doc.text('简'.repeat(100001));
    doc.body.append(node);
    (await create()).observe(doc);
    assert.equal(node.nodeValue, '简'.repeat(100001));
});

test('節點與轉換次數超過上限時停止該文件', async () => {
    const converter = await create();
    const many = createDocument();
    many.body.append(...Array.from({ length: 45000 }, () => many.text('正體')));
    converter.observe(many);
    const storm = createDocument();
    const node = storm.text('');
    storm.body.append(node);
    for (let i = 0; i < 3010; i++) { node.nodeValue = `简体 ${i}`; converter.convertTextNode(node); }
    assert(isSkipped(storm.documentElement));
    assert.equal(node.nodeValue, '简体 3009');
    for (let i = 0; i < 100 && !isSkipped(many.documentElement); i++) await sleep(100);
    assert(isSkipped(many.documentElement));
});

test('iframe：小型轉換、大型 srcdoc 與高頻重掛略過', async () => {
    const converter = await create();
    const host = createDocument();
    const frame = (srcdoc = '') => {
        const contentDocument = createDocument();
        contentDocument.body.append(contentDocument.text('简体'));
        return Object.assign(host.element('IFRAME', { srcdoc }), { contentDocument });
    };
    const small = frame();
    converter.hookFrame(small);
    assert.equal(small.contentDocument.body.lastChild.nodeValue, '簡體');
    const large = frame('x'.repeat(200001));
    converter.hookFrame(large);
    assert(isSkipped(large));
    assert.equal(large.contentDocument.body.lastChild.nodeValue, '简体');
    for (let i = 0; i < 6; i++) converter.hookFrame(small);
    assert(isSkipped(small));
});
