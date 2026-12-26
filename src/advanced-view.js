// 「進階設定」分頁：本地腳本對照表與線上腳本下載工具。
import { t } from './i18n.js';
import { downloadFile } from './import-files.js';
import { fetchMountedManifest, normalizeManifest } from './local-mount.js';
import { createLocalizer } from './online-scripts.js';
import { createConverter } from './opencc.js';
import { readPngCard } from './png.js';

const MIME_TYPES = { js: 'text/javascript', css: 'text/css', json: 'application/json' };

async function writeToFolder(folder, files) {
    for (const { name, code } of files) {
        const writable = await (await folder.getFileHandle(name, { create: true })).createWritable();
        await writable.write(code);
        await writable.close();
    }
}

export function initAdvanced({ $, settings, log, run, update, onSettings }) {
    // ---- 本地腳本對照表 ----
    const manifestInput = $('manifest-input');
    const manifest = () => normalizeManifest(settings.localMountManifest);
    onSettings(key => {
        const count = Object.keys(manifest()).length;
        $('mount-count').textContent = count ? `(${count})` : '';
        if (key === null || key === 'localMountManifest') manifestInput.value = JSON.stringify(manifest(), null, 2);
        $('scan-name').textContent = $('scan-input').files[0]?.name ?? t('scanChoose');
    });

    /** 合併掛載資料夾的對照表，使用者自訂的項目優先。 */
    async function reloadManifest() {
        const fromFolder = await fetchMountedManifest();
        if (fromFolder) update('localMountManifest', { ...fromFolder, ...manifest() });
        return fromFolder;
    }
    $('manifest-save').onclick = () => {
        try {
            update('localMountManifest', normalizeManifest(JSON.parse(manifestInput.value || '{}')));
            toastr.success(t('saved'), 'CSTT');
        } catch (error) {
            toastr.error(`JSON: ${error.message}`, 'CSTT');
        }
    };
    $('manifest-reload').onclick = async () => {
        const loaded = await reloadManifest();
        if (loaded) toastr.success(t('manifestLoaded', Object.keys(loaded).length), 'CSTT');
        else toastr.info(t('manifestMissing'), 'CSTT');
    };
    reloadManifest();

    // ---- 線上腳本下載工具 ----
    const canPickFolder = typeof window.showDirectoryPicker === 'function';
    $('scan-folder').hidden = !canPickFolder;
    $('scan-input').onchange = ({ target }) => {
        $('scan-name').textContent = target.files[0]?.name ?? t('scanChoose');
        $('scan-button').disabled = !target.files.length;
    };
    $('scan-button').disabled = true;

    $('scan-button').onclick = () => run($('scan-button'), async () => {
        const file = $('scan-input').files[0];
        $('log-details').open = true;
        // 瀏覽器只允許在點擊後短時間內開啟資料夾選擇器，因此先選資料夾再下載。
        const folder = settings.scanWriteToMountFolder && canPickFolder
            ? await window.showDirectoryPicker({ mode: 'readwrite' }).catch(error => log(`⚠️ 未選取資料夾（${error.message}），改為一般下載。`))
            : null;
        const card = /\.png$/i.test(file.name) ? await readPngCard(file) : JSON.parse(await file.text());
        if (!card) throw new Error('圖片內沒有找到角色資料');

        const convert = settings.convertDownloadedScripts ? await createConverter(settings.conversionMode, settings.custom_dictionaries) : null;
        const { files, manifest: found } = await createLocalizer({ convert, log }).collectFiles(card);
        if (!files.length) return log('ℹ️ 沒有可下載的線上腳本。');
        files.push({ name: 'manifest.json', code: JSON.stringify(found, null, 2), kind: 'json' });

        if (folder) {
            try {
                await writeToFolder(folder, files);
                update('localMountEnabled', true);
                update('localMountManifest', { ...manifest(), ...found });
                return log(`✅ 已寫入 ${files.length} 個檔案並載入對照表。請確認選取的資料夾是外掛的 lib/mounted。`);
            } catch (error) {
                log(`⚠️ 寫入資料夾失敗（${error.message}），改為一般下載。`);
            }
        }
        files.forEach(({ name, code, kind }) => downloadFile(new Blob([code], { type: MIME_TYPES[kind] }), name, log));
        log('✅ 完成！要使用本地腳本，請把以上檔案放進外掛資料夾 lib/mounted/ 後重新載入對照表。');
    });
}
