import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { BRIDGE_LIVE, BRIDGE_PROFILE, profilesDir } from '../server/layout.js';
import { battlEyeGuid } from '../players/ids.js';
import { STEAM64 } from '../shared/players.js';
import type { LivePlayer, LiveState } from '../shared/types.js';

/** The live file counts as stale when it has not been written for this long. */
export const STALE_MS = 10_000;
/** A file larger than this is not read: the mod's is a few KB. */
const MAX_BYTES = 1024 * 1024;

const finite = z.number().finite();

/** `live.json` as the mod writes it. */
const liveFile = z.object({
  version: z.literal(1),
  players: z
    .array(z.object({ id: z.string().regex(STEAM64), x: finite, z: finite, speed: finite, health: finite, blood: finite, shock: finite }))
    .max(2000),
});

export interface Live {
  state: LiveState;
  /** The players the mod reports, by BattlEye GUID */
  players: Map<string, LivePlayer>;
}

/**
 * Reads the file the bridge mod rewrites in the game's profiles/ folder. Read when asked, only
 * when the file has changed since, so asking often costs one `stat`. The mod rewrites the file in
 * place, so a read can catch it half written: that read changes nothing, the players of the one
 * before stay until a whole file is read.
 */
export class LiveData {
  private readonly file: string;
  /** The run the cache below belongs to: players from an earlier run are never shown */
  private run: string | null = null;
  /** The file as last looked at, by modification time and size, read or not */
  private seen = '';
  /** The last whole file: its players and when it was written; null before one was read in this run */
  private snapshot: { players: Map<string, LivePlayer>; writtenAt: number } | null = null;

  constructor(
    serverDir: string,
    private readonly now: () => number = Date.now,
  ) {
    this.file = path.join(profilesDir(serverDir), BRIDGE_PROFILE, BRIDGE_LIVE);
  }

  /** `startedAt`: when the running server started, null while it is stopped; a file from before is not this run's. */
  read(enabled: boolean, startedAt: string | null): Live {
    const none = (state: LiveState): Live => ({ state, players: new Map() });
    if (startedAt !== this.run) {
      this.run = startedAt;
      this.seen = '';
      this.snapshot = null;
    }
    if (!enabled) return none('off');
    const stat = fs.statSync(this.file, { throwIfNoEntry: false });
    if (!stat || startedAt === null || stat.mtimeMs < Date.parse(startedAt) || stat.size > MAX_BYTES) return none('waiting');
    const version = `${stat.mtimeMs}:${stat.size}`;
    if (version !== this.seen) {
      this.seen = version;
      this.load(stat.mtimeMs);
    }
    if (!this.snapshot) return none('waiting');
    // From the last whole file: a file that keeps failing to read does not keep old players current.
    return { state: this.now() - this.snapshot.writtenAt > STALE_MS ? 'stale' : 'receiving', players: this.snapshot.players };
  }

  private load(writtenAt: number): void {
    try {
      const { players } = liveFile.parse(JSON.parse(fs.readFileSync(this.file, 'utf8')));
      this.snapshot = { players: new Map(players.map(({ id, ...rest }) => [battlEyeGuid(id), { steam64: id, ...rest }])), writtenAt };
    } catch {
      // Half written, or not the mod's file: the last whole one stands.
    }
  }
}
