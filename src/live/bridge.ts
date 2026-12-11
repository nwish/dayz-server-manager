import fs from 'node:fs';
import path from 'node:path';
import { writeAtomic } from '../atomic.js';
import { BRIDGE_CONFIG } from '../server/layout.js';
import { BRIDGE_MOD_NAME } from '../shared/mods.js';
import type { ModRef } from '../shared/types.js';
import { bridgeFolder } from './live.js';

/** The bridge mod as the server mirrors it: `@dzmbridge`, from the manager's own bundle. */
export const BRIDGE_MOD: ModRef = { id: BRIDGE_MOD_NAME, name: BRIDGE_MOD_NAME, title: 'Live data bridge' };

/** How often the mod writes its file, in seconds. */
const INTERVAL_SECONDS = 1;

/**
 * Tells the mod to run; the mod does nothing without this file. False when the mod's folder is a
 * link or a file instead of a folder: the game can plant those, and the manager writes through none.
 */
export function writeBridgeConfig(serverDir: string): boolean {
  const folder = bridgeFolder(serverDir, true);
  if (!folder) return false;
  writeAtomic(path.join(folder, BRIDGE_CONFIG), JSON.stringify({ enabled: true, intervalSeconds: INTERVAL_SECONDS }));
  return true;
}

/** The build of the mod the manager brings, as the build wrote it next to the mod; null when this build of the manager has none. */
export function bundledBuild(bridgeDir: string): string | null {
  try {
    const build = fs.readFileSync(path.join(bridgeDir, 'version.txt'), 'utf8').trim();
    return /^[0-9a-f]{12}$/.test(build) ? build : null;
  } catch {
    return null;
  }
}
