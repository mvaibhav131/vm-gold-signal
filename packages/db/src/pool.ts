import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';

import type { DB } from './types.generated';

const DATE_OID: number = pg.types.builtins.DATE;

function parseColumn(oid: number, format?: 'text' | 'binary'): (value: string) => unknown {
  if (oid === DATE_OID) return (value) => value;
  // pg types the oid as an enum (TypeId) although it hands out plain numbers.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-assignment
  return pg.types.getTypeParser(oid, format) as (value: string) => unknown;
}

export interface PoolOptions {
  max?: number;
  /**
   * The PEM text of the CA that signed the certificate of the database (a managed Postgres hands it out as `ca.pem`).
   * For a host where no file can be mounted for `NODE_EXTRA_CA_CERTS`. The connection is then TLS and verified against
   * this CA: TLS verification is never switched off (01_HLD section 8).
   */
  ca?: string | undefined;
  /**
   * A query that has no answer after this many milliseconds fails with "Query read timeout" and its connection is
   * dropped, instead of waiting for ever. Without it a connection that died without a word (a network that drops
   * packets between two hosts) holds its query until the operating system gives up, which was minutes on 1 December 2026.
   */
  queryTimeoutMs?: number | undefined;
  /** TCP keep-alive probes on a connection that is idle for this many milliseconds, so that a dead one is noticed. */
  keepAliveMs?: number | undefined;
}

/** What the long-running programs (the worker and the api) use: a query that takes longer than 30 s is not a query that will answer. */
export const RUNTIME_POOL = { queryTimeoutMs: 30_000, keepAliveMs: 10_000 } as const;

/** A PEM kept in an environment variable on one line has `\n` for its line breaks. */
export function pemOf(text: string): string {
  return `${text.replaceAll('\\n', '\n').trim()}\n`;
}

export interface PoolSettings {
  connectionString: string;
  max: number;
  ssl?: { ca: string; rejectUnauthorized: true };
  query_timeout?: number;
  keepAlive?: true;
  keepAliveInitialDelayMillis?: number;
}

/**
 * What `pg.Pool` gets for a URL. With a CA, the `sslmode` family of the URL is dropped (the URL a managed Postgres
 * gives ends in `?sslmode=require`, and the driver would let that override the options) and the connection is TLS
 * with the certificate checked against the CA and the host name checked as well.
 */
export function poolConfigOf(connectionString: string, options: PoolOptions = {}): PoolSettings {
  const max = options.max ?? 10;
  for (const [name, value] of [
    ['queryTimeoutMs', options.queryTimeoutMs],
    ['keepAliveMs', options.keepAliveMs],
  ] as const) {
    if (value !== undefined && !(Number.isInteger(value) && value > 0)) {
      throw new RangeError(`${name} must be a whole number of milliseconds above zero`);
    }
  }
  const timing: Partial<PoolSettings> = {
    ...(options.queryTimeoutMs === undefined ? {} : { query_timeout: options.queryTimeoutMs }),
    ...(options.keepAliveMs === undefined
      ? {}
      : { keepAlive: true as const, keepAliveInitialDelayMillis: options.keepAliveMs }),
  };
  if (options.ca === undefined) return { connectionString, max, ...timing };
  const url = new URL(connectionString);
  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'uselibpqcompat']) {
    url.searchParams.delete(key);
  }
  return {
    connectionString: url.toString(),
    max,
    ssl: { ca: pemOf(options.ca), rejectUnauthorized: true },
    ...timing,
  };
}

/**
 * A connection pool. `date` columns come back as `YYYY-MM-DD` strings: the driver's own parsing
 * would build a Date in the local time zone of the process, which shifts the day.
 */
export function createPool(connectionString: string, options: PoolOptions = {}): pg.Pool {
  return new pg.Pool({
    ...poolConfigOf(connectionString, options),
    types: { getTypeParser: parseColumn as typeof pg.types.getTypeParser },
  });
}

/** Typed query builder over a pool. The pool belongs to the caller, who ends it on shutdown. */
export function createDb(pool: pg.Pool): Kysely<DB> {
  return new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
}
