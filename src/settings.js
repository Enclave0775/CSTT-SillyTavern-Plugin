// 設定的預設值與存取。
import { saveSettingsDebounced } from '../../../../../script.js';
import { extension_settings } from '../../../../extensions.js';
import { normalizeDictionaries } from './opencc.js';

export const extensionName = 'CSTT-SillyTavern-Plugin';

const DEFAULT_SETTINGS = {
    language: 'zh-TW',
    conversionMode: 's2twp',
    autoImport: true,
    aiConvertEnabled: false,
    aiConvertMode: 's2twp',
    jsonConversionScope: 'all',
    jsonSelectedFields: 'name,description,personality,scenario,first_mes,mes,creator_notes,system_prompt,post_history_instructions,scriptName,replaceString,comment,content,entries,keys,secondary_keys',
    inlineOnlineScripts: true,
    convertDownloadedScripts: false,
    runtimeConvertOnlineScripts: false,
    protectionEnabled: true,
    protectedWorldEntryPatterns: ['[initvar]', '[state]', '[mvu_update]', '[mvu]'],
    protectedScriptPatterns: ['kowloon', 'mvu_loader', 'cstt_runtime_converter'],
    fullConsistentConversion: false,
    localMountEnabled: true,
    localMountManifest: {},
    scanWriteToMountFolder: false,
    custom_dictionaries: [],
};

let prepared = null;

/** 取得設定。補預設值與字典正規化只在設定物件換新時做一次，之後都回傳同一個物件。 */
export function getSettings() {
    const settings = extension_settings[extensionName] ??= {};
    if (settings !== prepared) {
        for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
            settings[key] ??= structuredClone(value);
        }
        settings.custom_dictionaries = normalizeDictionaries(settings.custom_dictionaries);
        prepared = settings;
    }
    return settings;
}

export { saveSettingsDebounced as saveSettings };
