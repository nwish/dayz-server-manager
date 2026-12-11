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

    // Not an ID, not a number, another version: refused as a whole.
    for (const bad of [{ version: 1, players: [{ ...PLAYER, id: 'abc' }] }, { version: 1, players: [{ ...PLAYER, x: 'far' }] }, { version: 2, players: [] }]) {
      write(bad, clock, 100);
      expect(live.read(true, START).players.size).toBe(1);
    }
    write({ version: 1, players: [] }, clock, 50);
    expect(live.read(true, START).players.size).toBe(0);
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
});
