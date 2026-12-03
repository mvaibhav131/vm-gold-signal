import net from 'node:net';

import { describe, expect, it } from 'vitest';

import { RUNTIME_POOL, createPool, pemOf, poolConfigOf } from './pool';

const URL_WITH_SSLMODE =
  'postgres://vmgs_worker:pw@pg-1.aivencloud.com:12345/defaultdb?sslmode=require';
const PEM = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----';

describe('pemOf', () => {
  it('turns written \\n into line breaks, trims, and ends with one line break', () => {
    expect(pemOf('-----BEGIN CERTIFICATE-----\\nMIIB\\n-----END CERTIFICATE-----')).toBe(
      `${PEM}\n`,
    );
    expect(pemOf(`  ${PEM}\n\n`)).toBe(`${PEM}\n`);
  });
});

describe('poolConfigOf', () => {
  it('leaves the URL alone and has no ssl option without a CA (a URL with ?sslmode keeps working as it did)', () => {
    expect(poolConfigOf(URL_WITH_SSLMODE)).toEqual({ connectionString: URL_WITH_SSLMODE, max: 10 });
    expect(poolConfigOf(URL_WITH_SSLMODE, { max: 3 }).max).toBe(3);
  });

  it('with a CA gives a verified TLS connection and drops the sslmode of the URL, which would override it', () => {
    const config = poolConfigOf(URL_WITH_SSLMODE, { max: 2, ca: PEM });
    expect(config.ssl).toEqual({ ca: `${PEM}\n`, rejectUnauthorized: true });
    expect(config.connectionString).toBe(
      'postgres://vmgs_worker:pw@pg-1.aivencloud.com:12345/defaultdb',
    );
    expect(config.max).toBe(2);
  });

  it('drops every sslmode-like setting and keeps the other settings, the user, the password, the host and the port', () => {
    const config = poolConfigOf(
      'postgres://u:p%40ss@host:6543/db?sslmode=verify-full&sslrootcert=/x.pem&application_name=vmgs&uselibpqcompat=true',
      { ca: PEM },
    );
    const url = new URL(config.connectionString);
    expect([...url.searchParams.keys()]).toEqual(['application_name']);
    expect(url.username).toBe('u');
    expect(url.password).toBe('p%40ss');
    expect(url.host).toBe('host:6543');
    expect(url.pathname).toBe('/db');
  });

  it('never turns verification off', () => {
    expect(poolConfigOf(URL_WITH_SSLMODE, { ca: PEM }).ssl?.rejectUnauthorized).toBe(true);
    expect(poolConfigOf(URL_WITH_SSLMODE.replace('require', 'no-verify'), { ca: PEM }).ssl).toEqual(
      {
        ca: `${PEM}\n`,
        rejectUnauthorized: true,
      },
    );
  });

  it('has a query timeout and TCP keep-alive only when asked, with or without a CA', () => {
    expect(poolConfigOf(URL_WITH_SSLMODE, { queryTimeoutMs: 30_000, keepAliveMs: 10_000 })).toEqual(
      {
        connectionString: URL_WITH_SSLMODE,
        max: 10,
        query_timeout: 30_000,
        keepAlive: true,
        keepAliveInitialDelayMillis: 10_000,
      },
    );
    expect(poolConfigOf(URL_WITH_SSLMODE, { ca: PEM, ...RUNTIME_POOL })).toMatchObject({
      ssl: { rejectUnauthorized: true },
      query_timeout: 30_000,
      keepAlive: true,
    });
    expect(poolConfigOf(URL_WITH_SSLMODE, { ca: PEM })).not.toHaveProperty('query_timeout');
  });

  it('refuses a timing that is not a whole number of milliseconds above zero', () => {
    for (const change of [
      { queryTimeoutMs: 0 },
      { queryTimeoutMs: -1 },
      { queryTimeoutMs: 1.5 },
      { keepAliveMs: 0 },
    ]) {
      expect(() => poolConfigOf(URL_WITH_SSLMODE, change)).toThrow(RangeError);
    }
  });
});

/** A server that speaks just enough Postgres to be connected to, and then never answers a query (a connection that died silently). */
function silentPostgres(): Promise<{ port: number; close: () => Promise<void> }> {
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => undefined);
    socket.once('data', () => {
      // AuthenticationOk, then ReadyForQuery (idle); whatever comes after is not answered
      socket.write(Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0, 0x5a, 0, 0, 0, 5, 0x49]));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        port: (server.address() as net.AddressInfo).port,
        close: () =>
          new Promise((done) => {
            for (const socket of sockets) socket.destroy();
            server.close(() => {
              done();
            });
          }),
      });
    });
  });
}

describe('createPool against a database that does not answer', () => {
  it('fails a query after the timeout and drops its connection, where without a timeout it would wait for ever', async () => {
    const server = await silentPostgres();
    const pool = createPool(`postgres://u:p@127.0.0.1:${String(server.port)}/db`, {
      max: 2,
      queryTimeoutMs: 250,
    });
    try {
      const started = Date.now();
      await expect(pool.query('SELECT 1')).rejects.toThrow('Query read timeout');
      expect(Date.now() - started).toBeGreaterThanOrEqual(200);
      expect(Date.now() - started).toBeLessThan(5_000);
      // the connection that did not answer is not kept: the pool does not hand it to the next caller
      expect(pool.totalCount).toBe(0);
      // and the pool goes on: the next query gets a fresh connection and fails in the same way
      await expect(pool.query('SELECT 2')).rejects.toThrow('Query read timeout');
    } finally {
      await pool.end();
      await server.close();
    }
  });
});
