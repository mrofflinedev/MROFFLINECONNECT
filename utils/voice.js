import { spawn } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';

export function toVoiceNote(mp3Buffer) {
  if (!ffmpegPath) throw new Error('The ffmpeg binary is unavailable in this deployment.');

  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, [
      '-hide_banner',
      '-loglevel', 'error',
      '-i', 'pipe:0',
      '-c:a', 'libopus',
      '-b:a', '32k',
      '-vbr', 'on',
      '-application', 'voip',
      '-f', 'ogg',
      'pipe:1'
    ], { stdio: ['pipe', 'pipe', 'pipe'] });

    const chunks = [];
    let outputSize = 0;
    let errorOutput = '';
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, 15000);

    child.stdout.on('data', (chunk) => {
      outputSize += chunk.length;
      if (outputSize > 4 * 1024 * 1024) child.kill('SIGKILL');
      else chunks.push(chunk);
    });
    child.stderr.on('data', (chunk) => {
      errorOutput = `${errorOutput}${chunk.toString()}`.slice(-2000);
    });
    child.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once('close', (code) => {
      clearTimeout(timeout);
      if (code !== 0) {
        const reason = timedOut ? 'timed out' : `failed${errorOutput ? `: ${errorOutput}` : ''}`;
        reject(new Error(`ffmpeg voice conversion ${reason}`));
      } else {
        resolve(Buffer.concat(chunks));
      }
    });
    child.stdin.once('error', reject);
    child.stdin.end(mp3Buffer);
  });
}
