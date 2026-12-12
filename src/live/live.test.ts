import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { battlEyeGuid } from '../players/ids.js';
import { testFolder } from '../testing.js';
import { LiveData, STALE_MS } from './live.js';

const STEAM = '76561190000000001';
const FILE = 'profiles/DZMBridge/live.json';
const PLAYER = { id: STEAM, x: 7500.5, z: 8100, speed: 42.5, health: 100, blood: 5000, shock: 0 };
const START = '2026-12-11T10:00:00.000Z';
const START_MS = Date.parse(START);

const { at, put } = testFolder();

/** Writes the file as of `ageMs` before the clock. */
function write(content: unknown, clock: number, ageMs = 0): void {
  put(FILE, typeof content === 'string' ? content : JSON.stringify(content));
  const when = new Date(clock - ageMs);
  fs.utimesSync(at(FILE), when, when);
}

describe('LiveData', () => {
  it('reports the players of the current file by BattlEye GUID, and when it is off, missing or from an earlier run', () => {
    let clock = START_MS + 60_000;
    const live = new LiveData(at(), () => clock);
    expect(live.read(false, START).state).toBe('off');
    expect(live.read(true, START).state).toBe('waiting');
    write({ version: 1, players: [PLAYER] }, clock, 90_000);
    // Written before this run began.
    expect(live.read(true, START).state).toBe('waiting');
    expect(live.read(true, null).state).toBe('waiting');

    write({ version: 1, players: [PLAYER] }, clock, 1000);
    const read = live.read(true, START);
    expect(read.state).toBe('receiving');
    expect(read.players.get(battlEyeGuid(STEAM))).toEqual({ steam64: STEAM, x: 7500.5, z: 8100, speed: 42.5, health: 100, blood: 5000, shock: 0 });
    expect(live.read(false, START).players.size).toBe(0);

    clock += STALE_MS + 5000;
    expect(live.read(true, START).state).toBe('stale');
  });

  it('keeps the last whole read through a half-written file, and takes nothing it does not recognise', () => {
    const clock = START_MS + 60_000;
    const live = new LiveData(at(), () => clock);
    write('{"version":1,"players":[', clock);
    expect(live.read(true, START).state).toBe('waiting');

    write({ version: 1, players: [PLAYER] }, clock);
    expect(live.read(true, START).players.size).toBe(1);
    write('{"version":1,"players":[{"id":"7656119', clock, 500);
    const torn = live.read(true, START);
    expect(torn.state).toBe('receiving');
    expect(torn.players.size).toBe(1);

    // A row that is not a player is skipped and the others stay; another version is refused as a whole.
    write({ version: 1, players: [{ ...PLAYER, id: 'abc' }, PLAYER, { ...PLAYER, x: 'far' }, { ...PLAYER, id: '76561190000000002', speed: 1e9 }] }, clock, 100);
    expect([...live.read(true, START).players.values()].map((player) => player.steam64)).toEqual([STEAM]);
    write({ version: 2, players: [] }, clock, 50);
    expect(live.read(true, START).players.size).toBe(1);
    write({ version: 1, players: [] }, clock, 20);
    expect(live.read(true, START).players.size).toBe(0);
  });

  it('does not trust a file that lies in the future, and survives what the game side can leave in its place', () => {
    const clock = START_MS + 60_000;
    const live = new LiveData(at(), () => clock);
    write({ version: 1, players: [PLAYER] }, clock, -STALE_MS * 3);
    expect(live.read(true, START).state).toBe('stale');

    // A link in the place of the file, or of its folder, is not followed; nothing throws.
    fs.rmSync(at(FILE));
    fs.writeFileSync(at('elsewhere.json'), JSON.stringify({ version: 1, players: [PLAYER] }));
    try {
      fs.symlinkSync(at('elsewhere.json'), at(FILE));
    } catch {
      return; // Windows without the right to make links
    }
    expect(live.read(true, START).state).toBe('waiting');
    fs.rmSync(at(FILE));
    fs.rmSync(at('profiles/DZMBridge'), { recursive: true });
    fs.symlinkSync(at('.'), at('profiles/DZMBridge'), 'junction');
    expect(live.read(true, START).state).toBe('waiting');
  });

  it('shows nothing of an earlier run, and stops calling old players current when the file keeps failing', () => {
    let clock = START_MS + 60_000;
    const live = new LiveData(at(), () => clock);
    write({ version: 1, players: [PLAYER] }, clock);
    expect(live.read(true, START).players.size).toBe(1);

    // Stopped, started again: the first file of the new run is torn.
    expect(live.read(true, null).state).toBe('waiting');
    const later = new Date(clock + 120_000).toISOString();
    clock += 130_000;
    write('{"version":1,"players":[{"id"', clock);
    const torn = live.read(true, later);
    expect(torn.state).toBe('waiting');
    expect(torn.players.size).toBe(0);

    // A whole file, then only rejected ones for longer than the stale limit.
    write({ version: 1, players: [PLAYER] }, clock, 200);
    expect(live.read(true, later).state).toBe('receiving');
    clock += STALE_MS + 1000;
    write({ version: 2, players: [] }, clock);
    const old = live.read(true, later);
    expect(old.state).toBe('stale');
  });

  it('reads the needs and condition when the mod reports them, and keeps the position when what it reports of them is wrong', () => {
    const clock = START_MS + 60_000;
    const live = new LiveData(at(), () => clock);
    const details = { water: 80.5, energy: 40, stamina: 100, toxicity: 0, heat: -35.5, bleeding: 2, brokenLegs: 1, unconscious: 0, hands: 'Mich2001Spruce', effects: ['cholera', 'infection'] };
    write({ version: 1, players: [{ ...PLAYER, ...details }, { ...PLAYER, id: '76561190000000002' }, { ...PLAYER, id: '76561190000000003', ...details, water: 900, effects: ['sparkles'] }] }, clock);
    const players = live.read(true, START).players;
    expect(players.get(battlEyeGuid(STEAM))?.details).toEqual({ ...details, brokenLegs: true, unconscious: false });
    // An older mod reports none; wrong values are left out, the player is still there.
    expect(players.get(battlEyeGuid('76561190000000002'))).toMatchObject({ x: 7500.5 });
    expect(players.get(battlEyeGuid('76561190000000002'))).not.toHaveProperty('details');
    expect(players.get(battlEyeGuid('76561190000000003'))).not.toHaveProperty('details');
    expect(players.size).toBe(3);
  });

  it('reads where the player looks and stands, the body zones and the weapon, and drops the details when one of them is wrong', () => {
    const clock = START_MS + 60_000;
    const live = new LiveData(at(), () => clock);
    const base = { water: 80, energy: 40, stamina: 100, toxicity: 0, heat: 0, bleeding: 0, brokenLegs: 0, unconscious: 0, effects: ['contaminated'] };
    const more = {
      handsHealth: 90.5,
      ammo: 12,
      chambered: 1,
      mounted: ['PSO11Optic', 'M4_Suppressor'],
      heading: 359.9,
      altitude: 213.4,
      stance: 4,
      movement: 1,
      swimming: 0,
      inVehicle: 0,
      idle: 125,
      indoors: 1,
      wet: 0,
      airTemp: -3.5,
      place: 'Kamenka',
      placeDistance: 320,
      zones: [100, 100, 100, null, 100, 100, 50, 100, 100, 100],
    };
    write({ version: 1, players: [{ ...PLAYER, ...base, ...more }, { ...PLAYER, id: '76561190000000002', ...base, ...more, zones: [100] }, { ...PLAYER, id: '76561190000000003', ...base }] }, clock);
    const players = live.read(true, START).players;
    expect(players.get(battlEyeGuid(STEAM))?.details).toMatchObject({ ...more, chambered: true, swimming: false, inVehicle: false, indoors: true, wet: false, effects: ['contaminated'] });
    // One wrong field drops the details, not the player.
    expect(players.get(battlEyeGuid('76561190000000002'))).toMatchObject({ x: 7500.5 });
    expect(players.get(battlEyeGuid('76561190000000002'))).not.toHaveProperty('details');
    // A mod from before these fields still gives the rest.
    expect(players.get(battlEyeGuid('76561190000000003'))?.details).toMatchObject({ water: 80 });
    expect(players.get(battlEyeGuid('76561190000000003'))?.details).not.toHaveProperty('zones');
  });

  it('reports the build of the mod that wrote the file, and none for a mod that does not name one', () => {
    const clock = START_MS + 60_000;
    const live = new LiveData(at(), () => clock);
    write({ version: 1, build: 'abcdef012345', players: [] }, clock);
    expect(live.read(true, START)).toMatchObject({ state: 'receiving', build: 'abcdef012345' });
    write({ version: 1, players: [PLAYER] }, clock, 100);
    expect(live.read(true, START)).toMatchObject({ state: 'receiving', build: null });
  });

  it('reads the world block, and loses only it when it is wrong', () => {
    const clock = START_MS + 60_000;
    const live = new LiveData(at(), () => clock);
    const world = { fps: 38, year: 2026, month: 12, day: 11, hour: 14, minute: 5, night: 0, overcast: 62.5, fog: 0, rain: 10, snow: 0, windSpeed: 3.2, windHeading: 270.5 };
    write({ version: 1, world, players: [PLAYER] }, clock);
    const read = live.read(true, START);
    expect(read.world).toEqual({ ...world, night: false });
    expect(read.players.size).toBe(1);

    // A frame rate that is not a number, or a month that is not one: no world, still the players.
    for (const bad of [{ ...world, fps: 'fast' }, { ...world, month: 13 }, { ...world, rain: 101 }]) {
      write({ version: 1, world: bad, players: [PLAYER] }, clock, 100);
      const again = live.read(true, START);
      expect(again.world).toBeNull();
      expect(again.players.size).toBe(1);
    }

    // A mod from before the world block gives none.
    write({ version: 1, players: [] }, clock, 50);
    expect(live.read(true, START).world).toBeNull();
  });

  it('takes the name of a place as the map spells it, punctuation included, and drops the details of one that could break the file', () => {
    const clock = START_MS + 60_000;
    const live = new LiveData(at(), () => clock);
    const base = { water: 80, energy: 40, stamina: 100, toxicity: 0, heat: 0, bleeding: 0, brokenLegs: 0, unconscious: 0, effects: [] };
    const named = (id: string, place: string) => ({ ...PLAYER, id, ...base, place, placeDistance: 120 });
    write({ version: 1, players: [named('76561190000000001', 'Sabzabad'), named('76561190000000002', "Fort (north) & St. Mary's, 2"), named('76561190000000003', 'a"b'), named('76561190000000004', 'Zelenogorsk\\')] }, clock);
    const players = live.read(true, START).players;
    expect(players.get(battlEyeGuid('76561190000000001'))?.details?.place).toBe('Sabzabad');
    expect(players.get(battlEyeGuid('76561190000000002'))?.details?.place).toBe("Fort (north) & St. Mary's, 2");
    expect(players.get(battlEyeGuid('76561190000000003'))).not.toHaveProperty('details');
    expect(players.get(battlEyeGuid('76561190000000004'))).not.toHaveProperty('details');
    expect(players.size).toBe(4);
  });
});
