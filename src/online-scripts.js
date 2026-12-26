// 線上腳本本地化：找出卡片引用的遠端 JS / CSS，下載整棵依賴樹，內嵌進卡片或另存成檔案。
import { encodeBase64 } from './base64.js';
import { HELPER_KEY_RE } from './card.js';

const MAX_DEPTH = 8;
const MAX_FILES = 250;
const CONCURRENCY = 6;
const FETCH_TIMEOUT = 30000;
// 壓縮過的大型 bundle 經詞彙轉換容易損壞，超過此長度不做繁簡轉換。
const CONVERT_LIMIT = 512 * 1024;
// 每份角色資料的內嵌總預算；超過者保留線上引用，避免卡片膨脹到開啟時卡死。
const INLINE_BUDGET = 2 * 1024 * 1024;

const SKIP_URL_RE = /(?:fonts\.|\.(?:png|jpe?g|gif|webp|svg|ico|woff2?|ttf|otf|eot|mp3|mp4|webm|wav|ogg|pdf|zip|map)(?:$|[?#]))/i;
const CONTENT_TYPE_RE = /javascript|ecmascript|css|text\/plain|application\/octet-stream|json/i;
const JS_IMPORT_RES = [
    /\b(?:import|export)\s*(?:[^'"`;]*?\s?from\s*)?(['"])(?<url>[^'"`\s]+)\1/g, // import 'x'、import {a} from 'x'
    /\bimport\s*\(\s*(['"`])(?<url>[^'"`\s]+)\1\s*\)/g, // import('x')
];
const CSS_IMPORT_RE = /@import\s+(?:url\(\s*(['"]?)([^'")\s]+)\1\s*\)|(['"])([^'"\s]+)\3)([^;'"{}<\n]*);?/gi;
const CSS_ASSET_RE = /url\(\s*(['"]?)(?!data:|#)([^'")\s]+)\1\s*\)/gi;
const TAG_RE = /<script\b([^>]*)>([\s\S]*?)<\/script>|<link\b([^>]*)>/gi;
const remoteAttribute = name => new RegExp(`\\s*\\b${name}\\s*=\\s*(['"])((?:https?:)?//[^'"\\s\\\\]+)\\1`, 'i');
const SRC_RE = remoteAttribute('src');
const HREF_RE = remoteAttribute('href');

const isCssUrl = url => /\.css(?:$|[?#])/i.test(url);
const megabytes = length => `${(length / 1048576).toFixed(1)} MB`;

/** 把引用解析成絕對網址；裸 npm 名稱轉為 jsDelivr ESM。無法解析時回傳 null。 */
function resolveUrl(spec, base) {
    if (spec.startsWith('data:') || spec.includes('${')) return null;
    if (/^(?:https?:)?\/\//i.test(spec)) return spec.startsWith('//') ? `https:${spec}` : spec;
    if (/^[./#]/.test(spec)) return URL.canParse(spec, base) ? new URL(spec, base).href : null;
    if (/^[A-Za-z@][\w@./-]*$/.test(spec.split(/[?#]/)[0])) return `https://cdn.jsdelivr.net/npm/${spec.split(/[?#]/)[0]}/+esm`;
    return null;
}

const isFetchable = url => /^https?:\/\//i.test(url) && URL.canParse(url) && !SKIP_URL_RE.test(url);

function findJsImports(code) {
    return JS_IMPORT_RES.flatMap(re => Array.from(code.matchAll(re), match => {
        const start = match.index + match[0].lastIndexOf(match.groups.url);
        return { type: 'js', url: match.groups.url, start, end: start + match.groups.url.length };
    }));
}

function findCssImports(code) {
    return Array.from(code.matchAll(CSS_IMPORT_RE), match => ({
        type: 'css', url: match[2] ?? match[4], media: match[5].trim(), start: match.index, end: match.index + match[0].length,
    }));
}

/**
 * 找出一段卡片文字中的所有引用。inScript 表示引用位於 JS 程式碼的字串內：
 * 把 <link> 或 @import 換成多行內容會破壞該字串，因此這類引用不內嵌。
 */
function findReferences(text, isScript) {
    if (!/import|<script|<link/i.test(text)) return [];
    const refs = [];
    const scriptBodies = [];
    for (const match of text.matchAll(TAG_RE)) {
        const isLink = match[3] !== undefined;
        const range = { start: match.index, end: match.index + match[0].length, inScript: isScript };
        const url = (isLink ? match[3].match(HREF_RE) : match[1].match(SRC_RE))?.[2];
        if (!isLink) scriptBodies.push(range);
        if (isLink && url && /\brel\s*=\s*['"]?stylesheet\b/i.test(match[3])) refs.push({ type: 'link', url, ...range });
        if (!isLink && url && !match[2].trim()) refs.push({ type: 'script', url, attributes: match[1], ...range });
    }
    const inBody = ref => scriptBodies.some(body => ref.start >= body.start && ref.end <= body.end);
    refs.push(...findCssImports(text).map(ref => ({ ...ref, inScript: isScript || inBody(ref) })));
    refs.push(...findJsImports(text).filter(js => !refs.some(ref => js.start >= ref.start && js.end <= ref.end)));
    return refs;
}

/** 走訪物件內所有字串；visit(字串, 是否為腳本) 回傳替換後的字串。 */
function mapStrings(value, visit, isScript = false) {
    if (typeof value === 'string') return visit(value, isScript);
    if (value && typeof value === 'object') {
        for (const key of Object.keys(value)) value[key] = mapStrings(value[key], visit, isScript || HELPER_KEY_RE.test(key));
    }
    return value;
}

/** 卡片中所有直接的線上引用（去重後的絕對網址）。 */
export function collectOnlineUrls(card, { inlinableOnly = false } = {}) {
    const urls = new Set();
    mapStrings(card, (text, isScript) => {
        for (const ref of findReferences(text, isScript)) {
            const url = /^(?:https?:)?\/\//i.test(ref.url) && resolveUrl(ref.url);
            if (url && isFetchable(url) && !(inlinableOnly && ref.inScript)) urls.add(url);
        }
        return text;
    });
    return [...urls];
}

/** 由後往前套用替換，text 為 null 的項目保留原文。 */
function applyEdits(code, edits) {
    const parts = [];
    let end = code.length;
    for (const edit of edits.filter(e => e.text !== null).sort((a, b) => b.start - a.start)) {
        if (edit.end > end) continue;
        parts.push(code.slice(edit.end, end), edit.text);
        end = edit.start;
    }
    parts.push(code.slice(0, end));
    return parts.reverse().join('');
}

async function fetchText(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const type = response.headers.get('content-type');
    if (type && !CONTENT_TYPE_RE.test(type)) throw new Error(`不支援的內容型態 (${type})`);
    return response.text();
}

/** 建立一次轉換作業的本地化器；同一批卡片共用下載結果。convert 為 null 時不轉換下載的腳本。 */
export function createLocalizer({ convert, log }) {
    const files = new Map(); // 網址 -> { code, kind, imports }；下載失敗為 null
    const stats = { downloaded: 0, failed: 0, oversized: 0, inlinedBytes: 0 };

    async function download(url) {
        try {
            const raw = await fetchText(url);
            const kind = isCssUrl(url) ? 'css' : 'js';
            let code = raw;
            if (convert && raw.length <= CONVERT_LIMIT) code = await convert(raw);
            else if (convert) log(`  ⚠️ 模組過大（${megabytes(raw.length)}），略過繁簡轉換（壓縮程式碼經詞彙轉換易損壞）: ${url}`);
            if (kind === 'css') {
                // 樣式離開原網址後，相對路徑的字型與圖片會失效，先改成絕對網址。
                code = code.replace(CSS_ASSET_RE, (match, quote, asset) => {
                    const absolute = URL.canParse(asset, url) ? new URL(asset, url).href : asset;
                    return `url(${quote}${absolute}${quote})`;
                });
            } else {
                code = code.replace(/^\s*\/\/[#@]\s*sourceMappingURL=.*$/gm, '');
            }
            files.set(url, { code, kind });
            stats.downloaded++;
            log(`  📥 已下載: ${url} (${(code.length / 1024).toFixed(1)} KB)`);
        } catch (error) {
            files.set(url, null);
            stats.failed++;
            log(`  ⚠️ 下載失敗，保留線上引用: ${url} (${error.message})`);
        }
    }

    const importsOf = url => {
        const file = files.get(url);
        if (!file) return [];
        // CSS 的裸名稱是相對路徑，JS 的裸名稱才是 npm 套件。
        const resolve = file.kind === 'css'
            ? spec => URL.canParse(spec, url) ? new URL(spec, url).href : null
            : spec => resolveUrl(spec, url);
        return file.imports ??= (file.kind === 'css' ? findCssImports : findJsImports)(file.code)
            .map(ref => ({ ...ref, target: resolve(ref.url) })).filter(ref => ref.target);
    };

    /** 逐層下載整棵依賴樹；循環引用不會重複下載。回傳可到達且下載成功的網址。 */
    async function fetchTree(roots) {
        const seen = new Set(roots);
        let level = [...seen];
        while (level.length) {
            const queue = level.filter(url => !files.has(url));
            await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
                while (queue.length) await download(queue.shift());
            }));
            const next = new Set(level.flatMap(importsOf).map(ref => ref.target).filter(url => isFetchable(url) && !seen.has(url)));
            level = [...next].slice(0, MAX_FILES - seen.size);
            if (level.length < next.size) log(`  ⚠️ 依賴數量超過上限 (${MAX_FILES})，停止展開`);
            level.forEach(url => seen.add(url));
        }
        return [...seen].filter(url => files.get(url));
    }

    /** 以共用預算組裝模組。回傳內嵌後的原始碼，或 null（保留線上引用）。 */
    function createAssembler() {
        const assembled = new Map();
        const sizes = new Map();
        let used = 0;

        function treeSize(url, visiting = new Set()) {
            if (sizes.has(url)) return sizes.get(url);
            if (!files.get(url) || visiting.has(url)) return 0;
            visiting.add(url);
            const size = importsOf(url).reduce((sum, ref) => sum + treeSize(ref.target, visiting), files.get(url).code.length);
            visiting.delete(url);
            sizes.set(url, size);
            return size;
        }

        return function assemble(url, ancestors = []) {
            if (assembled.has(url)) return assembled.get(url);
            if (!files.get(url) || ancestors.includes(url) || ancestors.length >= MAX_DEPTH) return null;
            let output = null;
            // 先檢查整棵樹的大小，避免子模組耗掉預算後父模組才發現放不下。
            if (used + treeSize(url) <= INLINE_BUDGET) {
                output = applyEdits(files.get(url).code, importsOf(url).map(ref => {
                    const child = assemble(ref.target, [...ancestors, url]);
                    // 留在線上的子模組改用絕對網址，否則從 data: URI 內無法解析。
                    return { ...ref, text: renderImport(ref, child) ?? renderUrl(ref, ref.target) };
                }));
                if (used + output.length > INLINE_BUDGET) output = null;
            }
            if (output === null) {
                stats.oversized++;
                log(`  ⚠️ 模組（含依賴共 ${megabytes(treeSize(url))}）超過內嵌預算，保留線上引用（避免卡片開啟卡頓）: ${url}`);
            } else {
                used += output.length;
                stats.inlinedBytes += output.length;
            }
            assembled.set(url, output);
            return output;
        };
    }

    const renderUrl = (ref, url) => ref.type === 'css' ? `@import url("${url}") ${ref.media};` : url;

    /** 引用內嵌後的文字；無法內嵌時回傳 null。 */
    function renderImport(ref, code) {
        if (code === null) return null;
        switch (ref.type) {
            case 'js': return `data:text/javascript;base64,${encodeBase64(code)}`;
            case 'link': return `<style>${code}</style>`;
            case 'script': {
                const attributes = ref.attributes.replace(SRC_RE, '').replace(/\s*\b(?:integrity|crossorigin)(?:\s*=\s*(['"]).*?\1)?/gi, '');
                return `<script${attributes}>${code.replace(/<\/script/gi, '<\\/script')}</script>`;
            }
            default: // CSS @import；layer() / supports() 條件無法直接內嵌
                if (!ref.media) return code;
                return /^(?:layer|supports)\b/i.test(ref.media) ? null : `@media ${ref.media} {\n${code}\n}`;
        }
    }

    /** 下載並內嵌卡片引用的腳本與樣式（直接修改 card）。 */
    async function inline(card) {
        const roots = collectOnlineUrls(card, { inlinableOnly: true });
        if (!roots.length) return;
        await fetchTree(roots);
        const assemble = createAssembler();
        mapStrings(card, (text, isScript) => applyEdits(text, findReferences(text, isScript).map(ref => {
            const url = ref.inScript ? null : resolveUrl(ref.url);
            return { ...ref, text: url ? renderImport(ref, assemble(url)) : null };
        })));
    }

    /** 下載卡片的整棵依賴樹並攤平成檔案清單，檔案間的引用改寫為 ./檔名。 */
    async function collectFiles(card) {
        const urls = await fetchTree(collectOnlineUrls(card));
        const usedNames = new Set(['manifest.json']);
        const manifest = Object.fromEntries(urls.map(url => [url, toFileName(url, usedNames)]));
        return {
            manifest,
            files: urls.map(url => ({
                name: manifest[url],
                kind: files.get(url).kind,
                code: applyEdits(files.get(url).code, importsOf(url).map(ref => ({
                    ...ref, text: renderUrl(ref, manifest[ref.target] ? `./${manifest[ref.target]}` : ref.target),
                }))),
            })),
        };
    }

    return { stats, inline, collectFiles };
}

function toFileName(url, usedNames) {
    const { pathname, hostname } = new URL(url);
    const last = pathname.split('/').filter(part => part && !/^\+?esm$/.test(part)).pop() ?? hostname;
    const safe = last.replace(/%[\dA-F]{2}/gi, '_').replace(/[^\w.-]+/g, '_').slice(-80);
    const [, stem, extension = isCssUrl(url) ? '.css' : '.js'] = safe.match(/^(.+?)(\.(?:m?js|css|json))?$/i);
    let name = stem + extension;
    for (let i = 1; usedNames.has(name.toLowerCase()); i++) name = `${stem}_${i}${extension}`;
    usedNames.add(name.toLowerCase());
    return name;
}
