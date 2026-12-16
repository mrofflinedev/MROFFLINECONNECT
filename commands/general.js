import { mediaContent, downloadBuffer, quotedMessage, displayNumber } from '../utils/message.js';

const automationFlags = new Set([
  'antiviewonce', 'antidelete', 'autostatus', 'alwaysonline',
  'autotyping', 'autorecording', 'autoreply', 'aichat', 'away', 'antibadword'
]);

export async function handleGeneral(ctx) {
  const { sock, message, chat, sender, args, command, settings, isOwner, reply, updateSettings } = ctx;
  const onOff = args[0]?.toLowerCase();

  if (['menu', 'help'].includes(command)) {
    const uptime = Math.floor(process.uptime());
    const memory = Math.round(process.memoryUsage().rss / 1024 / 1024);
    return reply([
      '*MROFFLINECONNECT*',
      `Prefix: \`${settings.prefix}\` | Mode: *${settings.mode}*`,
      `Uptime: ${Math.floor(uptime / 3600)}h ${Math.floor((uptime % 3600) / 60)}m | RAM: ${memory} MB`,
      '',
      '*General:* .alive .ping .owner .jid .vv',
      '*Account:* .setpp .setname .setbio .block .unblock',
      '*Automation:* .antiviewonce .antidelete .autostatus .autolike .alwaysonline .autotyping .autorecording .autoreply .aichat .away .antibadword',
      '*Groups:* .antilink .badword .welcome .kick .add .promote .demote .mute .unmute .tagall .hidetag .revoke .invite',
      '*Media & tools:* .sticker .toimg .ai .play .song .video .tts .weather',
      '',
      'Toggle owner automations with `on` or `off`.'
    ].join('\n'));
  }

  if (['alive', 'ping'].includes(command)) {
    const sentAt = Number(message.messageTimestamp || 0) * 1000;
    const latency = sentAt ? Math.max(0, Date.now() - sentAt) : 0;
    const automations = [
      ['anti-view-once', settings.antiviewonce],
      ['anti-delete', settings.antidelete],
      ['auto-status', settings.autostatus],
      ['auto-like', settings.autolike],
      ['always-online', settings.alwaysonline],
      ['auto-typing', settings.autotyping],
      ['auto-recording', settings.autorecording],
      ['auto-reply', settings.autoreply],
      ['AI chat', settings.aichat],
      ['away', settings.away],
      ['anti-badword', settings.antibadword]
    ].filter(([, enabled]) => enabled).map(([name]) => name);
    await reply(`MROFFLINECONNECT is Alive!\nMessage latency: ${latency} ms\nUptime: ${Math.floor(process.uptime())} seconds\nMode: ${settings.mode}\nActive automations: ${automations.join(', ') || 'none'}`);
    return;
  }

  if (command === 'owner') {
    const number = displayNumber(ctx.ownerJid);
    const vcard = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:MROFFLINECONNECT Owner',
      `TEL;type=CELL;type=VOICE;waid=${number}:+${number}`,
      'END:VCARD'
    ].join('\n');
    return sock.sendMessage(chat, {
      contacts: { displayName: 'MROFFLINECONNECT Owner', contacts: [{ vcard }] }
    }, { quoted: message });
  }

  if (command === 'jid') {
    const target = ctx.quoted?.key?.participant || ctx.quoted?.key?.remoteJid || ctx.mentions[0] || chat;
    return reply(target);
  }

  if (command === 'mode') {
    if (!isOwner) return reply('Only the owner can change command mode.');
    const mode = onOff;
    if (!['public', 'private'].includes(mode)) return reply(`Usage: ${settings.prefix}mode public|private`);
    await updateSettings({ mode });
    return reply(`Command mode set to ${mode}.`);
  }

  if (command === 'autoreply' && args[0] === 'add') {
    if (!isOwner) return reply('Only the owner can change auto-replies.');
    const pair = args.slice(1).join(' ').split('|');
    const keyword = pair[0]?.trim().toLowerCase();
    const response = pair.slice(1).join('|').trim();
    if (!keyword || !response) return reply(`Usage: ${settings.prefix}autoreply add <keyword>|<response>`);
    if (keyword.length > 80 || response.length > 500) return reply('Keyword or reply is too long.');
    await updateSettings({ replies: { ...settings.replies, [keyword]: response } });
    return reply(`Auto-reply added for "${keyword}".`);
  }

  if (command === 'away' && args[0] && !['on', 'off'].includes(onOff)) {
    if (!isOwner) return reply('Only the owner can configure away mode.');
    const awayMessage = args.join(' ').slice(0, 500);
    await updateSettings({ away: true, awayMessage });
    return reply('Away mode enabled with the supplied message.');
  }

  if (automationFlags.has(command) || command === 'autolike') {
    if (!isOwner) return reply('Only the owner can change automation settings.');
    if (command === 'autolike' && onOff === 'on') {
      const emoji = args[1] || settings.likeEmoji || '💚';
      await updateSettings({ autolike: true, likeEmoji: emoji });
      return reply(`Auto-like enabled (${emoji}).`);
    }
    if (!['on', 'off'].includes(onOff)) return reply(`Usage: ${settings.prefix}${command} on|off`);
    if (command === 'antibadword') {
      await updateSettings({ antibadword: onOff === 'on' });
    } else {
      await updateSettings({ [command]: onOff === 'on' });
    }
    if (command === 'alwaysonline') {
      await sock.sendPresenceUpdate(onOff === 'on' ? 'available' : 'unavailable').catch(() => {});
    }
    return reply(`${command} ${onOff === 'on' ? 'enabled' : 'disabled'}.`);
  }

  if (command === 'prefix') {
    if (!isOwner) return reply('Only the owner can change the prefix.');
    const prefix = args[0];
    if (!prefix || !/^\S{1,4}$/.test(prefix)) return reply(`Usage: ${settings.prefix}prefix <1–4 non-space characters>`);
    await updateSettings({ prefix });
    return reply(`Command prefix changed to ${prefix}`);
  }

  if (command === 'vv') {
    if (!isOwner) return reply('This command is owner-only.');
    const quoted = ctx.quoted;
    if (!quoted || !mediaContent(quoted)) return reply('Reply to a view-once image, video, or audio message.');
    try {
      const buffer = await downloadBuffer(sock, quoted);
      const media = mediaContent(quoted);
      const caption = media.data.caption || '';
      const type = media.type === 'imageMessage' ? 'image'
        : media.type === 'videoMessage' ? 'video'
          : media.type === 'audioMessage' ? 'audio' : 'document';
      const payload = { [type]: buffer, mimetype: media.data.mimetype, caption };
      return sock.sendMessage(chat, payload, { quoted: message });
    } catch (error) {
      return reply(`Could not retrieve that message: ${error.message}`);
    }
  }

  if (command === 'badword') {
    if (!isOwner) return reply('Only the owner can configure the blocked-word list.');
    const action = args[0]?.toLowerCase();
    const word = args.slice(1).join(' ').trim().toLowerCase();
    const badWords = [...(settings.badWords || [])];
    if (action === 'list') return reply(badWords.length ? badWords.join(', ') : 'No blocked words configured.');
    if (!['add', 'remove'].includes(action) || !word) {
      return reply(`Usage: ${settings.prefix}badword add|remove <word> or .badword list`);
    }
    if (word.length > 80) return reply('Blocked words must be 80 characters or fewer.');
    const next = action === 'add'
      ? [...new Set([...badWords, word])]
      : badWords.filter(entry => entry !== word);
    await updateSettings({ badWords: next });
    return reply(`Blocked word ${action === 'add' ? 'added' : 'removed'}.`);
  }

  return undefined;
}
