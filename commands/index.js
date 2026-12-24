// ===== IMPORTS - all command groups =====
import { generalCommands } from './general.js';
import { automationCommands } from './automation.js';
import { groupCommands } from './group.js';
import { ownerCommands } from './owner.js';
import { aiCommands } from './ai.js';
import { mediaCommands } from './media.js';

// ===== BUILD MAP =====
export const commandMap = new Map();

const allCommands = [
  ...generalCommands,
  ...automationCommands,
  ...groupCommands,
  ...ownerCommands,
  ...aiCommands,
  ...mediaCommands, // ← song, tiktok, sticker, grey, blur, etc.
];

for (const cmd of allCommands) {
  if (!cmd?.name || typeof cmd.execute !== 'function') {
    console.log(`⚠️ Skipping invalid command:`, cmd?.name);
    continue;
  }
  commandMap.set(cmd.name.toLowerCase(), cmd);
  // Support aliases if any command defines them
  if (Array.isArray(cmd.aliases)) {
    for (const alias of cmd.aliases) {
      commandMap.set(alias.toLowerCase(), cmd);
    }
  }
}

console.log(`✅ Loaded ${commandMap.size} commands: ${Array.from(commandMap.keys()).join(', ')}`);

export default commandMap;