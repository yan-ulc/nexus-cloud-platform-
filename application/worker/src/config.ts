export function readConfig(env: NodeJS.ProcessEnv = process.env) {
  function url(key: string, protocols: string[]) {
    let value: URL;
    try { value = new URL(env[key] ?? ''); } catch { throw new Error(`${key} must be a valid URL`); }
    if (!protocols.includes(value.protocol) || !value.hostname) throw new Error(`${key} has an unsupported URL`);
    return value;
  }
  function integer(key: string, fallback: number, min: number, max: number) {
    const raw = env[key] ?? String(fallback);
    if (!/^\d+$/.test(raw)) throw new Error(`${key} must be an integer`);
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${key} is out of range`);
    return value;
  }
  const appEnv = env.APP_ENV ?? 'local';
  if (!['local', 'dev', 'test', 'staging', 'prod'].includes(appEnv)) throw new Error('APP_ENV is invalid');
  const logLevel = env.LOG_LEVEL ?? 'info';
  if (!['debug', 'info', 'warn', 'error'].includes(logLevel)) throw new Error('LOG_LEVEL is invalid');
  url('DATABASE_URL', ['postgres:', 'postgresql:']);
  const redis = url('REDIS_URL', ['redis:', 'rediss:']);
  if (!/^\/(?:\d+)?$/.test(redis.pathname || '/') || Number(redis.pathname.slice(1)) > 15 || redis.search || redis.hash) throw new Error('REDIS_URL database must be 0..15');
  if (env.OTEL_EXPORTER_OTLP_ENDPOINT) url('OTEL_EXPORTER_OTLP_ENDPOINT', ['http:', 'https:']);
  const prefix = env.QUEUE_PREFIX ?? `nexus-${appEnv}`;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(prefix)) throw new Error('QUEUE_PREFIX is invalid');
  return {
    appEnv, logLevel, prefix, databaseUrl: env.DATABASE_URL!,
    connection: { host: redis.hostname, port: Number(redis.port || 6379),
      username: decodeURIComponent(redis.username) || undefined, password: decodeURIComponent(redis.password) || undefined,
      db: Number(redis.pathname.slice(1) || 0), ...(redis.protocol === 'rediss:' ? { tls: {} } : {}),
      connectTimeout: 5000 },
    jobAttempts: integer('WORKER_JOB_ATTEMPTS', 3, 1, 10),
    publishAttempts: integer('WORKER_PUBLISH_ATTEMPTS', 5, 1, 20),
    pollMs: integer('WORKER_POLL_MS', 1000, 100, 60000),
    concurrency: integer('WORKER_CONCURRENCY', 4, 1, 32),
  };
}
