import { describe, expect, it } from 'vitest';
import { addToCart, createAttempt, checkoutRequest, isTerminal, type CartLine } from './checkout';
const cart = (): CartLine[] => [
  { id: '12', name: 'First', price_minor: 100, stock: 8, quantity: 3 },
  { id: '27', name: 'Second', price_minor: 250, stock: 4, quantity: 2 },
];
describe('checkout attempts', () => {
  it('adds multiple products and merges repeated additions without losing other lines', () => {
    const products = cart();
    const lines = addToCart(addToCart(addToCart([], products[0]), products[1]), products[0]);
    expect(lines.map(line => [line.id, line.quantity])).toEqual([['12', 2], ['27', 1]]);
  });
  it('caps additions at stock and leaves the original cart untouched', () => {
    const lines = cart(); const next = addToCart(lines, { ...lines[0], stock: 3 });
    expect(next[0].quantity).toBe(3); expect(lines[0].quantity).toBe(3);
    expect(addToCart([], { ...lines[0], stock: 0 })).toEqual([]);
  });
  it('sends every cart line with numeric IDs and chosen quantities', () => {
    expect(createAttempt(cart()).items).toEqual([{ product_id: 12, quantity: 3 }, { product_id: 27, quantity: 2 }]);
  });
  it('preserves payload and key for retries even if the original cart changes', () => {
    const lines = cart(); const attempt = createAttempt(lines);
    const first = checkoutRequest(attempt);
    lines[0].quantity = 7; lines.pop();
    expect(checkoutRequest(attempt)).toEqual(first);
    expect(new Headers(first.headers).get('Idempotency-Key')).toBe(attempt.key);
    expect(JSON.parse(first.body as string).items).toHaveLength(2);
  });
  it('gives distinct new checkouts distinct keys', () => { expect(createAttempt(cart()).key).not.toBe(createAttempt(cart()).key); });
  it('rejects empty carts', () => { expect(() => createAttempt([])).toThrow('empty'); });
  it.each([0, -1, 1.5, 9, NaN])('rejects invalid quantity %s', quantity => {
    const lines = cart(); lines[0].quantity = quantity; expect(() => createAttempt(lines)).toThrow('Quantity');
  });
  it.each(['abc', '0', '-1', '1.5', '9007199254740993'])('rejects invalid numeric ID %s', id => {
    const lines = cart(); lines[0].id = id; expect(() => createAttempt(lines)).toThrow('ID');
  });
  it('polls only nonterminal statuses', () => {
    expect(['pending', 'processing'].map(isTerminal)).toEqual([false, false]);
    expect(['completed', 'failed', 'cancelled'].map(isTerminal)).toEqual([true, true, true]);
  });
});
