import { config } from './config.js';
import {
  clearWarnings,
  getAllSettings,
  getGroupConfig,
  incrementWarning
} from './database.js';
import { commandMap } from './commands/index.js';
import { welcomeNewMembers } from './commands/group.js';
import { askAI } from './utils/ai.js';
import {
  getMessageText,
  mentionedJids,
  normalizeJid,
  numberFromJid,
  reply
} from './utils/messages.js';
import {
  cacheMessage,
  handleAntiDelete,
  handleAutoViewOnce,
  handleVVCommand
} from './utils/privacyFeatures.js';
import pino from 'pino';

const logger = pino({ level: config.logLevel });
const linkPattern = /(?:https?:\/\/|www\.)\S+|(?:chat\.whatsapp\.com|wa\.me)\/\S+/i;
const strikeLimit = 3;

let settingsCache = null;
let settingsCacheAt = 0;
async function getCachedSettings() {
  const now = Date.now();
  if (settingsCache && now - settingsCacheAt < 5000) return settingsCache;
  settingsCache = await getAllSettings();
  settingsCacheAt = now;
  return settingsCache;
}

function normalizeNumber(num) {
  if (!num) return '';
  let n = String(num).replace(/\D/g, '');
  if (n.startsWith('0')) n = '254' + n.slice(1);
  if (n.startsWith('2540')) n = '254' + n.slice(4);
  return n;
}

const ownerNumberNormalized = normalizeNumber(config.ownerNumber);

function extractCommandText(message = {}) {
  let m = message;
  for (let i = 0; i < 5; i++) {
    if (!m || typeof m !== 'object') break;
    if (m.ephemeralMessage?.message) { m = m.ephemeralMessage.message; continue; }
    if (m.viewOnceMessage?.message) { m = m.viewOnceMessage.message; continue; }
    if (m.viewOnceMessageV2?.message) { m = m.viewOnceMessageV2.message; continue; }
    break;
  }
  const listRowId = m.listResponseMessage?.selectedRowId
    || m.listResponseMessageV2?.selectedRowId
    || '';
  if (listRowId) {
    if (listRowId.startsWith('mroffline-menu:')) return `.menu ${listRowId.split(':')[1]}`;
    return listRowId;
  }
  const btnId = m.buttonsResponseMessage?.selectedButtonId
    || m.templateButtonReplyMessage?.selectedId
    || '';
  if (btnId) return btnId;
  let text = getMessageText(m).trim();
  const titleMap = {
    '👑 Owner': '.menu owner',
    'Owner': '.menu owner',
    '⚡ Automation': '.menu automation',
    'Automation': '.menu automation',
    '🛡️ Group admin': '.menu group',
    'Group admin': '.menu group',
    '🎨 Media': '.menu media',
    'Media': '.menu media',
    '🧠 AI': '.menu ai',
    'AI': '.menu ai',
  };
  if (titleMap[text]) text = titleMap[text];
  return text;
}

export function attachHandlers(sock) {
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      try {
        await handleMessage(sock, msg);
      } catch (error) {
        logger.error({ err: error }, 'Failed to handle incoming message');
      }
    }
  });
  sock.ev.on('messages.update', async (updates) => {
    try {
      const settings = await getCachedSettings();
      await handleAntiDelete(sock, updates, settings.antidelete !== false);
    } catch (error) {
      logger.error({ err: error }, 'Failed to handle message update / anti-delete');
    }
  });
  sock.ev.on('group-participants.update', async (update) => {
    try {
      await welcomeNewMembers(sock, update);
    } catch (error) {
      logger.error({ err: error, group: update.id }, 'Failed to send group welcome');
    }
  });
}

// ===== FIXED: Presence starts at TOP, stops at END =====
function startPresence(sock, chat, settings) {
  if (!settings.autotyping && !settings.autorecording) return null;
  // recording wins if both ON
  const presence = settings.autorecording ? 'recording' : 'composing';
  sock.sendPresenceUpdate(presence, chat).catch(() => {});
  const interval = setInterval(() => {
    sock.sendPresenceUpdate(presence, chat).catch(() => {});
  }, 4000);
  return interval;
}
function stopPresence(sock, chat, interval) {
  if (interval) clearInterval(interval);
  sock.sendPresenceUpdate('paused', chat).catch(() => {});
}

