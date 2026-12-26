// CSTT：角色卡 / 世界書 / 預設的繁簡轉換。各功能見 src/，架構說明見 README「專案結構」。
import { registerAiConversion } from './src/ai-convert.js';
import { extensionUrl } from './src/local-mount.js';
import { initPanel } from './src/panel.js';

async function setup() {
    const response = await fetch(`${extensionUrl}settings.html`);
    if (!response.ok) throw new Error(`settings.html: HTTP ${response.status}`);
    const wrapper = document.createElement('div');
    wrapper.innerHTML = await response.text();
    (document.getElementById('extensions_container') ?? document.getElementById('extensions_settings')).append(wrapper);
    initPanel(wrapper);
    registerAiConversion();
}

setup().catch(error => {
    console.error('CSTT: setup failed', error);
    toastr.error(`初始化失敗: ${error.message}`, 'CSTT');
});
