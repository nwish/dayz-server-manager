import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { tarGz } from '../testing.js';
import { setUp } from './testing.js';

describe('map', () => {
  it('names the map of the mission and whether it has tiles', async () => {
    const { call, cookie, store } = await setUp();
    expect((await call('GET', '/api/map', undefined, cookie)).body).toEqual({
      mission: 'dayzOffline.chernarusplus',
      map: { id: 'chernarusplus', name: 'Chernarus', size: 15360 },
      tiles: null,
    });

    store.saveContent({ ...store.load().content, mission: 'empty.test' });
    expect((await call('GET', '/api/map', undefined, cookie)).body).toMatchObject({ mission: 'empty.test', map: null });
    expect((await call('GET', '/api/map/data', undefined, cookie)).status).toBe(404);
  });

  it('places what the mission files hold, and names the files that are missing or broken', async () => {
    const { call, cookie, dir, store } = await setUp();
    const mission = path.join(dir, 'server/mpmissions', store.load().content.mission);
    fs.mkdirSync(mission, { recursive: true });
    fs.writeFileSync(
      path.join(mission, 'cfgplayerspawnpoints.xml'),
      '<playerspawnpoints><fresh><generator_posbubbles><group name="Cherno"><pos x="10" z="20"/></group></generator_posbubbles></fresh></playerspawnpoints>',
    );
    fs.writeFileSync(path.join(mission, 'cfgeventspawns.xml'), '<eventposdef><event name="Heli"><pos x="1" z="2" a="3"/></event>');

    expect((await call('GET', '/api/map/data', undefined, cookie)).body).toEqual({
      spawnPoints: [{ section: 'fresh', group: 'Cherno', x: 10, z: 20 }],
      events: [],
      areas: [],
      problems: [expect.stringContaining('cfgeventspawns.xml is not valid XML'), 'cfgeffectarea.json is missing'],
    });
  });

  it('takes a map package, records it, and serves its tiles inside the tile grid only', async () => {
    const { call, cookie, dir, events } = await setUp();
    events.length = 0;
    expect((await call('GET', '/api/map/tiles/enoch/0/0/0', undefined, cookie)).status).toBe(404);

    const map = JSON.stringify({ map: 'enoch', type: 'image/webp', maxZoom: 3 });
    const upload = tarGz([{ name: 'meta.json', body: map }, { name: '3/4/5.webp', body: 'tile' }]);
    const uploaded = await call('POST', '/api/map/tiles', upload, cookie);
    expect(uploaded.body).toEqual({ map: 'enoch', tiles: 1, maxZoom: 3 });
    expect(events).toEqual([expect.stringMatching(/^changed: Map tiles uploaded: enoch \(1 tile\)/)]);
    expect(fs.readFileSync(path.join(dir, 'maps/enoch/3/4/5.tile'), 'utf8')).toBe('tile');
    // It is the map of the mission that tells whether the page has pictures.
    expect((await call('GET', '/api/map', undefined, cookie)).body).toMatchObject({ map: { id: 'chernarusplus' }, tiles: null });

    const tile = await call('GET', '/api/map/tiles/enoch/3/4/5', undefined, cookie);
    expect(tile.status).toBe(200);
    expect(tile.headers['content-type']).toBe('image/webp');
    expect(tile.headers['cache-control']).toBe('private, max-age=86400');
    expect(tile.raw.equals(Buffer.from('tile'))).toBe(true);

    // No such tile, outside the grid, deeper than the tiles go, or of a map nobody knows.
    for (const url of ['/api/map/tiles/enoch/3/0/0', '/api/map/tiles/enoch/3/8/0', '/api/map/tiles/enoch/3/0/8', '/api/map/tiles/enoch/4/0/0', '/api/map/tiles/enoch/0/-1/0']) {
      expect((await call('GET', url, undefined, cookie)).status, url).toBeGreaterThanOrEqual(400);
    }
    expect((await call('GET', '/api/map/tiles/elsewhere/0/0/0', undefined, cookie)).status).toBe(404);
    expect((await call('GET', '/api/map/tiles/enoch/x/0/0', undefined, cookie)).status).toBe(400);
  });

  it('refuses an upload that is no map package, and does not record it', async () => {
    const { call, cookie, events } = await setUp();
    events.length = 0;
    expect(await call('POST', '/api/map/tiles', Buffer.from('not gzip'), cookie)).toMatchObject({ status: 400, body: { error: expect.stringContaining('Not a valid map package') } });
    expect((await call('POST', '/api/map/tiles', { map: 'enoch' }, cookie)).status).toBe(400);
    expect(events).toEqual([]);
  });

  it('is for those who may edit the config', async () => {
    const { call, signedIn } = await setUp();
    const moderator = await signedIn('mona', 'moderator');
    for (const [method, url] of [
      ['GET', '/api/map'],
      ['GET', '/api/map/data'],
      ['GET', '/api/map/tiles/enoch/0/0/0'],
      ['POST', '/api/map/tiles'],
    ] as const) {
      expect((await call(method, url)).status, url).toBe(401);
      expect((await call(method, url, undefined, moderator)).status, url).toBe(403);
    }
  });
});
