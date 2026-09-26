const assert = require('node:assert/strict');
const api = 'http://api:8080';
const sidecar = 'http://127.0.0.1:8081';
const password = process.env.NEXUS_SYNTHETIC_PASSWORD;
if (!password || process.env.NEXUS_SYNTHETIC_TEST !== 'true') throw new Error('Synthetic test configuration required');
async function request(base, url, options = {})
{
  return fetch(base + url, { ...options, signal: AbortSignal.timeout(8000) });
}
async function login(username)
{
  const response = await request(api, '/api/auth/sessions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
  assert.equal(response.status, 201, "synthetic login");
  return response.json();
}
async function run()
{
  const admin = await login('synthetic_admin');
  const auth = token => ({ authorization: 'Bearer ' + token });
  if (process.argv[2] === 'mfa')
  {
    assert.equal(admin.enrollmentRequired, true);
    assert.equal((await request(api, '/api/me', { headers: auth(admin.token) })).status, 403);
    assert.equal((await request(sidecar, '/api/me', { headers: auth(admin.token) })).status, 403);
    assert.equal((await request(sidecar, '/api/customers', { headers: auth(admin.token) })).status, 403);
    assert.equal((await request(api, '/api/auth/sessions/current', { method: 'DELETE', headers: auth(admin.token) })).status, 204);
    console.log('MFA enrollment gate: Java and sidecar both deny identity and CRM reads');
    return;
  }
  assert.equal((await request(sidecar, '/api/me')).status, 401);
  assert.equal((await request(sidecar, '/api/customers')).status, 401);
  const me = await request(sidecar, '/api/me', { headers: auth(admin.token) });
  assert.equal(me.status, 200);
  assert.deepEqual(await me.json(), { username: 'synthetic_admin', role: 'ADMIN' });
  const jsonHeaders = { ...auth(admin.token), 'content-type': 'application/json' };
  for (const [resource, name] of [['customers', 'Synthetic Customer'], ['suppliers', 'Synthetic Supplier']])
  {
    const created = await request(api, '/api/' + resource, { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ name, email: null, phone: null, country: null }) });
    assert.equal(created.status, 201, "synthetic contact creation");
    const url = '/api/' + resource + '?q=Synthetic&page=0&size=5';
    const original = await request(api, url, { headers: auth(admin.token) });
    const bridged = await request(sidecar, url, { headers: auth(admin.token) });
    assert.equal(original.status, 200); assert.equal(bridged.status, 200);
    assert.deepEqual(await bridged.json(), await original.json());
  }
  assert.equal((await request(sidecar, '/api/customers', { method: 'POST', headers: jsonHeaders, body: '{}' })).status, 404);
  assert.equal((await request(api, '/api/costs/commissions', { headers: auth(admin.token) })).status, 403);
  const createdStaff = await request(api, '/api/staff', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ username: 'synthetic_bd', password, role: 'BD' }) });
  assert.equal(createdStaff.status, 201);
  const staff = await createdStaff.json();
  let employee = await login('synthetic_bd');
  assert.equal((await request(sidecar, '/api/customers', { headers: auth(employee.token) })).status, 200);
  assert.equal((await request(api, '/api/finance/invoices', { headers: auth(employee.token) })).status, 403);
  const changed = await request(api, '/api/staff/' + staff.id + '/access', { method: 'PATCH', headers: jsonHeaders, body: JSON.stringify({ role: 'LOGISTICS', enabled: true }) });
  assert.equal(changed.status, 200);
  assert.equal((await request(sidecar, '/api/me', { headers: auth(employee.token) })).status, 401);
  assert.equal((await request(sidecar, '/api/customers', { headers: auth(employee.token) })).status, 401);
  employee = await login('synthetic_bd');
  assert.equal((await (await request(sidecar, '/api/me', { headers: auth(employee.token) })).json()).role, 'LOGISTICS');
  assert.equal((await request(api, '/api/auth/sessions/current', { method: 'DELETE', headers: auth(employee.token) })).status, 204);
  assert.equal((await request(sidecar, '/api/me', { headers: auth(employee.token) })).status, 401);
  console.log('Identity and CRM bridge: anonymous denial, exact legacy pages, no writes, role changes, revocation and commission denial passed');
}
run().catch(error =>
{ console.error(error.message); process.exitCode = 1; });
