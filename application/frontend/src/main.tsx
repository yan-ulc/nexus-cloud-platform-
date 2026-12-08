import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

type Product = { id:number; name:string; description:string; price_minor:number; stock:number };
const apiUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:8080';

function App() {
  const [products, setProducts] = useState<Product[]>([]); const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [token, setToken] = useState(''); const [message, setMessage] = useState(''); const [cart, setCart] = useState<number[]>([]);
  useEffect(() => { fetch(`${apiUrl}/api/products`).then((r) => r.json()).then((body) => setProducts(body.data ?? [])).catch(() => setMessage('API belum tersedia.')); }, []);
  async function login() { const response = await fetch(`${apiUrl}/api/auth/login`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ email, password }) }); const body = await response.json(); if (!response.ok) return setMessage(body.message ?? 'Login gagal.'); setToken(body.data.token); setMessage(`Login sebagai ${body.data.user.email}`); }
  async function checkout() { if (!token || !cart.length) return setMessage(!token ? 'Login terlebih dahulu.' : 'Keranjang kosong.'); const response = await fetch(`${apiUrl}/api/orders`, { method:'POST', headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()}, body:JSON.stringify({items:[{product_id:cart[0],quantity:1}]}) }); const body = await response.json(); setMessage(response.ok ? `Order ${body.data.id} dibuat.` : body.message); if (response.ok) setCart([]); }
  return <main><p className="eyebrow">NEXUS COMMERCE</p><h1>Simple commerce, built for reliable delivery.</h1><p className="intro">Synthetic catalog for the Nexus Cloud Platform.</p><section className="account"><h2>{token ? 'Authenticated' : 'Customer login'}</h2>{!token && <><input aria-label="Email" placeholder="Email" value={email} onChange={(e)=>setEmail(e.target.value)}/><input aria-label="Password" type="password" placeholder="Password" value={password} onChange={(e)=>setPassword(e.target.value)}/><button onClick={login}>Login</button></>}</section><section className="grid">{products.map(p=><article key={p.id}><h2>{p.name}</h2><p>{p.description}</p><strong>Rp {(p.price_minor/100).toLocaleString('id-ID')}</strong><small>{p.stock} in stock</small><button disabled={!p.stock} onClick={()=>setCart([p.id])}>{cart.includes(p.id)?'Selected':'Add to cart'}</button></article>)}</section>{cart.length>0&&<button className="checkout" onClick={checkout}>Checkout 1 item</button>}<p className="message">{message}</p></main>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