export async function handleMessage(sock, msg) {
  const chat = msg.key?.remoteJid;
  if (!chat || !msg.message) return;
  if (chat === 'status@broadcast') {
    await handleStatus(sock, msg);
    return;
  }
  cacheMessage(msg);
  const currentSettings = await getCachedSettings();
  handleAutoViewOnce(sock, msg, currentSettings.antiviewonce !== false).catch(() => {});

  // START typing/recording immediately, for ANY incoming message from someone else
  let presenceInterval = null;
  if (!msg.key.fromMe) {
    presenceInterval = startPresence(sock, chat, currentSettings);
  }

  try {
    await handleMessageInner(sock, msg, chat, currentSettings);
  } finally {
    // STOP typing/recording after bot finishes
    if (presenceInterval) stopPresence(sock, chat, presenceInterval);
  }
}

async function handleMessageInner(sock, msg, chat, currentSettings) {
  const connectedUserNumber = normalizeNumber(numberFromJid(sock.user?.id || ''));
  const sender = normalizeJid(msg.key.fromMe ? sock.user?.id || chat : msg.key.participant || chat);
  const senderNumber = normalizeNumber(numberFromJid(sender));
  const isOwner = Boolean(msg.key.fromMe)
    || (connectedUserNumber && senderNumber === connectedUserNumber)
    || (ownerNumberNormalized && senderNumber === ownerNumberNormalized);
  const text = extractCommandText(msg.message).trim();
  const isGroup = chat.endsWith('@g.us');
  console.log(`[HANDLER] from=${senderNumber} isOwner=${isOwner} mode=${currentSettings.mode} text="${text}"`);
  const ctx = {
    sock, msg, chat, sender, isOwner, isGroup, text,
    receivedAt: Date.now(), groupMetadata: undefined
  };
  if (isGroup && text && !msg.key.fromMe) {
    const moderated = await moderateGroupMessage(ctx);
    if (moderated) return;
  }
  if (text.startsWith(config.prefix)) {
    const [rawName, ...args] = text.slice(config.prefix.length).trim().split(/\s+/);
    const cmdName = rawName?.toLowerCase();
    if (cmdName === 'vv') {
      if (currentSettings.mode === 'private' && !isOwner) return;
      await handleVVCommand(sock, msg);
      return;
    }
    const command = commandMap.get(cmdName);
    if (!command) {
      if (cmdName) await reply(ctx, `Unknown command *.${cmdName}*. Send *.menu* to see commands.`);
      return;
    }
    const settings = currentSettings;
    const isPublicCommand = cmdName === 'menu' || cmdName === 'help' || cmdName === 'start';
    if (settings.mode === 'private' && !isOwner && !isPublicCommand) return;
    if (command.ownerOnly && !isOwner) return reply(ctx, 'This command is available to the account owner only.');
    if (command.groupOnly && !isGroup) return reply(ctx, 'This command can only be used in a group.');
    if (command.groupAdmin) {
      ctx.groupMetadata = await sock.groupMetadata(chat);
      const participant = ctx.groupMetadata.participants.find((item) => normalizeJid(item.id) === sender);
      if (!isOwner && !participant?.admin) return reply(ctx, 'Only group admins can use this command.');
    }
    try {
      await command.execute(ctx, args);
    } catch (error) {
      logger.error({ err: error, command: command.name }, 'Command execution failed');
      await reply(ctx, `Could not complete .${command.name}: ${error.message.slice(0, 200)}`);
    }
    return;
  }
  if (msg.key.fromMe) return;
  if (isOwner) return;
  const settings = currentSettings;
  if (!isGroup && settings.away) {
    await sock.sendMessage(chat, { text: settings.awayMessage }, { quoted: msg });
    return;
  }
  if (settings.autoreply && text) {
    const match = (settings.keywordReplies || []).find(({ trigger }) =>
      trigger && text.toLowerCase().includes(trigger.toLowerCase())
    );
    if (match) {
      await sock.sendMessage(chat, { text: match.reply }, { quoted: msg });
      return;
    }
  }
  const botJid = normalizeJid(sock.user?.id || '');
  const mentionedBot = mentionedJids(msg.message).some((jid) => normalizeJid(jid) === botJid);
  if (settings.aichat && text && (!isGroup || mentionedBot)) {
    try {
      const answer = await askAI(text);
      await sock.sendMessage(chat, { text: answer }, { quoted: msg });
    } catch (error) {
      logger.error({ err: error }, 'Automatic AI reply failed');
      await sock.sendMessage(chat, { text: 'The AI reply is temporarily unavailable.' }, { quoted: msg });
    }
  }
}

