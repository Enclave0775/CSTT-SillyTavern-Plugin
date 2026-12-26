// 角色卡 / 世界書 / 預設 JSON 的走訪轉換與保護規則。
import { decodeBase64, encodeBase64 } from './base64.js';

// 酒館助手腳本有三種存法：tavern_helper 物件、tavern_helper 鍵值對陣列、舊版 TavernHelper_scripts。
export const HELPER_KEY_RE = /^(?:tavern_helper|TavernHelper_scripts)$/;
const HELPER_PATH_RE = /(?:^|\.)(?:tavern_helper|TavernHelper_scripts)\./;
// 角色卡為 character_book.entries.N，獨立世界書檔案為 entries.N
const WORLD_ENTRY_PATH_RE = /(?:^|\.)entries\.\d+$/;
const PACKED_TEXT_PATH_RE = /(?:^|\.)(?:entries\.\d+\.content|regex_scripts\.\d+\.(?:replaceString|findRegex)|(?:tavern_helper|TavernHelper_scripts)\..*content)$/;

function matchesKeyword(parts, patterns) {
    const text = parts.flat().filter(Boolean).join('\n').toLowerCase();
    return patterns.some(pattern => pattern.trim() && text.includes(pattern.trim().toLowerCase()));
}

/** 命中保護規則的世界書條目或腳本整段保留原樣，避免 MVU 等腳本以簡體鍵名查表失敗。 */
export function isProtected(path, value, settings) {
    if (!settings.protectionEnabled || settings.fullConsistentConversion) return false;
    if (WORLD_ENTRY_PATH_RE.test(path)) {
        return matchesKeyword([value.comment, value.key, value.keys], settings.protectedWorldEntryPatterns);
    }
    if (HELPER_PATH_RE.test(path) && typeof value.content === 'string') {
        return matchesKeyword([value.id, value.name], settings.protectedScriptPatterns);
    }
    return false;
}

/** 「只轉換選定欄位」：可寫欄位名或路徑；陣列元素（如 keys.0）視同其所屬欄位。 */
function isSelectedField(path, fields) {
    const owner = path.replace(/(?:\.\d+)+$/, '');
    return fields.some(field => [path, owner].some(p => p === field || p.endsWith(`.${field}`)));
}

/** 解碼 base64；只有內容確實是中文文字才轉換後重新編碼，圖檔等回傳 null。 */
async function convertPackedText(base64, convert) {
    const compact = base64.replace(/\s+/g, '');
    if (compact.length < 200 || compact.length % 4) return null;
    let text;
    try { text = decodeBase64(compact); } catch { return null; }
    const count = re => text.match(re)?.length ?? 0;
    const chinese = count(/[\u4E00-\u9FFF]/g);
    const printable = count(/[\t\n\r\x20-\x7E\u3000-\u9FFF\uFF00-\uFFEF]/g);
    if (text.length < 500 || chinese < 40 || chinese / text.length < 0.01 || printable / text.length < 0.85) return null;
    return encodeBase64(await convert(text));
}

/** 轉換字串中以 base64 打包的中文介面（整段皆是，或引號內的字面值）。 */
export async function convertEmbeddedBase64(text, convert) {
    if (/^[A-Za-z0-9+/=\s]{200,}$/.test(text)) return await convertPackedText(text, convert) ?? text;
    let out = '';
    let last = 0;
    for (const match of text.matchAll(/(['"])([A-Za-z0-9+/\s]{198,}={0,2})\1/g)) {
        const packed = await convertPackedText(match[2], convert);
        if (packed === null) continue;
        out += text.slice(last, match.index + 1) + packed;
        last = match.index + match[0].length - 1;
    }
    return out + text.slice(last);
}

/** 遞迴轉換 JSON，回傳新物件。onProgress(字元數) 供進度列使用。 */
export async function convertJson(root, convert, settings, onProgress) {
    const fields = settings.jsonConversionScope === 'selected'
        ? settings.jsonSelectedFields.split(',').map(field => field.trim()).filter(Boolean)
        : null;

    async function walk(value, path) {
        if (typeof value === 'string') {
            onProgress?.(value.length);
            if (fields && !isSelectedField(path, fields)) return value;
            const converted = await convert(value);
            return settings.fullConsistentConversion && PACKED_TEXT_PATH_RE.test(path)
                ? convertEmbeddedBase64(converted, convert)
                : converted;
        }
        if (!value || typeof value !== 'object' || isProtected(path, value, settings)) return value;
        const out = Array.isArray(value) ? [] : {};
        for (const key of Object.keys(value)) out[key] = await walk(value[key], path ? `${path}.${key}` : key);
        return out;
    }
    return walk(root, '');
}

/** 取得酒館助手腳本陣列（可直接修改）；create 為 true 時在缺少時建立。 */
export function getHelperScripts(card, create = false) {
    const extensions = card?.data?.extensions ?? (create && card?.data ? card.data.extensions = {} : null);
    if (!extensions) return null;
    // 只有舊版欄位時沿用它：新增 tavern_helper 會讓酒館助手不再遷移舊腳本。
    if (!extensions.tavern_helper && Array.isArray(extensions.TavernHelper_scripts)) return extensions.TavernHelper_scripts;
    const helper = extensions.tavern_helper ?? (create ? extensions.tavern_helper = {} : null);
    if (!helper) return null;
    if (!Array.isArray(helper)) return helper.scripts ?? (create ? helper.scripts = [] : null);
    let pair = helper.find(item => item?.[0] === 'scripts');
    if (!pair && create) helper.push(pair = ['scripts', []]);
    return pair?.[1] ?? null;
}
