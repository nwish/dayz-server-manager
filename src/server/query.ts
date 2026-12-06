import dgram from 'node:dgram';
import type { QueryProbe } from '../shared/types.js';

// Source engine query (A2S_INFO), what the Steam server browser asks the game's query port.
const HEADER = Buffer.from([0xff, 0xff, 0xff, 0xff]);
const INFO_REQUEST = Buffer.concat([HEADER, Buffer.from('TSource Engine Query\0', 'ascii')]);
const CHALLENGE = 0x41;
const INFO = 0x49;

class Reader {
  private at = 0;
  constructor(private readonly data: Buffer) {}

  byte(): number {
    if (this.at >= this.data.length) throw new Error('short packet');
    return this.data[this.at++]!;
  }

  short(): number {
    return this.byte() | (this.byte() << 8);
  }

  text(): string {
    const end = this.data.indexOf(0, this.at);
    if (end < 0) throw new Error('short packet');
    const text = this.data.toString('utf8', this.at, end);
    this.at = end + 1;
    return text;
  }
}

/** Reads an A2S_INFO answer after its type byte. */
export function parseInfo(packet: Buffer): Omit<Extract<QueryProbe, { ok: true }>, 'ok' | 'pingMs'> {
  const read = new Reader(packet);
  read.byte(); // protocol
  const name = read.text();
  const map = read.text();
  read.text(); // folder
  read.text(); // game
  read.short(); // app id
  const players = read.byte();
  const maxPlayers = read.byte();
  for (let i = 0; i < 5; i++) read.byte(); // bots, type, environment, visibility, VAC
  return { name, map, players, maxPlayers, version: read.text() };
}

/**
 * Asks the query port of the game what Steam would ask it. Answers whether the port answers and
 * what it says; whether the port is reachable from the internet is something only a host outside
 * can tell.
 */
export function probeQuery(host: string, port: number, timeoutMs = 3000): Promise<QueryProbe> {
  const socket = dgram.createSocket('udp4');
  const started = Date.now();

  return new Promise<QueryProbe>((resolve) => {
    const done = (result: QueryProbe) => {
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.on('error', () => {});
      socket.close();
      resolve(result);
    };
    const timer = setTimeout(() => done({ ok: false, error: 'The query port did not answer' }), timeoutMs);

    socket.on('error', (error) => done({ ok: false, error: error.message }));
    socket.on('message', (data) => {
      if (data.length < 5 || !data.subarray(0, 4).equals(HEADER)) return;
      // Newer servers ask to repeat the request with a challenge number.
      if (data[4] === CHALLENGE) return socket.send(Buffer.concat([INFO_REQUEST, data.subarray(5, 9)]));
      if (data[4] !== INFO) return;
      try {
        done({ ok: true, ...parseInfo(data.subarray(5)), pingMs: Date.now() - started });
      } catch {
        done({ ok: false, error: 'The query port sent an answer that is not a server info' });
      }
    });
    socket.connect(port, host, () => socket.send(INFO_REQUEST));
  });
}
