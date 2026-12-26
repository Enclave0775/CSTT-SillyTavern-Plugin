// 測試共用：預設設定、假的網路與 PNG 組裝。
export const settings = (overrides = {}) => ({
    jsonConversionScope: 'all', jsonSelectedFields: '',
    protectionEnabled: true, fullConsistentConversion: false,
    protectedWorldEntryPatterns: ['[initvar]', '[state]', '[mvu_update]', '[mvu]'],
    protectedScriptPatterns: ['kowloon', 'mvu_loader', 'cstt_runtime_converter'],
    localMountEnabled: false, localMountManifest: {}, runtimeConvertOnlineScripts: false,
    ...overrides,
});

/** 以 { 網址: 內容 } 取代 fetch，回傳請求過的網址。 */
export function mockFetch(files) {
    const requested = [];
    globalThis.fetch = async url => {
        requested.push(url);
        return url in files
            ? new Response(files[url], { headers: { 'content-type': url.endsWith('.css') ? 'text/css' : 'text/javascript' } })
            : new Response('', { status: 404 });
    };
    return requested;
}

export const base64 = text => Buffer.from(text).toString('base64');

export function chunk(type, data) {
    const body = Buffer.from(data);
    const out = Buffer.alloc(body.length + 12);
    out.writeUInt32BE(body.length);
    out.write(type, 4, 'latin1');
    body.copy(out, 8);
    out.writeUInt32BE(crc(out.subarray(4, 8 + body.length)), 8 + body.length);
    return out;
}
export const png = (...chunks) => new File([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ...chunks, chunk('IEND', '')], 'card.png');

export function readPng(bytes) {
    const out = [];
    for (let pos = 8; pos < bytes.length;) {
        const length = bytes.readUInt32BE(pos);
        out.push({
            type: bytes.toString('latin1', pos + 4, pos + 8),
            data: bytes.subarray(pos + 8, pos + 8 + length),
            crcValid: bytes.readUInt32BE(pos + 8 + length) === crc(bytes.subarray(pos + 4, pos + 8 + length)),
        });
        pos += 12 + length;
    }
    return out;
}
import { crc32 as crc } from 'node:zlib';
