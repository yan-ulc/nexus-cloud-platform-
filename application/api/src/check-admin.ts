import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { bootstrapAdmin } from './bootstrap-admin.js';

// Run only against the local synthetic lab. Fixtures are unique to this run.
const base = process.env.TEST_API_URL ?? 'http://localhost:8081';
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname)) throw new Error('Local lab API required');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const email = randomUUID() + '@example.invalid';
const customerEmail = randomUUID() + '@example.invalid';
const password = randomBytes(24).toString('hex');
let productId: string | undefined;
async function request(path: string, method: string, body: unknown, token?: string) {
  const response = await fetch(base + path, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
try {
  await bootstrapAdmin(pool, email, password);
  await assert.rejects(bootstrapAdmin(pool, email, randomBytes(24).toString('hex')), /already exists/);
  const login = await request('/api/auth/login', 'POST', { email, password });
  assert.equal(login.status, 200);
  assert.equal(login.body.data.user.role, 'admin');
  const adminToken = login.body.data.token;
  const registration = await request('/api/auth/register', 'POST', { email: customerEmail, password, role: 'admin' });
  assert.equal(registration.status, 201);
  assert.equal(registration.body.data.role, 'customer');
  const customer = await request('/api/auth/login', 'POST', { email: customerEmail, password });
  assert.equal(customer.status, 200);
  const product = { sku: randomUUID(), name: 'Admin integration fixture', price_minor: 100, stock: 2 };
  assert.equal((await request('/api/admin/products', 'POST', product)).status, 401);
  assert.equal((await request('/api/admin/products', 'POST', product, customer.body.data.token)).status, 403);
  const created = await request('/api/admin/products', 'POST', product, adminToken);
  productId = created.body.data?.id;
  assert.equal(created.status, 201);
  const updated = await request('/api/admin/products/' + productId, 'PATCH', { stock: 3 }, adminToken);
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.stock, 3);
  assert.equal((await request('/api/admin/products/' + productId, 'PATCH', { stock: 9 }, customer.body.data.token)).status, 403);
  const saved = await pool.query('SELECT stock FROM products WHERE id=$1', [productId]);
  assert.equal(saved.rows[0].stock, 3);
  console.log('PASS: bootstrap conflict protection, admin login/create/update, forced customer role, anonymous/customer denial');
} finally {
  if (productId) await pool.query('DELETE FROM products WHERE id=$1', [productId]);
  await pool.query('DELETE FROM users WHERE email=ANY($1::text[])', [[email, customerEmail]]);
  await pool.end();
}
