import { downloadMediaMessage } from '@whiskeysockets/baileys';
import pino from 'pino';

const silentLogger = pino({ level: 'silent' });
const MAX_MEDIA_BYTES = 24 * 1024 * 1024;

export function unwrapMessage(message = {}) {
  let content = message;
  while (content?.ephemeralMessage || content?.viewOnceMessage || content?.viewOnceMessageV2 || content?.viewOnceMessageV2Extension) {
    content = content.ephemeralMessage?.message
      || content.viewOnceMessage?.message
      || content.viewOnceMessageV2?.message
      || content.viewOnceMessageV2Extension?.message
      || content;
  }
  return content;
}

export function getMessageText(message = {}) {
  const content = unwrapMessage(message.message || message);
  return content.conversation
    || content.extendedTextMessage?.text
    || content.imageMessage?.caption
    || content.videoMessage?.caption
    || content.documentMessage?.caption
    || content.buttonsResponseMessage?.selectedButtonId
    || content.listResponseMessage?.singleSelectReply?.selectedRowId
    || content.templateButtonReplyMessage?.selectedId
    || '';
}

export function getContextInfo(message = {}) {
  const content = unwrapMessage(message.message || message);
  const type = Object.keys(content).find(key => content[key]?.contextInfo);
  return type ? content[type].contextInfo : {};
}

export function getSenderJid(message) {
  return message.key?.participantPn
    || message.key?.participantAlt
    || message.key?.participant
    || message.key?.remoteJidAlt
    || message.key?.remoteJid;
}

export function isViewOnce(message) {
  let content = message.message || {};
  while (content?.ephemeralMessage) content = content.ephemeralMessage.message || {};
  return Boolean(content.viewOnceMessage || content.viewOnceMessageV2 || content.viewOnceMessageV2Extension);
}

export function mediaContent(message = {}) {
  const content = unwrapMessage(message.message || message);
  const type = Object.keys(content).find(key =>
    ['imageMessage', 'videoMessage', 'audioMessage', 'stickerMessage', 'documentMessage'].includes(key)
  );
  return type ? { type, data: content[type] } : undefined;
}

export async function downloadBuffer(sock, message) {
  const stream = await downloadMediaMessage(
    message,
    'stream',
    {},
    { logger: sock.logger || silentLogger, reuploadRequest: sock.updateMediaMessage }
  );
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > MAX_MEDIA_BYTES) {
      stream.destroy();
      throw new Error('Media exceeds the 24 MB upload limit.');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function formatTimestamp(timestamp = Date.now()) {
  return new Date(Number(timestamp) * (Number(timestamp) < 10_000_000_000 ? 1000 : 1)).toLocaleString('en-US', {
    timeZone: 'UTC',
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZoneName: 'short'
  });
}

export function parseMentionedJids(text = '') {
  return [...text.matchAll(/@(\d{5,16})/g)].map(([, number]) => `${number}@s.whatsapp.net`);
}

export function displayNumber(jid = '') {
  return jid.split('@')[0].split(':')[0];
}

export async function isGroupAdmin(sock, groupJid, userJid) {
  if (!groupJid?.endsWith('@g.us')) return false;
  const metadata = await sock.groupMetadata(groupJid);
  return metadata.participants.some(participant =>
    participant.id === userJid && Boolean(participant.admin)
  );
}

export function quotedMessage(message) {
  const context = getContextInfo(message);
  if (!context?.quotedMessage) return undefined;
  return {
    key: {
      remoteJid: message.key.remoteJid,
      id: context.stanzaId,
      participant: context.participant
    },
    message: context.quotedMessage
  };
}
