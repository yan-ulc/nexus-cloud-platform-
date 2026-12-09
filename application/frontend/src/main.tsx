import { StrictMode, useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { apiUrl, request, json, errorMessage } from './api';
import { addToCart, createAttempt, checkoutRequest, isTerminal, type Attempt, type CartLine } from './checkout';
import './style.css';

type Product = { id: string; sku: string; name: string; description: string; price_minor: number; stock: number; image_url?: string; image_key?: string };
type Session = { token: string; user: { id: string; email: string; role: string } };
type Order = { id: string; status: string; total_minor: number; created_at?: string };
type OrderItem = { product_id: string; quantity: number; unit_price_minor: number; name?: string };
const money = (value: number) => `Rp ${(value / 100).toLocaleString('id-ID')}`;

function OrderDetail({ id, token }: { id: string; token: string }) {
  const [order, setOrder] = useState<Order>(); const [items, setItems] = useState<OrderItem[]>([]);
  const [error, setError] = useState(''); const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    setOrder(undefined); setItems([]); setError('');
    async function poll() {
      try {
        const body = await request<{ data: Order & { items?: OrderItem[] }; items?: OrderItem[] }>(`/api/orders/${encodeURIComponent(id)}`, { signal: controller.signal }, token);
        if (controller.signal.aborted) return;
        setOrder(body.data); setItems(body.items ?? body.data.items ?? []); setError('');
        if (!isTerminal(body.data.status)) timer = setTimeout(() => { void poll(); }, 2500);
      } catch (e) { if (!controller.signal.aborted) setError(errorMessage(e)); }
    }
    void poll(); return () => { controller.abort(); clearTimeout(timer); };
  }, [id, token, retry]);
  return <section><h2>Order #{id}</h2>{error && <p role="alert">{error}</p>}{!order && !error && <p>Loading order...</p>}
    {order && <><p>Status: <strong className="inline">{order.status}</strong>{!isTerminal(order.status) && !error && ' - Updating every 2.5 seconds'}</p><p>Total: {money(order.total_minor)}</p>{order.created_at && <p>{new Date(order.created_at).toLocaleString()}</p>}<ul>{items.map(item => <li key={item.product_id}>{item.name ?? `Product #${item.product_id}`} x {item.quantity} - {money(item.unit_price_minor * item.quantity)}</li>)}</ul></>}
    <button onClick={() => setRetry(value => value + 1)}>Refresh order</button></section>;
}

function Admin({ token, products, refresh }: { token: string; products: Product[]; refresh: () => Promise<void> }) {
  const blank = { sku: '', name: '', description: '', price_minor: 0, stock: 0 };
  const [draft, setDraft] = useState(blank); const [id, setId] = useState('');
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState('');
  const [file, setFile] = useState<File>(); const [fileKey, setFileKey] = useState(0); const lock = useRef(false);
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setMessage('');
    try { await action(); } catch (e) { setMessage(errorMessage(e)); }
    finally { lock.current = false; setBusy(false); }
  }
  function reset() { setId(''); setDraft(blank); setFile(undefined); setFileKey(k => k + 1); }
  async function save(event: FormEvent) {
    event.preventDefault(); await run(async () => {
      if (![draft.price_minor, draft.stock].every(n => Number.isSafeInteger(n) && n >= 0)) throw new Error('Price and stock must be nonnegative whole numbers.');
      const body = await request<{ data: Product }>(id ? `/api/admin/products/${encodeURIComponent(id)}` : '/api/admin/products', json(id ? 'PATCH' : 'POST', draft), token);
      setId(String(body.data.id)); setMessage('Product saved. You can now upload a PNG.'); await refresh();
    });
  }
  return <section><h2>Admin catalog</h2><form onSubmit={save}><fieldset disabled={busy}><legend>{id ? `Edit product #${id}` : 'Create product'}</legend>
    <label>SKU<input required value={draft.sku} onChange={e => setDraft({ ...draft, sku: e.target.value })} /></label>
    <label>Name<input required value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
    <label>Description<textarea value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} /></label>
    <label>Price (minor units)<input type="number" required min="0" step="1" value={draft.price_minor} onChange={e => setDraft({ ...draft, price_minor: e.target.valueAsNumber })} /></label>
    <label>Stock<input type="number" required min="0" step="1" value={draft.stock} onChange={e => setDraft({ ...draft, stock: e.target.valueAsNumber })} /></label>
    <button type="submit">{busy ? 'Working...' : 'Save product'}</button> <button type="button" onClick={reset}>New product</button>
  </fieldset></form>
  {id && <div className="actions"><label>PNG image<input key={fileKey} type="file" accept="image/png" disabled={busy} onChange={e => setFile(e.target.files?.[0])} /></label><button disabled={busy || !file} onClick={() => { void run(async () => {
    if (!file || file.type !== 'image/png' || file.size === 0) throw new Error('Select a nonempty PNG image.');
    await request(`/api/admin/products/${encodeURIComponent(id)}/image`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: file }, token);
    setFile(undefined); setFileKey(k => k + 1); setMessage('Image uploaded.'); await refresh();
  }); }}>Upload PNG</button></div>}
  <p role="status">{message}</p><ul className="admin-list">{products.map(p => <li key={p.id}><span>{p.name} ({p.sku})</span><button disabled={busy} onClick={() => { setId(p.id); setDraft({ sku: p.sku, name: p.name, description: p.description, price_minor: p.price_minor, stock: p.stock }); setFile(undefined); setFileKey(k => k + 1); setMessage(''); }}>Edit</button><button disabled={busy} onClick={() => {
    if (!window.confirm(`Remove ${p.name} from the catalog?`)) return;
    void run(async () => { await request(`/api/admin/products/${encodeURIComponent(p.id)}`, { method: 'DELETE' }, token); if (id === p.id) reset(); setMessage('Product removed from catalog.'); await refresh(); });
  }}>Delete</button></li>)}</ul></section>;
}

