/**
 * Run after API, frontend and worker are ready:
 *   node --env-file=<local-service-env> tests/browser/phase01.mjs
 * Required: DATABASE_URL, REDIS_URL (same DB/queue as the running services).
 * Optional: E2E_BASE_URL (http://localhost:5173), E2E_BROWSER_CHANNEL
 * (defaults to msedge on Windows, bundled Chromium elsewhere),
 * E2E_TIMEOUT_MS (60000), QUEUE_PREFIX, APP_ENV.
 * Passwords/tokens stay in memory; no traces, videos or failure screenshots.
 */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { Pool } from 'pg';
import { Queue } from 'bullmq';
import { tsImport } from 'tsx/esm/api';

const root = new URL('../../', import.meta.url);
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const timeout = Number(process.env.E2E_TIMEOUT_MS ?? 60000);
const tag = randomUUID();
const customerEmail = `browser-customer-${tag}@example.test`;
const adminEmail = `browser-admin-${tag}@example.test`;
const password = randomBytes(24).toString('base64url');
const sku = `browser-${tag}`;
const name = `Browser fixture ${tag}`;
let stage = 'configuration';
let pool, queue, browser;
let failed = false;
let pageErrors = 0;

async function eventually(check, message) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(250);
  }
  throw new Error(message);
}

// Never stringify responses or Playwright errors: auth failures can contain inputs.
async function actionResponse(page, method, path, action, expectedStatus) {
  const [response] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === method),
    action(),
  ]);
  assert.equal(response.status(), expectedStatus, 'Unexpected API response status');
  return response;
}

async function login(page, email) {
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await actionResponse(page, 'POST', '/api/auth/login',
    () => page.getByRole('button', { name: 'Login', exact: true }).click(), 200);
  await page.getByRole('button', { name: 'Logout', exact: true }).waitFor();
}

