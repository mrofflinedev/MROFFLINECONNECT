import axios from 'axios';
import sharp from 'sharp';
import { Sticker, StickerTypes } from 'wa-sticker-formatter';
import { reply } from '../utils/messages.js';
import { downloadQuotedMedia } from '../utils/media.js';
import { askAI } from '../utils/ai.js';
import { getWeather } from '../utils/weather.js';
import { toVoiceNote } from '../utils/voice.js';

export const mediaCommands = [
  ...['sticker', 's'].map((name) => ({
    name,
    async execute(ctx) {
      const { buffer, type } = await downloadQuotedMedia(ctx);
      if (!['image', 'video'].includes(type)) return reply(ctx, 'Reply to an image, GIF, or short video.');
      const sticker = new Sticker(buffer, {
        pack: 'MROFFLINECONNECT',
        author: 'mrofflinedev',
        type: StickerTypes.FULL,
        maxDuration: 10,
        maxSize: 1024 * 1024
      });
      await ctx.sock.sendMessage(ctx.chat, await sticker.toMessage(), { quoted: ctx.msg });
    }
  })),
  {
    name: 'toimg',
    async execute(ctx) {
      const { buffer, type } = await downloadQuotedMedia(ctx);
      if (type !== 'sticker') return reply(ctx, 'Reply to a sticker to convert it to PNG.');
      const png = await sharp(buffer, { animated: false }).png().toBuffer();
      await ctx.sock.sendMessage(ctx.chat, { image: png, caption: 'Sticker converted to PNG.' }, { quoted: ctx.msg });
    }
  },
  ...['ai', 'gpt'].map((name) => ({
    name,
    async execute(ctx, args) {
      const prompt = args.join(' ').trim();
      if (!prompt) return reply(ctx, 'Usage: .ai your question');
      await reply(ctx, 'Thinking…');
      await reply(ctx, await askAI(prompt));
    }
  })),
  ...['play', 'song', 'video'].map((name) => ({
    name,
    async execute(ctx, args) {
      const query = args.join(' ').trim();
      if (!query) return reply(ctx, `Usage: .${name} search terms`);
      if (query.length > 200) return reply(ctx, 'Search terms must be 200 characters or fewer.');
      const searchUrl = new URL('https://www.youtube.com/results');
      searchUrl.searchParams.set('search_query', query);
      await reply(ctx, `Open these YouTube search results:\n${searchUrl}\n\nThis bot provides search links and does not download media.`);
    }
  })),
  {
    name: 'tts',
    async execute(ctx, args) {
      const text = args.join(' ').trim();
      if (!text) return reply(ctx, 'Usage: .tts text to speak');
      if (text.length > 180) return reply(ctx, 'Please keep TTS text to 180 characters or fewer.');
      const url = new URL('https://translate.google.com/translate_tts');
      url.search = new URLSearchParams({
        ie: 'UTF-8',
        client: 'tw-ob',
        tl: 'en',
        q: text
      }).toString();
      const { data } = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 20000,
        maxContentLength: 3 * 1024 * 1024
      });
      const voiceNote = await toVoiceNote(Buffer.from(data));
      await ctx.sock.sendMessage(ctx.chat, {
        audio: voiceNote,
        mimetype: 'audio/ogg; codecs=opus',
        ptt: true
      }, { quoted: ctx.msg });
    }
  },
  {
    name: 'weather',
    async execute(ctx, args) {
      const city = args.join(' ').trim();
      if (!city) return reply(ctx, 'Usage: .weather city');
      await reply(ctx, await getWeather(city));
    }
  }
];
