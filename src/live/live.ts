import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { READ_FLAGS } from '../logfiles.js';
import { battlEyeGuid } from '../players/ids.js';
import { BRIDGE_LIVE, BRIDGE_PROFILE, PROFILES } from '../server/layout.js';
import { STEAM64 } from '../shared/players.js';
import { LIVE_BODY_ZONES, LIVE_EFFECTS, type LiveDetails, type LivePlayer, type LiveRaw, type LiveState, type LiveWorld } from '../shared/types.js';

/** The live file counts as stale when it has not been written for this long, or lies this far in the future. */
export const STALE_MS = 10_000;
/** A file larger than this is not read: the mod's is a few KB. */
const MAX_BYTES = 1024 * 1024;
/** Open without waiting: a pipe planted in the file's place must not block the manager. */
const OPEN_FLAGS = READ_FLAGS | (fs.constants.O_NONBLOCK ?? 0);

const coordinate = z.number().min(-1e6).max(1e6);
const reading = z.number().min(0).max(1e5);

/** One player of `live.json`. */
const livePlayer = z.object({ id: z.string().regex(STEAM64), x: coordinate, z: coordinate, speed: z.number().min(0).max(1000), health: reading, blood: reading, shock: reading });

const percent = z.number().min(0).max(100);
const flag = z.union([z.literal(0), z.literal(1)]).transform((value) => value === 1);

