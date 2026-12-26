// 執行時轉換器：由轉換後的卡片載入，把畫面上的簡體文字轉為正體（例如未內嵌的 MVU 面板）。
// 只處理文字節點與少數顯示用屬性，不碰程式邏輯、資料鍵名與輸入內容。
// 面板可能高頻整棵重繪，因此以分批走訪與下列上限保證不會拖垮主執行緒。
import { getEngine, loadOpenCC } from './opencc.js';

const WALK_BATCH = 300;             // 每批走訪節點數
const WALK_PAUSE_MS = 16;
const MAX_TEXT_LENGTH = 100000;     // 更長的文字節點直接略過
const MAX_SRCDOC_LENGTH = 200000;   // 更大的 srcdoc iframe 直接略過
const LIMIT_WINDOW_MS = 10000;
const MAX_NODES_PER_WINDOW = 40000; // 同一文件
const MAX_CONVERSIONS_PER_WINDOW = 3000;
const HOOK_WINDOW_MS = 60000;
const MAX_HOOKS_PER_WINDOW = 5;     // 同一 iframe
const CACHE_SIZE = 4096;

const TEXT_ATTRIBUTES = ['title', 'placeholder', 'aria-label', 'alt'];
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT', 'TEMPLATE']);
const SKIP_ATTRIBUTE = 'data-cstt-skip';

/** 固定時間窗計數器；add 回傳是否超過上限。 */
function createLimiter(max, windowMs) {
    let start = 0;
    let count = 0;
    return amount => {
        const now = Date.now();
        if (now - start > windowMs) { start = now; count = 0; }
        count += amount;
        return count > max;
    };
}

/** 只在簡體出現的字：簡轉繁字典的單字鍵，扣除繁轉簡字典的單字鍵（兩邊共用的字）。 */
export function simplifiedOnly({ from, to }, source) {
    const singles = dictionary => new Set(dictionary.flatMap(text => text.split('|'))
        .map(pair => pair.slice(0, pair.indexOf(' '))).filter(key => key.length === 1));
    const shared = singles(to.cn);
    return new Set([...singles(from[source])].filter(char => !shared.has(char)));
}

