import { describe, expect, it } from 'vitest';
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
