import { describe, expect, it } from 'vitest';
import { readConfig } from './config.js';

const valid = { DATABASE_URL: 'postgres://test:test@localhost/test', AUTH_SECRET: 'a'.repeat(64) };
describe('startup configuration', () => {
  it('accepts explicit credentials and defaults the local port', () => {
    expect(readConfig(valid).PORT).toBe(8080);
  });
  it.each([undefined, '', 'local-only-change-me', 'replace-with-a-long-random-secret'])(
    'rejects missing, short, or placeholder signing keys', secret => {
      expect(() => readConfig({ ...valid, AUTH_SECRET: secret })).toThrow('AUTH_SECRET');
    },
  );
  it.each(['0', '65536', 'abc', '1.5'])('rejects invalid ports', port => {
    expect(() => readConfig({ ...valid, PORT: port })).toThrow('PORT');
  });
  it('rejects non-Postgres URLs without disclosing credentials', () => {
    expect(() => readConfig({ ...valid, DATABASE_URL: 'https://private:password@example.test' }))
      .toThrow(/^Invalid configuration fields: DATABASE_URL$/);
  });
  it('requires explicit database configuration', () => {
    expect(() => readConfig({ AUTH_SECRET: valid.AUTH_SECRET })).toThrow('DATABASE_URL');
  });
});
