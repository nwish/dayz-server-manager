import fs from 'node:fs';
import path from 'node:path';
import { tempName } from '../atomic.js';
import type { ConfigFiles } from '../config/files.js';
import { HttpError } from '../errors.js';
import type { Fetch } from '../fetch.js';
import { missionPath } from '../server/layout.js';
import { messageOf } from '../shared/format.js';
import type { MapData, MapInfo, TileDownload } from '../shared/types.js';
import { isMapId, MAPS, mapOfMission, type MapId } from './maps.js';
import { EFFECT_AREAS_FILE, EVENT_SPAWNS_FILE, parseEffectAreas, parseEventSpawns, parseSpawnPoints, SPAWN_POINTS_FILE } from './spawns.js';
import { tileUrl, type MapTiles } from './tiles.js';

/** A tile is a small picture; anything larger is not one. */
const MAX_TILE_BYTES = 2 * 1024 * 1024;
const TILE_TIMEOUT_MS = 10_000;
/** Tiles asked of the tile source at the same time while a map is downloaded */
const DOWNLOAD_CONCURRENCY = 8;
/** A download stops when this many tiles in a row could not be fetched: the source is down or the template is wrong. */
const DOWNLOAD_FAILURE_LIMIT = 10;

/** A tile as the tile source answered it. */
export interface Tile {
  type: string;
  body: Buffer;
}

/** What is known of a map's tiles saved on the manager: their picture type and the deepest level they go to. */
interface SavedTiles {
  type: string;
  maxZoom: number;
  /** A download ran through and found every tile */
  complete: boolean;
}

const META = 'meta.json';

/** The number of tiles of a square world with `maxZoom` + 1 levels: level `z` has 4^z. */
const tileCount = (maxZoom: number) => (4 ** (maxZoom + 1) - 1) / 3;

/** Every tile of every level up to `maxZoom`, coarse levels first. */
function* allTiles(maxZoom: number): Generator<[number, number, number]> {
  for (let z = 0; z <= maxZoom; z++) {
    for (let x = 0; x < 2 ** z; x++) for (let y = 0; y < 2 ** z; y++) yield [z, x, y];
  }
}

const idle = (): TileDownload => ({ state: 'idle', map: null, done: 0, total: 0, missing: 0, failed: 0, error: null });

/**
 * The map of the current mission: its size, what the mission's spawn files place on it, and its
 * picture tiles. Tiles are served from the manager's own folder. Where one is not there yet, it is
 * fetched from the tile source the operator configured and kept, so the browser only ever talks to
 * the manager and a map once seen is there without the source; a whole map can be downloaded in one go.
 */
export class MapService {
  private download: TileDownload = idle();
  private stopDownload: AbortController | null = null;

  constructor(
    private readonly files: ConfigFiles,
    private readonly mission: () => string,
    /** Where tiles come from, null for none */
    private readonly source: MapTiles | null,
    /** Where tiles are kept: one folder for each map */
    private readonly dir: string,
    private readonly fetchFn: Fetch = (url, init) => fetch(url, init),
  ) {}

  private folder(map: MapId): string {
    return path.join(this.dir, map);
  }

  private tileFile(map: MapId, z: number, x: number, y: number): string {
    return path.join(this.folder(map), String(z), String(x), `${y}.tile`);
  }

  private saved(map: MapId): SavedTiles | null {
    try {
      const meta: unknown = JSON.parse(fs.readFileSync(path.join(this.folder(map), META), 'utf8'));
      const { type, maxZoom, complete } = meta as Partial<SavedTiles>;
      if (typeof type === 'string' && Number.isInteger(maxZoom) && typeof complete === 'boolean') return { type, maxZoom: maxZoom!, complete };
    } catch {
      // No tiles kept yet, or a file that is not ours.
    }
    return null;
  }

  private remember(map: MapId, meta: SavedTiles): void {
    const file = path.join(this.folder(map), META);
    const temp = tempName(file);
    fs.mkdirSync(this.folder(map), { recursive: true });
    fs.writeFileSync(temp, JSON.stringify(meta));
    fs.renameSync(temp, file);
  }

  /** The deepest level of a map's tiles: the tile source's setting, else what was saved. Null without tiles. */
  private maxZoomOf(map: MapId): number | null {
    return this.source?.maxZoom ?? this.saved(map)?.maxZoom ?? null;
  }

