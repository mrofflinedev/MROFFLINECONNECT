import { config } from '../config.js';
import { getAllSettings, setSetting } from '../database.js';
import { reply, splitPipe } from '../utils/messages.js';

const toggles = {
  autostatus: 'autostatus',
  autolike: 'autolike',
  alwaysonline: 'alwaysonline',
  autotyping: 'autotyping',
  autorecording: 'autorecording',
  autoreply: 'autoreply',
  aichat: 'aichat'
};

const descriptions = {
  autostatus: 'Mark incoming statuses as read',
  autolike: 'React to incoming statuses',
  alwaysonline: 'Show available presence periodically',
  autotyping: 'Show typing while handling incoming messages',
  autorecording: 'Show recording while handling incoming messages',
  autoreply: 'Reply to configured keywords',
  aichat: 'Reply with AI in DMs and when mentioned',
  away: 'Send the away response in DMs'
};

async function setToggle(ctx, name, key, choice, extra = []) {
  if (!['on', 'off'].includes(choice)) {
    return reply(ctx, `Usage: ${config.prefix}settings ${name} on|off${name === 'autolike' ? ' [emoji]' : ''}`);
  }
  if (name === 'aichat' && choice === 'on' && !config.aiApiKey) {
    return reply(ctx, 'Set AI_API_KEY in the deployment environment before enabling AI chat.');
  }
  if (name === 'autolike' && extra[0] && [...extra[0]].length > 8) {
    return reply(ctx, 'The reaction emoji must be 8 characters or fewer.');
  }

  if (choice === 'on' && name === 'autotyping') await setSetting('autorecording', false);
  if (choice === 'on' && name === 'autorecording') await setSetting('autotyping', false);
  await setSetting(key, choice === 'on');
  if (name === 'autolike' && extra[0]) await setSetting('autolikeEmoji', extra[0]);
  await reply(ctx, `${name} is now *${choice}*${name === 'autolike' && extra[0] ? ` (${extra[0]})` : ''}.`);
}

export const automationCommands = [
  ...Object.entries(toggles).map(([name, key]) => ({
    name,
    ownerOnly: true,
    async execute(ctx, args) {
      const choice = args[0]?.toLowerCase();
      if (!['on', 'off'].includes(choice)) {
        const settings = await getAllSettings();
        return reply(ctx, `${name}: ${settings[key] ? 'on' : 'off'}\nUsage: ${config.prefix}${name} on|off${name === 'autolike' ? ' [emoji]' : ''}`);
      }
      await setToggle(ctx, name, key, choice, args.slice(1));
    }
  })),
  {
    name: 'settings',
    aliases: ['prefs'],
    ownerOnly: true,
    async execute(ctx, args) {
      const settings = await getAllSettings();
      const name = args[0]?.toLowerCase();

      if (!name || name === 'list' || name === 'show') {
        const lines = Object.entries(descriptions).map(([key, description]) => {
          const value = key === 'autolike'
            ? `${settings.autolike ? 'on' : 'off'} (${settings.autolikeEmoji || '💚'})`
            : settings[key] ? 'on' : 'off';
          return `• *${key}*: ${value} — ${description}`;
        });
        lines.push(`• *mode*: ${settings.mode} — Who can use general commands`);
        return reply(ctx, [
          '*MROFFLINECONNECT settings*',
          ...lines,
          '',
          `Set: ${config.prefix}settings <name> <on|off>`,
          `Mode: ${config.prefix}settings mode <public|private>`,
          `Example: ${config.prefix}settings autorecording on`,
          `Away message: ${config.prefix}away <message|off>`
        ].join('\n'));
      }

      if (name === 'mode') {
        const mode = args[1]?.toLowerCase();
        if (!['public', 'private'].includes(mode)) {
          return reply(ctx, `Current mode: ${settings.mode}\nUsage: ${config.prefix}settings mode public|private`);
        }
        await setSetting('mode', mode);
        return reply(ctx, `Command mode set to *${mode}*.`);
      }

      if (name === 'away' && ['on', 'off'].includes(args[1]?.toLowerCase())) {
        const choice = args[1].toLowerCase();
        await setSetting('away', choice === 'on');
        return reply(ctx, `Away responder is now *${choice}*.`);
      }

      const key = toggles[name];
      if (key) {
        const choice = args[1]?.toLowerCase();
        if (!choice) {
          const value = name === 'autolike'
            ? `${settings[key] ? 'on' : 'off'} (${settings.autolikeEmoji || '💚'})`
            : settings[key] ? 'on' : 'off';
          return reply(ctx, `${name}: ${value}\nUsage: ${config.prefix}settings ${name} on|off${name === 'autolike' ? ' [emoji]' : ''}`);
        }
        return setToggle(ctx, name, key, choice, args.slice(2));
      }

      return reply(ctx, `Unknown setting "${name}". Send ${config.prefix}settings to see available settings.`);
    }
  },
  {
    name: 'away',
    ownerOnly: true,
    async execute(ctx, args) {
      const value = args.join(' ').trim();
      if (value.toLowerCase() === 'off') {
        await setSetting('away', false);
        return reply(ctx, 'Away responder is off.');
      }
      if (value) await setSetting('awayMessage', value.slice(0, 500));
      await setSetting('away', true);
      await reply(ctx, `Away responder is on. Message: ${(await getAllSettings()).awayMessage}`);
    }
  },
  {
    name: 'autoreplyadd',
    ownerOnly: true,
    async execute(ctx, args) {
      const pair = splitPipe(args.join(' '));
      if (!pair?.[0] || !pair[1]) return reply(ctx, 'Usage: .autoreplyadd trigger|reply text');
      const replies = await getAllSettings().then((settings) => settings.keywordReplies || []);
      const trigger = pair[0].toLowerCase();
      const updated = [...replies.filter((item) => item.trigger.toLowerCase() !== trigger), {
        trigger,
        reply: pair[1].slice(0, 500)
      }];
      await setSetting('keywordReplies', updated);
      await reply(ctx, `Auto-reply added for "${trigger}".`);
    }
  },
  {
    name: 'autoreplydel',
    ownerOnly: true,
    async execute(ctx, args) {
      const trigger = args.join(' ').trim().toLowerCase();
      if (!trigger) return reply(ctx, 'Usage: .autoreplydel trigger');
      const settings = await getAllSettings();
      const updated = (settings.keywordReplies || []).filter((item) => item.trigger.toLowerCase() !== trigger);
      await setSetting('keywordReplies', updated);
      await reply(ctx, updated.length === (settings.keywordReplies || []).length
        ? `No auto-reply was configured for "${trigger}".`
        : `Auto-reply removed for "${trigger}".`);
    }
  }
];
