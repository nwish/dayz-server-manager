import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ConfigFiles } from '../config/files.js';
import type { Fetch } from '../fetch.js';
import type { TileDownload } from '../shared/types.js';
import { testFolder } from '../testing.js';
import { MapService } from './map.js';
import { mapOfMission } from './maps.js';
import { parseEffectAreas, parseEventSpawns, parseSpawnPoints } from './spawns.js';
import { parseMapTiles, tileUrl } from './tiles.js';

describe('maps', () => {
  it('knows a map by the end of the mission folder name', () => {
    expect(mapOfMission('dayzOffline.chernarusplus')).toBe('chernarusplus');
    expect(mapOfMission('MyMission.Enoch')).toBe('enoch');
    expect(mapOfMission('empty.test')).toBeNull();
    expect(mapOfMission('toString')).toBeNull();
  });
});

describe('tile source', () => {
  it('takes a template with the tile placeholders, and none as no pictures', () => {
    expect(parseMapTiles('', '')).toBeNull();
    expect(parseMapTiles('https://tiles.example/{map}/{z}/{x}/{y}.webp', '')).toEqual({ url: 'https://tiles.example/{map}/{z}/{x}/{y}.webp', maxZoom: 6 });
    expect(parseMapTiles('http://10.0.0.5:8080/{z}/{x}/{y}.png', '4')?.maxZoom).toBe(4);
  });

  it('refuses a template that cannot work, naming the setting', () => {
    expect(() => parseMapTiles('https://tiles.example/{z}/{x}.webp', '')).toThrow('MAP_TILES_URL must contain {y}');
    expect(() => parseMapTiles('ftp://tiles.example/{z}/{x}/{y}', '')).toThrow('http:// or https://');
    expect(() => parseMapTiles('not a url {z}{x}{y}', '')).toThrow('not a valid URL');
    expect(() => parseMapTiles('https://tiles.example/{z}/{x}/{y}', '13')).toThrow('MAP_TILES_MAX_ZOOM');
    expect(() => parseMapTiles('https://tiles.example/{z}/{x}/{y}', 'deep')).toThrow('MAP_TILES_MAX_ZOOM');
  });

  it('fills in every placeholder', () => {
    const tiles = { url: 'https://t.example/{map}/{z}/{x}/{y}.webp?z={z}', maxZoom: 6 };
    expect(tileUrl(tiles, 'enoch', 3, 4, 5)).toBe('https://t.example/enoch/3/4/5.webp?z=3');
  });
});

describe('spawn files', () => {
  const SPAWNS = `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<playerspawnpoints>
  <fresh>
    <generator_params><grid_density>4</grid_density></generator_params>
    <generator_posbubbles>
      <group name="Cherno"><pos x="6531.5" z="2347.25" /><pos x="6600" z="2400" /></group>
      <group name="Elektro"><pos x="10300" z="2200" /></group>
    </generator_posbubbles>
  </fresh>
  <hop><generator_posbubbles><group name="Hop"><pos x="1" z="2" /></group></generator_posbubbles></hop>
  <!-- <travel><generator_posbubbles><group name="Old"><pos x="9" z="9" /></group></generator_posbubbles></travel> -->
</playerspawnpoints>`;

  it('lists the positions of every group of the start sections, in file order', () => {
    expect(parseSpawnPoints(SPAWNS)).toEqual([
      { section: 'fresh', group: 'Cherno', x: 6531.5, z: 2347.25 },
      { section: 'fresh', group: 'Cherno', x: 6600, z: 2400 },
      { section: 'fresh', group: 'Elektro', x: 10300, z: 2200 },
      { section: 'hop', group: 'Hop', x: 1, z: 2 },
    ]);
  });

  it('skips positions without numbers and takes a lone group or position as a list of one', () => {
    const xml = '<playerspawnpoints><fresh><generator_posbubbles><group name="A"><pos x="1" z="2"/></group><group name="B"><pos x="n" z="2"/></group></generator_posbubbles></fresh></playerspawnpoints>';
    expect(parseSpawnPoints(xml)).toEqual([{ section: 'fresh', group: 'A', x: 1, z: 2 }]);
    expect(parseSpawnPoints('<other/>')).toEqual([]);
  });

  it('lists the event positions with their heading where there is one', () => {
    const xml = `<eventposdef>
      <event name="StaticHeliCrash"><zone smin="1" smax="3" r="45" /><pos x="100.5" z="200" a="357.7" /><pos x="300" z="400" /></event>
      <event name="Empty" />
    </eventposdef>`;
    expect(parseEventSpawns(xml)).toEqual([
      { event: 'StaticHeliCrash', x: 100.5, z: 200, a: 357.7 },
      { event: 'StaticHeliCrash', x: 300, z: 400, a: null },
    ]);
  });

  it('reads the position of an effect area as [x, height, z]', () => {
    const json = JSON.stringify({
      Areas: [
        { AreaName: 'Village', Data: { Pos: [7347, 0, 6410], Radius: 150 } },
        { AreaName: 'No radius', Data: { Pos: [1, 0, 2] } },
        { AreaName: 'No position', Data: { Radius: 5 } },
      ],
      SafePositions: [[1, 2]],
    });
    expect(parseEffectAreas(json)).toEqual([{ name: 'Village', x: 7347, z: 6410, radius: 150 }]);
    expect(parseEffectAreas('{}')).toEqual([]);
  });

  it('names the file when it is broken', () => {
    expect(() => parseSpawnPoints('<playerspawnpoints><fresh></playerspawnpoints>')).toThrow('cfgplayerspawnpoints.xml is not valid XML');
    expect(() => parseEventSpawns('<eventposdef>')).toThrow('cfgeventspawns.xml is not valid XML');
    expect(() => parseEffectAreas('{"Areas": [')).toThrow('cfgeffectarea.json is not valid JSON');
  });
});

