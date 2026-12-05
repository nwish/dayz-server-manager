import dgram from 'node:dgram';
import { afterEach, describe, expect, it } from 'vitest';
import { probeQuery } from './query.js';

const HEADER = [0xff, 0xff, 0xff, 0xff];
const cstring = (text: string) => Buffer.from(`${text}\0`);

const info = Buffer.concat([
  Buffer.from([...HEADER, 0x49, 17]),
  cstring('My Server'),
  cstring('chernarusplus'),
  cstring('dayz'),
  cstring('DayZ'),
  Buffer.from([0x00, 0x00, 5, 60, 0, 0x64, 0x6c, 0, 1]),
  cstring('1.28.160'),
]);

const sockets: dgram.Socket[] = [];
afterEach(() => sockets.splice(0).forEach((socket) => socket.close()));

/** A query port that answers each request with `answer(request)`, or stays silent when it returns null. */
async function queryPort(answer: (request: Buffer) => Buffer | null): Promise<number> {
  const socket = dgram.createSocket('udp4');
  sockets.push(socket);
  socket.on('message', (request, remote) => {
    const response = answer(request);
    if (response) socket.send(response, remote.port, remote.address);
  });
  await new Promise<void>((resolve) => socket.bind(0, '127.0.0.1', resolve));
  return socket.address().port;
}

describe('probeQuery', () => {
  it('reads the server info, also when the server asks for a challenge first', async () => {
    const challenge = Buffer.from([...HEADER, 0x41, 1, 2, 3, 4]);
    const port = await queryPort((request) => (request.length === 25 ? challenge : request.subarray(25).equals(challenge.subarray(5)) ? info : null));

    expect(await probeQuery('127.0.0.1', port, 1000)).toEqual({
      ok: true,
      name: 'My Server',
      map: 'chernarusplus',
      players: 5,
      maxPlayers: 60,
      version: '1.28.160',
      pingMs: expect.any(Number),
    });
  });

  it('says so when the port stays silent', async () => {
    const port = await queryPort(() => null);
    expect(await probeQuery('127.0.0.1', port, 100)).toEqual({ ok: false, error: 'The query port did not answer' });
  });

  it('rejects an answer that is not a server info', async () => {
    const port = await queryPort(() => Buffer.from([...HEADER, 0x49, 17, 0x41]));
    expect(await probeQuery('127.0.0.1', port, 1000)).toEqual({ ok: false, error: 'The query port sent an answer that is not a server info' });
  });
});
