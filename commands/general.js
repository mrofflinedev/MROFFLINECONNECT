import os from 'node:os';
import { config } from '../config.js';
import { getAllSettings, setSetting } from '../database.js';
import { reply } from '../utils/messages.js';
import { getBrandImage } from '../utils/branding.js';

const startedAt = Date.now();

export const generalCommands = [
  {
    name: 'menu',
    aliases: ['help'],
    async execute(ctx) {
      const settings = await getAllSettings();
      const status = (key) => settings[key] ? '🟢 ON' : '⚪ OFF';
      const text = [
        `✦ *${config.appName}*`,
        `By *${config.ownerName}*  ·  ${settings.mode} mode  ·  ⏱ ${formatDuration(Date.now() - startedAt)}`,
        `🧠 ${(process.memoryUsage().rss / 1024 / 1024).toFixed(1)} MB RAM`,
        '',
        `✨ *START HERE* · ${config.prefix}menu · ${config.prefix}alive · ${config.prefix}owner`,
        `${config.prefix}mode public|private · ${config.prefix}jid`,
        '',
        `👑 *OWNER* · ${config.prefix}settings · ${config.prefix}setpp (reply image)`,
        `${config.prefix}setname · ${config.prefix}setbio · ${config.prefix}block · ${config.prefix}unblock`,
        '',
        `⚡ *AUTOMATION · OWNER* · ${config.prefix}autostatus · ${config.prefix}autolike [emoji]`,
        `${config.prefix}alwaysonline · ${config.prefix}autotyping · ${config.prefix}autorecording`,
        `${config.prefix}autoreply · ${config.prefix}aichat · ${config.prefix}away [message|off]`,
        `${config.prefix}autoreplyadd trigger|reply · ${config.prefix}autoreplydel trigger`,
        '',
        `🛡️ *GROUP ADMINS* · ${config.prefix}antilink · ${config.prefix}badwords · ${config.prefix}welcome`,
        `${config.prefix}setwelcome · ${config.prefix}kick · ${config.prefix}add · ${config.prefix}promote`,
        `${config.prefix}demote · ${config.prefix}mute · ${config.prefix}unmute · ${config.prefix}tagall`,
        `${config.prefix}hidetag · ${config.prefix}revoke · ${config.prefix}invite`,
        '',
        `🎨 *MEDIA* · ${config.prefix}sticker/${config.prefix}s · ${config.prefix}toimg · ${config.prefix}ai/${config.prefix}gpt`,
        `${config.prefix}play/${config.prefix}song · ${config.prefix}video · ${config.prefix}tts · ${config.prefix}weather`,
        '',
        `📡 *LIVE* · Status ${status('autostatus')} · Likes ${status('autolike')} · AI ${status('aichat')}`,
        `💡 Prefix: *${config.prefix}* · Music/video return search links, not downloads.`
      ].join('\n');
      await ctx.sock.sendMessage(ctx.chat, {
        image: await getBrandImage(),
        caption: text
      }, { quoted: ctx.msg });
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
      await reply(ctx, [
        `╭─ ✨ *${config.appName}*`,
        '│ 🟢 Status: Online and ready',
        `│ ⚡ Response: ${latency} ms`,
        `│ ⏱ Uptime: ${formatDuration(process.uptime() * 1000)}`,
        `│ 🤖 Active: ${active}`,
        `╰─ Powered by *${config.ownerName}*`
      ].join('\n'));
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
