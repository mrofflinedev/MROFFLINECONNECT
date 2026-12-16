import { jidNormalizedUser } from '@whiskeysockets/baileys';

export function getMessageText(message = {}) {
  return message.conversation
    || message.extendedTextMessage?.text
    || message.imageMessage?.caption
    || message.videoMessage?.caption
    || message.documentMessage?.caption
    || message.buttonsResponseMessage?.selectedDisplayText
    || message.listResponseMessage?.title
    || '';
}

export function normalizeJid(jid = '') {
  return jidNormalizedUser(jid);
}

export function numberFromJid(jid = '') {
  return jid.split('@')[0].split(':')[0].replace(/\D/g, '');
}

export function mentionedJids(message) {
  return message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
}

export function quotedMessage(message) {
  const context = message?.extendedTextMessage?.contextInfo;
  return context?.quotedMessage
    ? { message: context.quotedMessage, participant: context.participant }
    : null;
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
