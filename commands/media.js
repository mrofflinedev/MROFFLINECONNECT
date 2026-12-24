import axios from 'axios';
import { reply } from '../utils/messages.js';
import { askAI } from '../utils/ai.js';

async function getQuotedMedia(ctx) {
  const { downloadContentFromMessage } = await import('@whiskeysockets/baileys');
  const msg = ctx.msg.message?.extendedTextMessage?.contextInfo?.quotedMessage || ctx.msg.message;
  if (!msg) return null;
  const type = msg.imageMessage ? 'image' : msg.videoMessage ? 'video' : null;
  if (!type) return null;
  const stream = await downloadContentFromMessage(msg[type], type);
  let buffer = Buffer.from([]);
  for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);
  return { buffer, type };
}

async function aiCommand(ctx, args, label = 'ai') {
  const q = args.join(' ');
  if (!q) return reply(ctx, `Usage: *.${label} your question*`);
  try {
    const ans = await askAI(q);
    await reply(ctx, ans);
  } catch (e) {
    await reply(ctx, `Could not complete .${label}: ${e.message}`);
  }
}

async function songCommand(ctx, args) {
  const query = args.join(' ').replace(/^for\s+/i, '').trim();
  if (!query) return reply(ctx, 'Usage: *.song Juice WRLD - For The Broken*');
  await reply(ctx, `🎵 Searching *${query}*...`);
  try {
    const { default: yts } = await import('yt-search');
    const search = await yts(query);
    const video = search.videos[0];
    if (!video) return reply(ctx, 'Song not found.');
    await ctx.sock.sendMessage(ctx.chat, {
      image: { url: video.thumbnail },
      caption: `🎵 *${video.title}*\n👤 ${video.author.name}\n⏱️ ${video.timestamp}\n\n_Downloading audio..._`
    }, { quoted: ctx.msg });

    const { execFile } = await import('child_process');
    const { promisify } = await import('util');
    const execFileAsync = promisify(execFile);
    const fs = await import('fs');
    const os = await import('os');
    const path = await import('path');
    const tmpFile = path.join(os.tmpdir(), `song-${Date.now()}.mp3`);

    // yt-dlp binary - installed via pip, no npm package
    await execFileAsync('yt-dlp', [
      '-x', '--audio-format', 'mp3',
      '--audio-quality', '0',
      '--no-playlist',
      '--extractor-args', 'youtube:player_client=android',
      '-o', tmpFile,
      video.url
    ], { timeout: 90000 });

    if (!fs.existsSync(tmpFile)) throw new Error('yt-dlp produced no file');
    const buffer = fs.readFileSync(tmpFile);
    try { fs.unlinkSync(tmpFile); } catch {}

    await ctx.sock.sendMessage(ctx.chat, {
      audio: buffer,
      mimetype: 'audio/mpeg',
      fileName: `${video.title}.mp3`,
      ptt: false
    }, { quoted: ctx.msg });

  } catch (e) {
    console.log('song error:', e.message);
    await reply(ctx, 'Could not download song. Try again in 1 min or try another song.');
  }
}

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

async function stickerCommand(ctx) {
  const media = await getQuotedMedia(ctx);
  if (!media) return reply(ctx, 'Reply to an image/video with *.sticker*');
  try {
    const { Sticker, StickerTypes } = await import('wa-sticker-formatter');
    const sticker = new Sticker(media.buffer, { pack: 'MROFFLINE', author: 'mroffline', type: StickerTypes.FULL, quality: 70 });
    const buf = await sticker.toBuffer();
    await ctx.sock.sendMessage(ctx.chat, { sticker: buf }, { quoted: ctx.msg });
  } catch (e) { await reply(ctx, 'Could not make sticker.'); }
}

async function editCommand(ctx, mode) {
  const media = await getQuotedMedia(ctx);
  if (!media || media.type !== 'image') return reply(ctx, `Reply to a photo with *.${mode}*`);
  try {
    const { default: sharp } = await import('sharp');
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

export const mediaCommands = [
  { name: 'ai', description: 'Ask AI', execute: (ctx, args) => aiCommand(ctx, args, 'ai') },
  { name: 'gpt', description: 'Ask AI', execute: (ctx, args) => aiCommand(ctx, args, 'gpt') },
  { name: 'song', description: 'Download song as MP3', execute: songCommand },
  { name: 'play', description: 'Download song as MP3', execute: songCommand },
  { name: 'download', description: 'Download song as MP3', execute: songCommand },
  { name: 'dl', description: 'Download song', execute: songCommand },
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