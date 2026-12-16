import { downloadContentFromMessage } from '@whiskeysockets/baileys';

// Download media stream from a Baileys message object
export async function downloadMediaBuffer(mediaObj, type) {
    const stream = await downloadContentFromMessage(mediaObj, type);
    let buffer = Buffer.from([]);
    for await (const chunk of stream) {
        buffer = Buffer.concat([buffer, chunk]);
    }
    return buffer;
}

// Unwrap View-Once messages (supports V1, V2, and V2Extension)
export function extractViewOnce(message) {
    if (!message) return null;
    const viewOnce =
        message.viewOnceMessage?.message ||
        message.viewOnceMessageV2?.message ||
        message.viewOnceMessageV2Extension?.message;

    if (!viewOnce) return null;

    if (viewOnce.imageMessage) {
        return { type: 'image', media: viewOnce.imageMessage, caption: viewOnce.imageMessage.caption || '' };
    }
    if (viewOnce.videoMessage) {
        return { type: 'video', media: viewOnce.videoMessage, caption: viewOnce.videoMessage.caption || '' };
    }
    if (viewOnce.audioMessage) {
        return { type: 'audio', media: viewOnce.audioMessage, caption: '' };
    }
    return null;
}