/** convert 為同步轉換函式；isEnabled 每次轉換前檢查，讓使用者能隨時關閉。 */
export function createRuntimeConverter({ convert, simplified, isEnabled = () => true }) {
    const cache = new Map();
    const done = new WeakSet();
    const documents = new WeakMap();
    const frames = new WeakMap();

    function stateOf(doc) {
        if (!documents.has(doc)) {
            documents.set(doc, {
                skipped: false, observed: null, stack: [], running: false,
                nodesExceeded: createLimiter(MAX_NODES_PER_WINDOW, LIMIT_WINDOW_MS),
                conversionsExceeded: createLimiter(MAX_CONVERSIONS_PER_WINDOW, LIMIT_WINDOW_MS),
            });
        }
        return documents.get(doc);
    }

    function skipElement(element, reason) {
        element.setAttribute(SKIP_ATTRIBUTE, '1');
        console.warn(`[CSTT] 執行時轉換器：${reason}，已停止轉換（保持原樣，避免卡頓）`);
    }

    function skipDocument(doc, reason) {
        const state = stateOf(doc);
        state.skipped = true;
        state.stack = [];
        skipElement(doc.documentElement, reason);
    }

    /** 回傳轉換後文字；不需轉換或已停用時回傳原文。 */
    function convertText(text, doc) {
        if (!text || text.length > MAX_TEXT_LENGTH || !isEnabled() || stateOf(doc).skipped) return text;
        if (cache.has(text)) return cache.get(text);
        if (!Array.prototype.some.call(text, char => simplified.has(char))) return text;
        if (stateOf(doc).conversionsExceeded(1)) {
            skipDocument(doc, '畫面文字高頻重繪');
            return text;
        }
        const converted = convert(text);
        if (cache.size >= CACHE_SIZE) cache.clear();
        cache.set(text, converted);
        return converted;
    }

    const isSkipped = element => SKIP_TAGS.has(element.tagName) || element.isContentEditable || element.hasAttribute(SKIP_ATTRIBUTE);

    function insideSkipped(node) {
        for (let element = node.parentElement; element; element = element.parentElement) {
            if (isSkipped(element)) return true;
        }
        return false;
    }

    function convertTextNode(node) {
        const converted = convertText(node.nodeValue, node.ownerDocument);
        if (converted !== node.nodeValue) node.nodeValue = converted;
        done.add(node);
    }

    function convertAttribute(element, name) {
        const value = element.getAttribute(name);
        const converted = convertText(value, element.ownerDocument);
        if (converted !== value) element.setAttribute(name, converted);
    }

    function visit(node, stack) {
        if (node.nodeType === 3) {
            if (!done.has(node)) convertTextNode(node);
            return;
        }
        if (node.nodeType !== 1 || node.hasAttribute(SKIP_ATTRIBUTE)) return;
        TEXT_ATTRIBUTES.forEach(name => convertAttribute(node, name));
        if (node.tagName === 'IFRAME') hookFrame(node);
        else if (!isSkipped(node)) for (let child = node.lastChild; child; child = child.previousSibling) stack.push(child);
    }

    function walk(root) {
        const doc = root.ownerDocument;
        const state = stateOf(doc);
        if (state.skipped || insideSkipped(root)) return;
        state.stack.push(root);
        if (state.running) return;
        state.running = true;
        (function step() {
            let visited = 0;
            for (; visited < WALK_BATCH && state.stack.length; visited++) visit(state.stack.pop(), state.stack);
            if (state.nodesExceeded(visited)) skipDocument(doc, '偵測到高頻重繪');
            if (state.stack.length) setTimeout(step, WALK_PAUSE_MS);
            else state.running = false;
        })();
    }

    function hookFrame(frame) {
        if (frame.hasAttribute(SKIP_ATTRIBUTE)) return;
        if (!frames.has(frame)) {
            frames.set(frame, createLimiter(MAX_HOOKS_PER_WINDOW, HOOK_WINDOW_MS));
            frame.addEventListener('load', () => observeFrame(frame));
        }
        if (frames.get(frame)(1)) skipElement(frame, 'iframe 高頻重掛');
        else observeFrame(frame);
    }

    function observeFrame(frame) {
        if (frame.hasAttribute(SKIP_ATTRIBUTE)) return;
        if ((frame.getAttribute('srcdoc')?.length ?? 0) > MAX_SRCDOC_LENGTH) {
            skipElement(frame, '大型 srcdoc iframe（如需繁體請以「全卡一致轉換」重新轉換卡片）');
            return;
        }
        let doc = null;
        try { doc = frame.contentDocument; } catch { /* 跨源 */ }
        if (doc) observe(doc);
    }

    function observe(doc) {
        const state = stateOf(doc);
        if (!doc.body || state.skipped || state.observed === doc.body) return;
        state.observed = doc.body;
        walk(doc.body);
        if (typeof MutationObserver === 'undefined') return;
        new MutationObserver(onMutations).observe(doc.body, {
            childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: [...TEXT_ATTRIBUTES, 'srcdoc'],
        });
    }

    let pending = [];
    function onMutations(mutations) {
        for (const { type, target, attributeName, addedNodes } of mutations) {
            if (type === 'characterData') {
                if (!insideSkipped(target)) convertTextNode(target);
            } else if (attributeName === 'srcdoc') {
                setTimeout(() => hookFrame(target));
            } else if (type === 'attributes') {
                if (!target.hasAttribute(SKIP_ATTRIBUTE) && !insideSkipped(target)) convertAttribute(target, attributeName);
            } else if (addedNodes.length) {
                if (!pending.length) setTimeout(() => { const nodes = pending; pending = []; nodes.forEach(walk); }, 120);
                pending.push(...addedNodes);
            }
        }
    }

    return { observe, walk, hookFrame, convertTextNode };
}

/** 同源的上層視窗；酒館助手會在 iframe 內執行卡片腳本，面板與開關旗標都在上層。 */
function hostWindow() {
    try { return window.parent.document ? window.parent : window; } catch { return window; }
}

/** 卡片腳本的進入點。 */
export async function start(from, to) {
    const host = hostWindow();
    // 外掛的「執行時轉換」開關；關閉時連字典都不載入。
    const isEnabled = () => host.__CSTT_RUNTIME_TC_ENABLED__ !== false;
    if (!isEnabled() || window.__CSTT_RUNTIME_TC_STARTED__) return;
    window.__CSTT_RUNTIME_TC_STARTED__ = true;
    const convert = await getEngine(from, to);
    const simplified = simplifiedOnly((await loadOpenCC()).Locale, from);
    const converter = createRuntimeConverter({ convert, simplified, isEnabled });
    converter.observe(document);
    converter.observe(host.document);
}
