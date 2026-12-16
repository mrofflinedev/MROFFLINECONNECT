import { accountCommands } from './account.js';
import { automationCommands } from './automation.js';
import { generalCommands } from './general.js';
import { groupCommands } from './group.js';
import { mediaCommands } from './media.js';

const allCommands = [
  ...generalCommands,
  ...accountCommands,
  ...automationCommands,
  ...groupCommands,
  ...mediaCommands
];

export const commandMap = new Map();
for (const command of allCommands) {
  for (const name of [command.name, ...(command.aliases || [])]) {
    commandMap.set(name, command);
  }
}
