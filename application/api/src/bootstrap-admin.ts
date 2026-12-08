import bcrypt from 'bcryptjs';
import type { Pool } from 'pg';
import { z } from 'zod';

const input = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(72),
});

export async function bootstrapAdmin(pool: Pool, email: string | undefined, password: string | undefined) {
  const parsed = input.safeParse({ email, password });
  if (!parsed.success) throw new Error('Provide ADMIN_EMAIL and ADMIN_PASSWORD (12-72 characters)');
  const hash = await bcrypt.hash(parsed.data.password, 12);
  const result = await pool.query(
    "INSERT INTO users(email,password_hash,role) VALUES ($1,$2,'admin') ON CONFLICT(email) DO NOTHING RETURNING id",
    [parsed.data.email, hash],
  );
  if (!result.rowCount) throw new Error('Account already exists; no credentials or roles changed');
  return result.rows[0].id as string;
}
