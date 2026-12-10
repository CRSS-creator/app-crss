const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/typescript.cjs');
const permissions = load('src/lib/permissions.ts');
const modules = ['dashboard','powiadomienia','klienci','zadania','rozliczenia','komunikaty','procedury','kadry','limity','onboarding','zamykanie-roku','crm','umowy','faktury','cso','cfo','budzet','aml','rodo','uzytkownicy'];
const expected = {
  owner: modules,
  admin: modules,
  manager: modules.filter(m => !['crm','umowy','faktury','cso','cfo','budzet'].includes(m)),
  accountant: ['dashboard','powiadomienia','klienci','zadania','rozliczenia','procedury','komunikaty','kadry','limity','onboarding','uzytkownicy'],
  handlowiec: ['procedury','crm','cso'],
  unknown: [],
};
for (const [role, allowed] of Object.entries(expected)) {
  test(`module authorization matrix: ${role}`, () => {
    for (const module of modules) assert.equal(permissions.canAccessModule(role, module), allowed.includes(module), module);
  });
}
test('anonymous users and accounting aliases retain their access boundaries', () => {
  for (const module of modules) {
    assert.equal(permissions.canAccessModule(null, module), false);
    for (const alias of ['ksiegowy','opiekun_ksiegowy']) {
      assert.equal(permissions.canAccessModule(alias, module), permissions.canAccessModule('accountant', module));
    }
  }
  assert.equal(permissions.canCreateClients('accountant', 'ordinary-accountant'), false);
  assert.equal(permissions.canEditClientAdministrative('handlowiec'), false);
  assert.equal(permissions.canAccessYearClosingClient('owner','owner','other'), true);
});

function authorize({ token = 'token', role = 'owner', active = true, userError = null, configured = true, missingProfile = false } = {}) {
  let created = 0;
  const admin = { auth: { getUser: async () => ({ data: { user: userError ? null : { id: 'user' } }, error: userError }) },
    from: () => ({ select() { return this; }, eq() { return this; }, single: async () => ({ data: missingProfile ? null : { role, aktywne: active } }) }) };
  const api = load('src/lib/serverAuth.ts', {
    'next/server': { NextResponse: { json: (body, options) => ({ body, status: options.status }) } },
    '@supabase/supabase-js': { createClient: () => { created++; return admin; } },
  }, { process: { env: configured ? { NEXT_PUBLIC_SUPABASE_URL: 'https://test.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-only' } : {} } });
  return { run: () => api.getAuthorizedServerUser({ headers: new Headers(token ? { authorization: `Bearer ${token}` } : {}) }, new Set(['owner','admin'])), created: () => created };
}
for (const [label, options, status] of [
  ['missing server configuration', { configured: false }, 500],
  ['missing token', { token: null }, 401],
  ['expired token', { userError: { message: 'expired' } }, 401],
  ['inactive owner', { active: false }, 403],
  ['accountant on owner endpoint', { role: 'accountant' }, 403],
  ['missing profile', { missingProfile: true }, 403],
]) test(`server authorization rejects ${label}`, async () => {
  const result = await authorize(options).run();
  assert.equal(result.error.status, status);
  assert.equal(result.admin, null);
  assert.equal(result.requesterId, null);
});
test('authorized active owner receives verified identity', async () => {
  const result = await authorize().run();
  assert.equal(result.error, null);
  assert.equal(result.requesterId, 'user');
  assert.equal(result.role, 'owner');
  assert.ok(result.admin);
});
test('missing token never creates a privileged database client', async () => {
  const fixture = authorize({ token: null });
  await fixture.run(); assert.equal(fixture.created(), 0);
});
