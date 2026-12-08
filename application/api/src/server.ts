import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import { Pool } from 'pg';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { readConfig } from './config.js';
import { loginLimit } from './login-limit.js';

type AuthUser = { id: string; email: string; role: 'customer' | 'admin' };
declare global { namespace Express { interface Request { user?: AuthUser } } }
const config = readConfig(process.env);
const port = config.PORT;
const jwtSecret = config.AUTH_SECRET;
const pool = new Pool({ connectionString: config.DATABASE_URL, connectionTimeoutMillis: 1500 });

const app = express();
app.use(cors());
app.use(express.json());
app.use((req, res, next) => { res.setHeader('x-request-id', req.header('x-request-id') ?? crypto.randomUUID()); next(); });
const errors = (res: Response, code: string, message: string, status = 400) => res.status(status).json({ code, message, requestId: res.getHeader('x-request-id') });
const auth = (req: Request, res: Response, next: NextFunction) => { const token = req.header('authorization')?.replace(/^Bearer\s+/i, ''); if (!token) return errors(res, 'UNAUTHORIZED', 'Authentication required', 401); try { req.user = jwt.verify(token, jwtSecret) as AuthUser; next(); } catch { return errors(res, 'UNAUTHORIZED', 'Invalid authentication token', 401); } };
const admin = (req: Request, res: Response, next: NextFunction) => req.user?.role === 'admin' ? next() : errors(res, 'FORBIDDEN', 'Admin role required', 403);
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(8) });
const productSchema = z.object({ sku: z.string().min(1), name: z.string().min(1), description: z.string().default(''), price_minor: z.number().int().nonnegative(), stock: z.number().int().nonnegative(), image_url: z.string().url().optional() });
const orderSchema = z.object({ items: z.array(z.object({ product_id: z.number().int().positive(), quantity: z.number().int().positive() })).min(1) });
app.use('/api/auth', loginLimit());

