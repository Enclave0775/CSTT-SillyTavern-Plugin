// 「自訂字典」分頁：清單、編輯器、匯入與下載。
import { element, iconButton } from './dom.js';
import { t } from './i18n.js';
import { downloadFile } from './import-files.js';
import { normalizeDictionaries, normalizeEntries } from './opencc.js';

/** 解析字典檔：.json（二維陣列或物件）或文字檔（每行「原文 替換文」）。 */
async function parseDictionaryFile(file) {
    const text = await file.text();
    if (/\.json$/i.test(file.name)) {
        try {
            const json = JSON.parse(text);
            return normalizeEntries(Array.isArray(json) ? json : Object.entries(json));
        } catch (error) {
            console.warn('CSTT: not a JSON dictionary, falling back to text', error);
        }
    }
    return normalizeEntries(text.split(/\r?\n/).map(line => line.trim().split(/\s+/)));
}

export function initDictionaries({ $, settings, log, update, onSettings }) {
    const dictionaries = settings.custom_dictionaries;
    const rows = $('dict-entries');
    let editing = null;
    const save = () => update('custom_dictionaries', dictionaries);

    function renderDictionary(dict) {
        const enabled = element('input', { type: 'checkbox', checked: dict.enabled, title: t('enable'), ariaLabel: `${t('enable')} ${dict.name}` });
        enabled.onchange = () => { dict.enabled = enabled.checked; save(); };
        return element('li', {},
            enabled,
            element('span', { className: 'cstt-name', textContent: dict.name, title: dict.name }),
            element('small', { textContent: `${dict.content.length} ${t('entries')}` }),
            iconButton('fa-pen', t('edit'), () => openEditor(dict)),
            iconButton('fa-file-lines', t('downloadTxt'), () => download(dict, 'txt')),
            iconButton('fa-file-code', t('downloadJson'), () => download(dict, 'json')),
            iconButton('fa-trash', t('delete'), () => {
                if (!confirm(`${t('confirmDelete')}\n${dict.name}`)) return;
                dictionaries.splice(dictionaries.indexOf(dict), 1);
                save();
            }, 'cstt-danger'));
    }

    onSettings(() => {
        $('dict-list').replaceChildren(...dictionaries.map(renderDictionary));
        if (!dictionaries.length) $('dict-list').append(element('li', { className: 'cstt-empty', textContent: t('noDictionaries') }));
        $('dict-clear').hidden = !dictionaries.length;
    });

    function download({ name, content }, format) {
        const text = format === 'json' ? JSON.stringify(content, null, 2) : content.map(entry => entry.join('\t')).join('\n');
        const type = format === 'json' ? 'application/json' : 'text/plain';
        downloadFile(new Blob([text], { type }), `${name.replace(/\.(?:txt|json)$/i, '')}.${format}`, log);
    }

    /** 新增字典；同名者覆蓋內容並保留原位置。 */
    function add(name, content) {
        const existing = dictionaries.find(dict => dict.name === name);
        if (existing) Object.assign(existing, { content, enabled: true });
        else dictionaries.push(...normalizeDictionaries([{ name, content }]));
        save();
    }

    // ---- 編輯器 ----
    function addRow(origin = '', replacement = '') {
        const row = element('div', { className: 'cstt-entry' },
            element('input', { type: 'text', ariaLabel: t('original'), value: origin }),
            element('input', { type: 'text', ariaLabel: t('replacement'), value: replacement }),
            iconButton('fa-xmark', t('remove'), () => row.remove()));
        rows.append(row);
        return row;
    }

    function showEditor(visible) {
        $('dict-browser').hidden = visible;
        $('dict-editor').hidden = !visible;
    }

    function openEditor(dict = null) {
        editing = dict;
        $('dict-name').value = dict?.name ?? '';
        rows.replaceChildren();
        (dict?.content.length ? dict.content : [['', '']]).forEach(entry => addRow(...entry));
        showEditor(true);
        $('dict-name').focus();
    }

    // Enter 直接跳到下一列，連續輸入不必碰滑鼠。
    rows.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || event.isComposing) return;
        event.preventDefault();
        const row = event.target.closest('.cstt-entry');
        (row.nextElementSibling ?? addRow()).querySelector('input').focus();
    });
    $('dict-editor').onsubmit = event => {
        event.preventDefault();
        const name = $('dict-name').value.trim();
        if (!name) return $('dict-name').focus();
        const content = normalizeEntries(Array.from(rows.children, row => Array.from(row.querySelectorAll('input'), input => input.value)));
        if (editing) {
            Object.assign(editing, { name, content });
            save();
        } else {
            add(name, content);
        }
        showEditor(false);
    };
    $('dict-create').onclick = () => openEditor();
    $('dict-add-entry').onclick = () => addRow().querySelector('input').focus();
    $('dict-cancel').onclick = () => showEditor(false);

    $('dict-import').onchange = async ({ target }) => {
        for (const file of [...target.files]) {
            const content = await parseDictionaryFile(file);
            if (content.length) add(file.name, content);
            else toastr.error(`${file.name}: 內容為空或無法解析`, 'CSTT');
        }
        target.value = '';
    };
    $('dict-clear').onclick = () => {
        if (!confirm(t('confirmClear'))) return;
        dictionaries.length = 0;
        save();
    };
}
