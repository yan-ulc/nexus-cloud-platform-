export const apiUrl = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
export async function request<T>(path: string, init: RequestInit = {}, token = ''): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  init.signal?.addEventListener('abort', abort, { once: true });
  if (init.signal?.aborted) abort();
  const timer = setTimeout(abort, 15000);
  try {
    const headers = new Headers(init.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const response = await fetch(`${apiUrl}${path}`, { ...init, headers, signal: controller.signal });
    const text = await response.text();
    let body;
    try { body = text ? JSON.parse(text) : undefined; } catch { throw new Error(`Invalid API response (${response.status}).`); }
    if (!response.ok) throw new Error(body?.message ?? `Request failed (${response.status}).`);
    return body as T;
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Request cancelled or timed out. You can retry.');
    throw error instanceof Error ? error : new Error('Unable to reach the API.');
  } finally { clearTimeout(timer); init.signal?.removeEventListener('abort', abort); }
}
export const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Please retry.';
