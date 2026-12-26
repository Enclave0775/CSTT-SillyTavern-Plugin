// 本地掛載：把命中對照表的線上網址改寫為本外掛 lib/mounted/ 下的同源靜態路由。

export const extensionUrl = new URL('..', import.meta.url).pathname;
export const MOUNT_DIR = 'lib/mounted';
export const mountedUrl = fileName => `${extensionUrl}${MOUNT_DIR}/${fileName}`;

/** 過濾對照表 { 線上網址: 檔名 }：只留 http(s) 網址，並移除檔名中的路徑跳脫。 */
export function normalizeManifest(raw) {
    const manifest = {};
    for (const [url, file] of Object.entries(raw ?? {})) {
        const name = String(file || '').split(/[\\/]/).filter(part => part && part !== '.' && part !== '..').join('/');
        if (/^https?:\/\//i.test(url) && name && !/^[a-z]:/i.test(name)) manifest[url] = name;
    }
    return manifest;
}

/** 讀取 lib/mounted/manifest.json；不存在或格式錯誤時回傳 null。 */
export async function fetchMountedManifest() {
    try {
        const response = await fetch(mountedUrl('manifest.json'), { cache: 'no-store' });
        const json = response.ok ? await response.json() : null;
        return json && typeof json === 'object' && !Array.isArray(json) ? normalizeManifest(json) : null;
    } catch {
        return null;
    }
}

/** 改寫物件內所有命中的網址（直接修改），回傳被改寫的網址。 */
export function applyLocalMount(card, manifest) {
    const urls = Object.keys(manifest);
    const touched = new Set();
    if (!urls.length) return [];
    // 長網址優先，且後面不能再接路徑或副檔名，避免 a.js 誤中 a.json、a.js.map。
    const pattern = new RegExp(`(?:${urls.sort((a, b) => b.length - a.length).map(url => url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\w/-]|\\.\\w)`, 'g');
    (function walk(node) {
        for (const key of Object.keys(node)) {
            if (typeof node[key] === 'string') {
                node[key] = node[key].replace(pattern, url => {
                    touched.add(url);
                    return mountedUrl(manifest[url]);
                });
            } else if (node[key] && typeof node[key] === 'object') walk(node[key]);
        }
    })(card);
    return [...touched];
}
