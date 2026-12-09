import { XMLParser, XMLValidator } from 'fast-xml-parser';
import type { MapArea, MapEventPoint, MapSpawnPoint } from '../shared/types.js';

export const SPAWN_POINTS_FILE = 'cfgplayerspawnpoints.xml';
export const EVENT_SPAWNS_FILE = 'cfgeventspawns.xml';
export const EFFECT_AREAS_FILE = 'cfgeffectarea.json';

const SECTIONS = ['fresh', 'hop', 'travel'] as const;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseAttributeValue: false,
  parseTagValue: false,
  isArray: (name) => name === 'group' || name === 'pos' || name === 'event',
});

type Node = Record<string, unknown>;
const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value: unknown): Node[] => (Array.isArray(value) ? value.filter(isNode) : []);

/** A finite number from an attribute, else null. */
function number(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseXml(xml: string, name: string): Node {
  const problem = XMLValidator.validate(xml);
  if (problem !== true) throw new Error(`${name} is not valid XML (line ${problem.err.line}: ${problem.err.msg})`);
  const root = parser.parse(xml) as unknown;
  return isNode(root) ? root : {};
}

/** The start positions of cfgplayerspawnpoints.xml: the `<pos>` entries of every group of the fresh, hop and travel sections. */
export function parseSpawnPoints(xml: string): MapSpawnPoint[] {
  const root = parseXml(xml, SPAWN_POINTS_FILE)['playerspawnpoints'];
  const points: MapSpawnPoint[] = [];
  if (!isNode(root)) return points;
  for (const section of SECTIONS) {
    const bubbles = isNode(root[section]) ? root[section]['generator_posbubbles'] : undefined;
    for (const group of list(isNode(bubbles) ? bubbles['group'] : undefined)) {
      const name = typeof group['name'] === 'string' ? group['name'] : '';
      for (const pos of list(group['pos'])) {
        const [x, z] = [number(pos['x']), number(pos['z'])];
        if (x !== null && z !== null) points.push({ section, group: name, x, z });
      }
    }
  }
  return points;
}

/** The positions of cfgeventspawns.xml, in file order. */
export function parseEventSpawns(xml: string): MapEventPoint[] {
  const root = parseXml(xml, EVENT_SPAWNS_FILE)['eventposdef'];
  const points: MapEventPoint[] = [];
  if (!isNode(root)) return points;
  for (const event of list(root['event'])) {
    const name = typeof event['name'] === 'string' ? event['name'] : '';
    for (const pos of list(event['pos'])) {
      const [x, z] = [number(pos['x']), number(pos['z'])];
      if (x !== null && z !== null) points.push({ event: name, x, z, a: number(pos['a']) });
    }
  }
  return points;
}

/** The zones of cfgeffectarea.json. `Pos` is `[x, height, z]`. */
export function parseEffectAreas(json: string): MapArea[] {
  let root: unknown;
  try {
    root = JSON.parse(json);
  } catch (error) {
    throw new Error(`${EFFECT_AREAS_FILE} is not valid JSON (${(error as Error).message})`);
  }
  const areas = isNode(root) && Array.isArray(root['Areas']) ? root['Areas'] : [];
  return areas.flatMap((area: unknown): MapArea[] => {
    const data = isNode(area) && isNode(area['Data']) ? area['Data'] : null;
    const pos = data && Array.isArray(data['Pos']) ? data['Pos'] : null;
    const [x, z, radius] = [number(pos?.[0]), number(pos?.[2]), number(data?.['Radius'])];
    if (x === null || z === null || radius === null) return [];
    return [{ name: isNode(area) && typeof area['AreaName'] === 'string' ? area['AreaName'] : '', x, z, radius }];
  });
}
