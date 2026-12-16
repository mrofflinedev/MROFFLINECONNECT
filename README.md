# MROFFLINECONNECT

MROFFLINECONNECT is an ES-module Node.js WhatsApp personal-account bot built with Baileys. MongoDB Atlas stores Baileys credentials and encryption keys, bot settings, group settings, warning counts, and a seven-day deleted-message cache. Express serves `/` and `/health` for deployment health checks.

> Baileys is an unofficial WhatsApp Web client and is not affiliated with WhatsApp. Automated use can violate WhatsApp's terms and may result in account restrictions. Use only with an account you control and with the consent of people whose messages or media may be processed. Anti-view-once and anti-delete features can expose content a sender expected to be temporary; they are disabled by default and forward recovered content only to the configured owner.

## Requirements

- Node.js 22.22.2+, 24.15.0+, or 26+ (Node 24 LTS recommended).
- A MongoDB Atlas database.
- A WhatsApp account and its phone number in international format.

## Run locally

1. Copy `.env.example` to `.env`.
2. Set `MONGODB_URI`, `OWNER_NUMBER`, and `PHONE_NUMBER`. Use digits only for phone numbers, including the country code.
3. Optionally set AI, weather, and bot-prefix values.
4. Install and start:

   ```sh
   npm ci
   npm start
   ```

5. Read the one-time pairing code in the terminal and enter it on the phone at **WhatsApp → Linked devices → Link a device → Link with phone number instead**. If pairing codes are unavailable, scan the QR code printed in the terminal. The linked-device credentials are stored in MongoDB.
6. Confirm `http://localhost:3000/health` returns `MROFFLINECONNECT is Alive!`.

Do not publish `.env` or pairing codes. To unlink/re-pair after a logout, remove the bot's auth documents from the MongoDB `authdocuments` collection, then restart.

## Render deployment

1. Create a free MongoDB Atlas cluster. Create a database user with a strong password, allow the Render service to connect in Atlas Network Access (for a quick setup, use `0.0.0.0/0` and a unique password), and copy the Atlas connection string. Replace its placeholders and URL-encode special characters in the password.
2. In Render, create a **Web Service** connected to this repository. Use the Node runtime, build command `npm ci`, and start command `npm start`.
3. Add these environment variables in the Render dashboard:

   | Key | Value |
   | --- | --- |
   | `MONGODB_URI` | Atlas connection string |
   | `OWNER_NUMBER` | Owner phone number, digits with country code |
   | `PHONE_NUMBER` | WhatsApp number to pair, digits with country code |
   | `PREFIX` | Command prefix, default `.` |
   | `PORT` | Render supplies this automatically; the app defaults to `3000` locally |
   | `AUTO_PAIR` | `true` to request a pairing code |
   | `AI_API_KEY` | Optional key for an OpenAI-compatible chat-completions API |
   | `AI_API_URL` | Optional API endpoint; defaults to Groq's endpoint |
   | `AI_MODEL` | Optional model name; defaults to `llama-3.3-70b-versatile` |
   | `WEATHER_API_KEY` | Optional OpenWeatherMap key; without it, weather uses wttr.in |

4. Deploy and wait for `WhatsApp pairing code` in the Render logs. Enter the code on the phone as described above. If you do not set `PHONE_NUMBER`, use the QR fallback shown in logs.
5. Add an UptimeRobot HTTP(s) monitor for `https://<your-service>.onrender.com/health`.

MongoDB persistence survives process restarts and redeploys, so the linked-device credentials are retained. It cannot keep a live WhatsApp socket connected while the Render process is stopped or sleeping. Render free web services may sleep after inactivity; external pings may reduce sleep but do not guarantee continuous uptime. Choose an always-on Render instance (or another continuously running host) if the bot must stay online 24/7. After a sleep/restart, the service reconnects using the saved MongoDB auth state.

## Commands

Use the configured prefix (default `.`). `.menu` and `.help` show the command groups.

- **General:** `.alive`, `.ping`, `.owner`, `.jid`, `.mode public|private`, `.prefix <prefix>`, `.vv` (reply to a view-once message; owner only).
- **Account (owner only):** `.setpp`, `.setname <name>`, `.setbio <text>`, `.block`, `.unblock`.
- **Automation (owner only):** `.antiviewonce on|off`, `.antidelete on|off`, `.autostatus on|off`, `.autolike on|off [emoji]`, `.alwaysonline on|off`, `.autotyping on|off`, `.autorecording on|off`, `.autoreply on|off`, `.autoreply add <keyword>|<reply>`, `.aichat on|off`, `.away on|off`, `.antibadword on|off`, `.badword add|remove <word>`, `.badword list`.
- **Groups (group admins):** `.antilink on|off|warn|kick`, `.welcome on|off`, `.welcome text <message>` (supports `@user` and `@group`), `.kick`, `.add`, `.promote`, `.demote`, `.mute`, `.unmute`, `.tagall [text]`, `.hidetag [text]`, `.revoke`, `.invite`. Reply to a member or mention them for member actions.
- **Media and utilities:** `.sticker`/`.s`, `.toimg`, `.ai <prompt>`/`.gpt <prompt>`, `.play <song>`/`.song <song>`, `.video <YouTube search or URL>`, `.tts <text>`, `.weather <city>`.

The bot must be a group admin to delete messages, remove members, or change group messaging settings. Anti-link/anti-badword warnings and their cumulative counts are stored in MongoDB; `.antilink kick` removes a member immediately, while warning mode and blocked words remove them after three violations when the bot has permission. YouTube downloads are limited to 24 MB and use supported YouTube URLs/search results only. Respect content owners and platform terms.

## Environment variables

See `.env.example` for the complete variable list. `SESSION_ID` is retained as a compatibility placeholder; this build uses MongoDB-backed Baileys credentials rather than importing a session string. Never commit secrets, pairing codes, or MongoDB credentials.
