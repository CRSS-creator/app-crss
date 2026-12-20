import type { CfoEmployeeCost, CfoCostItem } from "./cfoService";
import type { CfoObligation } from "./cfoCashflow";

type Draft = Omit<CfoEmployeeCost, "id"> & { id?: string };

export function fillFixedCosts(draft: Draft, blank: Draft, previous: CfoEmployeeCost) {
  if (draft.id || previous.osoba_id !== draft.osoba_id ||
      (Object.keys(blank) as (keyof Draft)[]).some(key => draft[key] !== blank[key])) return draft;
  const { zespol, w_capacity, wymiar_etatu, podstawa, zus_pracodawcy, benefity } = previous;
  return { ...draft, zespol, w_capacity, wymiar_etatu, podstawa, zus_pracodawcy, benefity };
}

export function monthChecks(period: string, employees: CfoEmployeeCost[], costs: CfoCostItem[],
  obligations: CfoObligation[], kinds: readonly { value: string; label: string }[]) {
  const saved = new Set(employees.filter(row => row.okres.slice(0, 7) === period).map(row => row.osoba_id));
  const pending = kinds.filter(kind => {
    if (kind.value === "wynagrodzenie_prezesa_netto") return false;
    const row = obligations.find(o => o.typ === kind.value && o.okres.slice(0, 7) === period);
    return !row || (Number(row.kwota) > 0 && !row.termin_platnosci && !row.data_zaplaty);
  });
  const undated = costs.filter(c => !c.ignoruj && !c.rozliczenie_wynagrodzen_okres &&
    !c.termin_platnosci && !c.data_zaplaty && Number(c.kwota_brutto ?? c.kwota_netto_cfo) > 0 &&
    (c.data_dokumentu || c.okres_start).slice(0, 7) === period);
  return { saved, pending, undated };
}
