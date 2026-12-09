import { z } from 'zod';
import { cleanPath } from '../data/archives.js';
import { scanTar } from '../data/tar.js';
import { MAPS, type MapId } from './maps.js';

/** The first entry of a map package. */
export const PACKAGE_META = 'meta.json';

/** Deepest zoom level of a package: level 8 is 256 × 256 tiles, 87381 of them over all levels. */
export const MAX_ZOOM = 8;
/** A tile is a small picture; anything larger is not one. */
const MAX_TILE_BYTES = 2 * 1024 * 1024;
/** Upper limit of all entries together, unpacked */
const MAX_UNPACKED_BYTES = 1024 ** 3;

const meta = z.object({
  /** The map the tiles are of */
  map: z.enum(Object.keys(MAPS) as [MapId, ...MapId[]]),
  /** The picture type of every tile; only the kinds a browser draws and that cannot carry script */
  type: z.enum(['image/webp', 'image/png', 'image/jpeg', 'image/avif']),
  /** The deepest level the package has tiles for */
  maxZoom: z.number().int().min(0).max(MAX_ZOOM),
});

export type PackageMeta = z.infer<typeof meta>;

/** A number as it is written in a tile's path: whole, with no leading zeros. */
const NUMBER = '(0|[1-9]\\d{0,2})';
const TILE = new RegExp(`^${NUMBER}/${NUMBER}/${NUMBER}\\.[a-z0-9]{1,5}$`);
const FOLDER = new RegExp(`^${NUMBER}(?:/${NUMBER})?$`);

/** The numbers in a path of the form `z`, `z/x` or `z/x/y.<extension>`, null where it is not one. */
const numbersOf = (form: RegExp, path: string): number[] | null => {
  const match = form.exec(path);
  return match && match.slice(1).filter((part) => part !== undefined).map(Number);
};

/** A tile's place in a tile set of `maxZoom` + 1 levels: level `z` is `2^z` tiles wide and high. */
export const isInGrid = (maxZoom: number, z: number, x: number, y: number): boolean => z <= maxZoom && x < 2 ** z && y < 2 ** z;

/** What a map package holds: its meta.json and the paths of its tiles (`z/x/y.<extension>`). */
export interface MapPackage {
  meta: PackageMeta;
  tiles: string[];
}

/**
 * Reads a map package, a `.tar.gz`, and checks every entry before anything is unpacked. It starts
 * with `meta.json`, naming the map, the picture type and the deepest level, and then holds only
 * tiles named `z/x/y.<extension>` (and the folders for them) that lie inside the tile grid, each a
 * small file, at most one for each place. Throws with the reason when it is not.
 */
export async function readMapPackage(file: string): Promise<MapPackage> {
  const read: { meta: PackageMeta | null } = { meta: null };
  const tiles: string[] = [];
  const places = new Set<string>();
  let total = 0;
  await scanTar(file, async (entry, content) => {
    const clean = cleanPath(entry.path);
    if (!clean) throw new Error(`${entry.path}: path not allowed`);
    if (entry.type === 'other') throw new Error(`${clean}: links and special files are not allowed`);
    total += entry.size;
    if (total > MAX_UNPACKED_BYTES) throw new Error('too large unpacked');
    const { meta: header } = read;
    if (!header) {
      if (clean !== PACKAGE_META || entry.type !== 'file') throw new Error(`${PACKAGE_META} must be the first entry`);
      const parsed = meta.safeParse(JSON.parse((await content()).toString('utf8')));
      if (!parsed.success) throw new Error(`${PACKAGE_META}: ${parsed.error.issues[0]?.path.join('.') || 'input'}: ${parsed.error.issues[0]?.message}`);
      read.meta = parsed.data;
      return;
    }
    if (entry.type === 'directory') {
      const [z, x] = numbersOf(FOLDER, clean) ?? [];
      if (z === undefined || z > header.maxZoom || (x !== undefined && x >= 2 ** z)) throw new Error(`${clean}: not a tile folder of this package`);
      return;
    }
    const [z, x, y] = numbersOf(TILE, clean) ?? [];
    if (z === undefined || x === undefined || y === undefined || !isInGrid(header.maxZoom, z, x, y)) {
      throw new Error(`${clean}: not a tile inside the grid of levels 0 to ${header.maxZoom}`);
    }
    if (entry.size > MAX_TILE_BYTES) throw new Error(`${clean}: too large for a tile`);
    if (places.has(`${z}/${x}/${y}`)) throw new Error(`${clean}: the tile is in the package twice`);
    places.add(`${z}/${x}/${y}`);
    tiles.push(clean);
  });
  if (!read.meta) throw new Error(`${PACKAGE_META} is missing`);
  if (tiles.length === 0) throw new Error('the package has no tiles');
  return { meta: read.meta, tiles };
}
