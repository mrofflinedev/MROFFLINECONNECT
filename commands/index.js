import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const commandMap = new Map();

function registerList(list, source) {
  if (!Array.isArray(list)) return;
  for (const cmd of list) {
    if (!cmd?.name || typeof cmd.execute !== 'function') continue;
    commandMap.set(cmd.name.toLowerCase(), cmd);
    if (Array.isArray(cmd.aliases)) {
      for (const alias of cmd.aliases) commandMap.set(alias.toLowerCase(), cmd);
    }
  }
  console.log(`✅ Loaded ${list.length} commands from ${source}`);
}

const files = fs.readdirSync(__dirname).filter(f => f.endsWith('.js') && f !== 'index.js');

for (const file of files) {
  try {
    const mod = await import(`./${file}`);
    let found = false;
    for (const [key, value] of Object.entries(mod)) {
      if (Array.isArray(value)) {
        registerList(value, `${file}:${key}`);
        found = true;
      } else if (value instanceof Map) {
        for (const [k, v] of value.entries()) commandMap.set(k.toLowerCase(), v);
        console.log(`✅ Loaded Map from ${file}:${key} (${value.size})`);
        found = true;
      }
    }
    if (mod.default && Array.isArray(mod.default)) {
      registerList(mod.default, `${file}:default`);
      found = true;
    }
    if (!found) console.log(`⚠️ ${file} exported no command list, skipped`);
  } catch (e) {
    console.log(`❌ Failed to load ${file}: ${e.message}`);
  }
}

console.log(`✅ TOTAL commands: ${commandMap.size} - ${Array.from(commandMap.keys()).join(', ')}`);

export default commandMap;