async function cleanup() {
  if (!pool) return;
  // Exact random identities only; never truncate tables or clear shared queues.
  const client = await pool.connect();
  try {
    // Wait before taking outbox locks: an active worker needs those same locks.
    const existing = await client.query(`SELECT id FROM outbox
      WHERE payload->>'orderId' IN (SELECT o.id::text FROM orders o
        JOIN users u ON u.id=o.user_id WHERE u.email=$1)`, [customerEmail]);
    for (const { id } of existing.rows) {
      const job = await queue.getJob(id);
      if (job) await eventually(async () => (await job.getState()) !== 'active', 'Fixture job still active');
    }
    await client.query('BEGIN');
    const events = await client.query(`SELECT id FROM outbox
      WHERE payload->>'orderId' IN (SELECT o.id::text FROM orders o
        JOIN users u ON u.id=o.user_id WHERE u.email=$1) FOR UPDATE`, [customerEmail]);
    for (const { id } of events.rows) {
      const job = await queue.getJob(id);
      if (job) {
        // If a worker claimed it meanwhile, remove rejects and we roll back safely.
        await job.remove();
      }
    }
    await client.query('DELETE FROM outbox WHERE id=ANY($1::uuid[])', [events.rows.map(e => e.id)]);
    await client.query('DELETE FROM orders WHERE user_id IN (SELECT id FROM users WHERE email=$1)', [customerEmail]);
    await client.query('DELETE FROM products WHERE sku=$1', [sku]);
    await client.query('DELETE FROM users WHERE email=ANY($1::text[])', [[customerEmail, adminEmail]]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

try {
  assert.ok(Number.isFinite(timeout) && timeout > 0, 'Invalid timeout');
  const target = new URL(baseURL);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(target.hostname), 'Local frontend required');
  const { readConfig } = await tsImport(new URL('application/worker/src/config.ts', root).href, import.meta.url);
  const config = readConfig();
  const { bootstrapAdmin } = await tsImport(new URL('application/api/src/bootstrap-admin.ts', root).href, import.meta.url);
  pool = new Pool({ connectionString: config.databaseUrl, connectionTimeoutMillis: 5000, statement_timeout: 15000 });
  pool.on('error', () => { failed = true; });
  queue = new Queue('orders', { prefix: config.prefix,
    connection: { ...config.connection, enableOfflineQueue: false, maxRetriesPerRequest: 1 } });
  queue.on('error', () => { failed = true; });
  stage = 'admin bootstrap';
  await bootstrapAdmin(pool, adminEmail, password);
  stage = 'browser launch';
  const channel = process.env.E2E_BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chromium');
  browser = await chromium.launch({ headless: true, ...(channel === 'chromium' ? {} : { channel }) });
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 1100 } });
  context.setDefaultTimeout(timeout);
  const page = await context.newPage();
  page.on('pageerror', () => { pageErrors++; });
  await page.goto('/');
  await page.getByRole('heading', { level: 1 }).waitFor();

  stage = 'admin login and catalog create';
  await login(page, adminEmail);
  const admin = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Admin catalog', exact: true }) });
  await admin.getByLabel('SKU', { exact: true }).fill(sku);
  await admin.getByLabel('Name', { exact: true }).fill(name);
  await admin.getByLabel('Description', { exact: true }).fill('Isolated automated browser fixture');
  await admin.getByLabel('Price (minor units)', { exact: true }).fill('12500');
  await admin.getByLabel('Stock', { exact: true }).fill('5');
  const created = await actionResponse(page, 'POST', '/api/admin/products',
    () => admin.getByRole('button', { name: 'Save product', exact: true }).click(), 201);
  const product = (await created.json()).data;
  assert.equal(product.sku, sku);
  await page.getByRole('button', { name: 'Logout', exact: true }).click();

  stage = 'customer registration and login';
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill(customerEmail);
  await page.getByLabel('Password', { exact: true }).fill(password);
  const registered = await actionResponse(page, 'POST', '/api/auth/register',
    () => page.getByRole('button', { name: 'Register', exact: true }).click(), 201);
  assert.equal((await registered.json()).data.role, 'customer');
  await login(page, customerEmail);
  assert.equal(await page.getByRole('heading', { name: 'Admin catalog', exact: true }).count(), 0);

  stage = 'product detail and cart';
  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) });
  await actionResponse(page, 'GET', `/api/products/${product.id}`,
    () => card.getByRole('button', { name: 'Details', exact: true }).click(), 200);
  await page.getByRole('button', { name: 'Close details', exact: true }).click();
  await card.getByRole('button', { name: 'Add to cart', exact: true }).click();
  await page.getByLabel('Quantity', { exact: true }).fill('2');
  assert.equal(await page.getByLabel('Quantity', { exact: true }).inputValue(), '2');

  stage = 'checkout request and order completion';
  const checkout = await actionResponse(page, 'POST', '/api/orders',
    () => page.getByRole('button', { name: 'Checkout', exact: true }).click(), 201);
  const sent = checkout.request();
  assert.match(sent.headers()['content-type'], /application\/json/);
  assert.ok(sent.headers().authorization?.startsWith('Bearer '), 'Checkout requires bearer auth');
  assert.ok(sent.headers()['idempotency-key'], 'Checkout requires an idempotency key');
  assert.deepEqual(sent.postDataJSON(), { items: [{ product_id: Number(product.id), quantity: 2 }] });
  const order = (await checkout.json()).data;
  assert.equal(order.total_minor, 25000);
  const orderSection = page.locator('section').filter({ has: page.getByRole('heading', { name: `Order #${order.id}`, exact: true }) });
  await orderSection.getByText('completed', { exact: true }).waitFor();
  await page.getByText('Your cart is empty.', { exact: true }).waitFor();
  // Verify persisted state, including quantity/price and the single stock decrement.
  const persisted = await pool.query(`SELECT o.status,o.total_minor,i.quantity,i.unit_price_minor,p.stock
    FROM orders o JOIN order_items i ON i.order_id=o.id JOIN products p ON p.id=i.product_id
    WHERE o.id=$1 AND p.sku=$2`, [order.id, sku]);
  assert.deepEqual(persisted.rows, [{ status: 'completed', total_minor: 25000, quantity: 2, unit_price_minor: 12500, stock: 3 }]);

  stage = 'order lookup after fresh login';
  await page.getByRole('button', { name: 'Logout', exact: true }).click();
  await login(page, customerEmail);
  await page.getByLabel('Order ID', { exact: true }).fill(order.id);
  await actionResponse(page, 'GET', `/api/orders/${order.id}`,
    () => page.getByRole('button', { name: 'View order', exact: true }).click(), 200);
  await orderSection.getByText('completed', { exact: true }).waitFor();
  assert.equal(pageErrors, 0, 'Browser emitted uncaught errors');

  stage = 'credential-free screenshot';
  const artifacts = new URL('.artifacts/', root);
  await mkdir(artifacts, { recursive: true });
  await page.screenshot({ path: fileURLToPath(new URL(`phase01-${tag}.png`, artifacts)), fullPage: true,
    mask: [page.locator('section').filter({ has: page.getByRole('heading', { name: 'Your account', exact: true }) }), page.locator('input')] });
  console.log('PASS: admin catalog, customer registration/login, cart, checkout, completed status and UUID lookup.');
  console.log(`Screenshot: .artifacts/phase01-${tag}.png`);
} catch {
  failed = true;
  console.error(`FAIL: phase01 browser E2E at ${stage}. Error detail suppressed to protect credentials.`);
} finally {
  await browser?.close().catch(() => { failed = true; });
  try { await cleanup(); }
  catch { failed = true; console.error('FAIL: fixture cleanup; only this run\'s records may remain.'); }
  await queue?.close().catch(() => { failed = true; });
  await pool?.end().catch(() => { failed = true; });
  process.exitCode = failed ? 1 : 0;
}
