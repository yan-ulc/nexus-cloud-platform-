export type CartLine = { id: string; name: string; price_minor: number; stock: number; quantity: number };
export type Attempt = { key: string; items: { product_id: number; quantity: number }[] };
export function addToCart(cart: CartLine[], product: Omit<CartLine, 'quantity'>): CartLine[] {
  if (product.stock < 1) return cart;
  const existing = cart.find(line => line.id === product.id);
  return existing ? cart.map(line => line.id === product.id ? { ...line, stock: product.stock, quantity: Math.min(line.quantity + 1, product.stock) } : line) : [...cart, { ...product, quantity: 1 }];
}
export function createAttempt(cart: CartLine[]): Attempt {
  if (!cart.length) throw new Error('Your cart is empty.');
  const items = cart.map(line => {
    const id = Number(line.id);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid product ID.');
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > line.stock) throw new Error('Quantity must be within available stock.');
    return { product_id: id, quantity: line.quantity };
  });
  return { key: crypto.randomUUID(), items };
}
export function checkoutRequest(attempt: Attempt): RequestInit {
  return { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attempt.key }, body: JSON.stringify({ items: attempt.items }) };
}
export const isTerminal = (status: string) => ['completed', 'failed', 'cancelled'].includes(status);
