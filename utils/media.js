import { downloadContentFromMessage } from '@whiskeysockets/baileys';
import { quotedMessage } from './messages.js';

const mediaTypes = {
  imageMessage: 'image',
  videoMessage: 'video',
  stickerMessage: 'sticker',
  audioMessage: 'audio'
};

export async function downloadQuotedMedia(ctx) {
  const quoted = quotedMessage(ctx.msg.message);
  if (!quoted) throw new Error('Reply to an image, video, audio, or sticker first.');

  const entry = Object.entries(mediaTypes).find(([key]) => quoted.message[key]);
  if (!entry) throw new Error('The replied message does not contain supported media.');

  const [key, type] = entry;
  const stream = await downloadContentFromMessage(quoted.message[key], type);
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  const buffer = Buffer.concat(chunks);
  if (!buffer.length || buffer.length > 15 * 1024 * 1024) {
    throw new Error('Media is empty or exceeds the 15 MB processing limit.');
  }
  return { buffer, type };
}
