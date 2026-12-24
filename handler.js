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

// Normalize any Kenyan / international number to 254... format
// 0712345678 -> 254712345678
// +254712345678 -> 254712345678
// 254712345678 -> 254712345678
function normalizeNumber(num) {
  if (!num) return '';
  let n = String(num).replace(/\D/g, '');
  if (n.startsWith('0')) n = '254' + n.slice(1);
  if (n.startsWith('2540')) n = '254' + n.slice(4);
  return n;
}

const ownerNumberNormalized = normalizeNumber(config.ownerNumber);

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
      const settings = await getAllSettings();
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

async function handleMessage(sock, msg) {
  const chat = msg.key?.remoteJid;
  if (!chat || !msg.message) return;

  if (chat === 'status@broadcast') {
    await handleStatus(sock, msg);
    return;
  }

  // Cache incoming messages for Anti-Delete and check for View-Once media
  cacheMessage(msg);
  const currentSettings = await getAllSettings();
  await handleAutoViewOnce(sock, msg, currentSettings.antiviewonce !== false);

  const connectedUserNumber = normalizeNumber(numberFromJid(sock.user?.id || ''));
  const sender = normalizeJid(msg.key.fromMe ? sock.user?.id || chat : msg.key.participant || chat);
  const senderNumber = normalizeNumber(numberFromJid(sender));

  // FIXED owner check - handles 07... vs 254... vs +254...
  const isOwner = Boolean(msg.key.fromMe)
    || (connectedUserNumber && senderNumber === connectedUserNumber)
    || (ownerNumberNormalized && senderNumber === ownerNumberNormalized);

  const text = getMessageText(msg.message).trim();
  const isGroup = chat.endsWith('@g.us');

  // DEBUG - shows in Render Logs for every message
  console.log(`[HANDLER] from=${senderNumber} isOwner=${isOwner} mode=${currentSettings.mode} text="${text}" prefix="${config.prefix}" isGroup=${isGroup} fromMe=${msg.key.fromMe}`);

  const ctx = {
    sock,
    msg,
    chat,
    sender,
    isOwner,
    isGroup,
    text,
    receivedAt: Date.now(),
    groupMetadata: undefined
  };

  if (isGroup && text && !msg.key.fromMe) {
    const moderated = await moderateGroupMessage(ctx);
    if (moderated) return;
  }

  if (text.startsWith(config.prefix)) {
    const [rawName, ...args] = text.slice(config.prefix.length).trim().split(/\s+/);
    const cmdName = rawName?.toLowerCase();

    // Handle .vv command directly
    if (cmdName === 'vv') {
      if (currentSettings.mode === 'private' && !isOwner) {
        console.log(`[HANDLER] Blocked .vv - private mode, not owner`);
        return;
      }
      await handleVVCommand(sock, msg);
      return;
    }

    const command = commandMap.get(cmdName);
    if (!command) {
      console.log(`[HANDLER] Unknown command: .${cmdName} - available: ${[...commandMap.keys()].join(', ')}`);
      // Don't stay silent - tell user
      if (cmdName) await reply(ctx, `Unknown command *.${cmdName}*. Send *.menu* to see commands.`);
      return;
    }

    const settings = currentSettings;
    // FIXED: Allow menu/help for everyone even in private mode
    const isPublicCommand = cmdName === 'menu' || cmdName === 'help' || cmdName === 'start';
    if (settings.mode === 'private' && !isOwner && !isPublicCommand) {
      console.log(`[HANDLER] Blocked .${cmdName} - private mode, not owner`);
      return;
    }
    if (command.ownerOnly && !isOwner) return reply(ctx, 'This command is available to the account owner only.');
    if (command.groupOnly && !isGroup) return reply(ctx, 'This command can only be used in a group.');

    if (command.groupAdmin) {
      ctx.groupMetadata = await sock.groupMetadata(chat);
      const participant = ctx.groupMetadata.participants.find((item) => normalizeJid(item.id) === sender);
      if (!isOwner && !participant?.admin) return reply(ctx, 'Only group admins can use this command.');
    }

    try {
      console.log(`[HANDLER] Executing .${cmdName} for ${senderNumber}`);
      await command.execute(ctx, args);
      console.log(`[HANDLER] .${cmdName} done`);
    } catch (error) {
      logger.error({ err: error, command: command.name }, 'Command execution failed');
      await reply(ctx, `Could not complete .${command.name}: ${error.message.slice(0, 200)}`);
    }
    return;
  }

  if (msg.key.fromMe) return;
  try {
    await updateIncomingPresence(sock, ctx);
  } catch (error) {
    logger.warn({ err: error }, 'Incoming presence update failed');
  }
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
  const settings = await getAllSettings();
  if (!settings.autostatus && !settings.autolike) return;
  if (settings.autostatus) await sock.readMessages([msg.key]);
  if (settings.autolike) {
    await sock.sendMessage('status@broadcast', {
      react: { text: settings.autolikeEmoji || '💚', key: msg.key }
    });
  }
}

async function updateIncomingPresence(sock, ctx) {
  const settings = await getAllSettings();
  if (!settings.autotyping && !settings.autorecording) return;
  const presence = settings.autorecording ? 'recording' : 'composing';
  await sock.sendPresenceUpdate(presence, ctx.chat);
  await new Promise((resolve) => setTimeout(resolve, 700));
  await sock.sendPresenceUpdate('paused', ctx.chat);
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
  const settings = await getAllSettings();
  if (settings.alwaysonline) await sock.sendPresenceUpdate('available');
}