import { describe, it, expect } from 'vitest';
import { readConfig } from './config.js';
const valid = { DATABASE_URL: 'postgres://localhost/nexus', REDIS_URL: 'redis://localhost:6379/0' };
describe('worker startup configuration', () => {
  it('requires dependency URLs without leaking values', () => {
    expect(() => readConfig({})).toThrow('DATABASE_URL');
    expect(() => readConfig({ ...valid, REDIS_URL: 'https://secret@host' })).toThrow('REDIS_URL');
  });
  it.each(['0', '-1', '11', 'Infinity', '1.2', 'no'])('rejects invalid attempt limit %s', value => {
    expect(() => readConfig({ ...valid, WORKER_JOB_ATTEMPTS: value })).toThrow('WORKER_JOB_ATTEMPTS');
  });
  it('supports TLS, decoded credentials and isolated environment prefix', () => {
    const result = readConfig({ ...valid, APP_ENV: 'test', REDIS_URL: 'rediss://user:p%40ss@localhost:6380/2' });
    expect(result.connection).toMatchObject({ tls: {}, username: 'user', password: 'p@ss', port: 6380, db: 2 });
    expect(result.prefix).toBe('nexus-test');
  });
  it.each(['redis://host/-1', 'redis://host/16', 'redis://host/abc', 'redis://host/0?x=y'])('rejects ambiguous redis settings %s', REDIS_URL => {
    expect(() => readConfig({ ...valid, REDIS_URL })).toThrow('REDIS_URL');
  });
});
