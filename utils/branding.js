import { readFile } from 'node:fs/promises';
import sharp from 'sharp';

export async function getBrandImage() {
  const svg = await readFile(new URL('../assets/mrofflinedev-logo.svg', import.meta.url));
  return sharp(svg)
    .resize(640, 640)
    .jpeg({ quality: 90 })
    .toBuffer();
}
