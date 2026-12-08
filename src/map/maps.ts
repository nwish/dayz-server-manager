/**
 * The maps the manager knows by the last part of a mission folder's name, such as `chernarusplus`
 * of `dayzOffline.chernarusplus`: a name to show and the edge length of the square world in metres.
 */
export const MAPS = {
  chernarusplus: { name: 'Chernarus', size: 15360 },
  enoch: { name: 'Livonia', size: 12800 },
  sakhal: { name: 'Sakhal', size: 15360 },
  nasdara: { name: 'Nasdara', size: 16384 },
} as const;

export type MapId = keyof typeof MAPS;

export const isMapId = (id: string): id is MapId => Object.hasOwn(MAPS, id);

/** The map of a mission folder name, null for a mission of a map the manager does not know. */
export function mapOfMission(mission: string): MapId | null {
  const id = mission.split('.').at(-1)!.toLowerCase();
  return isMapId(id) ? id : null;
}
