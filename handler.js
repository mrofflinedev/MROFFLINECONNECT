import axios from 'axios';
import { config } from './config.js';
import {
  addWarning, cacheMessage, getCachedMessage, getGroupConfig, getSettings,
  isAntiDeleteEnabled, updateSettings as saveSettings
} from './database.js';
import { handleGeneral } from './commands/general.js';
import { handleGroup } from './commands/group.js';
import { handleMedia } from './commands/media.js';
import { handleProfile } from './commands/profile.js';
import {
  downloadBuffer, formatTimestamp, getContextInfo, getMessageText,
  getSenderJid, isViewOnce, mediaContent, parseMentionedJids, quotedMessage
} from './utils/message.js';
import { askAI, canRequestAI } from './utils/ai.js';
import { proto } from '@whiskeysockets/baileys';

const awayNotices = new Map();
const autoReplyNotices = new Map();
const COMMANDS = new Set([
  'menu', 'help', 'alive', 'ping', 'owner', 'jid', 'mode', 'prefix', 'vv',
  'antiviewonce', 'antidelete', 'autostatus', 'autolike', 'alwaysonline',
  'autotyping', 'autorecording', 'autoreply', 'aichat', 'away', 'antibadword', 'badword',
  'setpp', 'setname', 'setbio', 'block', 'unblock',
  'antilink', 'welcome', 'kick', 'add', 'promote', 'demote', 'mute', 'unmute',
  'tagall', 'hidetag', 'revoke', 'invite',
  'sticker', 's', 'toimg', 'ai', 'gpt', 'play', 'song', 'video', 'tts', 'weather'
]);

const normalizeJid = jid => jid?.replace(/:\d+@/, '@');
const ownerMatches = jid => normalizeJid(jid) === normalizeJid(config.ownerJid);

function isAdminParticipant(metadata, jid) {
  const normalized = normalizeJid(jid);
  return metadata.participants.some(participant => {
    const identities = [participant.id, participant.lid, participant.phoneNumber].filter(Boolean);
    return identities.some(identity => normalizeJid(identity) === normalized) && Boolean(participant.admin);
  });
}

function containsLink(text) {
  return /(?:https?:\/\/|www\.|chat\.whatsapp\.com\/|wa\.me\/)/i.test(text);
}

function containsBadword(text, badWords = []) {
  return badWords.find(word => {
    const needle = word?.trim();
    if (!needle) return false;
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(text);
  });
}

async function notifyOwnerOfDeleted(sock, deletedMessage, chat) {
  const content = getMessageText(deletedMessage);
  const sender = getSenderJid(deletedMessage) || 'Unknown sender';
  const title = `Deleted message\nChat: ${chat}\nSender: ${sender}\nTime: ${formatTimestamp(deletedMessage.messageTimestamp)}`;
  const media = mediaContent(deletedMessage);
  if (!media) {
    if (content) await sock.sendMessage(config.ownerJid, { text: `${title}\n\n${content}` });
    return;
  }
  try {
    const buffer = await downloadBuffer(sock, deletedMessage);
    const caption = [title, media.data.caption].filter(Boolean).join('\n\n');
    let payload;
    if (media.type === 'imageMessage') payload = { image: buffer, caption };
    else if (media.type === 'videoMessage') payload = { video: buffer, caption };
    else if (media.type === 'audioMessage') {
      await sock.sendMessage(config.ownerJid, { text: `${title}${media.data.caption ? `\n\n${media.data.caption}` : ''}` });
      payload = { audio: buffer, mimetype: media.data.mimetype, ptt: Boolean(media.data.ptt) };
    }
    else if (media.type === 'stickerMessage') payload = { image: buffer, caption };
    else payload = { document: buffer, mimetype: media.data.mimetype, fileName: media.data.fileName || 'deleted-file', caption };
    await sock.sendMessage(config.ownerJid, payload);
  } catch (error) {
    await sock.sendMessage(config.ownerJid, { text: `${title}\nMedia could not be recovered: ${error.message}` });
  }
}

async function handleRevoke(sock, message) {
  const protocol = message.message?.protocolMessage;
  if (protocol?.type !== proto.Message.ProtocolMessage.Type.REVOKE || !protocol.key?.id) return false;
  if (!await isAntiDeleteEnabled(config.ownerJid)) return true;
  const chat = message.key.remoteJid;
  const cached = await getCachedMessage(protocol.key.id, chat);
  if (cached) await notifyOwnerOfDeleted(sock, cached, chat);
  return true;
}

