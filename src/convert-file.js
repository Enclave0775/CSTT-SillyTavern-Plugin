// 單一檔案的完整轉換流程：繁簡轉換 → 本地掛載 → 內嵌線上腳本 → 注入執行時轉換器。
import { convertJson, getHelperScripts } from './card.js';
import { applyLocalMount, mountedUrl, normalizeManifest } from './local-mount.js';
import { convertPng } from './png.js';
import { injectRuntimeConverter } from './runtime-inject.js';

const SPECIAL_CARD_RE = /kowloon_(?:catalog|hud_mount|phone)|MagVarUpdate|bundle\.js/;
const SPECIAL_CARD_HINT = '偵測到 Kowloon/MVU 類特殊卡：建議勾選「全卡一致轉換（方案B）」重新轉換，否則開卡時 HUD 面板仍為簡體且可能卡頓';

/**
 * 轉換 .png 或 .json 檔案，回傳 Blob；不支援或無效時回傳 null。
 * job: { mode, settings, convert, localizer, log, warn, progress }，localizer 為 null 時不內嵌線上腳本。
 */
export async function convertFile(file, job) {
    const { mode, settings, convert, localizer, log, warn, progress } = job;
    let hinted = false;

    async function transform(source) {
        let done = 0;
        const total = JSON.stringify(source).length;
        const card = await convertJson(source, convert, settings, length => progress(done += length, total));

        if (settings.localMountEnabled) {
            const manifest = normalizeManifest(settings.localMountManifest);
            const urls = applyLocalMount(card, manifest);
            if (urls.length) log(`🔗 本地掛載：${urls.length} 個線上引用已改寫為同源靜態路由：${urls.map(url => `${url} → ${mountedUrl(manifest[url])}`).join('；')}`);
        }
        await localizer?.inline(card);
        if (settings.runtimeConvertOnlineScripts) injectRuntimeConverter(card, mode, log);

        if (!hinted && !settings.fullConsistentConversion && SPECIAL_CARD_RE.test(JSON.stringify(getHelperScripts(card)))) {
            hinted = true;
            warn(SPECIAL_CARD_HINT);
        }
        return card;
    }

    const name = file.name.toLowerCase();
    if (name.endsWith('.png')) return convertPng(file, transform, log);
    if (name.endsWith('.json')) {
        const card = await transform(JSON.parse(await file.text()));
        return new Blob([JSON.stringify(card, null, 2)], { type: 'application/json' });
    }
    log(`跳過不支援的檔案類型: ${file.name}`);
    return null;
}
