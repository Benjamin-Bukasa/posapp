import { readFile } from 'node:fs/promises';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { isAccessTokenExpired } from './src/utils/authSession.js';

const source = (await readFile(new URL('./src/stores/authStore.js', import.meta.url), 'utf8'))
  .replace('"zustand"', JSON.stringify(import.meta.resolve('zustand')))
  .replace('"../utils/translateMessage"', JSON.stringify(new URL('./src/utils/translateMessage.js', import.meta.url).href))
  .replace('"../utils/authSession"', JSON.stringify(new URL('./src/utils/authSession.js', import.meta.url).href))
  .replace('import.meta.env.VITE_API_URL', 'undefined');
let store;
const user = { id: 'admin', tenantId: 'tenant', role: 'SUPERADMIN' };
const token = (exp) => `header.${btoa(JSON.stringify({ exp }))}.signature`;
const response = (data, status = 200) => ({ ok: status === 200, status, json: async () => data });
beforeEach(async () => {
  const items = new Map();
  globalThis.window = { localStorage: { getItem: (k) => items.get(k) ?? null, setItem: (k,v) => items.set(k,v), removeItem: (k) => items.delete(k) } };
  store = (await import('data:text/javascript;base64,' + Buffer.from(source + `\n// ${Math.random()}`).toString('base64'))).default;
});
const saveSession = (accessToken) => {
  window.localStorage.setItem('adminpanel.token', accessToken);
  window.localStorage.setItem('adminpanel.refreshToken', 'refresh');
  window.localStorage.setItem('adminpanel.user', JSON.stringify(user));
};
test('expiry handles malformed tokens and renewal margin', () => {
  assert.equal(isAccessTokenExpired('invalid'), true);
  assert.equal(isAccessTokenExpired(token(100), 70000), true);
  assert.equal(isAccessTokenExpired(token(100), 60000), false);
});
test('login navigates using verified login user without profile request', async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; return response({ user, accessToken: 'access', refreshToken: 'refresh' }); };
  assert.equal((await store.getState().login({ identifier: 'admin', password: 'secret' })).success, true);
  assert.equal(calls, 1);
  assert.equal(store.getState().isInitialized, true);
});
test('expired startup refreshes directly and uses current server user', async () => {
  saveSession(token(1));
  const calls = [];
  globalThis.fetch = async (url) => { calls.push(url); return response({ user: { ...user, firstName: 'Updated' }, accessToken: 'new', refreshToken: 'rotated' }); };
  await store.getState().init();
  assert.equal(calls.length, 1);
  assert.ok(calls[0].endsWith('/auth/refresh'));
  assert.equal(store.getState().user.firstName, 'Updated');
  assert.equal(store.getState().isAuthenticated, true);
});
test('valid startup verifies profile and denied admin is cleared', async () => {
  saveSession(token(Date.now() / 1000 + 3600));
  globalThis.fetch = async () => response({ ...user, role: 'SELLER' });
  await store.getState().init();
  assert.equal(store.getState().isAuthenticated, false);
  assert.equal(window.localStorage.getItem('adminpanel.token'), null);
});
test('timeout preserves stored credentials and allows retry', async () => {
  saveSession(token(1));
  globalThis.fetch = async () => { throw new DOMException('Timed out', 'TimeoutError'); };
  await store.getState().init();
  assert.equal(store.getState().isInitialized, true);
  assert.equal(store.getState().isAuthenticated, false);
  assert.equal(window.localStorage.getItem('adminpanel.refreshToken'), 'refresh');
  globalThis.fetch = async () => response({ user, accessToken: 'new', refreshToken: 'rotated' });
  await store.getState().init();
  assert.equal(store.getState().isAuthenticated, true);
});
test('concurrent refreshes rotate a token only once', async () => {
  store.setState({ user, refreshToken: 'refresh' });
  let calls = 0;
  globalThis.fetch = async () => { calls++; return response({ user, accessToken: 'new', refreshToken: 'rotated' }); };
  await Promise.all([store.getState().refreshSession(), store.getState().refreshSession()]);
  assert.equal(calls, 1);
});
