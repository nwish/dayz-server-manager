import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../errors.js';
import type { MapData, MapInfo, TileDownload } from '../shared/types.js';
import { allow } from './access.js';
import type { Services } from './routes.js';

const tileParams = z.object({ map: z.string(), z: z.coerce.number().int().min(0), x: z.coerce.number().int().min(0), y: z.coerce.number().int().min(0) });

/** The map of the current mission: what its spawn files place on it, and its picture tiles. */
export function mapRoutes(app: FastifyInstance, { map, events }: Services): void {
  const { record } = events;

  app.get('/api/map', allow('config'), async (): Promise<MapInfo> => map.info());

  app.get('/api/map/data', allow('config'), async (): Promise<MapData> => map.data());

  /** A tile of the map, from the manager's own folder or, where it is not there yet, from the tile source. The browser keeps it: tiles of a map do not change. */
  app.get('/api/map/tiles/:map/:z/:x/:y', allow('config'), async (request, reply) => {
    const { map: id, z, x, y } = tileParams.parse(request.params);
    const tile = await map.tile(id, z, x, y);
    if (!tile) throw new HttpError(404, 'No such tile');
    return reply.header('content-type', tile.type).header('cache-control', 'private, max-age=86400').send(tile.body);
  });

  app.get('/api/map/tiles/download', allow('config'), async (): Promise<TileDownload> => map.status());

  /** Begins to download the tiles of the current mission's map that the manager does not keep yet. Answers at once; the status follows it. */
  app.post('/api/map/tiles/download', allow('config'), async (): Promise<TileDownload> => {
    return map.startDownload(({ state, map: id, done, missing, failed, error }) => {
      if (state === 'done') record('changed', `Map tiles downloaded: ${id} (${done} tiles${missing > 0 ? `, ${missing} missing at the source` : ''}${failed > 0 ? `, ${failed} failed` : ''})`);
      else if (state === 'failed') record('changed', `Map tile download failed: ${id}: ${error}`);
    });
  });

  app.delete('/api/map/tiles/download', allow('config'), async () => {
    map.cancelDownload();
    return { ok: true };
  });
}
