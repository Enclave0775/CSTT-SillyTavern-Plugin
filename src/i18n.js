// 介面文字。每個鍵依序為 [繁體中文, 简体中文, English]，新增文字時三欄一起填。
import { getSettings } from './settings.js';

const LANGUAGES = ['zh-TW', 'zh-CN', 'en'];

const TEXT = {
    title: ['CSTT 簡繁轉換', 'CSTT 简繁转换', 'CSTT Chinese Converter'],
    open: ['開啟', '打开', 'Open'],
    close: ['關閉', '关闭', 'Close'],
    language: ['介面語言', '界面语言', 'Interface language'],
    tabConvert: ['轉換檔案', '转换文件', 'Convert files'],
    tabDictionary: ['自訂字典', '自定义字典', 'Dictionaries'],
    tabAi: ['AI 回覆', 'AI 回复', 'AI replies'],
    tabAdvanced: ['進階設定', '高级设置', 'Advanced'],

    dropTitle: ['把檔案拖到這裡，或點一下選擇', '把文件拖到这里，或点一下选择', 'Drop files here, or click to choose'],
    dropHint: ['支援角色卡 PNG，以及角色卡、世界書、預設、正規表達式 JSON', '支持角色卡 PNG，以及角色卡、世界书、预设、正则表达式 JSON', 'Character PNG, or character / world info / preset / regex JSON'],
    character: ['角色卡', '角色卡', 'Character'],
    world: ['世界書', '世界书', 'World info'],
    preset: ['預設', '预设', 'Preset'],
    regex: ['正規表達式', '正则表达式', 'Regex'],
    downloadOnly: ['只下載', '仅下载', 'Download only'],
    importAs: ['匯入為', '导入为', 'Import as'],
    conversionMode: ['轉換模式', '转换模式', 'Conversion'],
    afterConvert: ['轉換後', '转换后', 'When finished'],
    afterImport: ['匯入 SillyTavern', '导入 SillyTavern', 'Import into SillyTavern'],
    afterDownload: ['下載檔案', '下载文件', 'Download files'],
    fullConsistent: ['全卡一致轉換', '全卡一致转换', 'Convert the whole card consistently'],
    fullConsistentHint: ['給 MVU、Kowloon 這類腳本會讀取世界書的卡片：連腳本、變數名與內嵌介面一起轉換，並忽略保護規則。轉換後請開新聊天，舊聊天的變數不會轉換。', '给 MVU、Kowloon 这类脚本会读取世界书的卡片：连脚本、变量名与内嵌界面一起转换，并忽略保护规则。转换后请开新聊天，旧聊天的变量不会转换。', 'For MVU / Kowloon-style cards whose scripts read the world info: converts scripts, variable names and embedded UI too, and ignores protection rules. Start a new chat afterwards; variables in old chats are not converted.'],
    convert: ['開始轉換', '开始转换', 'Convert'],
    clearFiles: ['清空清單', '清空列表', 'Clear list'],
    remove: ['移除', '移除', 'Remove'],
    working: ['轉換中…', '转换中…', 'Converting…'],
    done: ['已完成', '已完成', 'Done'],
    failed: ['失敗', '失败', 'Failed'],
    summary: ['完成 {0} 個，失敗 {1} 個', '完成 {0} 个，失败 {1} 个', '{0} done, {1} failed'],
    importFallback: ['部分檔案無法匯入，已改為下載，詳見記錄', '部分文件无法导入，已改为下载，详见记录', 'Some files could not be imported and were downloaded instead; see the log'],

    dictHint: ['指定某些詞要怎麼轉換，優先於內建規則，對檔案與 AI 回覆都有效。可匯入 TXT（每行「原文 替換」）或 JSON。', '指定某些词要怎么转换，优先于内置规则，对文件与 AI 回复都有效。可导入 TXT（每行“原文 替换”）或 JSON。', 'Choose how specific words are converted. These rules override the built-in ones for files and AI replies. Import TXT (one "original replacement" per line) or JSON.'],
    noDictionaries: ['還沒有字典', '还没有字典', 'No dictionaries yet'],
    entries: ['詞', '词', 'entries'],
    enable: ['啟用', '启用', 'Enable'],
    createDictionary: ['新增字典', '新增字典', 'New dictionary'],
    importDictionary: ['匯入', '导入', 'Import'],
    clearDictionaries: ['全部刪除', '全部删除', 'Delete all'],
    edit: ['編輯', '编辑', 'Edit'],
    downloadTxt: ['下載成 TXT', '下载为 TXT', 'Download as TXT'],
    downloadJson: ['下載成 JSON', '下载为 JSON', 'Download as JSON'],
    delete: ['刪除', '删除', 'Delete'],
    confirmDelete: ['確定要刪除這個字典嗎？', '确定要删除这个字典吗？', 'Delete this dictionary?'],
    confirmClear: ['確定要刪除所有字典嗎？', '确定要删除所有字典吗？', 'Delete all dictionaries?'],
    name: ['名稱', '名称', 'Name'],
    original: ['原文', '原文', 'Original'],
    replacement: ['替換成', '替换成', 'Replacement'],
    addEntry: ['新增一列', '新增一行', 'Add row'],
    dictNotice: ['較長的詞優先。如果單字規則轉錯了某個詞，把正確的整個詞也加進來即可。', '较长的词优先。如果单字规则转错了某个词，把正确的整个词也加进来即可。', 'Longer entries win. If a single-character rule breaks a word, add the whole word too.'],
    save: ['儲存', '保存', 'Save'],
    cancel: ['取消', '取消', 'Cancel'],

    aiEnable: ['自動轉換 AI 的回覆', '自动转换 AI 的回复', 'Convert AI replies automatically'],
    aiHint: ['每則回覆生成完成後自動轉換，滑動與續寫也適用。', '每条回复生成完成后自动转换，滑动与续写也适用。', 'Each reply is converted when generation finishes, including swipes and continues.'],

    onlineScripts: ['線上腳本', '在线脚本', 'Online scripts'],
    inlineScripts: ['把線上腳本存進卡片', '把在线脚本存进卡片', 'Store online scripts inside the card'],
    inlineHint: ['下載卡片引用的腳本與樣式並內嵌，讓卡片能離線使用。超過 2 MB 的部分保留線上引用。', '下载卡片引用的脚本与样式并内嵌，让卡片能离线使用。超过 2 MB 的部分保留在线引用。', 'Downloads referenced scripts and styles into the card so it works offline. Anything beyond 2 MB stays online.'],
    runtimeConvert: ['開卡時轉換畫面上的簡體字', '开卡时转换画面上的简体字', 'Convert on-screen text when the card is open'],
    runtimeHint: ['給沒有內嵌的線上介面（如 MVU 面板）使用。只改畫面文字，不動程式與輸入內容；使用卡片的人也要安裝本外掛。', '给没有内嵌的在线界面（如 MVU 面板）使用。只改画面文字，不动程序与输入内容；使用卡片的人也要安装本插件。', 'For online interfaces that were not stored in the card, such as the MVU panel. Only visible text changes, never code or input. Anyone using the card needs this extension.'],
    convertScripts: ['連下載的腳本一起轉換（不建議）', '连下载的脚本一起转换（不建议）', 'Convert downloaded scripts too (not recommended)'],
    convertScriptsHint: ['可能改壞程式碼。', '可能改坏代码。', 'This can break the code.'],
    jsonScope: ['轉換範圍', '转换范围', 'What to convert'],
    jsonScopeLabel: ['要轉換的欄位', '要转换的字段', 'Fields to convert'],
    jsonAll: ['所有文字欄位', '所有文字字段', 'All text fields'],
    jsonSelected: ['只轉換指定欄位', '只转换指定字段', 'Only these fields'],
    jsonFields: ['欄位名稱或路徑，以逗號分隔', '字段名称或路径，以逗号分隔', 'Field names or paths, separated by commas'],
    protection: ['保護規則', '保护规则', 'Protection rules'],
    protectionEnable: ['不轉換符合規則的內容', '不转换符合规则的内容', 'Leave matching content unconverted'],
    protectionHint: ['有些腳本用簡體名稱查資料，轉換後會找不到。名稱含有下列任一關鍵字的項目會整段保留。', '有些脚本用简体名称查数据，转换后会找不到。名称含有下列任一关键字的项目会整段保留。', 'Some scripts look data up by Simplified names and fail once converted. Items whose name contains any keyword below are left as they are.'],
    protectedWorld: ['世界書條目（每行一個）', '世界书条目（每行一个）', 'World info entries (one per line)'],
    protectedScript: ['酒館助手腳本（每行一個）', '酒馆助手脚本（每行一个）', 'Tavern Helper scripts (one per line)'],
    scanTool: ['下載卡片用到的線上腳本', '下载卡片用到的在线脚本', 'Download the scripts a card uses'],
    scanHint: ['找出卡片引用的所有線上腳本，連同相依檔案下載到電腦，並產生 manifest.json 對照表。', '找出卡片引用的所有在线脚本，连同依赖文件下载到电脑，并生成 manifest.json 对照表。', 'Finds every online script a card references, downloads them with their dependencies, and creates a manifest.json.'],
    scanFolder: ['直接寫入外掛資料夾', '直接写入插件文件夹', 'Write straight to the extension folder'],
    scanFolderHint: ['需要 Chrome 或 Edge。開始後請選取外掛的 lib/mounted 資料夾，完成後會自動載入對照表。', '需要 Chrome 或 Edge。开始后请选取插件的 lib/mounted 文件夹，完成后会自动载入对照表。', 'Needs Chrome or Edge. Pick the extension\'s lib/mounted folder when asked; the manifest loads automatically.'],
    scanChoose: ['選擇卡片…', '选择卡片…', 'Choose a card…'],
    scanButton: ['下載腳本', '下载脚本', 'Download scripts'],
    localMount: ['本地腳本', '本地脚本', 'Local scripts'],
    localMountEnable: ['改用本機的腳本檔案', '改用本机的脚本文件', 'Use script files on this computer'],
    localMountHint: ['轉換時，把對照表內的網址換成外掛資料夾 lib/mounted/ 裡的檔案。卡片不會變大，也能離線使用。', '转换时，把对照表内的网址换成插件文件夹 lib/mounted/ 里的文件。卡片不会变大，也能离线使用。', 'While converting, replaces URLs in the manifest with files from the extension\'s lib/mounted/ folder. The card stays small and works offline.'],
    manifest: ['對照表 {"網址": "檔名"}', '对照表 {"网址": "文件名"}', 'Manifest {"URL": "file name"}'],
    manifestReload: ['從資料夾重新載入', '从文件夹重新载入', 'Reload from folder'],
    saved: ['已儲存', '已保存', 'Saved'],
    manifestLoaded: ['已載入 {0} 筆', '已载入 {0} 条', '{0} loaded'],
    manifestMissing: ['找不到 lib/mounted/manifest.json', '找不到 lib/mounted/manifest.json', 'lib/mounted/manifest.json not found'],
    log: ['執行記錄', '运行记录', 'Log'],
};

/** 取得目前語言的文字，{0}、{1} 依序代入 values。 */
export function t(key, ...values) {
    const text = TEXT[key]?.[Math.max(0, LANGUAGES.indexOf(getSettings().language))] ?? key;
    return text.replace(/\{(\d)\}/g, (match, index) => values[index] ?? match);
}

/** 只翻譯本外掛的介面；SillyTavern 自己也使用 data-i18n，不可掃整份文件。 */
export function applyTranslations(root) {
    root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    root.querySelectorAll('[data-i18n-label]').forEach(el => { el.title = el.ariaLabel = t(el.dataset.i18nLabel); });
}
