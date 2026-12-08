import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
type Product = { id:number; name:string; description:string; price_minor:number; stock:number };
const apiUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:8080';
function App() { const [products,setProducts]=useState<Product[]>([]); useEffect(()=>{fetch(`${apiUrl}/api/products`).then(r=>r.json()).then(b=>setProducts(b.data??[])).catch(()=>setProducts([]));},[]); return <main><p className="eyebrow">NEXUS COMMERCE</p><h1>Simple commerce, built for reliable delivery.</h1><p className="intro">Synthetic catalog for the Nexus Cloud Platform.</p><section className="grid">{products.map(p=><article key={p.id}><h2>{p.name}</h2><p>{p.description}</p><strong>Rp {(p.price_minor/100).toLocaleString('id-ID')}</strong><small>{p.stock} in stock</small></article>)}</section>{products.length===0&&<p className="empty">Catalog is loading or the API is not ready.</p>}</main>; }
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
