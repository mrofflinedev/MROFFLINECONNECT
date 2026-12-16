import axios from 'axios';
import ffmpeg from 'fluent-ffmpeg';
import ffmpegPath from 'ffmpeg-static';
import { chooseFormat, Quality, SearchType, Ytdl } from '@distube/ytdl-core';
import { Sticker, StickerTypes } from 'wa-sticker-formatter';
import sharp from 'sharp';
import { config } from '../config.js';

if (ffmpegPath) ffmpeg.setFfmpegPath(ffmpegPath);

const MAX_MEDIA_BYTES = 24 * 1024 * 1024;
const ytdl = new Ytdl();

function collectStream(stream, maxBytes = MAX_MEDIA_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    stream.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        stream.destroy(new Error('Media exceeds the 24 MB upload limit.'));
        return;
      }
      chunks.push(chunk);
    });
    stream.once('error', reject);
    stream.once('end', () => resolve(Buffer.concat(chunks)));
  });
}

export async function makeSticker(buffer, { pack = 'MROFFLINECONNECT', author = 'MROFFLINECONNECT' } = {}) {
  const sticker = new Sticker(buffer, {
    pack,
    author,
    type: StickerTypes.FULL,
    quality: 75,
    background: 'transparent'
  });
  return sticker.toMessage();
}

export async function stickerToImage(buffer) {
  return sharp(buffer, { animated: false }).png().toBuffer();
}

async function findVideo(query) {
  if (isYouTubeUrl(query)) return query;
  const [video] = await ytdl.search(query, { limit: 1, type: SearchType.Video });
  if (!video?.url) throw new Error('No matching YouTube video was found.');
  return video.url;
}

function isYouTubeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && !url.username
      && !url.password
      && !url.port
      && ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtu.be']
        .includes(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export async function downloadYouTubeAudio(query) {
  const url = await findVideo(query);
  if (!isYouTubeUrl(url)) throw new Error('Only supported YouTube videos can be downloaded.');
  const info = await ytdl.getInfo(url);
  const source = ytdl.download(info, {
    quality: Quality.HighestAudio,
    filter: { hasAudio: true, hasVideo: false },
    highWaterMark: 1 << 20
  });
  const converted = ffmpeg(source)
    .noVideo()
    .audioBitrate(128)
    .format('mp3')
    .on('error', error => source.destroy(error))
    .pipe();
  return collectStream(converted, MAX_MEDIA_BYTES);
}

export async function downloadYouTubeVideo(query) {
  if (/^https?:\/\//i.test(query) && !isYouTubeUrl(query)) {
    throw new Error('Unsupported video URL. Use a YouTube URL or search query.');
  }
  const url = await findVideo(query);
  const info = await ytdl.getInfo(url);
  const format = chooseFormat(info.formats, {
    quality: Quality.Highest,
    filter: format => format.container === 'mp4'
      && format.hasAudio
      && format.hasVideo
      && (format.height || 0) <= 480
  });
  if (!format) throw new Error('No compatible MP4 video was found.');
  return collectStream(ytdl.download(info, {
    format,
    highWaterMark: 1 << 20
  }), MAX_MEDIA_BYTES);
}

export async function textToSpeech(text) {
  const response = await axios.get('https://translate.google.com/translate_tts', {
    params: { ie: 'UTF-8', client: 'tw-ob', tl: 'en', q: text.slice(0, 200) },
    responseType: 'arraybuffer',
    timeout: 20000,
    maxContentLength: 8 * 1024 * 1024,
    headers: { 'User-Agent': 'Mozilla/5.0' }
  });
  return Buffer.from(response.data);
}

export async function getWeather(city) {
  if (config.weatherApiKey) {
    const response = await axios.get('https://api.openweathermap.org/data/2.5/weather', {
      params: { q: city, appid: config.weatherApiKey, units: 'metric' },
      timeout: 12000
    });
    const data = response.data;
    return `${data.name}: ${data.weather?.[0]?.description || 'Unknown'}, ${Math.round(data.main.temp)}°C (feels like ${Math.round(data.main.feels_like)}°C), humidity ${data.main.humidity}%.`;
  }
  const response = await axios.get(`https://wttr.in/${encodeURIComponent(city)}`, {
    params: { format: '3' },
    timeout: 12000,
    responseType: 'text'
  });
  return String(response.data).trim();
}
