import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { setUp } from './testing.js';

describe('map', () => {
  it('names the map of the mission and whether there is a tile source', async () => {
    const { call, cookie, store } = await setUp();
    expect((await call('GET', '/api/map', undefined, cookie)).body).toEqual({
      mission: 'dayzOffline.chernarusplus',
      map: { id: 'chernarusplus', name: 'Chernarus', size: 15360 },
      tiles: { maxZoom: 3 },
      source: true,
      saved: 'none',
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

  it('serves tiles from the tile source, keeps them, and only inside the tile grid', async () => {
    const { call, cookie, dir, tileRequests, tileSource } = await setUp();
    const tile = await call('GET', '/api/map/tiles/enoch/3/4/5', undefined, cookie);
    expect(tile.status).toBe(200);
    expect(tile.headers['content-type']).toBe('image/webp');
    expect(tile.headers['cache-control']).toBe('private, max-age=86400');
    expect(tile.raw.equals(Buffer.from('tile'))).toBe(true);
    expect(tileRequests).toEqual(['https://tiles.test/enoch/3/4/5.webp']);

    // The second time it comes from the manager's own folder.
    expect(fs.readFileSync(path.join(dir, 'maps/enoch/3/4/5.tile'), 'utf8')).toBe('tile');
    const again = await call('GET', '/api/map/tiles/enoch/3/4/5', undefined, cookie);
    expect(again.raw.equals(Buffer.from('tile'))).toBe(true);
    expect(again.headers['content-type']).toBe('image/webp');
    expect(tileRequests).toHaveLength(1);

    // Outside the grid, deeper than the tiles go, or of a map nobody knows: nothing is asked of the source.
    for (const url of ['/api/map/tiles/enoch/3/8/0', '/api/map/tiles/enoch/3/0/8', '/api/map/tiles/enoch/7/0/0', '/api/map/tiles/elsewhere/0/0/0', '/api/map/tiles/enoch/0/-1/0']) {
      expect((await call('GET', url, undefined, cookie)).status, url).toBeGreaterThanOrEqual(400);
    }
    expect((await call('GET', '/api/map/tiles/enoch/x/0/0', undefined, cookie)).status).toBe(400);
    expect(tileRequests).toHaveLength(1);

    tileSource.status = 404;
    expect((await call('GET', '/api/map/tiles/enoch/0/0/0', undefined, cookie)).status).toBe(404);
    tileSource.status = 500;
    expect((await call('GET', '/api/map/tiles/enoch/0/0/0', undefined, cookie)).body).toEqual({ error: 'The tile source answered 500' });
    tileSource.status = 200;
    tileSource.type = 'text/html';
    expect((await call('GET', '/api/map/tiles/enoch/0/0/0', undefined, cookie)).status).toBe(502);
    tileSource.type = 'image/png';
    tileSource.body = Buffer.alloc(2 * 1024 * 1024 + 1);
    expect((await call('GET', '/api/map/tiles/enoch/0/0/0', undefined, cookie)).status).toBe(502);
    // Nothing that failed was kept.
    expect(fs.existsSync(path.join(dir, 'maps/enoch/0/0/0.tile'))).toBe(false);
  });

  it('downloads every tile of the mission map, once, and records it', async () => {
    const { call, cookie, dir, events, tileRequests } = await setUp();
    events.length = 0;
    const started = await call('POST', '/api/map/tiles/download', undefined, cookie);
    expect(started.body).toMatchObject({ map: 'chernarusplus', total: 85 });
    await vi.waitFor(async () => expect((await call('GET', '/api/map/tiles/download', undefined, cookie)).body).toMatchObject({ state: 'done' }));
    expect((await call('GET', '/api/map/tiles/download', undefined, cookie)).body).toEqual({ state: 'done', map: 'chernarusplus', done: 85, total: 85, missing: 0, failed: 0, error: null });
    expect(tileRequests).toHaveLength(85);
    expect(fs.existsSync(path.join(dir, 'maps/chernarusplus/3/7/7.tile'))).toBe(true);
    expect((await call('GET', '/api/map', undefined, cookie)).body).toMatchObject({ saved: 'all', tiles: { maxZoom: 3 } });
    expect(events).toEqual([expect.stringMatching(/^changed: Map tiles downloaded: chernarusplus \(85 tiles\)/)]);

    // Nothing is asked twice: a second download finds every tile kept.
    await call('POST', '/api/map/tiles/download', undefined, cookie);
    await vi.waitFor(async () => expect((await call('GET', '/api/map/tiles/download', undefined, cookie)).body).toMatchObject({ state: 'done' }));
    expect(tileRequests).toHaveLength(85);
  });

  it('is for those who may edit the config', async () => {
    const { call, signedIn } = await setUp();
    const moderator = await signedIn('mona', 'moderator');
    for (const [method, url] of [
      ['GET', '/api/map'],
      ['GET', '/api/map/data'],
      ['GET', '/api/map/tiles/enoch/0/0/0'],
      ['GET', '/api/map/tiles/download'],
      ['POST', '/api/map/tiles/download'],
      ['DELETE', '/api/map/tiles/download'],
    ] as const) {
      expect((await call(method, url)).status, url).toBe(401);
      expect((await call(method, url, undefined, moderator)).status, url).toBe(403);
    }
  });
});
