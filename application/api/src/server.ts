import express from 'express';
import cors from 'cors';
import { Pool } from 'pg';

const port = Number(process.env.PORT ?? 8080);
const pool = new Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://nexus:nexus@localhost:5432/nexus', connectionTimeoutMillis: 1500 });
const app = express();
app.use(cors());
app.use(express.json());
app.use((req, res, next) => { res.setHeader('x-request-id', req.header('x-request-id') ?? crypto.randomUUID()); next(); });
app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.get('/ready', async (_req, res) => { try { await pool.query('SELECT 1'); res.json({ status: 'ready' }); } catch { res.status(503).json({ status: 'not_ready' }); } });
app.get('/api/products', async (_req, res) => { try { const result = await pool.query('SELECT id, sku, name, description, price_minor, stock, image_url FROM products ORDER BY id'); res.json({ data: result.rows }); } catch (error) { console.error(JSON.stringify({ event: 'products_failed', error: error instanceof Error ? error.message : 'unknown' })); res.status(500).json({ code: 'PRODUCTS_UNAVAILABLE', message: 'Products are temporarily unavailable', requestId: res.getHeader('x-request-id') }); } });
app.listen(port, () => console.log(JSON.stringify({ event: 'api_started', port })));
