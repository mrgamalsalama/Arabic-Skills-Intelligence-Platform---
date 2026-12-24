import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      min: 0,
      idleTimeoutMillis: 8000,
      connectionTimeoutMillis: 20000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 5000,
      allowExitOnIdle: true,
    });

    global._postgresPool.on('error', (err) => {
      // Cloud SQL scale-to-zero or proxy idle timeouts may close idle sockets;
      // pg.Pool automatically evicts the dead client, so only log non-transient errors.
      if (!isTransientDbError(err)) {
        console.error('Unexpected error on idle SQL pool client:', err);
      }
    });
  }
  return global._postgresPool;
};

const TRANSIENT_DB_CODES = new Set([
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
  '08000', // connection_exception
  '08001', // sqlclient_unable_to_establish_sqlconnection
  '08003', // connection_does_not_exist
  '08004', // sqlserver_rejected_establishment_of_sqlconnection
  '08006', // connection_failure
  '08P01', // protocol_violation
  'ECONNRESET',
  'ECONNREFUSED',
  'EPIPE',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EHOSTUNREACH',
]);

const TRANSIENT_DB_MESSAGE_PATTERNS = [
  'connection terminated unexpectedly',
  'connection terminated',
  'client has encountered a connection error',
  'terminating connection due to administrator command',
  'the database system is starting up',
  'connection timeout',
  'timeout expired',
  'socket hang up',
  'server closed the connection unexpectedly',
];

export function isTransientDbError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current; depth += 1) {
    if (typeof current === 'object') {
      const errObj = current as {
        code?: unknown;
        errno?: unknown;
        message?: unknown;
        cause?: unknown;
      };
      if (typeof errObj.code === 'string' && TRANSIENT_DB_CODES.has(errObj.code)) {
        return true;
      }
      if (typeof errObj.errno === 'string' && TRANSIENT_DB_CODES.has(errObj.errno)) {
        return true;
      }
      if (typeof errObj.message === 'string') {
        const lower = errObj.message.toLowerCase();
        if (TRANSIENT_DB_MESSAGE_PATTERNS.some((pattern) => lower.includes(pattern))) {
          return true;
        }
      }
      current = errObj.cause;
    } else if (typeof current === 'string') {
      const lower = current.toLowerCase();
      return TRANSIENT_DB_MESSAGE_PATTERNS.some((pattern) => lower.includes(pattern));
    } else {
      break;
    }
  }
  return false;
}

export async function withDbRetry<T>(
  operation: () => Promise<T>,
  options: { maxAttempts?: number; baseDelayMs?: number } = {}
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 4;
  const baseDelayMs = options.baseDelayMs ?? 250;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt >= maxAttempts || !isTransientDbError(error)) {
        throw error;
      }
      const delayMs = baseDelayMs * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw lastError;
}

const pool = createPool();

export const db = drizzle(pool, { schema });
export { pool };