describe('map tiles', () => {
  const { at, exists } = testFolder();
  const SOURCE = { url: 'https://tiles.test/{map}/{z}/{x}/{y}.webp', maxZoom: 2 };
  /** Tiles of levels 0 to 2: 1 + 4 + 16 */
  const TOTAL = 21;

  const picture = (body = 'tile') => new Response(body, { headers: { 'content-type': 'image/webp' } });
  const service = (fetchFn: Fetch, source: typeof SOURCE | null = SOURCE) =>
    new MapService({} as ConfigFiles, () => 'dayzOffline.enoch', source, at('maps'), fetchFn);
  /** Starts a download and waits for how it ends. */
  const downloaded = (map: MapService) => new Promise<TileDownload>((resolve) => map.startDownload(resolve));

  it('keeps a tile it fetched and serves it again without the tile source, also when none is set any more', async () => {
    const requests: string[] = [];
    const first = service(async (url) => {
      requests.push(url);
      return picture();
    });
    expect(first.info()).toMatchObject({ tiles: { maxZoom: 2 }, source: true, saved: 'none' });
    expect((await first.tile('enoch', 1, 1, 0))?.body.toString()).toBe('tile');
    expect((await first.tile('enoch', 1, 1, 0))?.type).toBe('image/webp');
    expect(requests).toEqual(['https://tiles.test/enoch/1/1/0.webp']);
    expect(first.info().saved).toBe('some');

    // Another manager with no tile source, as after the setting was removed: what was kept is still there.
    const without = service(async () => picture('never'), null);
    expect(without.info()).toMatchObject({ tiles: { maxZoom: 2 }, source: false, saved: 'some' });
    expect((await without.tile('enoch', 1, 1, 0))?.body.toString()).toBe('tile');
    expect(await without.tile('enoch', 1, 0, 0)).toBeNull();
  });

  it('has no tiles at all without a source and nothing kept', async () => {
    const map = service(async () => picture(), null);
    expect(map.info()).toMatchObject({ tiles: null, source: false, saved: 'none' });
    await expect(map.tile('enoch', 0, 0, 0)).rejects.toMatchObject({ status: 404 });
    expect(() => map.startDownload(() => {})).toThrow('No tile source is set');
  });

  it('downloads every tile once, and a second download only fetches what is missing', async () => {
    const requests: string[] = [];
    const map = service(async (url) => {
      requests.push(url);
      // The source has no tile in the corner of the deepest level.
      return url.endsWith('/2/3/3.webp') ? new Response(null, { status: 404 }) : picture();
    });
    const status = await downloaded(map);
    expect(status).toEqual({ state: 'done', map: 'enoch', done: TOTAL, total: TOTAL, missing: 1, failed: 0, error: null });
    expect(requests).toHaveLength(TOTAL);
    expect(exists('maps/enoch/2/0/0.tile')).toBe(true);
    expect(exists('maps/enoch/2/3/3.tile')).toBe(false);
    // Not complete while the source lacks a tile.
    expect(map.info().saved).toBe('some');

    requests.length = 0;
    await downloaded(map);
    expect(requests).toEqual(['https://tiles.test/enoch/2/3/3.webp']);
  });

  it('says all is kept once a download found every tile', async () => {
    const map = service(async () => picture());
    expect(await downloaded(map)).toMatchObject({ state: 'done', missing: 0, failed: 0 });
    expect(map.info().saved).toBe('all');
    expect(JSON.parse(fs.readFileSync(at('maps/enoch/meta.json'), 'utf8'))).toEqual({ type: 'image/webp', maxZoom: 2, complete: true });
  });

  it('stops by itself when tile after tile fails', async () => {
    let asked = 0;
    const map = service(async () => {
      asked++;
      throw new Error('connection refused');
    });
    const status = await downloaded(map);
    expect(status.state).toBe('failed');
    expect(status.error).toContain('Stopped after 10 tiles in a row failed: The tile source did not answer: connection refused');
    // The tiles already asked for when it stopped finish, no more are begun.
    expect(asked).toBeLessThan(TOTAL);
    expect(map.info().saved).toBe('none');
  });

  it('refuses a second download while one runs, and can be cancelled', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const map = service(async () => {
      await gate;
      return picture();
    });
    expect(() => map.cancelDownload()).toThrow('No download is running');
    const ended = downloaded(map);
    expect(map.status().state).toBe('running');
    expect(() => map.startDownload(() => {})).toThrow('already running');
    map.cancelDownload();
    release();
    expect(await ended).toMatchObject({ state: 'cancelled', error: null });
    expect(map.info().saved).toBe('some');
  });
});
