import axios from 'axios';
import yts from 'yt-search';
import ytdl from '@distube/ytdl-core';
import sharp from 'sharp';
import { Sticker, StickerTypes } from 'wa-sticker-formatter';
import { downloadContentFromMessage } from '@whiskeysockets/baileys';
import { reply } from '../utils/messages.js';

// Helper: download image/video from quoted message
async function getQuotedMedia(ctx) {
  const quoted = ctx.msg.message?.extendedTextMessage?.contextInfo?.quotedMessage
    || ctx.msg.message?.imageMessage
    || ctx.msg.message?.videoMessage;
  if (!quoted) return null;

  const msg = ctx.msg.message?.extendedTextMessage?.contextInfo?.quotedMessage || ctx.msg.message;
  const type = msg.imageMessage ? 'image' : msg.videoMessage ? 'video' : null;
  if (!type) return null;

  const stream = await downloadContentFromMessage(msg[type], type);
  let buffer = Buffer.from([]);
  for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);
  return { buffer, type };
}

async function getBufferFromUrl(url) {
  const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 30000 });
  return Buffer.from(res.data);
}

// ===== SONG =====
async function songCommand(ctx, args) {
  const query = args.join(' ');
  if (!query) return reply(ctx, 'Usage: *.song Burna Boy - City Boys*');
  await reply(ctx, `🎵 Searching *${query}*...`);

  try {
    const search = await yts(query);
    const video = search.videos[0];
    if (!video) return reply(ctx, 'Song not found.');

    await ctx.sock.sendMessage(ctx.chat, {
      image: { url: video.thumbnail },
      caption: `🎵 *${video.title}*\n👤 ${video.author.name}\n⏱️ ${video.timestamp}\n\n_Downloading audio..._`
    }, { quoted: ctx.msg });

    // Download audio via ytdl
    const stream = ytdl(video.url, { filter: 'audioonly', quality: 'highestaudio' });
    const chunks = [];
    for await (const c of stream) chunks.push(c);
    const buffer = Buffer.concat(chunks);

    await ctx.sock.sendMessage(ctx.chat, {
      audio: buffer,
      mimetype: 'audio/mpeg',
      fileName: `${video.title}.mp3`,
      ptt: false
    }, { quoted: ctx.msg });

  } catch (e) {
    console.log('song error:', e.message);
    await reply(ctx, 'Could not download song. Try again or try another song.');
  }
}

// ===== TIKTOK =====
async function tiktokCommand(ctx, args) {
  const url = args[0];
  if (!url) return reply(ctx, 'Usage: *.tiktok <tiktok link>*');
  await reply(ctx, '⬇️ Downloading TikTok...');
  try {
    const res = await axios.get(`https://api.vreden.my.id/api/tiktok?url=${encodeURIComponent(url)}`, { timeout: 30000 });
    const videoUrl = res.data?.result?.video || res.data?.result?.play || res.data?.data?.play;
    if (!videoUrl) return reply(ctx, 'Could not download this TikTok. Link may be private.');
    await ctx.sock.sendMessage(ctx.chat, { video: { url: videoUrl }, caption: '✅ TikTok by MROFFLINE', mimetype: 'video/mp4' }, { quoted: ctx.msg });
  } catch (e) { await reply(ctx, 'TikTok download failed. Try again.'); }
}

// ===== STICKER =====
async function stickerCommand(ctx) {
  const media = await getQuotedMedia(ctx);
  if (!media) return reply(ctx, 'Reply to an image/video with *.sticker*');
  try {
    const sticker = new Sticker(media.buffer, {
      pack: 'MROFFLINE',
      author: 'mroffline',
      type: StickerTypes.FULL,
      quality: 70
    });
    const buf = await sticker.toBuffer();
    await ctx.sock.sendMessage(ctx.chat, { sticker: buf }, { quoted: ctx.msg });
  } catch (e) { await reply(ctx, 'Could not make sticker.'); }
}

// ===== PHOTO EDITOR =====
async function editCommand(ctx, mode) {
  const media = await getQuotedMedia(ctx);
  if (!media || media.type !== 'image') return reply(ctx, `Reply to a photo with *.${mode}*`);
  try {
    let img = sharp(media.buffer);
    if (mode === 'grey') img = img.grayscale();
    if (mode === 'invert') img = img.negate();
    if (mode === 'blur') img = img.blur(8);
    if (mode === 'circle') {
      const size = 512;
      const rounded = Buffer.from(`<svg><rect x="0" y="0" width="${size}" height="${size}" rx="${size/2}" ry="${size/2}"/></svg>`);
      img = img.resize(size, size).composite([{ input: rounded, blend: 'dest-in' }]);
    }
    if (mode === 'bright') img = img.modulate({ brightness: 1.5 });
    const out = await img.png().toBuffer();
    await ctx.sock.sendMessage(ctx.chat, { image: out, caption: `✨ ${mode} by MROFFLINE` }, { quoted: ctx.msg });
  } catch (e) { await reply(ctx, 'Edit failed. Try another photo.'); }
}

// ===== EXPORTS - commands/index.js picks these up =====
export const mediaCommands = [
  { name: 'song', description: 'Download song as MP3', execute: songCommand },
  { name: 'play', description: 'Same as song', execute: songCommand },
  { name: 'tiktok', description: 'Download TikTok video', execute: tiktokCommand },
  { name: 'tiktokdl', description: 'Download TikTok video', execute: tiktokCommand },
  { name: 'sticker', description: 'Reply to image -> sticker', execute: stickerCommand },
  { name: 's', description: 'Sticker shortcut', execute: stickerCommand },
  { name: 'grey', description: 'Reply to photo -> black & white', execute: (ctx) => editCommand(ctx, 'grey') },
  { name: 'gray', description: 'Black & white', execute: (ctx) => editCommand(ctx, 'grey') },
  { name: 'blur', description: 'Reply to photo -> blur', execute: (ctx) => editCommand(ctx, 'blur') },
  { name: 'invert', description: 'Reply to photo -> invert colors', execute: (ctx) => editCommand(ctx, 'invert') },
  { name: 'circle', description: 'Reply to photo -> circle crop', execute: (ctx) => editCommand(ctx, 'circle') },
  { name: 'bright', description: 'Reply to photo -> brighter', execute: (ctx) => editCommand(ctx, 'bright') },
];