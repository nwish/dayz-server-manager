import { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../errors.js';
import { plural } from '../shared/format.js';
import type { MapData, MapInfo, UploadedTiles } from '../shared/types.js';
import { allow } from './access.js';
import type { Services } from './routes.js';

const tileParams = z.object({ map: z.string(), z: z.coerce.number().int().min(0), x: z.coerce.number().int().min(0), y: z.coerce.number().int().min(0) });

/** The map of the current mission: what its spawn files place on it, and its picture tiles, which come from uploaded map packages. */
export function mapRoutes(app: FastifyInstance, { map, events }: Services): void {
  const { record } = events;

  app.get('/api/map', allow('config'), async (): Promise<MapInfo> => map.info());

  app.get('/api/map/data', allow('config'), async (): Promise<MapData> => map.data());

  /** A tile of the map, from the manager's own folder. The browser keeps it: tiles of a map do not change. */
  app.get('/api/map/tiles/:map/:z/:x/:y', allow('config'), async (request, reply) => {
    const { map: id, z, x, y } = tileParams.parse(request.params);
    const tile = map.tile(id, z, x, y);
    if (!tile) throw new HttpError(404, 'No such tile');
    return reply.header('content-type', tile.type).header('cache-control', 'private, max-age=86400').send(tile.body);
  });

  /** Replaces the tiles of the map a map package (the raw `.tar.gz`) is of. */
  app.post('/api/map/tiles', allow('config'), async (request): Promise<UploadedTiles> => {
    if (!(request.body instanceof Readable)) throw new HttpError(400, 'Expected a .tar.gz file');
    const uploaded = await map.upload(request.body);
    record('changed', `Map tiles uploaded: ${uploaded.map} (${plural(uploaded.tiles, 'tile')})`);
    return uploaded;
  });
}