function App() {
  const [products, setProducts] = useState<Product[]>([]); const [catalogError, setCatalogError] = useState('');
  const [loading, setLoading] = useState(true); const [revision, setRevision] = useState(0);
  const [session, setSession] = useState<Session>(); const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const lock = useRef(false); const [message, setMessage] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]); const attempt = useRef<Attempt | undefined>(undefined); const [pending, setPending] = useState(false);
  const [orderId, setOrderId] = useState(''); const [lookup, setLookup] = useState(''); const [detail, setDetail] = useState<Product>();
  async function refresh(signal?: AbortSignal) {
    setLoading(true); setCatalogError('');
    try {
      const body = await request<{ data: Product[] }>('/api/products?limit=100', { signal });
      if (!signal?.aborted) { setProducts(body.data.map(p => ({ ...p, id: String(p.id) }))); setRevision(r => r + 1); }
    } catch (e) { if (!signal?.aborted) setCatalogError(errorMessage(e)); }
    finally { if (!signal?.aborted) setLoading(false); }
  }
  useEffect(() => { const controller = new AbortController(); void refresh(controller.signal); return () => controller.abort(); }, []);
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setMessage('');
    try { await action(); } catch (e) { setMessage(errorMessage(e)); }
    finally { lock.current = false; setBusy(false); }
  }
  async function authenticate(event: FormEvent) {
    event.preventDefault(); await run(async () => {
      if (mode === 'register') {
        await request('/api/auth/register', json('POST', { email, password }));
        setMode('login'); setPassword(''); setMessage('Account created. Please log in.'); return;
      }
      const body = await request<{ data: Session }>('/api/auth/login', json('POST', { email, password }));
      setSession(body.data); setPassword(''); setMessage('Logged in.');
    });
  }
  function add(p: Product) {
    setCart(lines => addToCart(lines, p));
  }
  function checkout() { void run(async () => {
    if (!session) throw new Error('Log in before checking out.');
    attempt.current ??= createAttempt(cart); setPending(true);
    const body = await request<{ data: Order }>('/api/orders', checkoutRequest(attempt.current), session.token);
    setOrderId(String(body.data.id)); setCart([]); attempt.current = undefined; setPending(false); setMessage('Order created.'); await refresh();
  }); }
  return <main><p className="eyebrow">NEXUS COMMERCE</p><h1>Simple commerce, built for reliable delivery.</h1><p className="intro">Synthetic catalog · Simulated checkout · No real payments</p>
    <section><h2>{session ? 'Your account' : mode === 'login' ? 'Customer login' : 'Register'}</h2>{session ? <><p>{session.user.email} · {session.user.role}</p><button disabled={busy} onClick={() => { setSession(undefined); setCart([]); attempt.current = undefined; setPending(false); setOrderId(''); setLookup(''); setMessage('Logged out.'); }}>Logout</button></> : <form onSubmit={authenticate}><fieldset disabled={busy}><label>Email<input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></label><label>Password<input type="password" required minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} /></label><button type="submit">{busy ? 'Please wait...' : mode === 'login' ? 'Login' : 'Register'}</button> <button type="button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setMessage(''); }}>{mode === 'login' ? 'Create account' : 'Back to login'}</button></fieldset></form>}</section>
    <p role="status" className="message">{message}</p>
    <section><h2>Catalog</h2><button disabled={loading} onClick={() => { void refresh(); }}>Refresh catalog</button>{loading && <p>Loading products...</p>}{catalogError && <p role="alert">{catalogError}</p>}{!loading && !catalogError && products.length === 0 && <p>No products available.</p>}
      <div className="grid">{products.map(p => <article key={p.id}>{(p.image_url || p.image_key) && <img key={`${p.id}-${revision}`} src={`${apiUrl}/api/products/${encodeURIComponent(p.id)}/image?v=${revision}`} alt={p.name} onError={e => { e.currentTarget.hidden = true; }} />}<h3>{p.name}</h3><p>{p.description}</p><strong>{money(p.price_minor)}</strong><small>{p.stock} in stock</small><div className="actions"><button disabled={busy} onClick={() => { void run(async () => { const body = await request<{ data: Product }>(`/api/products/${encodeURIComponent(p.id)}`); setDetail(body.data); }); }}>Details</button><button disabled={busy || pending || p.stock === 0 || (cart.find(line => line.id === p.id)?.quantity ?? 0) >= p.stock} onClick={() => add(p)}>Add to cart</button></div></article>)}</div>
      {detail && <aside><h3>{detail.name}</h3><p>{detail.description}</p><p>SKU: {detail.sku} · {money(detail.price_minor)} · Stock: {detail.stock}</p><button onClick={() => setDetail(undefined)}>Close details</button></aside>}
    </section>
    <section><h2>Cart</h2>{!cart.length ? <p>Your cart is empty.</p> : <><ul className="cart">{cart.map(line => <li key={line.id}><span>{line.name} - {money(line.price_minor * line.quantity)}</span><label>Quantity<input type="number" min="1" max={line.stock} step="1" disabled={busy || pending} value={line.quantity} onChange={e => { const quantity = e.target.valueAsNumber; if (Number.isSafeInteger(quantity) && quantity > 0 && quantity <= line.stock) setCart(lines => lines.map(item => item.id === line.id ? { ...item, quantity } : item)); }} /></label><button disabled={busy || pending} onClick={() => setCart(lines => lines.filter(item => item.id !== line.id))}>Remove</button></li>)}</ul><p>Total: {money(cart.reduce((total, line) => total + line.price_minor * line.quantity, 0))}</p>{pending && <p>Checkout is unresolved. Retry uses the same items and request key to avoid duplicate orders.</p>}<button disabled={busy || !session} onClick={checkout}>{busy ? 'Please wait...' : pending ? 'Retry checkout' : 'Checkout'}</button>{!session && <p>Log in to checkout.</p>}{pending && <button disabled={busy} onClick={() => { if (window.confirm('The previous order may already exist. Check its status before starting another checkout. Unlock the cart?')) { attempt.current = undefined; setPending(false); } }}>Start a new checkout</button>}</> }</section>
    {session && <><section><h2>Find an order</h2><form onSubmit={e => { e.preventDefault(); setOrderId(lookup.trim()); }}><label>Order ID<input required pattern="[0-9a-fA-F-]{36}" value={lookup} onChange={e => setLookup(e.target.value)} /></label><button type="submit">View order</button></form></section>{orderId && <OrderDetail key={`${session.user.id}-${orderId}`} id={orderId} token={session.token} />}{session.user.role === 'admin' && <Admin token={session.token} products={products} refresh={() => refresh()} />}</>}
  </main>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
