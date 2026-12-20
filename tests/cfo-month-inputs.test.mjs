import { test } from "node:test";
import assert from "node:assert/strict";
import { fillFixedCosts, monthChecks } from "../src/lib/cfoMonthChecks.ts";

const blank = { osoba_id: "a", okres: "2027-01-01", podstawa: 0, premie: 0, szkolenia: 0,
  nadgodziny: 0, nieobecnosci_godziny: 0, w_capacity: true, wymiar_etatu: 1, zespol: "ksiegowy",
  zus_pracodawcy: 0, benefity: 0 };
const last = { ...blank, id: "x", okres: "2026-12-01", podstawa: 5000, zus_pracodawcy: 900,
  benefity: 25, premie: 200, szkolenia: 90, nadgodziny: 2, nieobecnosci_godziny: 8 };

test("Only recurring costs cross December/January, without the previous ID", () => {
  assert.deepEqual(fillFixedCosts(blank, blank, last), { ...blank, podstawa: 5000, zus_pracodawcy: 900, benefity: 25 });
});
test("Saved zeros, edits and other people survive copying", () => {
  for (const draft of [{...blank,id:"saved"}, {...blank,premie:1}, {...blank,w_capacity:false}, {...blank,osoba_id:"b"}])
    assert.equal(fillFixedCosts(draft, {...blank,osoba_id:draft.osoba_id}, last), draft);
});
test("Zero, paid or scheduled is distinct from missing or undated", () => {
  const kinds = ["vat","pit4","cit","zus","ppk","potracenia","wynagrodzenie_prezesa_netto"].map(value=>({value}));
  const row = { okres: blank.okres, kwota: 10 };
  const result = monthChecks("2027-01",[last],[],[
    {...row,typ:"vat",kwota:0}, {...row,typ:"pit4",data_zaplaty:blank.okres},
    {...row,typ:"cit",termin_platnosci:blank.okres}, {...row,typ:"zus"},
    {...row,typ:"ppk",kwota:0,okres:last.okres}],kinds);
  assert.deepEqual(result.pending.map(k=>k.value),["zus","ppk","potracenia"]);
  assert.equal(result.saved.size,0);
});
test("Ignore payroll settlements, paid, zero, ignored and older documents", () => {
  const cost = { okres_start: blank.okres, kwota_netto_cfo: 1 };
  const result = monthChecks("2027-01",[blank],[cost,{...cost,ignoruj:true},{...cost,kwota_brutto:0},
    {...cost,data_dokumentu:last.okres},{...cost,data_zaplaty:blank.okres},
    {...cost,rozliczenie_wynagrodzen_okres:blank.okres}],[],[]);
  assert.deepEqual(result.undated,[cost]);
  assert.ok(result.saved.has("a"));
});
