// AI 回覆即時轉換。
import { chat, eventSource, event_types, syncMesToSwipe, updateMessageBlock } from '../../../../../script.js';
import { createConverter } from './opencc.js';
import { getSettings } from './settings.js';

const converted = new WeakMap(); // 訊息物件 -> 上次轉換結果；滑動或續寫產生新內容時會不同，因而重新轉換

async function convertMessage(messageId) {
    const settings = getSettings();
    const message = chat[messageId];
    if (!settings.aiConvertEnabled || !message?.mes || message.is_user || message.is_system) return;
    if (converted.get(message) === message.mes) return;
    try {
        const original = message.mes;
        const convert = await createConverter(settings.aiConvertMode, settings.custom_dictionaries);
        const result = await convert(original);
        if (message.mes !== original) return; // 轉換期間內容又變了
        converted.set(message, result);
        if (result === original) return;
        message.mes = result;
        syncMesToSwipe(messageId);
        updateMessageBlock(messageId, message);
        await eventSource.emit(event_types.MESSAGE_UPDATED, messageId);
    } catch (error) {
        console.error('CSTT: failed to convert AI response', error);
    }
}

export function registerAiConversion() {
    // 此事件在 MVU 等腳本解析完原文之後、聊天存檔之前觸發，且 SillyTavern 會等待處理完成。
    eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, (messageId, type) => {
        if (type !== 'first_message') return convertMessage(Number(messageId));
    });
    // 滑動或續寫中途按停止時不會有上面的事件。
    eventSource.on(event_types.GENERATION_STOPPED, () => setTimeout(() => convertMessage(chat.length - 1), 100));
}
