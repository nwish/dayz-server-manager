import fs from 'node:fs';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import type { ConfigFiles } from '../config/files.js';
import { tarGz, testFolder } from '../testing.js';
import { MapService } from './map.js';
import { mapOfMission } from './maps.js';
import { parseEffectAreas, parseEventSpawns, parseSpawnPoints } from './spawns.js';

describe('maps', () => {
  it('knows a map by the end of the mission folder name', () => {
    expect(mapOfMission('dayzOffline.chernarusplus')).toBe('chernarusplus');
    expect(mapOfMission('MyMission.Enoch')).toBe('enoch');
    expect(mapOfMission('empty.test')).toBeNull();
    expect(mapOfMission('toString')).toBeNull();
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

describe('map packages', () => {
  const { at, exists, text } = testFolder();
  const service = () => new MapService({} as ConfigFiles, () => 'dayzOffline.enoch', at('maps'));
  const meta = (extra: object = {}) => ({ name: 'meta.json', body: JSON.stringify({ map: 'enoch', type: 'image/webp', maxZoom: 2, ...extra }) });
  const pack = (...entries: Parameters<typeof tarGz>[0]) => Readable.from([tarGz(entries)]);
  /** A package of the tiles of levels 0 and 1 of Livonia */
  const livonia = () => pack(meta({ maxZoom: 1 }), { name: '0/', type: 'directory' }, { name: '0/0/0.webp', body: 'north-west' }, { name: '1/1/0.webp', body: 'north-east' }, { name: '1/0/1.webp', body: 'south-west' });

  it('keeps the tiles of an uploaded package, as they are asked for: x from the west, y from the north', async () => {
    const map = service();
    expect(map.info()).toMatchObject({ tiles: null });
    expect(await map.upload(livonia())).toEqual({ map: 'enoch', tiles: 3, maxZoom: 1 });

    expect(map.info().tiles).toMatchObject({ maxZoom: 1 });
    expect(map.tile('enoch', 0, 0, 0)).toEqual({ type: 'image/webp', body: Buffer.from('north-west') });
    expect(map.tile('enoch', 1, 1, 0)?.body.toString()).toBe('north-east');
    expect(map.tile('enoch', 1, 0, 1)?.body.toString()).toBe('south-west');
    // No tile there, outside the grid, or deeper than the package goes.
    expect(map.tile('enoch', 1, 1, 1)).toBeNull();
    expect(map.tile('enoch', 1, 2, 0)).toBeNull();
    expect(map.tile('enoch', 2, 0, 0)).toBeNull();
    // Nothing is left of the upload next to the tiles.
    expect(fs.readdirSync(at('maps'))).toEqual(['enoch']);
    expect(JSON.parse(text('maps/enoch/meta.json'))).toEqual({ type: 'image/webp', maxZoom: 1 });
  });

  it('serves nothing for a map without tiles, and an upload for another map leaves this one alone', async () => {
    const map = service();
    expect(() => map.tile('sakhal', 0, 0, 0)).toThrow('No tiles of this map are uploaded');
    expect(() => map.tile('elsewhere', 0, 0, 0)).toThrow('Unknown map');
    await map.upload(livonia());
    await map.upload(pack(meta({ map: 'sakhal', type: 'image/png', maxZoom: 0 }), { name: '0/0/0.png', body: 'sakhal' }));
    expect(map.tile('enoch', 0, 0, 0)?.body.toString()).toBe('north-west');
    expect(map.tile('sakhal', 0, 0, 0)).toEqual({ type: 'image/png', body: Buffer.from('sakhal') });
  });

  it('replaces all the tiles of a map by those of a new package', async () => {
    const map = service();
    await map.upload(livonia());
    await map.upload(pack(meta({ maxZoom: 0 }), { name: '0/0/0.webp', body: 'new' }));
    expect(map.tile('enoch', 0, 0, 0)?.body.toString()).toBe('new');
    expect(exists('maps/enoch/1/1/0.tile')).toBe(false);
    expect(map.info().tiles).toMatchObject({ maxZoom: 0 });
  });

  it('refuses a package that is not valid, changing nothing', async () => {
    const map = service();
    await map.upload(livonia());
    const refused = async (reason: string, upload: Readable) => {
      await expect(map.upload(upload), reason).rejects.toMatchObject({ status: 400, message: expect.stringContaining(reason) });
      expect(map.tile('enoch', 0, 0, 0)?.body.toString()).toBe('north-west');
      expect(fs.readdirSync(at('maps'))).toEqual(['enoch']);
    };
    await refused('Not a valid map package', Readable.from([Buffer.from('not gzip')]));
    await refused('meta.json must be the first entry', pack({ name: '0/0/0.webp', body: 'x' }, meta()));
    await refused('meta.json is missing', pack());
    await refused('meta.json: map:', pack(meta({ map: 'elsewhere' }), { name: '0/0/0.webp' }));
    await refused('meta.json: type:', pack(meta({ type: 'image/svg+xml' }), { name: '0/0/0.svg', body: '<svg/>' }));
    await refused('meta.json: maxZoom:', pack(meta({ maxZoom: 9 }), { name: '0/0/0.webp' }));
    await refused('the package has no tiles', pack(meta()));
    // Tiles outside the grid or in no tile form, which a tile of the browser could never ask for.
    await refused('not a tile inside the grid', pack(meta({ maxZoom: 1 }), { name: '1/2/0.webp' }));
    await refused('not a tile inside the grid', pack(meta({ maxZoom: 1 }), { name: '2/0/0.webp' }));
    await refused('not a tile inside the grid', pack(meta(), { name: '0/0/00.webp' }));
    await refused('not a tile inside the grid', pack(meta(), { name: 'tiles/0/0/0.webp' }));
    await refused('the tile is in the package twice', pack(meta(), { name: '0/0/0.webp' }, { name: '0/0/0.png' }));
    await refused('too large for a tile', pack(meta(), { name: '0/0/0.webp', body: Buffer.alloc(2 * 1024 * 1024 + 1) }));
    // Nothing that could write outside the folder of the map.
    await refused('path not allowed', pack(meta(), { name: '../0/0/0.webp' }));
    await refused('path not allowed', pack(meta(), { name: '/0/0/0.webp' }));
    await refused('links and special files are not allowed', pack(meta(), { name: '0/0/0.webp', type: 'symlink' }));
  });

  it('removes the work folder of an upload that was interrupted, and refuses a second upload while one runs', async () => {
    fs.mkdirSync(at('maps/.tmp-left'), { recursive: true });
    const map = service();
    expect(exists('maps/.tmp-left')).toBe(false);

    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const slow = Readable.from(
      (async function* () {
        await gate;
        yield tarGz([meta({ maxZoom: 0 }), { name: '0/0/0.webp', body: 'x' }]);
      })(),
    );
    const first = map.upload(slow);
    await expect(map.upload(livonia())).rejects.toMatchObject({ status: 409 });
    release();
    expect(await first).toMatchObject({ tiles: 1 });
    // The first is over: the next one goes through.
    expect(await map.upload(livonia())).toMatchObject({ tiles: 3 });
  });
});
