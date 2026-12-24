import { config } from '../config.js';
import { getAllSettings, setSetting } from '../database.js';
import { normalizeJid, reply } from '../utils/messages.js';
import { getBrandImage } from '../utils/branding.js';

const startedAt = Date.now();

export const generalCommands = [
  {
    name: 'menu',
    aliases: ['help'],
    async execute(ctx, args) {
      const settings = await getAllSettings();
      const requested = args.join(' ').trim().toLowerCase();
      const sectionAliases = {
        'group admin': 'group',
        groupadmin: 'group'
      };
      const section = sectionAliases[requested] || requested;
      const sections = ['owner', 'automation', 'group', 'media', 'ai'];
      const needsGroupRole = !section || section === 'group';
      const groupAdmin = ctx.isOwner || (ctx.isGroup && needsGroupRole && await isGroupAdmin(ctx));
      let text;

      if (!section) {
        const available = [
          ...(ctx.isOwner ? ['👑 Owner', '⚡ Automation'] : []),
          ...(groupAdmin ? ['🛡️ Group admin'] : []),
          '🎨 Media',
          '🧠 AI'
        ];
        const role = ctx.isOwner ? 'Owner' : groupAdmin ? 'Group admin' : 'Member';
        text = [
          `✦ *${config.appName}*`,
          `A WhatsApp assistant by *${config.ownerName}*`,
          `◈ Role: *${role}*  ·  Mode: *${settings.mode}*`,
          `⏱ Uptime: ${formatDuration(Date.now() - startedAt)}`,
          '',
          `Use the menu below to open a section. Commands start with *${config.prefix}*.`
        ].join('\n');
        await ctx.sock.sendMessage(ctx.chat, {
          image: await getBrandImage(),
          caption: text
        }, { quoted: ctx.msg });
        await ctx.sock.sendMessage(ctx.chat, {
          list: {
            title: `${config.appName} menus`,
            body: 'Choose a section to see its commands.',
            buttonText: 'Open menu',
            footer: 'Select one section',
            sections: [{
              title: 'Available sections',
              rows: available.map((item) => {
                const sectionId = item.includes('Owner') ? 'owner'
                  : item.includes('Automation') ? 'automation'
                    : item.includes('Group') ? 'group'
                      : item.includes('Media') ? 'media' : 'ai';
                return {
                  id: `${config.prefix}menu ${sectionId}`,
                  title: item,
                  description: `${config.prefix}menu ${sectionId}`
                };
              })
            }]
          }
        }, { quoted: ctx.msg });
        return;
      } else if (!sections.includes(section)) {
        return reply(ctx, `Choose: ${config.prefix}menu owner|automation|group|media|ai`);
      } else if ((section === 'owner' || section === 'automation') && !ctx.isOwner) {
        return reply(ctx, '🔒 This menu is available to the bot owner only.');
      } else if (section === 'group' && !groupAdmin) {
        return reply(ctx, '🔒 The group menu is available to group admins.');
      } else {
        text = buildSubmenu(section);
      }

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

function buildSubmenu(section) {
  const prefix = config.prefix;
  const menus = {
    owner: [
      '👑 *OWNER · ACCOUNT*',
      `${prefix}settings · ${prefix}mode public|private`,
      `${prefix}setpp (reply to an image) · ${prefix}setname`,
      `${prefix}setbio · ${prefix}block · ${prefix}unblock`,
      '',
      'Profile, access mode, and account controls are owner-only.'
    ],
    automation: [
      '⚡ *AUTOMATION · OWNER*',
      `${prefix}autostatus on|off · ${prefix}autolike on|off [emoji]`,
      `${prefix}alwaysonline on|off · ${prefix}autotyping on|off`,
      `${prefix}autorecording on|off · ${prefix}autoreply on|off`,
      `${prefix}aichat on|off · ${prefix}away [message|off]`,
      `${prefix}autoreplyadd trigger|reply · ${prefix}autoreplydel trigger`,
      '',
      `Full settings: ${prefix}settings`
    ],
    group: [
      '🛡️ *GROUP ADMIN*',
      `${prefix}antilink off|warn|kick · ${prefix}badwords add|remove|list`,
      `${prefix}welcome on|off · ${prefix}setwelcome text`,
      `${prefix}kick · ${prefix}add · ${prefix}promote · ${prefix}demote`,
      `${prefix}mute · ${prefix}unmute · ${prefix}tagall · ${prefix}hidetag`,
      `${prefix}revoke · ${prefix}invite`,
      '',
      'Moderation actions require the bot to be a group admin.'
    ],
    media: [
      '🎨 *MEDIA & TOOLS*',
      `${prefix}sticker / ${prefix}s (reply to an image or clip)`,
      `${prefix}toimg (reply to a sticker) · ${prefix}tts text`,
      `${prefix}play search terms · ${prefix}song search terms`,
      `${prefix}video search terms · ${prefix}weather city`,
      '',
      'Music and video open YouTube search results; no media is downloaded.'
    ],
    ai: [
      '🧠 *AI*',
      `${prefix}ai your question · ${prefix}gpt your question`,
      `${prefix}aichat on|off (owner · automatic replies)`,
      '',
      'AI commands need an AI_API_KEY configured by the bot owner.'
    ]
  };
  return menus[section].join('\n');
}

async function isGroupAdmin(ctx) {
  const metadata = ctx.groupMetadata || await ctx.sock.groupMetadata(ctx.chat);
  const participant = metadata.participants.find((item) =>
    normalizeJid(item.id) === normalizeJid(ctx.sender)
  );
  return Boolean(participant?.admin);
}

function formatDuration(ms) {
  const seconds = Math.floor(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours}h ${minutes}m ${seconds % 60}s`;
}