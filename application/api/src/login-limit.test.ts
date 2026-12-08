import { afterEach, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { loginLimit } from './login-limit.js';

afterEach(() => vi.useRealTimers());
it('limits authentication attempts and allows them after the window expires', () => {
  vi.useFakeTimers();
  const middleware = loginLimit(1000, 2);
  const request = { ip: '127.0.0.1' } as Request;
  const response = { setHeader: vi.fn(), getHeader: vi.fn(), status: vi.fn(), json: vi.fn() };
  response.status.mockReturnValue(response);
  const next = vi.fn();
  middleware(request, response as unknown as Response, next);
  middleware(request, response as unknown as Response, next);
  middleware(request, response as unknown as Response, next);
  expect(next).toHaveBeenCalledTimes(2);
  expect(response.status).toHaveBeenCalledWith(429);
  expect(response.setHeader).toHaveBeenCalledWith('Retry-After', 1);
  vi.advanceTimersByTime(1001);
  middleware(request, response as unknown as Response, next);
  expect(next).toHaveBeenCalledTimes(3);
});
