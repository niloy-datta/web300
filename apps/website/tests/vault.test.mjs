import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) =>
  { store.set(k, v); },
  removeItem: (k) =>
  { store.delete(k); },
};
const { saveVault, openVault, hasVault, clearVault } = await import('../app/admin/vault.ts');

const fakeKey = 'github_pat_FAKE_TEST_KEY_1234567890';

test('a saved key opens only with the right password', async () =>
{
  assert.equal(hasVault(), false);
  await saveVault(fakeKey, 'a-test-password-123');
  assert.equal(hasVault(), true);
  assert.equal(await openVault('a-test-password-123'), fakeKey);
  assert.equal(await openVault('wrong-password-xyz'), null);
});

test('the plain access key is never visible in storage', () =>
{
  const stored = store.get('shl-admin-vault') ?? '';
  assert.equal(stored.includes('FAKE_TEST_KEY'), false);
  assert.equal(stored.includes('a-test-password'), false);
});

test('removing the saved sign-in leaves nothing behind', async () =>
{
  clearVault();
  assert.equal(hasVault(), false);
  assert.equal(await openVault('a-test-password-123'), null);
});