async function handleStatus(sock, msg) {
  const settings = await getCachedSettings();
  if (!settings.autostatus && !settings.autolike) return;
  const poster = msg.key.participant;
  if (!poster) return;
  if (settings.autostatus) {
    try {
      await sock.readMessages([msg.key]);
      await sock.sendReceipt(poster, msg.key.remoteJid, ['read'], msg.key.id);
      console.log(`👁️ Viewed status from ${poster} - poster will see bot in viewers`);
    } catch (e) {
      console.log('Status view failed:', e.message);
    }
  }
  if (settings.autolike) {
    try {
      await sock.sendMessage('status@broadcast', {
        react: { text: settings.autolikeEmoji || '💚', key: msg.key }
      });
    } catch {}
  }
}

async function moderateGroupMessage(ctx) {
  const group = await getGroupConfig(ctx.chat);
  const hasLink = group.antiLink !== 'off' && linkPattern.test(ctx.text);
  const matchedBadWord = group.badWords.find((word) =>
    word && ctx.text.toLowerCase().includes(word.toLowerCase())
  );
  if (!hasLink && !matchedBadWord) return false;
  const metadata = await ctx.sock.groupMetadata(ctx.chat);
  const senderParticipant = metadata.participants.find((item) => normalizeJid(item.id) === ctx.sender);
  if (ctx.isOwner || senderParticipant?.admin) return false;
  const botJid = normalizeJid(ctx.sock.user?.id || '');
  const botParticipant = metadata.participants.find((item) => normalizeJid(item.id) === botJid);
  const canDelete = Boolean(botParticipant?.admin);
  if (canDelete) {
    try {
      await ctx.sock.sendMessage(ctx.chat, { delete: ctx.msg.key });
    } catch (error) {
      logger.warn({ err: error, group: ctx.chat }, 'Could not delete a moderated group message');
    }
  }
  const warning = await incrementWarning(ctx.chat, ctx.sender);
  const forcedKick = hasLink && group.antiLink === 'kick';
  const shouldKick = forcedKick || warning.count >= strikeLimit;
  if (shouldKick && canDelete) {
    try {
      const [result] = await ctx.sock.groupParticipantsUpdate(ctx.chat, [ctx.sender], 'remove');
      if (!result || result.status !== '200') {
        throw new Error(`WhatsApp returned status ${result?.status || 'unknown'}.`);
      }
      await clearWarnings(ctx.chat, ctx.sender);
      await ctx.sock.sendMessage(ctx.chat, {
        text: `@${numberFromJid(ctx.sender)} was removed after a moderation violation.`,
        mentions: [ctx.sender]
      });
    } catch (error) {
      logger.error({ err: error, group: ctx.chat, participant: ctx.sender }, 'Could not remove a moderated group member');
      await ctx.sock.sendMessage(ctx.chat, {
        text: `@${numberFromJid(ctx.sender)} reached the moderation threshold, but WhatsApp did not allow removal.`,
        mentions: [ctx.sender]
      });
    }
  } else {
    const reason = hasLink ? 'links are not allowed' : `banned word "${matchedBadWord}"`;
    const actionNote = shouldKick ? ' I cannot remove them because I am not a group admin.' : '';
    await ctx.sock.sendMessage(ctx.chat, {
      text: `@${numberFromJid(ctx.sender)} warning ${warning.count}/${strikeLimit}: ${reason}.${actionNote}`,
      mentions: [ctx.sender]
    });
  }
  return true;
}

export async function maintainPresence(sock) {
  const settings = await getCachedSettings();
  if (settings.alwaysonline) await sock.sendPresenceUpdate('available');
}