  info(): MapInfo {
    const mission = this.mission();
    const id = mapOfMission(mission);
    const maxZoom = id && this.maxZoomOf(id);
    const kept = id && this.saved(id);
    return {
      mission,
      map: id && { id, ...MAPS[id] },
      tiles: maxZoom === null || maxZoom === undefined ? null : { maxZoom },
      source: this.source !== null,
      saved: kept ? (kept.complete ? 'all' : 'some') : 'none',
    };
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

  /** One tile from the source, null where the source has none. Throws 502 when the source fails. */
  private async fetchTile(map: MapId, z: number, x: number, y: number): Promise<Tile | null> {
    if (!this.source) throw new HttpError(404, 'No tile source is set');
    let response: Response;
    try {
      response = await this.fetchFn(tileUrl(this.source, map, z, x, y), { signal: AbortSignal.timeout(TILE_TIMEOUT_MS) });
    } catch (error) {
      throw new HttpError(502, `The tile source did not answer: ${messageOf(error)}`);
    }
    if (response.status === 404) return null;
    if (!response.ok) throw new HttpError(502, `The tile source answered ${response.status}`);
    const type = response.headers.get('content-type') ?? '';
    if (!type.startsWith('image/')) throw new HttpError(502, 'The tile source did not answer with a picture');
    const body = Buffer.from(await response.arrayBuffer());
    if (body.length > MAX_TILE_BYTES) throw new HttpError(502, 'The tile source answered with a file that is too large for a tile');
    return { type, body };
  }

  /** Keeps a tile, and what is needed to serve it again. */
  private keep(map: MapId, z: number, x: number, y: number, tile: Tile): void {
    const file = this.tileFile(map, z, x, y);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = tempName(file);
    try {
      fs.writeFileSync(temp, tile.body);
      fs.renameSync(temp, file);
    } finally {
      fs.rmSync(temp, { force: true });
    }
    const maxZoom = this.maxZoomOf(map)!;
    const known = this.saved(map);
    if (known?.type !== tile.type || known.maxZoom !== maxZoom) this.remember(map, { type: tile.type, maxZoom, complete: false });
  }

  private local(map: MapId, z: number, x: number, y: number): Tile | null {
    const known = this.saved(map);
    if (!known) return null;
    try {
      return { type: known.type, body: fs.readFileSync(this.tileFile(map, z, x, y)) };
    } catch {
      return null;
    }
  }

  /** One tile of a map: the one kept, else one from the tile source, which is then kept. Null where there is none. */
  async tile(map: string, z: number, x: number, y: number): Promise<Tile | null> {
    if (!isMapId(map)) throw new HttpError(404, 'Unknown map');
    const maxZoom = this.maxZoomOf(map);
    if (maxZoom === null) throw new HttpError(404, 'No tiles are saved and no tile source is set');
    if (z > maxZoom || x >= 2 ** z || y >= 2 ** z) return null;
    const kept = this.local(map, z, x, y);
    if (kept || !this.source) return kept;
    const tile = await this.fetchTile(map, z, x, y);
    if (tile) this.keep(map, z, x, y, tile);
    return tile;
  }

  status(): TileDownload {
    return { ...this.download };
  }

  /**
   * Begins to download every tile of the current mission's map from the tile source, those not kept
   * yet; the answer is the state at the start and `status` follows it. `finished` hears how it ended.
   */
  startDownload(finished: (status: TileDownload) => void): TileDownload {
    const map = mapOfMission(this.mission());
    if (map === null) throw new HttpError(404, `${this.mission()} is not a mission of a map the manager knows`);
    if (!this.source) throw new HttpError(409, 'No tile source is set');
    if (this.download.state === 'running') throw new HttpError(409, 'A download is already running');
    const { maxZoom } = this.source;
    this.download = { state: 'running', map, done: 0, total: tileCount(maxZoom), missing: 0, failed: 0, error: null };
    const stop = (this.stopDownload = new AbortController());
    void this.runDownload(map, maxZoom, stop.signal).then(() => finished(this.status()));
    return this.status();
  }

  cancelDownload(): void {
    if (this.download.state !== 'running') throw new HttpError(409, 'No download is running');
    this.stopDownload?.abort();
  }

  private async runDownload(map: MapId, maxZoom: number, signal: AbortSignal): Promise<void> {
    const tiles = allTiles(maxZoom);
    let inARow = 0;
    let type: string | null = null;
    const work = async () => {
      for (let next = tiles.next(); !next.done && !signal.aborted; next = tiles.next()) {
        const [z, x, y] = next.value;
        try {
          if (!fs.existsSync(this.tileFile(map, z, x, y))) {
            const tile = await this.fetchTile(map, z, x, y);
            if (tile) {
              this.keep(map, z, x, y, tile);
              type = tile.type;
            } else this.download.missing++;
          }
          inARow = 0;
        } catch (error) {
          this.download.failed++;
          if (++inARow >= DOWNLOAD_FAILURE_LIMIT && this.download.error === null) {
            this.download.error = `Stopped after ${DOWNLOAD_FAILURE_LIMIT} tiles in a row failed: ${messageOf(error)}`;
            this.stopDownload?.abort();
          }
        }
        this.download.done++;
      }
    };
    await Promise.all(Array.from({ length: DOWNLOAD_CONCURRENCY }, work));

    const { missing, failed, error } = this.download;
    const known = this.saved(map);
    if (type !== null || known) {
      const complete = !signal.aborted && missing === 0 && failed === 0;
      this.remember(map, { type: type ?? known!.type, maxZoom, complete });
    }
    this.download.state = error !== null ? 'failed' : signal.aborted ? 'cancelled' : 'done';
  }
}
