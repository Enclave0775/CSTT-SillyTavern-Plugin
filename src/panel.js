// 主視窗：開關、分頁、設定綁定與記錄；各分頁的功能在 *-view.js 與 dictionaries.js。
import { initAdvanced } from './advanced-view.js';
import { initConvert } from './convert-view.js';
import { initDictionaries } from './dictionaries.js';
import { element } from './dom.js';
import { applyTranslations, t } from './i18n.js';
import { MODES } from './opencc.js';
import { getSettings, saveSettings } from './settings.js';

/** 控制項的值與設定值互轉，由 data-* 屬性決定格式。 */
function codecOf(control) {
    if (control.type === 'checkbox') return { read: () => control.checked, write: value => { control.checked = value; } };
    if ('boolean' in control.dataset) return { read: () => control.value === 'true', write: value => { control.value = String(value); } };
    if ('lines' in control.dataset) {
        return {
            read: () => control.value.split('\n').map(line => line.trim()).filter(Boolean),
            write: value => { control.value = value.join('\n'); },
        };
    }
    return { read: () => control.value, write: value => { control.value = value; } };
}

export function initPanel(wrapper) {
    const root = wrapper.querySelector('#cstt-app');
    const $ = id => root.querySelector(`#${id}`);
    const settings = getSettings();
    // 移到 body 下，才不會被擴充功能面板的寬度與捲動範圍限制。
    document.body.append(root);

    const output = $('log-output');
    const log = message => {
        output.append(`${message}\n`);
        output.scrollTop = output.scrollHeight;
    };

    // ---- 設定綁定 ----
    const listeners = [];
    const controls = [...root.querySelectorAll('[data-setting]')].map(control => ({ control, key: control.dataset.setting, ...codecOf(control) }));
    const conditions = [...root.querySelectorAll('[data-show]')].map(node => ({ node, rule: node.dataset.show.split('=') }));

    /** 設定改變後同步整個介面；key 為 null 表示初次載入。 */
    function refresh(key = null) {
        if (key === null || key === 'language') {
            applyTranslations(wrapper);
            applyTranslations(root);
        }
        controls.forEach(({ key: name, write }) => write(settings[name]));
        conditions.forEach(({ node, rule: [name, value] }) => { node.hidden = value ? settings[name] !== value : !settings[name]; });
        // 卡片內的執行時轉換器會讀取此旗標，讓使用者能隨時停用。
        globalThis.__CSTT_RUNTIME_TC_ENABLED__ = settings.runtimeConvertOnlineScripts;
        listeners.forEach(listener => listener(key));
    }
    function update(key, value) {
        settings[key] = value;
        saveSettings();
        refresh(key);
    }
    root.querySelectorAll('[data-modes]').forEach(select => {
        select.append(...Object.entries(MODES).map(([mode, [, , label]]) => new Option(label, mode)));
    });
    controls.forEach(({ control, key, read }) => control.addEventListener('change', () => update(key, read())));

    /** 執行按鈕工作：期間停用按鈕，失敗時記錄並展開記錄區。 */
    async function run(button, work) {
        button.disabled = true;
        output.textContent = '';
        try {
            await work();
        } catch (error) {
            console.error('CSTT:', error);
            toastr.error(error.message, 'CSTT');
            log(`❌ ${error.message}`);
            $('log-details').open = true;
        } finally {
            button.disabled = false;
        }
    }

    const context = { root, $, settings, log, run, update, onSettings: listener => listeners.push(listener) };
    initConvert(context);
    initDictionaries(context);
    initAdvanced(context);
    refresh();

    // ---- 分頁 ----
    const tabs = [...root.querySelectorAll('[data-tab]')];
    function selectTab(name) {
        tabs.forEach(tab => { tab.ariaSelected = String(tab.dataset.tab === name); });
        root.querySelectorAll('[data-panel]').forEach(panel => { panel.hidden = panel.dataset.panel !== name; });
    }
    tabs.forEach(tab => { tab.onclick = () => selectTab(tab.dataset.tab); });
    selectTab('convert');

    // ---- 開關視窗；關閉只是隱藏，未儲存的編輯內容會保留 ----
    const open = () => { root.hidden = false; root.focus(); };
    const close = () => { root.hidden = true; };
    $('close-app').onclick = close;
    root.addEventListener('pointerdown', event => { if (event.target === root) close(); });
    root.addEventListener('keydown', event => {
        event.stopPropagation(); // 避免觸發 SillyTavern 的快捷鍵
        if (event.key === 'Escape') close();
    });
    wrapper.querySelector('[data-open-cstt]').onclick = open;
    document.getElementById('extensionsMenu')?.append(element('div', {
        id: 'cstt-menu-item', className: 'list-group-item flex-container flexGap5 interactable', tabIndex: 0, onclick: open,
    }, element('i', { className: 'fa-solid fa-right-left extensionsMenuExtensionButton' }), t('title')));
}
