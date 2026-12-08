import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { MapData, MapInfo } from '../shared/types.js';
import { HttpError } from '../errors.js';
import { allow } from './access.js';
import type { Services } from './routes.js';

const tileParams = z.object({ map: z.string(), z: z.coerce.number().int().min(0), x: z.coerce.number().int().min(0), y: z.coerce.number().int().min(0) });

/** The map of the current mission: what its spawn files place on it, and its picture tiles. */
export function mapRoutes(app: FastifyInstance, { map }: Services): void {
  app.get('/api/map', allow('config'), async (): Promise<MapInfo> => map.info());

  app.get('/api/map/data', allow('config'), async (): Promise<MapData> => map.data());

  /** A tile from the configured tile source. The browser caches it: tiles of a map do not change. */
  app.get('/api/map/tiles/:map/:z/:x/:y', allow('config'), async (request, reply) => {
    const { map: id, z, x, y } = tileParams.parse(request.params);
    const tile = await map.tile(id, z, x, y);
    if (!tile) throw new HttpError(404, 'No such tile');
    return reply.header('content-type', tile.type).header('cache-control', 'private, max-age=86400').send(tile.body);
  });
}
