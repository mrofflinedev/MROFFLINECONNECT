import { getGroupConfig, updateGroupConfig } from '../database.js';
import { parseMentionedJids } from '../utils/message.js';

const groupCommands = new Set([
  'antilink', 'welcome', 'kick', 'add', 'promote', 'demote',
  'mute', 'unmute', 'tagall', 'hidetag', 'revoke', 'invite'
]);

function participantJids(ctx) {
  const quoted = ctx.quoted?.key?.participant
    || ctx.message.message?.extendedTextMessage?.contextInfo?.participant;
  const phone = ctx.command === 'add' ? ctx.args.find(value => /^\+?\d{7,15}$/.test(value)) : undefined;
  const phoneJid = phone ? `${phone.replace(/\D/g, '')}@s.whatsapp.net` : undefined;
  return [...new Set([...ctx.mentions, ...(quoted ? [quoted] : []), ...parseMentionedJids(ctx.args.join(' ')), ...(phoneJid ? [phoneJid] : [])])];
}

async function groupRoles(sock, chat, sender) {
  const metadata = await sock.groupMetadata(chat);
  const botJids = [sock.user.id, sock.user.phoneNumber].filter(Boolean);
  const roleFor = jid => metadata.participants.find(participant => {
    const identities = [participant.id, participant.lid, participant.phoneNumber].filter(Boolean);
    return identities.some(identity => identity === jid || identity.split(':')[0] === jid.split(':')[0]);
  })?.admin;
  return {
    metadata,
    isAdmin: Boolean(roleFor(sender)),
    botIsAdmin: botJids.some(jid => Boolean(roleFor(jid)))
  };
}

export async function handleGroup(ctx) {
  const { sock, message, chat, sender, args, command, reply } = ctx;
  if (!groupCommands.has(command)) return undefined;
  if (!chat.endsWith('@g.us')) return reply('This command can only be used in a group.');

  const { metadata, isAdmin, botIsAdmin } = await groupRoles(sock, chat, sender);
  if (!isAdmin && !ctx.isOwner) return reply('Group admins or the bot owner can use this command.');
  const config = await getGroupConfig(chat);
  const action = args[0]?.toLowerCase();

  if (command === 'antilink') {
    if (!['on', 'off', 'warn', 'kick'].includes(action)) {
      return reply(`Current anti-link action: ${config.antilink}. Use .antilink on|off|warn|kick`);
    }
    const antilink = action === 'on' ? 'warn' : action;
    await updateGroupConfig(chat, { antilink });
    return reply(`Anti-link set to ${antilink}.`);
  }

  if (command === 'welcome') {
    if (action === 'text') {
      const welcomeMessage = args.slice(1).join(' ').trim();
      if (!welcomeMessage || welcomeMessage.length > 500) {
        return reply('Usage: .welcome text <message>. Use @user and @group as placeholders.');
      }
      await updateGroupConfig(chat, { welcomeMessage });
      return reply('Welcome message updated.');
    }
    if (!['on', 'off'].includes(action)) return reply(`Welcome is ${config.welcome ? 'on' : 'off'}. Use .welcome on|off`);
    await updateGroupConfig(chat, { welcome: action === 'on' });
    return reply(`Welcome messages ${action === 'on' ? 'enabled' : 'disabled'}.`);
  }

  if (command === 'invite') {
    if (!botIsAdmin) return reply('The bot must be a group admin to fetch the invite link.');
    const code = await sock.groupInviteCode(chat);
    return reply(`https://chat.whatsapp.com/${code}`);
  }

  if (command === 'revoke') {
    if (!botIsAdmin) return reply('The bot must be a group admin to reset the invite link.');
    await sock.groupRevokeInvite(chat);
    return reply('The group invite link was reset.');
  }

  if (command === 'tagall' || command === 'hidetag') {
    const members = metadata.participants.map(participant => participant.id);
    const text = args.join(' ') || 'Attention everyone';
    const body = command === 'tagall'
      ? `${text}\n\n${members.map(jid => `@${jid.split('@')[0].split(':')[0]}`).join(' ')}`
      : text;
    return sock.sendMessage(chat, { text: body, mentions: members }, { quoted: message });
  }

  if (command === 'mute' || command === 'unmute') {
    if (!botIsAdmin) return reply('The bot must be a group admin to change group messaging settings.');
    await sock.groupSettingUpdate(chat, command === 'mute' ? 'announcement' : 'not_announcement');
    return reply(command === 'mute' ? 'Group muted (admins can send messages).' : 'Group unmuted.');
  }

  const targets = participantJids(ctx);
  if (!targets.length) return reply(`Reply to a member or mention them to ${command}.`);
  if (!botIsAdmin) return reply('The bot must be a group admin to manage members.');
  const botIds = [sock.user.id, sock.user.phoneNumber, sock.user.lid].filter(Boolean);
  const botParticipant = metadata.participants.find(participant =>
    [participant.id, participant.lid, participant.phoneNumber].some(id => id && botIds.includes(id))
  );
  const botAliases = botParticipant
    ? [botParticipant.id, botParticipant.lid, botParticipant.phoneNumber].filter(Boolean)
    : botIds;
  if (targets.some(target => botAliases.some(id =>
    id === target || id.split(':')[0] === target.split(':')[0]
  ))) {
    return reply('The bot cannot apply this action to itself.');
  }
  const actionByCommand = {
    kick: 'remove',
    add: 'add',
    promote: 'promote',
    demote: 'demote'
  };
  await sock.groupParticipantsUpdate(chat, targets, actionByCommand[command]);
  return reply(`${command[0].toUpperCase()}${command.slice(1)} request sent for ${targets.length} member(s).`);
}
