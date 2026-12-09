import fs from 'node:fs';
import path from 'node:path';
import type { Readable } from 'node:stream';
import type { ConfigFiles } from '../config/files.js';
import { receive } from '../data/archives.js';
import { extract } from '../data/tar.js';
import { HttpError } from '../errors.js';
import { missionPath } from '../server/layout.js';
import { messageOf } from '../shared/format.js';
import type { MapData, MapInfo, UploadedTiles } from '../shared/types.js';
import { isMapId, MAPS, mapOfMission, type MapId } from './maps.js';
import { isInGrid, readMapPackage, type MapPackage } from './package.js';
import { EFFECT_AREAS_FILE, EVENT_SPAWNS_FILE, parseEffectAreas, parseEventSpawns, parseSpawnPoints, SPAWN_POINTS_FILE } from './spawns.js';

/** The largest map package that is received; the four maps of the game take 27 to 60 MB each. */
const MAX_UPLOAD_BYTES = 512 * 1024 ** 2;
/** Work folders of an upload that was interrupted, in the folder of the maps */
const WORK_PREFIX = '.tmp-';
const META = 'meta.json';

/** A tile as it is kept. */
export interface Tile {
  type: string;
  body: Buffer;
}

/** What is known of a map's tiles kept on the manager: their picture type and the deepest level they go to. */
interface SavedTiles {
  type: string;
  maxZoom: number;
}

/** The tiles of a map as they are kept now; `version` changes with every upload. */
interface KeptTiles extends SavedTiles {
  version: number;
}

/**
 * The map of the current mission: its size, what the mission's spawn files place on it, and its
 * picture tiles. The tiles come from map packages an operator uploads; each is unpacked into the
 * manager's own folder, one folder for each map, and the browser asks the manager for them.
 */
export class MapService {
  private uploading = false;

  constructor(
    private readonly files: ConfigFiles,
    private readonly mission: () => string,
    /** Where tiles are kept: one folder for each map */
    private readonly dir: string,
  ) {
    if (fs.existsSync(dir)) {
      for (const entry of fs.readdirSync(dir)) {
        if (entry.startsWith(WORK_PREFIX)) fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
      }
    }
  }

  private folder(map: MapId): string {
    return path.join(this.dir, map);
  }

  private tileFile(map: MapId, z: number, x: number, y: number): string {
    return path.join(this.folder(map), String(z), String(x), `${y}.tile`);
  }

  private saved(map: MapId): KeptTiles | null {
    try {
      const file = path.join(this.folder(map), META);
      const meta: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
      const { type, maxZoom } = meta as Partial<SavedTiles>;
      if (typeof type === 'string' && Number.isInteger(maxZoom)) return { type, maxZoom: maxZoom!, version: Math.trunc(fs.statSync(file).mtimeMs) };
    } catch {
      // No tiles kept yet, or a file that is not ours.
    }
    return null;
  }

  info(): MapInfo {
    const mission = this.mission();
    const id = mapOfMission(mission);
    const kept = id && this.saved(id);
    return { mission, map: id && { id, ...MAPS[id] }, tiles: kept ? { maxZoom: kept.maxZoom, version: kept.version } : null };
  }

  /** The positions in the mission's spawn files. A file that is missing or broken is named in `problems` and leaves its part empty. */
  data(): MapData {
    const mission = this.mission();
    if (mapOfMission(mission) === null) throw new HttpError(404, `${mission} is not a mission of a map the manager knows`);
    const data: MapData = { spawnPoints: [], events: [], areas: [], problems: [] };
    const read = <T>(file: string, parse: (text: string) => T[], into: T[]) => {
      const text = this.files.text(missionPath(mission, file));
      if (text === null) {
        data.problems.push(`${file} is missing`);
        return;
      }
      try {
        into.push(...parse(text));
      } catch (error) {
        data.problems.push(messageOf(error));
      }
    };
    read(SPAWN_POINTS_FILE, parseSpawnPoints, data.spawnPoints);
    read(EVENT_SPAWNS_FILE, parseEventSpawns, data.events);
    read(EFFECT_AREAS_FILE, parseEffectAreas, data.areas);
    return data;
  }

  /** One tile of a map; null where the map has none there. Throws 404 for a map without tiles. */
  tile(map: string, z: number, x: number, y: number): Tile | null {
    if (!isMapId(map)) throw new HttpError(404, 'Unknown map');
    const known = this.saved(map);
    if (!known) throw new HttpError(404, 'No tiles of this map are uploaded');
    if (!isInGrid(known.maxZoom, z, x, y)) return null;
    try {
      return { type: known.type, body: fs.readFileSync(this.tileFile(map, z, x, y)) };
    } catch {
      return null;
    }
  }

  /**
   * Takes a map package, a `.tar.gz` of the tiles of one map (see `readMapPackage`), and replaces
   * the tiles kept for that map with them. A package that is not valid changes nothing.
   */
  async upload(stream: Readable): Promise<UploadedTiles> {
    if (this.uploading) throw new HttpError(409, 'A map package is being unpacked; try again once it is done');
    this.uploading = true;
    let work: string | undefined;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      work = fs.mkdtempSync(path.join(this.dir, WORK_PREFIX));
      const archive = path.join(work, 'package.tar.gz');
      await receive(stream, archive, MAX_UPLOAD_BYTES);
      const unpacked = path.join(work, 'tiles');
      let read: MapPackage;
      try {
        read = await readMapPackage(archive);
        fs.mkdirSync(unpacked);
        await extract(archive, unpacked);
      } catch (error) {
        throw new HttpError(400, `Not a valid map package: ${messageOf(error)}`);
      }
      const { tiles, meta } = read;
      // Kept under one name, whatever the extension in the package.
      for (const tile of tiles) fs.renameSync(path.join(unpacked, tile), path.join(unpacked, tile.replace(/\.[^./]+$/, '.tile')));
      const saved: SavedTiles = { type: meta.type, maxZoom: meta.maxZoom };
      fs.writeFileSync(path.join(unpacked, META), JSON.stringify(saved));

      // The new tiles take the old ones' place; the old are put back if that fails.
      const folder = this.folder(meta.map);
      const old = path.join(work, 'old');
      if (fs.existsSync(folder)) fs.renameSync(folder, old);
      try {
        fs.renameSync(unpacked, folder);
      } catch (error) {
        if (fs.existsSync(old)) fs.renameSync(old, folder);
        throw error;
      }
      return { map: meta.map, tiles: tiles.length, maxZoom: meta.maxZoom };
    } finally {
      if (work) fs.rmSync(work, { recursive: true, force: true });
      this.uploading = false;
    }
  }
}
