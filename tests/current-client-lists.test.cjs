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
