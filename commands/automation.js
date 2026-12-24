import { reply } from '../utils/messages.js';
import { getAllSettings, setSetting } from '../database.js';

function toggleCommand(name, label, emoji) {
  return {
    name,
    ownerOnly: true,
    async execute(ctx, args) {
      const arg = args[0]?.toLowerCase();
      if (!['on', 'off'].includes(arg)) {
        const settings = await getAllSettings();
        return reply(ctx, `${emoji} ${label} is currently *${settings[name] ? 'ON' : 'OFF'}*\nUsage: .${name} on|off`);
      }
      const on = arg === 'on';
      await setSetting(name, on);
      await reply(ctx, `${emoji} ${label} ${on ? 'ON ✅' : 'OFF ❌'}`);
    }
  };
}

export const automationCommands = [
  toggleCommand('autostatus', 'Auto View Status', '👁️'),
  toggleCommand('autolike', 'Auto Like Status', '❤️'),
  toggleCommand('alwaysonline', 'Always Online', '🟢'),
  toggleCommand('autotyping', 'Auto Typing', '⌨️'),
  toggleCommand('autorecording', 'Auto Recording', '🎙️'),
  toggleCommand('autoreply', 'Auto Reply', '💬'),
  toggleCommand('aichat', 'AI Chat', '🧠'),
  toggleCommand('antiviewonce', 'Anti ViewOnce', '👁️'),
  toggleCommand('antidelete', 'Anti Delete', '🗑️'),
  {
    name: 'autoreplyadd',
    ownerOnly: true,
    async execute(ctx, args) {
      const { splitPipe } = await import('../utils/messages.js');
      const parts = splitPipe(args.join(' '));
      if (!parts) return reply(ctx, 'Usage: .autoreplyadd trigger|reply');
      const [trigger, text] = parts;
      const settings = await getAllSettings();
      const list = settings.autoreplies || [];
      list.push({ trigger: trigger.toLowerCase(), text });
      await setSetting('autoreplies', list);
      await reply(ctx, `✅ Auto reply added for *${trigger}*`);
    }
  },
  {
    name: 'autoreplydel',
    ownerOnly: true,
    async execute(ctx, args) {
      const trigger = args.join(' ').toLowerCase();
      const settings = await getAllSettings();
      const list = (settings.autoreplies || []).filter((r) => r.trigger !== trigger);
      await setSetting('autoreplies', list);
      await reply(ctx, `🗑️ Auto reply deleted for *${trigger}*`);
    }
  },
  {
    name: 'away',
    ownerOnly: true,
    async execute(ctx, args) {
      if (!args.length || args[0].toLowerCase() === 'off') {
        await setSetting('away', false);
        return reply(ctx, '✅ Away mode OFF');
      }
      await setSetting('away', args.join(' '));
      await reply(ctx, `🌙 Away mode ON: ${args.join(' ')}`);
    }
  },
  {
    name: 'settings',
    ownerOnly: true,
    async execute(ctx) {
      const s = await getAllSettings();
      await reply(ctx, [
        '⚙️ *SETTINGS*',
        `Mode: ${s.mode}`,
        `👁️ Auto View Status: ${s.autostatus ? 'ON' : 'OFF'}`,
        `❤️ Auto Like: ${s.autolike ? 'ON' : 'OFF'}`,
        `🟢 Always Online: ${s.alwaysonline ? 'ON' : 'OFF'}`,
        `⌨️ Auto Typing: ${s.autotyping ? 'ON' : 'OFF'}`,
        `🎙️ Auto Recording: ${s.autorecording ? 'ON' : 'OFF'}`,
        `💬 Auto Reply: ${s.autoreply ? 'ON' : 'OFF'}`,
        `🧠 AI Chat: ${s.aichat ? 'ON' : 'OFF'}`,
        `👁️ Anti ViewOnce: ${s.antiviewonce ? 'ON' : 'OFF'}`,
        `🗑️ Anti Delete: ${s.antidelete ? 'ON' : 'OFF'}`,
        `🌙 Away: ${s.away || 'OFF'}`,
      ].join('\n'));
    }
  }
];