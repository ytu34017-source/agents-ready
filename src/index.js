import fs from 'node:fs';

import { checkAgentsContent, checkRepository } from './check.js';
import { collectShellBlocks, lintCommands } from './commands.js';
import {
  detectLayout,
  detectNodePackageManager,
  detectRepository,
  parseMakeTargets,
} from './detect.js';
import {
  END_MARKER,
  START_MARKER,
  extractManagedBlock,
  renderAgentsFile,
  renderManagedBlock,
  replaceManagedBlock,
} from './render.js';

const packageJson = JSON.parse(
  fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);

export const version = packageJson.version;

export {
  collectShellBlocks,
  checkAgentsContent,
  checkRepository,
  detectLayout,
  detectNodePackageManager,
  detectRepository,
  END_MARKER,
  extractManagedBlock,
  lintCommands,
  parseMakeTargets,
  renderAgentsFile,
  renderManagedBlock,
  replaceManagedBlock,
  START_MARKER,
};
