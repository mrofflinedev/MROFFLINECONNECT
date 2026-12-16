import { getGroupConfig, updateGroupConfig, clearWarnings } from '../database.js';
import { config } from '../config.js';
import { extractTargetJid, mentionedJids, reply } from '../utils/messages.js';

async function requireBotAdmin(ctx) {
  const metadata = ctx.groupMetadata || await ctx.sock.groupMetadata(ctx.chat);
  const bot = metadata.participants.find((participant) => participant.id === ctx.sock.user.id);
  if (!bot?.admin) {
    await reply(ctx, 'I need to be a group admin to perform that action.');
    return false;
  }
  return true;
}

function groupCommand(name, execute) {
  return { name, groupOnly: true, groupAdmin: true, execute };
}

export const groupCommands = [
  groupCommand('antilink', async (ctx, args) => {
    const mode = args[0]?.toLowerCase();
    if (!['off', 'on', 'warn', 'kick'].includes(mode)) {
      const current = await getGroupConfig(ctx.chat);
      return reply(ctx, `Anti-link mode: ${current.antiLink}\nUsage: .antilink off|warn|kick`);
    }
    const antiLink = mode === 'on' ? 'warn' : mode;
    await updateGroupConfig(ctx.chat, { antiLink });
    await reply(ctx, antiLink === 'kick'
      ? 'Anti-link moderation is set to *kick*: link violations trigger immediate removal when the bot is an admin.'
      : `Anti-link moderation set to *${antiLink}*. In warn mode, three stored warnings trigger removal when the bot is an admin.`);
  }),
  groupCommand('badwords', async (ctx, args) => {
    const [action, ...rest] = args;
    const word = rest.join(' ').trim().toLowerCase();
    const current = await getGroupConfig(ctx.chat);
    if (action === 'list') return reply(ctx, current.badWords.length ? `Banned words: ${current.badWords.join(', ')}` : 'No banned words configured.');
    if (!['add', 'remove'].includes(action) || !word) {
      return reply(ctx, 'Usage: .badwords add|remove|list [word]');
    }
    if (word.length > 60) return reply(ctx, 'A banned word or phrase must be 60 characters or fewer.');
    const badWords = action === 'add'
      ? [...new Set([...current.badWords, word])]
      : current.badWords.filter((item) => item !== word);
    await updateGroupConfig(ctx.chat, { badWords });
    await reply(ctx, `Banned word ${action === 'add' ? 'added' : 'removed'}: "${word}".`);
  }),
  groupCommand('welcome', async (ctx, args) => {
    const choice = args[0]?.toLowerCase();
    if (!['on', 'off'].includes(choice)) {
      const current = await getGroupConfig(ctx.chat);
      return reply(ctx, `Welcome messages are ${current.welcomeEnabled ? 'on' : 'off'}. Usage: .welcome on|off`);
    }
    await updateGroupConfig(ctx.chat, { welcomeEnabled: choice === 'on' });
    await reply(ctx, `Welcome messages are now *${choice}*.`);
  }),
  groupCommand('setwelcome', async (ctx, args) => {
    const text = args.join(' ').trim();
    if (!text) return reply(ctx, 'Usage: .setwelcome Welcome @user to {group}!');
    await updateGroupConfig(ctx.chat, { welcomeText: text.slice(0, 500) });
    await reply(ctx, 'Welcome text updated. Use @user and {group} as placeholders.');
  }),
  ...['kick', 'add', 'promote', 'demote'].map((action) => groupCommand(action, async (ctx, args) => {
    const target = extractTargetJid(ctx, args);
    if (!target) return reply(ctx, 'Reply to a user, mention them, or provide their international number.');
    if (!await requireBotAdmin(ctx)) return;
    const operation = { kick: 'remove', add: 'add', promote: 'promote', demote: 'demote' }[action];
    const [result] = await ctx.sock.groupParticipantsUpdate(ctx.chat, [target], operation);
    if (!result || result.status !== '200') {
      throw new Error(`WhatsApp did not complete ${action} for the selected member (status ${result?.status || 'unknown'}).`);
    }
    if (action === 'kick') await clearWarnings(ctx.chat, target);
    await reply(ctx, `${action} completed for @${target.split('@')[0]}.`, {
      mentions: [target]
    });
  })),
  ...[
    ['mute', 'announcement'],
    ['unmute', 'not_announcement']
  ].map(([name, setting]) => groupCommand(name, async (ctx) => {
    if (!await requireBotAdmin(ctx)) return;
    await ctx.sock.groupSettingUpdate(ctx.chat, setting);
    await reply(ctx, `Group messaging setting updated (${name}).`);
  })),
  ...['tagall', 'hidetag'].map((name) => groupCommand(name, async (ctx, args) => {
    const metadata = ctx.groupMetadata || await ctx.sock.groupMetadata(ctx.chat);
    const mentions = metadata.participants.map((participant) => participant.id);
    const message = args.join(' ').trim() || (name === 'tagall' ? 'Attention everyone!' : '\u200b');
    await ctx.sock.sendMessage(ctx.chat, { text: message, mentions }, { quoted: ctx.msg });
  })),
  groupCommand('revoke', async (ctx) => {
    if (!await requireBotAdmin(ctx)) return;
    await ctx.sock.groupRevokeInvite(ctx.chat);
    await reply(ctx, 'The group invite link has been reset.');
  }),
  groupCommand('invite', async (ctx) => {
    const code = await ctx.sock.groupInviteCode(ctx.chat);
    await reply(ctx, `Group invite link: https://chat.whatsapp.com/${code}`);
  })
];

export async function welcomeNewMembers(sock, update) {
  if (update.action !== 'add' && update.action !== 'invite') return;
  const group = await getGroupConfig(update.id);
  if (!group.welcomeEnabled) return;
  const metadata = await sock.groupMetadata(update.id);
  for (const jid of update.participants || []) {
    const text = group.welcomeText
      .replaceAll('{group}', metadata.subject)
      .replaceAll('@user', `@${jid.split('@')[0]}`);
    if (config.welcomeImageUrl) {
      await sock.sendMessage(update.id, {
        image: { url: config.welcomeImageUrl },
        caption: text,
        mentions: [jid]
      });
    } else {
      await sock.sendMessage(update.id, { text, mentions: [jid] });
    }
  }
}