app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.get('/ready', async (_req, res) => { try { await pool.query('SELECT 1'); res.json({ status: 'ready' }); } catch { res.status(503).json({ status: 'not_ready' }); } });
app.post('/api/auth/register', async (req, res) => { const parsed = loginSchema.safeParse(req.body); if (!parsed.success) return errors(res, 'INVALID_INPUT', 'Valid email and password of at least 8 characters are required'); const hash = await bcrypt.hash(parsed.data.password, 10); try { const result = await pool.query('INSERT INTO users (email,password_hash,role) VALUES ($1,$2,$3) RETURNING id,email,role', [parsed.data.email, hash, 'customer']); res.status(201).json({ data: result.rows[0] }); } catch { return errors(res, 'EMAIL_EXISTS', 'Email is already registered', 409); } });
app.post('/api/auth/login', async (req, res) => { const parsed = loginSchema.safeParse(req.body); if (!parsed.success) return errors(res, 'INVALID_INPUT', 'Valid email and password are required'); const result = await pool.query('SELECT id,email,password_hash,role FROM users WHERE email=$1', [parsed.data.email]); const user = result.rows[0]; if (!user || !(await bcrypt.compare(parsed.data.password, user.password_hash))) return errors(res, 'INVALID_CREDENTIALS', 'Email or password is incorrect', 401); const userData: AuthUser = { id: user.id, email: user.email, role: user.role }; res.json({ data: { token: jwt.sign(userData, jwtSecret, { expiresIn: '2h' }), user: userData } }); });
const pagination = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(1000000).default(0),
});
app.get('/api/products', async (req, res) => {
  const parsed = pagination.safeParse(req.query);
  if (!parsed.success) return errors(res, 'INVALID_INPUT', 'limit must be 1-100 and offset 0-1000000');
  const { limit, offset } = parsed.data;
  try {
    const result = await pool.query(
      'SELECT id,sku,name,description,price_minor,stock,image_url FROM products ORDER BY id LIMIT $1 OFFSET $2',
      [limit, offset],
    );
    res.json({ data: result.rows, pagination: { limit, offset } });
  } catch {
    errors(res, 'PRODUCTS_UNAVAILABLE', 'Products are temporarily unavailable', 503);
  }
});
app.get('/api/products/:id', async (req, res) => {
  const id = req.params.id;
  if (typeof id !== 'string' || !/^[1-9][0-9]{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n) {
    return errors(res, 'INVALID_INPUT', 'Invalid product id');
  }
  try {
    const result = await pool.query(
      'SELECT id,sku,name,description,price_minor,stock,image_url FROM products WHERE id=$1', [id],
    );
    if (!result.rowCount) return errors(res, 'NOT_FOUND', 'Product not found', 404);
    res.json({ data: result.rows[0] });
  } catch {
    errors(res, 'PRODUCTS_UNAVAILABLE', 'Products are temporarily unavailable', 503);
  }
});
app.post('/api/admin/products', auth, admin, async (req, res) => { const parsed = productSchema.safeParse(req.body); if (!parsed.success) return errors(res, 'INVALID_INPUT', 'Invalid product data'); const p = parsed.data; try { const result = await pool.query('INSERT INTO products (sku,name,description,price_minor,stock,image_url) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [p.sku,p.name,p.description,p.price_minor,p.stock,p.image_url ?? null]); res.status(201).json({ data: result.rows[0] }); } catch { errors(res, 'PRODUCT_EXISTS', 'SKU already exists', 409); } });
app.patch('/api/admin/products/:id', auth, admin, async (req, res) => { const parsed = productSchema.partial().safeParse(req.body); if (!parsed.success) return errors(res, 'INVALID_INPUT', 'Invalid product data'); const p = parsed.data; const result = await pool.query('UPDATE products SET sku=COALESCE($1,sku),name=COALESCE($2,name),description=COALESCE($3,description),price_minor=COALESCE($4,price_minor),stock=COALESCE($5,stock),image_url=COALESCE($6,image_url) WHERE id=$7 RETURNING *', [p.sku,p.name,p.description,p.price_minor,p.stock,p.image_url ?? null,req.params.id]); if (!result.rowCount) return errors(res, 'NOT_FOUND', 'Product not found', 404); res.json({ data: result.rows[0] }); });
app.post('/api/orders', auth, async (req, res) => { const parsed = orderSchema.safeParse(req.body); const key = req.header('idempotency-key'); if (!parsed.success || !key) return errors(res, 'INVALID_INPUT', 'Items and Idempotency-Key are required'); const client = await pool.connect(); try { await client.query('BEGIN'); const existing = await client.query('SELECT * FROM orders WHERE user_id=$1 AND idempotency_key=$2', [req.user!.id,key]); if (existing.rowCount) { await client.query('ROLLBACK'); return res.status(200).json({ data: existing.rows[0], idempotent: true }); } const ids = parsed.data.items.map(i => i.product_id); const products = await client.query('SELECT id,price_minor,stock FROM products WHERE id=ANY($1::bigint[]) FOR UPDATE', [ids]); if (products.rowCount !== ids.length) { await client.query('ROLLBACK'); return errors(res, 'PRODUCT_NOT_FOUND', 'One or more products do not exist', 422); } const byId = new Map(products.rows.map(p => [Number(p.id), p])); let total = 0; for (const item of parsed.data.items) { const p = byId.get(item.product_id)!; if (p.stock < item.quantity) { await client.query('ROLLBACK'); return errors(res, 'INSUFFICIENT_STOCK', 'Insufficient stock', 422); } total += p.price_minor * item.quantity; } const order = await client.query('INSERT INTO orders (user_id,total_minor,idempotency_key) VALUES ($1,$2,$3) RETURNING *', [req.user!.id,total,key]); for (const item of parsed.data.items) { const p = byId.get(item.product_id)!; await client.query('INSERT INTO order_items (order_id,product_id,quantity,unit_price_minor) VALUES ($1,$2,$3,$4)', [order.rows[0].id,item.product_id,item.quantity,p.price_minor]); await client.query('UPDATE products SET stock=stock-$1 WHERE id=$2', [item.quantity,item.product_id]); } await client.query('INSERT INTO outbox (event_type,payload) VALUES ($1,$2)', ['order.created', JSON.stringify({ orderId: order.rows[0].id })]); await client.query('COMMIT'); res.status(201).json({ data: order.rows[0] }); } catch (error) { await client.query('ROLLBACK'); console.error(JSON.stringify({ event: 'order_failed', error: error instanceof Error ? error.message : 'unknown' })); errors(res, 'ORDER_FAILED', 'Unable to create order', 500); } finally { client.release(); } });
app.get('/api/orders/:id', auth, async (req, res) => { const result = await pool.query('SELECT o.* FROM orders o WHERE o.id=$1 AND (o.user_id=$2 OR EXISTS (SELECT 1 FROM users u WHERE u.id=$2 AND u.role=\'admin\'))', [req.params.id,req.user!.id]); if (!result.rowCount) return errors(res, 'NOT_FOUND', 'Order not found', 404); res.json({ data: result.rows[0] }); });
app.listen(port, () => console.log(JSON.stringify({ event: 'api_started', port })));
