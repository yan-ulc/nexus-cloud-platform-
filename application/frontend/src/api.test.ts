import { afterEach, describe, expect, it, vi } from 'vitest';
import { request } from './api';
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
describe('API requests', () => {
  it('surfaces server errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: 'Insufficient stock' }), { status: 422 })));
    await expect(request('/api/orders')).rejects.toThrow('Insufficient stock');
  });
  it('handles non-JSON errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 })));
    await expect(request('/api/products')).rejects.toThrow('502');
  });
  it('surfaces network rejection', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(request('/api/products')).rejects.toThrow('Failed to fetch');
  });
  it('supports empty delete responses and bearer authorization', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 })); vi.stubGlobal('fetch', fetch);
    await expect(request('/api/admin/products/1', { method: 'DELETE' }, 'test-token')).resolves.toBeUndefined();
    expect(fetch.mock.calls[0][0]).toBe('/api/admin/products/1');
    expect(fetch.mock.calls[0][1].headers.get('Authorization')).toBe('Bearer test-token');
  });
  it('aborts stalled requests after 15 seconds', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))))));
    const assertion = expect(request('/api/products')).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(15000); await assertion;
  });
});
