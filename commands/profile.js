import { downloadBuffer, parseMentionedJids, quotedMessage } from '../utils/message.js';

export async function handleProfile(ctx) {
  const { sock, message, chat, args, command, isOwner, reply, mentions } = ctx;
  if (!['setpp', 'setname', 'setbio', 'block', 'unblock'].includes(command)) return undefined;
  if (!isOwner) return reply('This account command is owner-only.');

  if (command === 'setpp') {
    const quoted = quotedMessage(message);
    if (!quoted?.message?.imageMessage) return reply('Reply to an image with .setpp to set the profile picture.');
    try {
      const image = await downloadBuffer(sock, quoted);
      await sock.updateProfilePicture(sock.user.phoneNumber || sock.user.id, image);
      return reply('Profile picture updated.');
    } catch (error) {
      return reply(`Could not update the profile picture: ${error.message}`);
    }
  }

  if (command === 'setname') {
    const name = args.join(' ').trim();
    if (!name || name.length > 25) return reply('Usage: .setname <name, up to 25 characters>');
    await sock.updateProfileName(name);
    return reply('Profile name updated.');
  }

  if (command === 'setbio') {
    const bio = args.join(' ').trim();
    if (!bio || bio.length > 139) return reply('Usage: .setbio <about text, up to 139 characters>');
    await sock.updateProfileStatus(bio);
    return reply('Profile bio updated.');
  }

  const context = message.message?.extendedTextMessage?.contextInfo;
  const target = mentions[0]
    || ctx.quoted?.key?.participant
    || context?.participant
    || (context?.quotedMessage && !chat.endsWith('@g.us') ? chat : undefined)
    || parseMentionedJids(args.join(' '))[0];
  if (!target) return reply(`Reply to a user or mention them to ${command} them.`);
  await sock.updateBlockStatus(target, command === 'block' ? 'block' : 'unblock');
  return reply(`Contact ${command === 'block' ? 'blocked' : 'unblocked'}.`);
}
