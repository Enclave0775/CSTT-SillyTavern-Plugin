// 把轉換後的檔案匯入 SillyTavern，或下載到本機。

/** 依內容判斷匯入類型；無法判斷時回傳 null。 */
export async function detectImportType(file) {
    if (/\.png$/i.test(file.name)) return 'character';
    let json;
    try { json = JSON.parse(await file.text()); } catch { return null; }
    const has = (...keys) => keys.some(key => json?.[key] !== undefined);
    if (json?.regexScripts || (Array.isArray(json) ? json[0] : json)?.findRegex !== undefined) return 'regex';
    if (has('spec', 'first_mes', 'char_name') || json?.data?.first_mes !== undefined) return 'character';
    if (has('entries', 'lorebookVersion') || json?.type === 'risu' || json?.kind === 'memory') return 'world';
    if (has('prompts', 'prompt_order', 'temperature', 'temp', 'chat_completion_source')) return 'preset';
    return null;
}

export function downloadFile(blob, fileName, log) {
    const url = URL.createObjectURL(blob);
    const link = Object.assign(document.createElement('a'), { href: url, download: fileName });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    log(`✓ 已觸發下載: ${fileName}`);
}

function toDataTransfer(files) {
    const transfer = new DataTransfer();
    files.forEach(file => transfer.items.add(file));
    return transfer;
}

/** 各匯入類型的處理；失敗時擲出例外，由 importFiles 改為下載。 */
const IMPORTERS = {
    character(files) {
        document.body.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: toDataTransfer(files) }));
    },

    async world(files) {
        // SillyTavern 的匯入輸入框一次只讀第一個檔案，因此逐檔呼叫匯入函式。
        const { importWorldInfo } = await import('../../../../world-info.js');
        for (const file of files) await importWorldInfo(file);
    },

    async preset(files) {
        const importRawPreset = window.TavernHelper?.importRawPreset;
        if (!importRawPreset) throw new Error('找不到 TavernHelper.importRawPreset，請確認酒館助手 (JS-Slash-Runner) 已安裝並啟用。');
        for (const file of files) {
            const name = file.name.replace(/\.json$/i, '');
            if (await importRawPreset(name, await file.text()) === false) throw new Error(`預設 ${file.name} 匯入失敗`);
        }
    },

    async regex(files) {
        // 交給 SillyTavern 內建的正規表達式匯入，由使用者選擇全域 / 角色 / 預設範圍。
        const input = document.getElementById('import_regex_file');
        if (!input) throw new Error('找不到正規表達式匯入功能，請確認內建的 Regex 擴充功能已啟用。');
        const normalized = await Promise.all(files.map(async file => {
            const json = JSON.parse(await file.text());
            return new File([JSON.stringify(json.regexScripts ?? json)], file.name, { type: 'application/json' });
        }));
        input.files = toDataTransfer(normalized).files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
    },
};

/** 匯入檔案；失敗時改為下載並回傳 false。 */
export async function importFiles(files, type, log) {
    try {
        await IMPORTERS[type](files);
        log(`✓ 已提交 ${files.length} 個檔案匯入。`);
        return true;
    } catch (error) {
        console.error('CSTT: import failed', error);
        toastr.error(`匯入失敗: ${error.message}`, 'CSTT');
        log(`❌ 自動匯入失敗，改為下載: ${error.message}`);
        files.forEach(file => downloadFile(file, file.name, log));
        return false;
    }
}
