import assert from 'node:assert/strict';
import { test } from 'node:test';
import { api } from '../src/api.js';

test('API converts an empty server error to a status-aware message', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }));
  await assert.rejects(api('/session'), {
    message: 'The server is temporarily unavailable. Try again.',
    status: 503,
  });
});

test('API rejects a non-JSON or scalar success response', async t => {
  const bodies = ['<html>Proxy page</html>', 'null'];
  t.mock.method(globalThis, 'fetch', async () => new Response(bodies.shift()));
  for (let attempt = 0; attempt < 2; attempt++) {
    await assert.rejects(api('/config'), {
      message: 'The server returned an invalid response. Try again.',
      status: 200,
    });
  }
});

test('API preserves JSON errors and returns successful arrays', async t => {
  const responses = [
    Response.json({ error: 'Invalid credentials.' }, { status: 401 }),
    Response.json([]),
  ];
  t.mock.method(globalThis, 'fetch', async () => responses.shift());
  await assert.rejects(api('/session/password', 'POST', {}), { message: 'Invalid credentials.', status: 401 });
  assert.deepEqual(await api('/tickets'), []);
});

test('API explains a fetch failure or timeout', async t => {
  const errors = [new TypeError('Failed to fetch'), new DOMException('Timed out', 'TimeoutError')];
  t.mock.method(globalThis, 'fetch', async () => { throw errors.shift(); });
  await assert.rejects(api('/session'), /Could not connect to the server/);
  await assert.rejects(api('/session'), /The request took too long/);
});
