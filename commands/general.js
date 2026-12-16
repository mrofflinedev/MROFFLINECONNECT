import os from 'node:os';
import { config } from '../config.js';
import { getAllSettings, setSetting } from '../database.js';
import { reply } from '../utils/messages.js';

const startedAt = Date.now();

export const generalCommands = [
  {
    name: 'menu',
    aliases: ['help'],
    async execute(ctx) {
      const settings = await getAllSettings();
      const status = (key) => settings[key] ? 'ON' : 'OFF';
      const text = [
        `╭─「 *${config.appName}* 」`,
        `│ A welcoming assistant from *${config.ownerName}*`,
        `│ Uptime: ${formatDuration(Date.now() - startedAt)}`,
        `│ Mode: ${settings.mode}`,
        `│ RAM: ${(process.memoryUsage().rss / 1024 / 1024).toFixed(1)} MB`,
        '╰────────────────',
        '',
        '*General*',
        '`.menu` `.alive` `.ping` `.owner` `.jid` `.mode public|private`',
        '',
        '*Account (owner)*',
        '`.setpp` (reply to image) `.setname` `.setbio` `.block` `.unblock`',
        '',
        '*Automation (owner)*',
        '`.settings` — show or change preferences',
        '`.autostatus on|off` `.autolike on|off [emoji]` `.alwaysonline on|off`',
        '`.autotyping on|off` `.autorecording on|off` `.autoreply on|off`',
        '`.aichat on|off` `.away [message|off]`',
        '`.autoreplyadd trigger|reply` `.autoreplydel trigger`',
        '',
        '*Group (admins)*',
        '`.antilink off|warn|kick` `.badwords add|remove|list [word]` `.welcome on|off`',
        '`.setwelcome text` `.kick` `.add` `.promote` `.demote`',
        '`.mute` `.unmute` `.tagall [message]` `.hidetag [message]`',
        '`.revoke` `.invite`',
        '',
        '*Media & utilities*',
        '`.sticker` / `.s` `.toimg` `.ai` / `.gpt` `.play` / `.song`',
        '`.video` `.tts` `.weather`',
        '',
        `Automation: Status ${status('autostatus')} | Like ${status('autolike')} | AI ${status('aichat')}`,
        'Music and video commands return search links; they do not download media.'
      ].join('\n');
      await reply(ctx, text);
    }
  },
  {
    name: 'alive',
    aliases: ['ping'],
    async execute(ctx) {
      const settings = await getAllSettings();
      const active = [
        'autostatus',
        'autolike',
        'alwaysonline',
        'autotyping',
        'autorecording',
        'autoreply',
        'aichat',
        'away'
      ]
        .filter((name) => settings[name]).join(', ') || 'none';
      const latency = Date.now() - ctx.receivedAt;
      await reply(ctx, `💚 *${config.appName} is alive!*\nLatency: ${latency} ms\nUptime: ${formatDuration(process.uptime() * 1000)}\nAutomations: ${active}`);
    }
  },
  {
    name: 'owner',
    async execute(ctx) {
      const vcard = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${config.ownerName}`,
        `TEL;type=CELL;type=VOICE;waid=${config.ownerNumber}:+${config.ownerNumber}`,
        'END:VCARD'
      ].join('\n');
      await ctx.sock.sendMessage(ctx.chat, {
        contacts: { displayName: config.ownerName, contacts: [{ vcard }] }
      }, { quoted: ctx.msg });
    }
  },
  {
    name: 'jid',
    async execute(ctx) {
      const context = ctx.msg.message?.extendedTextMessage?.contextInfo;
      const jid = context?.participant || ctx.chat;
      await reply(ctx, `JID: ${jid}`);
    }
  },
  {
    name: 'mode',
    ownerOnly: true,
    async execute(ctx, args) {
      const mode = args[0]?.toLowerCase();
      if (!['public', 'private'].includes(mode)) {
        return reply(ctx, `Current mode: ${(await getAllSettings()).mode}\nUsage: ${config.prefix}mode public|private`);
      }
      await setSetting('mode', mode);
      await reply(ctx, `Command mode set to *${mode}*.`);
    }
  }
];

function formatDuration(ms) {
  const seconds = Math.floor(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours}h ${minutes}m ${seconds % 60}s`;
}
