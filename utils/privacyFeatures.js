import { downloadMediaBuffer, extractViewOnce } from './mediaHelper.js';

// Store the last 1,000 messages in memory for Anti-Delete + .vv recovery
const messageCache = new Map();

export function cacheMessage(msg) {
    if (!msg?.key?.id || !msg?.message || msg.key.fromMe) return;
    if (messageCache.size >= 1000) {
        const oldestKey = messageCache.keys().next().value;
        messageCache.delete(oldestKey);
    }
    messageCache.set(msg.key.id, msg);
}

// NEEDED BY sessionManager.js - for getMessage / .vv
export function getCachedMessage(id) {
    return messageCache.get(id);
}

// 1. Automatic Anti-View Once Handler
export async function handleAutoViewOnce(sock, msg, isEnabled = true) {
    if (!isEnabled || msg.key.fromMe) return;
    const extracted = extractViewOnce(msg.message);
    if (!extracted) return;
    try {
        const buffer = await downloadMediaBuffer(extracted.media, extracted.type);
        const ownerJid = sock.user.id.split(':')[0] + '@s.whatsapp.net';
        const sender = msg.key.participant || msg.key.remoteJid;
        const header = `🔓 *MROFFLINECONNECT Anti-View Once*\n👤 *From:* @${sender.split('@')[0]}\n💬 *Chat:* ${msg.key.remoteJid}\n📝 *Caption:* ${extracted.caption || 'None'}`;
        if (extracted.type === 'image') {
            await sock.sendMessage(ownerJid, { image: buffer, caption: header, mentions: [sender] });
        } else if (extracted.type === 'video') {
            await sock.sendMessage(ownerJid, { video: buffer, caption: header, mentions: [sender] });
        } else if (extracted.type === 'audio') {
            await sock.sendMessage(ownerJid, { text: header, mentions: [sender] });
            await sock.sendMessage(ownerJid, { audio: buffer, mimetype: 'audio/mp4', ptt: true });
        }
    } catch (err) {
        console.error('Anti-View Once error:', err);
    }
}

// 2. Manual .vv Command Handler - FIXED to use cache
export async function handleVVCommand(sock, msg) {
    const contextInfo = msg.message?.extendedTextMessage?.contextInfo;
    const quoted = contextInfo?.quotedMessage;
    const stanzaId = contextInfo?.stanzaId;

    // STEP 1: Try original message from cache - this has the REAL media
    let extracted = null;
    if (stanzaId) {
        const cachedMsg = messageCache.get(stanzaId);
        if (cachedMsg) {
            extracted = extractViewOnce(cachedMsg.message);
            console.log(`[.vv] Found cached original: ${stanzaId}, extracted=${!!extracted}`);
        }
    }

    // STEP 2: Fallback - try quoted copy directly (works sometimes)
    if (!extracted && quoted) {
        extracted = extractViewOnce(quoted);
    }

    if (!extracted) {
        return sock.sendMessage(msg.key.remoteJid, {
            text: '❌ Reply to a View-Once image, video, or voice note with *.vv*\n\nNote: Bot must have been online when the view-once was sent. If you restart the bot, old view-once cannot be recovered.'
        }, { quoted: msg });
    }

    try {
        const buffer = await downloadMediaBuffer(extracted.media, extracted.type);
        const targetJid = msg.key.remoteJid;
        if (extracted.type === 'image') {
            await sock.sendMessage(targetJid, { image: buffer, caption: extracted.caption || '✅ View-once recovered' }, { quoted: msg });
        } else if (extracted.type === 'video') {
            await sock.sendMessage(targetJid, { video: buffer, caption: extracted.caption || '✅ View-once recovered' }, { quoted: msg });
        } else if (extracted.type === 'audio') {
            await sock.sendMessage(targetJid, { audio: buffer, mimetype: 'audio/mp4', ptt: true }, { quoted: msg });
        }
    } catch (err) {
        console.error('.vv command error:', err);
        await sock.sendMessage(msg.key.remoteJid, { text: '⚠️ Failed to retrieve View-Once media. The media may have already expired.' }, { quoted: msg });
    }
}

// 3. Anti-Delete Handler (Hook into messages.update)
export async function handleAntiDelete(sock, updates, isEnabled = true) {
    if (!isEnabled) return;
    for (const update of updates) {
        const isRevoked =
            update.update?.messageStubType === 1 ||
            update.update?.message === null ||
            update.update?.message?.protocolMessage?.type === 0;
        if (!isRevoked) continue;
        const deletedId = update.update?.message?.protocolMessage?.key?.id || update.key.id;
        const cachedMsg = messageCache.get(deletedId);
        if (!cachedMsg) continue;
        try {
            const ownerJid = sock.user.id.split(':')[0] + '@s.whatsapp.net';
            const sender = cachedMsg.key.participant || cachedMsg.key.remoteJid;
            const chat = cachedMsg.key.remoteJid;
            const textContent =
                cachedMsg.message?.conversation ||
                cachedMsg.message?.extendedTextMessage?.text ||
                cachedMsg.message?.imageMessage?.caption ||
                cachedMsg.message?.videoMessage?.caption;
            let header = `🗑️ *MROFFLINECONNECT Anti-Delete*\n👤 *Deleted by:* @${sender.split('@')[0]}\n💬 *Chat:* ${chat}`;
            if (textContent) header += `\n\n📄 *Message:* ${textContent}`;
            if (cachedMsg.message?.imageMessage) {
                const buffer = await downloadMediaBuffer(cachedMsg.message.imageMessage, 'image');
                await sock.sendMessage(ownerJid, { image: buffer, caption: header, mentions: [sender] });
            } else if (cachedMsg.message?.videoMessage) {
                const buffer = await downloadMediaBuffer(cachedMsg.message.videoMessage, 'video');
                await sock.sendMessage(ownerJid, { video: buffer, caption: header, mentions: [sender] });
            } else if (cachedMsg.message?.audioMessage) {
                const buffer = await downloadMediaBuffer(cachedMsg.message.audioMessage, 'audio');
                await sock.sendMessage(ownerJid, { text: header, mentions: [sender] });
                await sock.sendMessage(ownerJid, { audio: buffer, mimetype: 'audio/mp4', ptt: true });
            } else if (textContent) {
                await sock.sendMessage(ownerJid, { text: header, mentions: [sender] });
            }
            messageCache.delete(deletedId);
        } catch (err) {
            console.error('Anti-Delete recovery error:', err);
        }
    }
}