/** The needs and condition of a player: judged apart from the row, so a mod that reports none still gives positions. */
const liveDetails = z.object({
  water: percent,
  energy: percent,
  stamina: percent,
  toxicity: percent,
  heat: z.number().min(-100).max(100),
  bleeding: z.number().int().min(0).max(100),
  brokenLegs: flag,
  unconscious: flag,
  hands: z
    .string()
    .regex(/^\w{1,100}$/)
    .optional(),
  effects: z.array(z.enum(LIVE_EFFECTS)).max(LIVE_EFFECTS.length),
  // Later additions to what the mod reports: absent from a mod of an earlier version.
  handsHealth: percent.optional(),
  ammo: z.number().int().min(0).max(10_000).optional(),
  chambered: flag.optional(),
  mounted: z
    .array(z.string().regex(/^\w{1,100}$/))
    .max(8)
    .optional(),
  heading: z.number().min(0).max(360).optional(),
  altitude: z.number().min(-1000).max(20_000).optional(),
  stance: z.number().int().min(-1).max(10).optional(),
  movement: z.number().int().min(-2).max(10).optional(),
  swimming: flag.optional(),
  inVehicle: flag.optional(),
  idle: z.number().min(0).max(1e8).optional(),
  indoors: flag.optional(),
  wet: flag.optional(),
  airTemp: z.number().min(-100).max(100).optional(),
  // Printable ASCII but quote and backslash: a place named in the map's config can hold any punctuation.
  place: z
    .string()
    .regex(/^[ !#-[\]-~]{1,80}$/)
    .optional(),
  placeDistance: z.number().int().min(0).max(1_000_000).optional(),
  zones: z.array(percent.nullable()).length(LIVE_BODY_ZONES.length).optional(),
});

/** The world block of `live.json`: judged apart from the players, so a bad one costs the Overview its card and nothing else. */
const liveWorld = z.object({
  fps: z.number().int().min(0).max(100_000),
  year: z.number().int().min(1).max(9999),
  month: z.number().int().min(1).max(12),
  day: z.number().int().min(1).max(31),
  hour: z.number().int().min(0).max(23),
  minute: z.number().int().min(0).max(59),
  night: flag,
  overcast: percent.optional(),
  fog: percent.optional(),
  rain: percent.optional(),
  snow: percent.optional(),
  windSpeed: z.number().min(0).max(1000).optional(),
  windHeading: z.number().min(0).max(360).optional(),
});

/** `live.json` as the mod writes it; its rows are judged one by one. */
const liveFile = z.object({ version: z.literal(1), build: z.string().max(64).optional(), world: z.unknown().optional(), players: z.array(z.unknown()).max(2000) });

export interface Live {
  state: LiveState;
  /** The players the mod reports, by BattlEye GUID */
  players: Map<string, LivePlayer>;
  /** The build of the mod that wrote the file, null for a mod that does not name it */
  build: string | null;
  /** The server and the world it simulates, null when the mod does not report them */
  world: LiveWorld | null;
}

/**
 * A folder of the server folder that is a real folder, made when `create` says so. The game can
 * create links in profiles/, and the manager follows none of them: null for a link or a file.
 */
export function plainFolder(folder: string, create = false): string | null {
  let stat = fs.lstatSync(folder, { throwIfNoEntry: false });
  if (!stat && create) {
    fs.mkdirSync(folder);
    stat = fs.lstatSync(folder);
  }
  return stat?.isDirectory() ? folder : null;
}

/** The mod's folder in profiles/, null unless it and profiles/ are real folders (made when `create` says so). */
export function bridgeFolder(serverDir: string, create = false): string | null {
  const profiles = plainFolder(path.join(serverDir, PROFILES), create);
  return profiles && plainFolder(path.join(profiles, BRIDGE_PROFILE), create);
}

/**
 * Reads the file the bridge mod rewrites in the game's profiles/ folder. Read when asked, only
 * when the file has changed since, so asking often costs one `open` and `fstat`. The mod rewrites
 * the file in place, so a read can catch it half written: that read changes nothing, the players of
 * the last whole file stay, and how current they are is judged by when that file was written. The
 * file is whatever the game side leaves there, so it is opened without following a link or
 * waiting for a writer, and never read past its size limit.
 */
export class LiveData {
  /** The run the cache below belongs to: players from an earlier run are never shown */
  private run: string | null = null;
  /** The file as last looked at, by modification time and size, read or not */
  private seen = '';
  /** The last whole file: its players and when it was written; null before one was read in this run */
  private snapshot: { players: Map<string, LivePlayer>; build: string | null; world: LiveWorld | null; writtenAt: number } | null = null;

  constructor(
    private readonly serverDir: string,
    private readonly now: () => number = Date.now,
  ) {}

  /** `startedAt`: when the running server started, null while it is stopped; a file from before is not this run's. */
  read(enabled: boolean, startedAt: string | null): Live {
    const none = (state: LiveState): Live => ({ state, players: new Map(), build: null, world: null });
    if (startedAt !== this.run) {
      this.run = startedAt;
      this.seen = '';
      this.snapshot = null;
    }
    if (!enabled) return none('off');
    if (startedAt === null) return none('waiting');
    try {
      this.look(Date.parse(startedAt));
    } catch {
      // Not there yet, a link, a pipe, no permission: no data, and never an error for whoever asks.
    }
    if (!this.snapshot) return none('waiting');
    const age = this.now() - this.snapshot.writtenAt;
    return { state: Math.abs(age) > STALE_MS ? 'stale' : 'receiving', players: this.snapshot.players, build: this.snapshot.build, world: this.snapshot.world };
  }

  /** Runs `use` on the file, opened without following a link; not at all when it is not there, not a file or beyond the size limit. */
  private withFile<T>(use: (handle: number, stat: fs.Stats) => T): T | undefined {
    const folder = bridgeFolder(this.serverDir);
    if (!folder) return undefined;
    const handle = fs.openSync(path.join(folder, BRIDGE_LIVE), OPEN_FLAGS);
    try {
      const stat = fs.fstatSync(handle);
      if (!stat.isFile() || stat.size > MAX_BYTES) return undefined;
      return use(handle, stat);
    } finally {
      fs.closeSync(handle);
    }
  }

  private look(startedAt: number): void {
    this.withFile((handle, stat) => {
      if (stat.mtimeMs < startedAt) return;
      const version = `${stat.mtimeMs}:${stat.size}`;
      if (version === this.seen) return;
      this.seen = version;
      this.load(readText(handle, stat.size), stat.mtimeMs);
    });
  }

  /** The file as it lies there, for looking at it; null when it is not there or not one this reader would read. */
  raw(): LiveRaw | null {
    try {
      return this.withFile((handle, stat) => ({ text: readText(handle, stat.size), modifiedAt: new Date(stat.mtimeMs).toISOString() })) ?? null;
    } catch {
      return null;
    }
  }

  private load(text: string, writtenAt: number): void {
    try {
      const { players, build, world } = liveFile.parse(JSON.parse(text));
      const rows = players.flatMap((row): [string, LivePlayer][] => {
        const player = livePlayer.safeParse(row);
        if (!player.success) return [];
        const { id, ...rest } = player.data;
        const details: LiveDetails | undefined = liveDetails.safeParse(row).data;
        return [[battlEyeGuid(id), { steam64: id, ...rest, ...(details && { details }) }]];
      });
      this.snapshot = { players: new Map(rows), build: build ?? null, world: liveWorld.safeParse(world).data ?? null, writtenAt };
    } catch {
      // Half written, or not the mod's file: the last whole one stands.
    }
  }
}

function readText(handle: number, size: number): string {
  const buffer = Buffer.alloc(size);
  return buffer.toString('utf8', 0, fs.readSync(handle, buffer, 0, size, 0));
}
