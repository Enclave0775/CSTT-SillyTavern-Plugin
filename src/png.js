// PNG 文字區塊（tEXt / zTXt / iTXt）的讀取與重建。未修改的區塊逐位元保留。
import { decodeBase64, encodeBase64 } from './base64.js';

const SIGNATURE = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
const CARD_KEYWORD_RE = /^(?:chara|ccv3)$/i;
// 生圖工具（ComfyUI / A1111）的中繼資料，不是角色資料，改動會破壞工作流。
const IMAGE_TOOL_KEYWORD_RE = /^(?:workflow|prompt|parameters)$/i;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1;
    return n;
});

function crc32(bytes) {
    let crc = ~0;
    for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    return ~crc >>> 0;
}

async function pipe(bytes, transform) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(transform)).arrayBuffer());
}
const inflate = bytes => pipe(bytes, new DecompressionStream('deflate'));
const deflate = bytes => pipe(bytes, new CompressionStream('deflate'));

function concat(...parts) {
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of parts) { out.set(part, offset); offset += part.length; }
    return out;
}

/** 列出所有區塊；檔案不完整時最後一項為 { type: null }，包含剩餘原始資料。 */
function readChunks(bytes) {
    if (!SIGNATURE.every((byte, i) => bytes[i] === byte)) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const chunks = [];
    for (let pos = 8; pos < bytes.length;) {
        const end = pos + 8 <= bytes.length ? pos + 12 + view.getUint32(pos) : Infinity;
        if (end > bytes.length) {
            chunks.push({ type: null, raw: bytes.subarray(pos) });
            break;
        }
        const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
        chunks.push({ type, data: bytes.subarray(pos + 8, end - 4), raw: bytes.subarray(pos, end) });
        pos = end;
    }
    return chunks;
}

function buildChunk(type, data) {
    const out = new Uint8Array(data.length + 12);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    view.setUint32(data.length + 8, crc32(out.subarray(4, data.length + 8)));
    return out;
}

/** 解析文字區塊內的 JSON 物件；不是 JSON 時回傳 null。header 是文字前的原始位元組。 */
async function parseTextChunk({ type, data }) {
    if (!['tEXt', 'zTXt', 'iTXt'].includes(type)) return null;
    const keywordEnd = data.indexOf(0);
    if (keywordEnd < 0) return null;
    const keyword = new TextDecoder().decode(data.subarray(0, keywordEnd));
    let start = keywordEnd + 1;
    let compressed = false;
    if (type === 'zTXt') {
        start += 1; // 壓縮方法
        compressed = true;
    } else if (type === 'iTXt') {
        // 壓縮旗標、壓縮方法、語言標籤\0、翻譯後關鍵字\0
        compressed = data[start] === 1;
        const languageEnd = data.indexOf(0, start + 2);
        const translatedEnd = languageEnd < 0 ? -1 : data.indexOf(0, languageEnd + 1);
        if (translatedEnd < 0) return null;
        start = translatedEnd + 1;
    }
    const body = data.subarray(start);
    const text = new TextDecoder().decode(compressed ? await inflate(body) : body);
    for (const base64 of [true, false]) {
        try {
            const json = JSON.parse(base64 ? decodeBase64(text) : text);
            if (json && typeof json === 'object') return { keyword, base64, compressed, json, header: data.slice(0, start) };
        } catch { /* 換下一種編碼 */ }
    }
    return null;
}

async function encodeTextChunk(type, { keyword, base64, compressed, header }, json) {
    // SillyTavern 伺服器一律以 base64 解讀 chara / ccv3，寫入原始 JSON 會無法匯入。
    const useBase64 = base64 || (type === 'tEXt' && CARD_KEYWORD_RE.test(keyword));
    const text = JSON.stringify(json);
    const body = new TextEncoder().encode(useBase64 ? encodeBase64(text) : text);
    return buildChunk(type, concat(header, compressed ? await deflate(body) : body));
}

/** 對 PNG 內每個角色資料 JSON 執行 transform(json)，回傳新的 PNG Blob；非 PNG 時回傳 null。 */
export async function convertPng(file, transform, log) {
    const chunks = readChunks(new Uint8Array(await file.arrayBuffer()));
    if (!chunks) {
        log(`❌ 跳過 ${file.name}: 不是有效的 PNG`);
        return null;
    }
    const parts = [Uint8Array.from(SIGNATURE)];
    let converted = 0;
    for (const chunk of chunks) {
        let output = chunk.raw;
        if (chunk.type === null) log(`⚠️ ${file.name}: 偵測到不完整的 PNG 區塊，保留剩餘原始資料。`);
        try {
            const parsed = chunk.type && await parseTextChunk(chunk);
            if (parsed && !IMAGE_TOOL_KEYWORD_RE.test(parsed.keyword)) {
                output = await encodeTextChunk(chunk.type, parsed, await transform(parsed.json));
                converted++;
            }
        } catch (error) {
            console.error('CSTT: PNG text chunk failed', error);
            log(`⚠️ ${file.name}: 文字區塊 ${chunk.type} 轉換失敗（${error.message}），保留原始內容。`);
        }
        parts.push(output);
    }
    if (!converted) log(`⚠️ ${file.name}: 圖片內沒有找到角色資料，內容未變更。`);
    return new Blob(parts, { type: 'image/png' });
}

/** 讀取 PNG 內的角色 JSON；順序與 SillyTavern 相同，ccv3 優先於 chara。 */
export async function readPngCard(file) {
    const found = {};
    for (const chunk of readChunks(new Uint8Array(await file.arrayBuffer())) ?? []) {
        const parsed = await parseTextChunk(chunk).catch(() => null);
        if (parsed && !IMAGE_TOOL_KEYWORD_RE.test(parsed.keyword)) found[parsed.keyword.toLowerCase()] ??= parsed.json;
    }
    return found.ccv3 ?? found.chara ?? Object.values(found)[0] ?? null;
}