export async function handleMessageUpdates(sock, updates) {
  if (!await isAntiDeleteEnabled(config.ownerJid)) return;
  for (const { key, update } of updates || []) {
    if (update?.messageStubType !== proto.WebMessageInfo.StubType.REVOKE || !key?.id || !key.remoteJid) continue;
    const chat = key.remoteJid;
    const deletedMessage = await getCachedMessage(key.id, chat);
    if (deletedMessage) await notifyOwnerOfDeleted(sock, deletedMessage, chat);
  }
}

async function relayViewOnce(sock, message) {
  try {
    const media = mediaContent(message);
    if (!media) return;
    const buffer = await downloadBuffer(sock, message);
    const sender = getSenderJid(message) || 'Unknown sender';
    const header = `View-once message\nSender: ${sender}\nTime: ${formatTimestamp(message.messageTimestamp)}`;
    const caption = [header, media.data.caption].filter(Boolean).join('\n\n');
    let payload;
    if (media.type === 'imageMessage') payload = { image: buffer, caption };
    else if (media.type === 'videoMessage') payload = { video: buffer, caption };
    else if (media.type === 'audioMessage') {
      await sock.sendMessage(config.ownerJid, { text: caption });
      payload = { audio: buffer, mimetype: media.data.mimetype, ptt: Boolean(media.data.ptt) };
    }
    else payload = { document: buffer, mimetype: media.data.mimetype, fileName: media.data.fileName || 'view-once-media', caption };
    await sock.sendMessage(config.ownerJid, payload);
  } catch (error) {
    await sock.sendMessage(config.ownerJid, { text: `Could not retrieve a view-once message: ${error.message}` });
  }
}

async function moderateGroup(sock, message, text, settings) {
  const chat = message.key.remoteJid;
  if (!chat?.endsWith('@g.us') || message.key.fromMe) return false;
  const group = await getGroupConfig(chat);
  const badword = settings.antibadword ? containsBadword(text, settings.badWords) : undefined;
  const linkViolation = group.antilink !== 'off' && containsLink(text);
  if (!badword && !linkViolation) return false;

  const sender = getSenderJid(message);
  const metadata = await sock.groupMetadata(chat);
  if (!sender || isAdminParticipant(metadata, sender) || ownerMatches(sender)) return false;
  const botIsAdmin = [sock.user.id, sock.user.phoneNumber, sock.user.lid]
    .filter(Boolean)
    .some(identity => isAdminParticipant(metadata, identity));
  try {
    await sock.sendMessage(chat, { delete: message.key });
  } catch (error) {
    console.warn(`Could not delete a moderated message: ${error.message}`);
  }
  const warnings = await addWarning(chat, sender);
  const reason = badword ? `blocked word "${badword}"` : 'a link';
  const kickImmediately = linkViolation && group.antilink === 'kick';
  if ((kickImmediately || warnings >= 3) && botIsAdmin) {
    await sock.groupParticipantsUpdate(chat, [sender], 'remove');
    const explanation = kickImmediately ? 'for posting a link' : `after ${warnings} warnings for ${reason}`;
    await sock.sendMessage(chat, { text: `@${sender.split('@')[0]} was removed ${explanation}.`, mentions: [sender] });
  } else {
    await sock.sendMessage(chat, {
      text: `@${sender.split('@')[0]}: ${reason} is not allowed. Warning ${warnings}/3.`,
      mentions: [sender]
    });
  }
  return true;
}

async function autoReply(sock, message, text, settings) {
  const chat = message.key.remoteJid;
  const sender = getSenderJid(message);
  const privateChat = chat.endsWith('@s.whatsapp.net') || chat.endsWith('@lid');
  if (!privateChat || ownerMatches(sender) || message.key.fromMe) return false;

  if (settings.away) {
    const last = awayNotices.get(sender) || 0;
    if (Date.now() - last > 30 * 60 * 1000) {
      awayNotices.set(sender, Date.now());
      await sock.sendMessage(chat, { text: settings.awayMessage || 'I am away right now.' }, { quoted: message });
    }
  }
  if (settings.autoreply && text) {
    const match = Object.entries(settings.replies || {}).find(([keyword]) =>
      text.toLowerCase().includes(keyword.toLowerCase())
    );
    if (match) {
      const last = autoReplyNotices.get(`${sender}:${match[0]}`) || 0;
      if (Date.now() - last > 60 * 1000) {
        autoReplyNotices.set(`${sender}:${match[0]}`, Date.now());
        await sock.sendMessage(chat, { text: match[1] }, { quoted: message });
      }
    }
  }
  if (settings.aichat && text && config.aiApiKey) {
    try {
      if (!canRequestAI(sender)) return false;
      await sock.sendMessage(chat, { text: await askAI(text) }, { quoted: message });
    } catch (error) {
      console.warn(`AI auto-reply failed: ${error.message}`);
    }
  }
  return false;
}

