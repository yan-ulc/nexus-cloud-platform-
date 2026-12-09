import { z } from 'zod';

const schema = z.object({
  APP_ENV: z.enum(['local', 'test', 'dev', 'staging', 'prod']).default('local'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  DATABASE_URL: z.string().url().refine(value => {
    const url = new URL(value);
    return ['postgres:', 'postgresql:'].includes(url.protocol);
  }),
  S3_ENDPOINT: z.string().url().optional(),
  S3_BUCKET: z.string().min(1).optional(),
  S3_ACCESS_KEY: z.string().min(1).optional(),
  S3_SECRET_KEY: z.string().min(1).optional(),
  S3_REGION: z.string().min(1).default('us-east-1'),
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
  const storage = ['S3_ENDPOINT','S3_BUCKET','S3_ACCESS_KEY','S3_SECRET_KEY'] as const;
  if (storage.some(key => result.data[key] !== undefined) && storage.some(key => !result.data[key])) {
    throw new Error('Invalid configuration fields: S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY');
  }
  return result.data;
}
