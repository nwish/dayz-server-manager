import fs from 'node:fs';
import path from 'node:path';
import { writeAtomic } from '../atomic.js';
import { profilesDir } from '../server/layout.js';
import type { ModRef } from '../shared/types.js';
import { BRIDGE_CONFIG, BRIDGE_PROFILE } from './live.js';

/** The bridge mod as the server mirrors it: `@dzmbridge`, from the manager's own bundle. */
export const BRIDGE_MOD: ModRef = { id: 'dzmbridge', name: 'dzmbridge', title: 'Live data bridge' };

/** How often the mod writes its file, in seconds. */
const INTERVAL_SECONDS = 1;

/** Tells the mod to run; the mod does nothing without this file. */
export function writeBridgeConfig(serverDir: string): void {
  const dir = path.join(profilesDir(serverDir), BRIDGE_PROFILE);
  fs.mkdirSync(dir, { recursive: true });
  writeAtomic(path.join(dir, BRIDGE_CONFIG), JSON.stringify({ enabled: true, intervalSeconds: INTERVAL_SECONDS }));
}
