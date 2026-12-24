import { jidNormalizedUser } from '@whiskeysockets/baileys';

function unwrap(message = {}) {
  let m = message;
  for (let i = 0; i < 5; i++) {
    if (!m || typeof m !== 'object') break;
    if (m.viewOnceMessage?.message) { m = m.viewOnceMessage.message; continue; }
    if (m.viewOnceMessageV2?.message) { m = m.viewOnceMessageV2.message; continue; }
    if (m.ephemeralMessage?.message) { m = m.ephemeralMessage.message; continue; }
    if (m.editedMessage?.message) { m = m.editedMessage.message; continue; }
    break;
  }
  return m;
}

export function getMessageText(message = {}) {
  const m = unwrap(message);

  // LIST CLICK - MUST read selectedRowId, NOT title
  if (m.listResponseMessage) {
    const id = m.listResponseMessage.selectedRowId || '';
    if (id.startsWith('mroffline-menu:')) return `.menu ${id.split(':')[1]}`;
    return id || m.listResponseMessage.title || '';
  }

  // BUTTON CLICK - MUST read selectedButtonId, NOT display text
  if (m.buttonsResponseMessage) {
    return m.buttonsResponseMessage.selectedButtonId
      || m.buttonsResponseMessage.selectedDisplayText
      || '';
  }

  if (m.templateButtonReplyMessage) {
    return m.templateButtonReplyMessage.selectedId
      || m.templateButtonReplyMessage.selectedDisplayText
      || '';
  }

  if (m.interactiveResponseMessage) {
    return m.interactiveResponseMessage.body?.text
      || m.interactiveResponseMessage.body?.id
      || '';
  }

  return m.conversation
    || m.extendedTextMessage?.text
    || m.imageMessage?.caption
    || m.videoMessage?.caption
    || m.documentMessage?.caption
    || '';
}

export function normalizeJid(jid = '') { return jidNormalizedUser(jid); }
export function numberFromJid(jid = '') { return jid.split('@')[0].split(':')[0].replace(/\D/g, ''); }
export function mentionedJids(message) {
  const m = unwrap(message);
  return m?.extendedTextMessage?.contextInfo?.mentionedJid || [];
}
export function quotedMessage(message) {
  const m = unwrap(message);
  const context = m?.extendedTextMessage?.contextInfo;
  return context?.quotedMessage ? { message: context.quotedMessage, participant: context.participant } : null;
}
export function extractTargetJid(ctx, args = []) {
  const mention = mentionedJids(ctx.msg.message)[0];
  if (mention) return normalizeJid(mention);
  const quoted = quotedMessage(ctx.msg.message);
  if (quoted) {
    if (quoted.participant) return normalizeJid(quoted.participant);
    if (!ctx.isGroup) return normalizeJid(ctx.chat);
  }
  const number = args.join('').replace(/\D/g, '');
  return number ? `${number}@s.whatsapp.net` : null;
}
export async function reply(ctx, text, options = {}) {
  return ctx.sock.sendMessage(ctx.chat, { text }, { quoted: ctx.msg, ...options });
}
export function splitPipe(text) {
  const index = text.indexOf('|');
  if (index < 0) return null;
  return [text.slice(0, index).trim(), text.slice(index + 1).trim()];
}