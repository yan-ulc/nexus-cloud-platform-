import { z } from 'zod';

const schema = z.object({
  APP_ENV: z.enum(['local', 'test', 'dev', 'staging', 'prod']).default('local'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  DATABASE_URL: z.string().url().refine(value => {
    const url = new URL(value);
    return ['postgres:', 'postgresql:'].includes(url.protocol);
  }),
  AUTH_SECRET: z.string().min(32).refine(value =>
    !value.includes('replace-with') && !value.includes('local-only-change-me')),
});

export function readConfig(env: Record<string, string | undefined>) {
  const result = schema.safeParse(env);
  if (!result.success) {
    // Report field names only: URLs and tokens must never appear in errors.
    const fields = [...new Set(result.error.issues.map(issue => issue.path.join('.')))];
    throw new Error('Invalid configuration fields: ' + fields.join(', '));
  }
  return result.data;
}
