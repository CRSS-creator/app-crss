const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(path, imports = {}) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(code, { exports, require: id => {
    if (!(id in imports)) throw Error("Unexpected import: " + id);
    return imports[id];
  } });
  return exports;
}
const current = load("src/lib/currentClients.ts");

test("only active and onboarding statuses qualify, regardless of the legacy flag", () => {
  for (const status of ["Aktywny", "aktywny", " AKTYWNY ", "Onboarding", "onboarding"]) {
    assert.equal(current.isCurrentClient({ status_klienta: status, aktywny: false }), true);
  }
  for (const status of ["Do zamknięcia", "Archiwalny", "Zawieszony", "", null, undefined]) {
    assert.equal(current.isCurrentClient({ status_klienta: status, aktywny: true }), false);
  }
});

function mockDatabase(results) {
  const calls = [];
  return { calls, supabase: { from(table) {
    const call = { table, filters: [] }; calls.push(call);
    const chain = {
      select() { return chain; },
      range(start, end) { call.range = [start, end]; return chain; },
      or(filter) { call.filters.push(filter); return chain; },
      gt() { return chain; },
      order() { return Promise.resolve(results.shift() || { data: [], error: null }); },
    };
    return chain;
  } } };
}

test("shared client lists apply the status filter on both the primary and legacy-address query", async () => {
  const db = mockDatabase([
    { data: null, error: { message: "adres_dzialalnosci does not exist" } },
    { data: [{ id: "onboarding", status_klienta: "Onboarding", opiekun_id: null }], error: null },
  ]);
  const api = load("src/lib/clientService.ts", {
    "@/lib/supabaseClient": { supabase: db.supabase },
    "@/lib/currentClients": current,
  });
  const result = await api.fetchClients();
  assert.equal(result.error, null);
  assert.equal(result.data[0].id, "onboarding");
  assert.equal(db.calls.length, 2);
  assert.ok(db.calls.every(call => call.filters[0] === current.CURRENT_CLIENT_FILTER));
});

test("task client selectors and budget use the same status restriction", async () => {
  for (const [file, method] of [
    ["src/lib/taskService.ts", "fetchTaskClients"],
    ["src/lib/cfoBudgetService.ts", "fetchCfoBudgetClientRevenues"],
  ]) {
    const db = mockDatabase([]);
    const api = load(file, {
      "@/lib/supabaseClient": { supabase: db.supabase },
      "@/lib/currentClients": current,
      "@/lib/taskTimeCorrections": {},
    });
    await api[method]();
    assert.equal(db.calls[0].table, "klienci");
    assert.equal(db.calls[0].filters[0], current.CURRENT_CLIENT_FILTER);
  }
});

test("archive excludes current clients even on legacy schemas", async () => {
  const db = mockDatabase([
    { data: null, error: { message: "adres_dzialalnosci does not exist" } },
    { data: ["Aktywny", " Onboarding ", "Zawieszony", "Archiwalny", "Do zamknięcia", null]
      .map((status_klienta,id) => ({ id, status_klienta, opiekun_id: null })), error: null },
  ]);
  const api = load("src/lib/clientService.ts", {
    "@/lib/supabaseClient": { supabase: db.supabase },
    "@/lib/currentClients": current,
  });
  const result = await api.fetchArchivedClients();
  assert.equal(result.error, null);
  assert.deepEqual(Array.from(result.data, row => row.id), [2,3,4,5]);
  assert.equal(db.calls.length, 2);
  for (const call of db.calls) assert.match(call.filters[0], /not.ilike.aktywny.*not.ilike.onboarding/);
});

test("archive reads beyond the first page without dropping the last client", async () => {
  const rows = Array.from({length: 501}, (_, id) => ({id, status_klienta:"Archiwalny", opiekun_id:null}));
  const db = mockDatabase([{data:rows.slice(0,500), error:null}, {data:rows.slice(500), error:null}]);
  const api = load("src/lib/clientService.ts", {
    "@/lib/supabaseClient": {supabase:db.supabase},
    "@/lib/currentClients": current,
  });
  const result = await api.fetchArchivedClients();
  assert.deepEqual(db.calls.map(call => call.range), [[0,499],[500,999]]);
  assert.deepEqual(Array.from(result.data, row => row.id), rows.map(row => row.id));
});

test("archive policies restrict cards and edits but keep assigned A1 labels", async () => {
  const { PGlite } = require("@electric-sql/pglite");
  const db = new PGlite();
  try {
    await db.exec(`
      create role authenticated; create role anon; create schema auth;
      create function auth.uid() returns uuid language sql as $$select '00000000-0000-4000-8000-000000000001'::uuid$$;
      create function public.current_user_role() returns text language sql as $$select current_setting('app.role')$$;
      create function public.can_access_client(uuid) returns boolean language sql as $$select $1 <> '00000000-0000-4000-8000-000000000004'::uuid$$;
      create table profiles(id uuid, full_name text,email text,aktywne boolean);
      insert into profiles values(auth.uid(),'Test','test@example.test',true);
      create table klienci(id uuid primary key,nazwa text,nip text,email text,opiekun_id uuid,status_klienta text);
      insert into klienci select ('00000000-0000-4000-8000-00000000000'||i)::uuid,'Test','','',auth.uid(),s
        from unnest(array['Aktywny','Onboarding','Archiwalny','Zawieszony','Do zamknięcia',null]) with ordinality t(s,i);
      create table kadry_a1(klient_id uuid,rozliczona_at date);
      insert into kadry_a1 select id,case when status_klienta='Do zamknięcia' then null else current_date end from klienci where status_klienta in ('Archiwalny','Zawieszony','Do zamknięcia');
      alter table klienci enable row level security;
      create policy assigned on klienci using(public.can_access_client(id));
      grant select,update on klienci to authenticated;
    `);
    const migration=fs.readFileSync('supabase/migrations/20261215130000_client_archive_roles.sql','utf8');
    await db.exec(migration);
    await db.exec(migration);
    const ids=(await db.query('select id from klienci')).rows.map(r=>r.id);
    await db.exec('set role authenticated');
    for (const [role,count] of [['owner',5],['manager',5],['admin',2],['accountant',2],['handlowiec',2]]) {
      await db.query("select set_config('app.role',$1,false)",[role]);
      assert.equal((await db.query('select id from klienci')).rows.length,count,role);
      assert.equal((await db.query("update klienci set nazwa='Changed' returning id")).rows.length,count,role);
    }
    await db.exec("set app.role='accountant'");
    const labels=await db.query('select * from archived_a1_client_labels($1::uuid[])',[ids]);
    assert.deepEqual(labels.rows.map(r=>r.id),['00000000-0000-4000-8000-000000000003']);
  } finally {await db.close();}
});

