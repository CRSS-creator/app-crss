const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
function run(source, imports = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports, require: id => imports[id] });
  return exports;
}
const page = fs.readFileSync("src/app/kadry/page.tsx", "utf8");
const rows = run("export " + page.slice(page.indexOf("function buildA1Rows("), page.indexOf("function filterA1Rows("))).buildA1Rows;
test("unserviced clients do not leave anonymous active A1 rows", () => {
  const result = rows([{ id: "a", klient_id: "active" }, { id: "b", klient_id: "former" }], [{ id: "active", nazwa: "Active" }], []);
  assert.equal(result.length, 1);
  assert.equal(result[0].client.nazwa, "Active");
});
test("archived A1 retain former client identity and monthly revenue", () => {
  const revenue = { a1_id: "old", kwota: 123 };
  const result = rows([{ id: "old", klient_id: "former", rozliczona_at: "2026-11-01" }], [], [revenue], [{ id: "former", nazwa: "Former", nip: "123", profiles: { full_name: "Caregiver" } }]);
  assert.equal(result[0].client.nazwa, "Former");
  assert.equal(result[0].client.profiles.full_name, "Caregiver");
  assert.equal(result[0].monthly[0], revenue);
});
test("record lookup is limited to explicit IDs and does not widen operational lists", async () => {
  const calls = [];
  const chain = { select() { return this; }, in(key, ids) { calls.push(["in", key, ids]); return this; }, or(filter) { calls.push(["or", filter]); return this; }, order: async () => ({ data: [], error: null }) };
  const service = run(fs.readFileSync("src/lib/clientService.ts", "utf8"), {
    "@/lib/supabaseClient": { supabase: { from: () => chain, rpc: async (name, args) => {
      assert.equal(name, "archived_a1_client_labels");
      assert.deepEqual(Array.from(args.client_ids), ["former"]);
      return { data: [{ id: "former", nazwa: "Archived A1" }], error: null };
    } } },
    "@/lib/currentClients": { CURRENT_CLIENT_FILTER: "current-only" },
  });
  await service.fetchClientsForRecords([]);
  assert.equal(calls.length, 0);
  const result = await service.fetchClientsForRecords(["former", "former"]);
  assert.equal(result.data[0].nazwa, "Archived A1");
  assert.equal(calls[0][0], "in");
  assert.deepEqual(Array.from(calls[0][2]), ["former"]);
  await service.fetchClients();
  assert.equal(calls[1][0], "or");
  assert.equal(calls[1][1], "current-only");
});

