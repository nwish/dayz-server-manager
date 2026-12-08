import type { ConfigFiles } from '../config/files.js';
import { HttpError } from '../errors.js';
import type { Fetch } from '../fetch.js';
import { messageOf } from '../shared/format.js';
import { missionPath } from '../server/layout.js';
import type { MapData, MapInfo } from '../shared/types.js';
import { isMapId, MAPS, mapOfMission } from './maps.js';
import { EFFECT_AREAS_FILE, EVENT_SPAWNS_FILE, parseEffectAreas, parseEventSpawns, parseSpawnPoints, SPAWN_POINTS_FILE } from './spawns.js';
import { tileUrl, type MapTiles } from './tiles.js';

/** A tile is a small picture; anything larger is not one. */
const MAX_TILE_BYTES = 2 * 1024 * 1024;
const TILE_TIMEOUT_MS = 10_000;

/** A tile as the tile source answered it. */
export interface Tile {
  type: string;
  body: Buffer;
}

/**
 * The map of the current mission: its size, what the mission's spawn files place on it, and its
 * picture tiles. Tiles come from the tile source the operator configured, through the manager, so
 * the browser only ever talks to the manager.
 */
export class MapService {
  constructor(
    private readonly files: ConfigFiles,
    private readonly mission: () => string,
    private readonly tiles: MapTiles | null,
    private readonly fetchFn: Fetch = (url, init) => fetch(url, init),
  ) {}

  info(): MapInfo {
    const mission = this.mission();
    const id = mapOfMission(mission);
    return { mission, map: id && { id, ...MAPS[id] }, tiles: this.tiles && { maxZoom: this.tiles.maxZoom } };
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

  /** One tile of a map from the tile source, null where the source has none. */
  async tile(map: string, z: number, x: number, y: number): Promise<Tile | null> {
    if (!this.tiles) throw new HttpError(404, 'No tile source is set');
    if (!isMapId(map)) throw new HttpError(404, 'Unknown map');
    if (z > this.tiles.maxZoom || x >= 2 ** z || y >= 2 ** z) return null;
    let response: Response;
    try {
      response = await this.fetchFn(tileUrl(this.tiles, map, z, x, y), { signal: AbortSignal.timeout(TILE_TIMEOUT_MS) });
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
}
