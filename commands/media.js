import { downloadBuffer, mediaContent, quotedMessage } from '../utils/message.js';
import { askAI, canRequestAI } from '../utils/ai.js';
import { downloadYouTubeAudio, downloadYouTubeVideo, getWeather, makeSticker, stickerToImage, textToSpeech } from '../utils/media.js';

const mediaCommands = new Set(['sticker', 's', 'toimg', 'ai', 'gpt', 'play', 'song', 'video', 'tts', 'weather']);

export async function handleMedia(ctx) {
  const { sock, message, chat, args, command, reply } = ctx;
  if (!mediaCommands.has(command)) return undefined;
  const query = args.join(' ').trim();

  if (command === 'sticker' || command === 's') {
    const quoted = quotedMessage(message);
    if (!quoted || !mediaContent(quoted)) return reply('Reply to an image, GIF, or short video with .sticker.');
    try {
      const buffer = await downloadBuffer(sock, quoted);
      const sticker = await makeSticker(buffer);
      return sock.sendMessage(chat, sticker, { quoted: message });
    } catch (error) {
      return reply(`Could not create the sticker: ${error.message}`);
    }
  }

  if (command === 'toimg') {
    const quoted = quotedMessage(message);
    if (!quoted?.message?.stickerMessage) return reply('Reply to a sticker with .toimg.');
    try {
      const buffer = await downloadBuffer(sock, quoted);
      const image = await stickerToImage(buffer);
      return sock.sendMessage(chat, { image, mimetype: 'image/png' }, { quoted: message });
    } catch (error) {
      return reply(`Could not convert that sticker: ${error.message}`);
    }
  }

  if (command === 'ai' || command === 'gpt') {
    if (!query) return reply(`Usage: ${ctx.prefix}${command} <question>`);
    if (!canRequestAI(ctx.sender)) return reply('Please wait a few seconds before sending another AI request.');
    try {
      return reply(await askAI(query));
    } catch (error) {
      return reply(`AI request failed: ${error.message}`);
    }
  }

  if (command === 'play' || command === 'song') {
    if (!query) return reply(`Usage: ${ctx.prefix}${command} <song name or YouTube URL>`);
    try {
      const audio = await downloadYouTubeAudio(query);
      return sock.sendMessage(chat, {
        audio,
        mimetype: 'audio/mpeg',
        fileName: 'audio.mp3',
        ptt: false
      }, { quoted: message });
    } catch (error) {
      return reply(`Could not download audio: ${error.message}`);
    }
  }

  if (command === 'video') {
    if (!query) return reply(`Usage: ${ctx.prefix}video <YouTube search or URL>`);
    try {
      const video = await downloadYouTubeVideo(query);
      return sock.sendMessage(chat, {
        video,
        mimetype: 'video/mp4',
        caption: 'Downloaded video'
      }, { quoted: message });
    } catch (error) {
      return reply(`Could not download video: ${error.message}`);
    }
  }

  if (command === 'tts') {
    if (!query) return reply(`Usage: ${ctx.prefix}tts <text>`);
    try {
      const audio = await textToSpeech(query);
      return sock.sendMessage(chat, { audio, mimetype: 'audio/mpeg', ptt: true }, { quoted: message });
    } catch (error) {
      return reply(`Text-to-speech failed: ${error.message}`);
    }
  }

  if (command === 'weather') {
    if (!query) return reply(`Usage: ${ctx.prefix}weather <city>`);
    try {
      return reply(await getWeather(query));
    } catch (error) {
      return reply(`Could not get weather: ${error.response?.data?.message || error.message}`);
    }
  }
}
