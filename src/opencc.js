// 繁簡轉換核心：OpenCC 載入、自訂字典、分塊轉換。

/** 轉換模式：[OpenCC 來源, OpenCC 目標, 選單文字] */
export const MODES = {
    s2t: ['cn', 't', '簡體 -> 繁體 (標準)'],
    t2s: ['t', 'cn', '繁體 -> 簡體 (標準)'],
    s2tw: ['cn', 'tw', '簡體 -> 臺灣正體'],
    tw2s: ['tw', 'cn', '臺灣正體 -> 簡體'],
    s2twp: ['cn', 'twp', '簡體 -> 臺灣正體 (含慣用語)'],
    tw2sp: ['twp', 'cn', '臺灣正體 (含慣用語) -> 簡體'],
    s2hk: ['cn', 'hk', '簡體 -> 香港繁體'],
    hk2s: ['hk', 'cn', '香港繁體 -> 簡體'],
    t2tw: ['t', 'tw', '繁體 (標準) -> 臺灣正體'],
    t2hk: ['t', 'hk', '繁體 (標準) -> 香港繁體'],
};

const CHUNK_SIZE = 1 << 18;
// OpenCC 只會改動這些範圍的字元；不含它們的字串（base64、英文程式碼）可直接略過。
const CONVERTIBLE_RE = /[\u2E80-\u2FDF\u3000-\u303F\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u2018\u2019\u201C\u201D\u{20000}-\u{2FFFF}]/u;

const engines = new Map();

/** 首次使用時才載入 1.1 MB 的 OpenCC 字典，不拖慢 SillyTavern 啟動。 */
export async function loadOpenCC() {
    if (!globalThis.OpenCC?.ConverterFactory) {
        const module = await import('../lib/full.js');
        globalThis.OpenCC ??= module.default;
    }
    return globalThis.OpenCC;
}

/** 建立「不含自訂字典」的同步轉換函式。 */
export async function getEngine(from, to) {
    const key = `${from}>${to}`;
    if (!engines.has(key)) {
        const { Locale, ConverterFactory } = await loadOpenCC();
        const groups = [from !== 't' && Locale.from[from], to !== 't' && Locale.to[to]].filter(Boolean);
        engines.set(key, ConverterFactory(...groups));
    }
    return engines.get(key);
}

export function normalizeDictionaries(input) {
    if (!Array.isArray(input)) return [];
    return input.map(dict => ({
        id: dict?.id || crypto.randomUUID(),
        name: String(dict?.name || 'Dictionary'),
        enabled: dict?.enabled !== false,
        content: normalizeEntries(dict?.content),
    }));
}

export function normalizeEntries(entries) {
    if (!Array.isArray(entries)) return [];
    return entries
        .filter(entry => Array.isArray(entry) && entry.length >= 2 && typeof entry[0] === 'string' && entry[0])
        .map(([origin, replacement]) => [origin, String(replacement ?? '')]);
}

// 自訂字典的佔位符只用私用區字元：不會被 OpenCC 改動，也不會被其他詞條（例如單一英文字母）誤中。
const placeholder = index => `\uE000${String.fromCharCode(...String(index).split('').map(d => 0xE100 + Number(d)))}\uE001`;
const PLACEHOLDER_RE = /\uE000([\uE100-\uE109]+)\uE001/g;
const placeholderIndex = digits => Number(Array.from(digits, c => c.charCodeAt(0) - 0xE100).join(''));

/** 從 start 起取一塊的結尾：優先切在換行，且不切斷代理對。 */
function chunkEnd(text, start) {
    const end = start + CHUNK_SIZE;
    if (end >= text.length) return text.length;
    const newline = text.lastIndexOf('\n', end);
    if (newline > start) return newline + 1;
    const last = text.charCodeAt(end - 1);
    return last >= 0xD800 && last <= 0xDBFF ? end - 1 : end;
}

/**
 * 建立轉換函式 text => Promise<string>。
 * 已啟用的自訂字典優先於 OpenCC，且較長的詞條先匹配；長文字分塊並讓出主執行緒。
 */
export async function createConverter(mode, dictionaries = []) {
    const [from, to] = MODES[mode] ?? MODES.s2twp;
    const engine = await getEngine(from, to);
    const entries = dictionaries.filter(d => d.enabled).flatMap(d => d.content)
        .sort((a, b) => b[0].length - a[0].length);
    const cache = new Map(); // 角色卡的 chara 與 ccv3 內容幾乎相同，長字串只轉一次

    return async function convert(text) {
        if (!text || (!entries.length && !CONVERTIBLE_RE.test(text))) return text;
        if (cache.has(text)) return cache.get(text);

        let source = text;
        entries.forEach(([origin], i) => {
            if (source.includes(origin)) source = source.split(origin).join(placeholder(i));
        });
        let out = '';
        for (let start = 0; start < source.length;) {
            const end = chunkEnd(source, start);
            out += engine(source.slice(start, end));
            start = end;
            if (start < source.length) await new Promise(resolve => setTimeout(resolve));
        }
        if (entries.length) {
            out = out.replace(PLACEHOLDER_RE, (match, digits) => entries[placeholderIndex(digits)]?.[1] ?? match);
        }
        if (text.length > 200) cache.set(text, out);
        return out;
    };
}
