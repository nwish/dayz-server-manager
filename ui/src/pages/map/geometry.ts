/** The size of a picture tile in pixels. */
export const TILE_SIZE = 256;

/**
 * Where a world position lies for the map, which takes `[lat, lng]`: north (z) is up and east (x)
 * is right, both in metres from the south-west corner of the world.
 */
export const latLngOf = (x: number, z: number): [number, number] => [z, x];

/** The positions of the grid lines of a square world, in metres: every `step`, from 0 up to the edge. */
export function gridPositions(size: number, step: number): number[] {
  return Array.from({ length: Math.floor(size / step) + 1 }, (_, index) => index * step);
}

/** A position for the cursor readout, to the metre. */
export const coordinateText = (x: number, z: number): string => `x ${Math.round(x)} · z ${Math.round(z)}`;

/** A colour for an event's markers: the same name always gets the same one, and different names mostly differ. */
export function eventColor(name: string): string {
  let hash = 0;
  for (const character of name) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return `hsl(${hash % 360} 70% 60%)`;
}
