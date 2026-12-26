// 「轉換檔案」分頁：檔案清單、拖放與批次轉換。
import { convertFile } from './convert-file.js';
import { element, iconButton } from './dom.js';
import { t } from './i18n.js';
import { detectImportType, downloadFile, importFiles } from './import-files.js';
import { createLocalizer } from './online-scripts.js';
import { createConverter } from './opencc.js';

const IMPORT_TYPES = ['character', 'world', 'preset', 'regex'];
const STATUS_ICONS = { working: 'fa-spinner fa-spin', done: 'fa-circle-check', failed: 'fa-circle-xmark' };

export function initConvert({ $, settings, log, run, onSettings }) {
    let items = []; // { file, type, status, error }；type 為 downloadOnly 時不匯入
    let busy = false;

    function renderItem(item) {
        const status = element('span', { className: `cstt-status ${item.status ?? ''}`, title: item.error ?? '' });
        if (item.status) status.append(element('i', { className: `fa-solid ${STATUS_ICONS[item.status]}` }), ` ${t(item.status)}`);
        const type = element('select', { title: t('importAs'), ariaLabel: t('importAs'), hidden: !settings.autoImport, disabled: busy, onchange: () => { item.type = type.value; } },
            ...[...IMPORT_TYPES, 'downloadOnly'].map(value => new Option(t(value), value, false, value === item.type)));
        const removeButton = iconButton('fa-xmark', t('remove'), () => { items = items.filter(other => other !== item); render(); });
        removeButton.disabled = busy;
        return element('li', {}, element('span', { className: 'cstt-name', textContent: item.file.name, title: item.file.name }), status, type, removeButton);
    }

    function render() {
        $('file-list').replaceChildren(...items.map(renderItem));
        $('convert-button').disabled = busy || !items.length;
        $('clear-files').hidden = busy || !items.length;
    }

    async function addFiles(files) {
        if (busy) return;
        const accepted = files.filter(file => /\.(?:png|json)$/i.test(file.name));
        const added = await Promise.all(accepted.map(async file => ({ file, type: await detectImportType(file) ?? 'downloadOnly' })));
        // 上一批已處理完時，新檔案取代舊清單。
        items = [...items.filter(item => !item.status), ...added];
        $('convert-status').textContent = '';
        render();
    }

    const drop = $('drop-zone');
    $('file-input').onchange = ({ target }) => {
        addFiles([...target.files]);
        target.value = '';
    };
    // 整個視窗都可放下檔案，並阻止事件傳到 SillyTavern，否則原檔會被直接匯入。
    const app = drop.closest('#cstt-app');
    for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
        app.addEventListener(type, event => {
            event.preventDefault();
            event.stopPropagation();
            drop.classList.toggle('cstt-dragging', type === 'dragenter' || type === 'dragover');
            if (type === 'drop') addFiles([...event.dataTransfer.files]);
        });
    }
    $('clear-files').onclick = () => { items = []; $('convert-status').textContent = ''; render(); };

    const bar = $('convert-progress');
    let lastProgress = 0;
    function progress(index, done, total) {
        if (Date.now() - lastProgress < 100) return;
        lastProgress = Date.now();
        bar.value = (index + Math.min(1, done / total)) / items.length * 100;
    }

    async function convertAll() {
        const mode = settings.conversionMode;
        const convert = await createConverter(mode, settings.custom_dictionaries);
        const localizer = settings.inlineOnlineScripts
            ? createLocalizer({ convert: settings.convertDownloadedScripts ? convert : null, log })
            : null;
        const warn = message => { log(`⚠️ ${message}`); toastr.warning(message, 'CSTT'); };
        const outputs = [];
        for (const [index, item] of items.entries()) {
            item.status = 'working';
            render();
            try {
                const blob = await convertFile(item.file, { mode, settings, convert, localizer, log, warn, progress: (done, total) => progress(index, done, total) });
                if (!blob) throw new Error(t('failed'));
                outputs.push({ type: settings.autoImport ? item.type : 'downloadOnly', file: new File([blob], `converted-${item.file.name}`, { type: blob.type }) });
                item.status = 'done';
                log(`✓ ${item.file.name}`);
            } catch (error) {
                console.error('CSTT:', error);
                Object.assign(item, { status: 'failed', error: error.message });
                log(`❌ ${item.file.name}: ${error.message}`);
                $('log-details').open = true;
            }
            render();
        }
        if (localizer?.stats.downloaded) {
            const { downloaded, failed, oversized, inlinedBytes } = localizer.stats;
            log(`🌐 線上腳本：下載 ${downloaded} 個、失敗 ${failed} 個、過大保留線上 ${oversized} 個，內嵌共 ${(inlinedBytes / 1024).toFixed(1)} KB。`);
        }
        let imported = true;
        for (const type of IMPORT_TYPES) {
            const files = outputs.filter(output => output.type === type).map(output => output.file);
            if (files.length) imported = await importFiles(files, type, log) && imported;
        }
        outputs.filter(output => output.type === 'downloadOnly').forEach(({ file }) => downloadFile(file, file.name, log));
        const succeeded = items.filter(item => item.status === 'done').length;
        $('convert-status').textContent = t('summary', succeeded, items.length - succeeded) + (imported ? '' : ` · ${t('importFallback')}`);
    }

    $('convert-button').onclick = () => run($('convert-button'), async () => {
        busy = true;
        items.forEach(item => { item.status = item.error = undefined; });
        $('convert-status').textContent = '';
        bar.value = 0;
        bar.hidden = false;
        try {
            await convertAll();
        } finally {
            busy = false;
            bar.hidden = true;
            render();
        }
    });
    onSettings(render);
}
