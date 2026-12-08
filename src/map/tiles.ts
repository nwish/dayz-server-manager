/** Where the map's picture tiles come from: a URL template and the deepest zoom level the tiles exist for. */
export interface MapTiles {
  url: string;
  maxZoom: number;
}

/** Deepest zoom level a tile set may have: level 12 is 4096 × 4096 tiles. */
const MAX_ZOOM_LIMIT = 12;
const DEFAULT_MAX_ZOOM = 6;

/**
 * MAP_TILES_URL and MAP_TILES_MAX_ZOOM. The URL is a template with `{z}`, `{x}` and `{y}` for the
 * tile, in the layout web maps use, and optionally `{map}` for the map's id; none set means no
 * pictures. A template or zoom that cannot work is refused when the manager starts.
 */
export function parseMapTiles(url: string, maxZoom: string): MapTiles | null {
  if (url === '') return null;
  const missing = ['{z}', '{x}', '{y}'].filter((placeholder) => !url.includes(placeholder));
  if (missing.length > 0) throw new Error(`MAP_TILES_URL must contain ${missing.join(', ')}: ${url}`);
  let parsed: URL;
  try {
    parsed = new URL(url.replaceAll('{map}', 'map').replaceAll('{z}', '0').replaceAll('{x}', '0').replaceAll('{y}', '0'));
  } catch {
    throw new Error(`MAP_TILES_URL is not a valid URL: ${url}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error(`MAP_TILES_URL must start with http:// or https://: ${url}`);
  const zoom = maxZoom === '' ? DEFAULT_MAX_ZOOM : Number(maxZoom);
  if (!Number.isInteger(zoom) || zoom < 0 || zoom > MAX_ZOOM_LIMIT) throw new Error(`MAP_TILES_MAX_ZOOM must be a whole number from 0 to ${MAX_ZOOM_LIMIT}: ${maxZoom}`);
  return { url, maxZoom: zoom };
}

/** The address of one tile. */
export const tileUrl = ({ url }: MapTiles, map: string, z: number, x: number, y: number): string =>
  url.replaceAll('{map}', map).replaceAll('{z}', String(z)).replaceAll('{x}', String(x)).replaceAll('{y}', String(y));
