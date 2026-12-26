// 在轉換後的卡片注入執行時轉換器的載入腳本。
import { getHelperScripts } from './card.js';
import { extensionUrl } from './local-mount.js';
import { collectOnlineUrls } from './online-scripts.js';
import { MODES } from './opencc.js';

const SCRIPT_ID = 'cstt_runtime_converter';

export function injectRuntimeConverter(card, mode, log) {
    if (!card?.data) return;
    const count = collectOnlineUrls(card).length;
    const [from, to] = MODES[mode];
    if (from !== 'cn') return log(`ℹ️ 執行時轉換：轉換模式（${mode}）非簡→繁，略過注入。`);
    if (!count) return log('ℹ️ 執行時轉換：卡片內已無線上模組引用，略過注入。');

    const scripts = getHelperScripts(card, true);
    const isLegacy = scripts === card.data.extensions.TavernHelper_scripts;
    const script = {
        type: 'script',
        enabled: true,
        name: 'CSTT Runtime Converter',
        id: SCRIPT_ID,
        info: '執行時繁簡轉換：自動把頁面上含簡體字的文字轉為正體。只處理畫面文字，需安裝 CSTT-SillyTavern-Plugin。',
        content: `import('${extensionUrl}src/runtime-converter.js')\n    .then(module => module.start('${from}', '${to}'))\n    .catch(error => console.warn('[CSTT] 無法載入執行時轉換器，請確認已安裝 CSTT-SillyTavern-Plugin', error));`,
        button: { enabled: true, buttons: [] },
        data: {},
        export_with: { data: true, button: true },
    };
    // 舊版卡片內嵌整份轉換器，重新轉換時以載入腳本取代。
    const existing = scripts.findIndex(item => (item?.value?.id ?? item?.id) === SCRIPT_ID);
    scripts.splice(existing < 0 ? scripts.length : existing, 1, isLegacy ? { type: 'script', value: { ...script, buttons: [] } } : script);
    log(`🧭 執行時轉換：已注入轉換器腳本（模式 ${mode}；${count} 個線上模組保留原樣，其畫面文字將於載入後自動轉為正體）。`);
}
