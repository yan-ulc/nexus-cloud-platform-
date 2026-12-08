import assert from 'node:assert/strict';

const base = process.env.TEST_API_URL ?? 'http://localhost:8081';
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname)) throw new Error('Local API required');
async function get(path: string) {
  const response = await fetch(base + path);
  return { status: response.status, body: await response.json() };
}
const first = await get('/api/products?limit=1&offset=0');
assert.equal(first.status, 200);
assert.equal(first.body.data.length, 1, 'Run synthetic seed before this check');
assert.deepEqual(first.body.pagination, { limit: 1, offset: 0 });
const second = await get('/api/products?limit=1&offset=1');
assert.equal(second.status, 200);
assert.equal(second.body.data.length, 1);
assert.notEqual(first.body.data[0].id, second.body.data[0].id);
const detail = await get('/api/products/' + first.body.data[0].id);
assert.equal(detail.status, 200);
assert.deepEqual(detail.body.data, first.body.data[0]);
for (const path of ['/api/products?limit=101', '/api/products?offset=-1',
  '/api/products?limit=abc', '/api/products?limit=1.5', '/api/products/abc',
  '/api/products/9223372036854775808']) {
  const result = await get(path);
  assert.equal(result.status, 400, path);
  assert.equal(result.body.code, 'INVALID_INPUT');
  assert.equal(typeof result.body.requestId, 'string');
}
assert.equal((await get('/api/products/9223372036854775807')).status, 404);
console.log('PASS: catalog pagination, product detail, invalid input, missing product');
