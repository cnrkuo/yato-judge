import { resolve } from 'node:path';

/** A secret from the environment: empty when unset, else at least 32 characters. */
function secret(name: string): string {
  const value = process.env[name] ?? '';
  if (value !== '' && value.length < 32) throw new Error(`${name} must be at least 32 characters long`);
  return value;
}

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value)) throw new Error(`${name} must be an integer`);
  return value;
}

/** Runtime configuration, read once from the environment. */
export const config = {
  port: int('PORT', 3001),
  host: process.env.HOST ?? '127.0.0.1',
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://yato:yato@localhost:5432/yato',
  /** How long boot waits for PostgreSQL to come up. */
  databaseWaitSec: int('DATABASE_WAIT_SEC', 60),
  rabbitmqUrl: process.env.RABBITMQ_URL ?? 'amqp://guest:guest@localhost:5672',
  /** How many queued writes are applied to PostgreSQL at the same time. */
  dbWriteConcurrency: int('DB_WRITE_CONCURRENCY', 8),
  dataDir: resolve(process.env.DATA_DIR ?? './data'),
  sessionTtlDays: int('SESSION_TTL_DAYS', 30),
  /** A submission stuck in JUDGING longer than this is handed out again. */
  judgeTimeoutSec: int('JUDGE_TIMEOUT_SEC', 600),
  /**
   * Seconds a user must wait between two submissions (administrators are
   * exempt); 0 turns the limit off. A running contest may set its own for
   * the submissions that count for it.
   */
  submitIntervalSec: int('SUBMIT_INTERVAL_SEC', 60),
  /**
   * Registers (or re-keys) a judge machine with this token at boot, so a
   * judge started next to the API (docker compose) needs no manual setup.
   */
  bundledJudgeToken: process.env.BUNDLED_JUDGE_TOKEN ?? '',
  bundledJudgeName: process.env.BUNDLED_JUDGE_NAME || 'bundled',
  /**
   * Shared with the web server, which sends it with the visitor's address it
   * forwards (`X-Forwarded-For`). Unset, that address is believed from
   * loopback only, which suits a web server on the same host and nothing
   * else: behind Docker every visitor would seem to be the web container.
   */
  proxySecret: secret('PROXY_SECRET'),
  maxUploadBytes: int('MAX_UPLOAD_MB', 256) * 1024 * 1024,
};
