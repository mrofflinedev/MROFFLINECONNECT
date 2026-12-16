import { reply, extractTargetJid } from '../utils/messages.js';
import { downloadQuotedMedia } from '../utils/media.js';
import sharp from 'sharp';

export const accountCommands = [
  {
    name: 'setname',
    ownerOnly: true,
    async execute(ctx, args) {
      const name = args.join(' ').trim();
      if (!name) return reply(ctx, 'Usage: .setname Your display name');
      await ctx.sock.updateProfileName(name.slice(0, 25));
      await reply(ctx, 'Profile name updated.');
    }
  },
  {
    name: 'setbio',
    ownerOnly: true,
    async execute(ctx, args) {
      const bio = args.join(' ').trim();
      if (!bio) return reply(ctx, 'Usage: .setbio Your About text');
      await ctx.sock.updateProfileStatus(bio.slice(0, 139));
      await reply(ctx, 'About text updated.');
    }
  },
  {
    name: 'setpp',
    ownerOnly: true,
    async execute(ctx) {
      const { buffer, type } = await downloadQuotedMedia(ctx);
      if (type !== 'image') return reply(ctx, 'Reply to an image to set the profile picture.');
      const squareImage = await sharp(buffer)
        .resize(640, 640, { fit: 'contain', background: '#ffffff' })
        .jpeg()
        .toBuffer();
      await ctx.sock.updateProfilePicture(ctx.sock.user.id, squareImage);
      await reply(ctx, 'Profile picture updated using a padded square so the full image remains visible.');
    }
  },
  {
    name: 'block',
    ownerOnly: true,
    async execute(ctx, args) {
      const target = extractTargetJid(ctx, args);
      if (!target) return reply(ctx, 'Reply to a user, mention them, or provide their international number.');
      await ctx.sock.updateBlockStatus(target, 'block');
      await reply(ctx, `Blocked ${target}.`);
    }
  },
  {
    name: 'unblock',
    ownerOnly: true,
    async execute(ctx, args) {
      const target = extractTargetJid(ctx, args);
      if (!target) return reply(ctx, 'Reply to a user, mention them, or provide their international number.');
      await ctx.sock.updateBlockStatus(target, 'unblock');
      await reply(ctx, `Unblocked ${target}.`);
    }
  }
];