function mentionsBot(message, user) {
  const mentioned = getContextInfo(message)?.mentionedJid || [];
  const botIds = [user.id, user.phoneNumber, user.lid].filter(Boolean).map(normalizeJid);
  return mentioned.some(jid => botIds.includes(normalizeJid(jid)));
}

export async function handleMessages(sock, upsert) {
  for (const message of upsert.messages || []) {
    try {
      const chat = message.key?.remoteJid;
      if (!chat || chat === 'status@broadcast') {
        if (chat === 'status@broadcast') await handleStatus(sock, message);
        continue;
      }
      if (await handleRevoke(sock, message)) continue;

      const settings = await getSettings(config.ownerJid);
      if (settings.antidelete && !message.key.fromMe) await cacheMessage(message);
      if (settings.antiviewonce && isViewOnce(message) && !message.key.fromMe) {
        await relayViewOnce(sock, message);
      }

      const sender = getSenderJid(message);
      const text = getMessageText(message);
      if (settings.autotyping && !message.key.fromMe) {
        void sock.sendPresenceUpdate('composing', chat).then(() =>
          setTimeout(() => sock.sendPresenceUpdate('paused', chat).catch(() => {}), 2500)
        ).catch(() => {});
      } else if (settings.autorecording && !message.key.fromMe) {
        void sock.sendPresenceUpdate('recording', chat).then(() =>
          setTimeout(() => sock.sendPresenceUpdate('paused', chat).catch(() => {}), 2500)
        ).catch(() => {});
      }

      if (text && await moderateGroup(sock, message, text, settings)) continue;

      const prefix = settings.prefix || config.prefix;
      if (!text.startsWith(prefix)) {
        await autoReply(sock, message, text, settings);
        if (settings.aichat && text && chat.endsWith('@g.us') && mentionsBot(message, sock.user)) {
          try {
            if (!canRequestAI(sender)) continue;
            await sock.sendMessage(chat, { text: await askAI(text) }, { quoted: message });
          } catch (error) {
            console.warn(`AI group reply failed: ${error.message}`);
          }
        }
        continue;
      }

      const [rawCommand, ...args] = text.slice(prefix.length).trim().split(/\s+/);
      const command = rawCommand?.toLowerCase();
      if (!command || !COMMANDS.has(command)) continue;
      const isOwner = ownerMatches(sender);
      if (settings.mode === 'private' && !isOwner) continue;

      const context = {
        sock,
        message,
        chat,
        sender,
        args,
        command,
        settings,
        prefix,
        isOwner,
        isGroup: chat.endsWith('@g.us'),
        ownerJid: config.ownerJid,
        mentions: getContextInfo(message)?.mentionedJid || parseMentionedJids(text),
        quoted: quotedMessage(message),
        reply: (body, options = {}) => sock.sendMessage(chat, { text: body, ...options }, { quoted: message }),
        async updateSettings(patch) {
          Object.assign(settings, patch);
          await saveSettings(config.ownerJid, settings);
        }
      };

      const handlers = [handleGeneral, handleProfile, handleGroup, handleMedia];
      for (const handler of handlers) {
        const result = await handler(context);
        if (result !== undefined) break;
      }
    } catch (error) {
      console.error('Message handler error:', error);
    }
  }
}

export async function handleStatus(sock, message) {
  const settings = await getSettings(config.ownerJid);
  if (settings.autostatus || settings.autolike) {
    await sock.readMessages([message.key]).catch(error => console.warn(`Could not mark status as read: ${error.message}`));
  }
  if (settings.autolike && !message.key.fromMe) {
    await sock.sendMessage('status@broadcast', {
      react: { key: message.key, text: settings.likeEmoji || '💚' }
    }).catch(error => console.warn(`Could not react to status: ${error.message}`));
  }
}

export async function handleGroupParticipants(sock, update) {
  if (update.action !== 'add') return;
  const group = await getGroupConfig(update.id);
  if (!group.welcome) return;
  const metadata = await sock.groupMetadata(update.id);
  for (const participant of update.participants) {
    const number = participant.split('@')[0].split(':')[0];
    const text = (group.welcomeMessage || 'Welcome @user to @group!')
      .replaceAll('@user', `@${number}`)
      .replaceAll('@group', metadata.subject || 'the group');
    try {
      const url = await sock.profilePictureUrl(participant, 'image');
      const response = await axios.get(url, { responseType: 'arraybuffer', timeout: 10000, maxContentLength: 6 * 1024 * 1024 });
      await sock.sendMessage(update.id, {
        image: Buffer.from(response.data),
        caption: text,
        mentions: [participant]
      });
    } catch {
      await sock.sendMessage(update.id, { text, mentions: [participant] });
    }
  }
}
