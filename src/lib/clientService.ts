import { supabase } from "@/lib/supabaseClient";
import { CURRENT_CLIENT_FILTER, isCurrentClient } from "@/lib/currentClients";

const CLIENT_SELECT = `
      id,
      nazwa,
      nip,
      telefon,
      email,
      adres_dzialalnosci,
      osoba_kontaktowa,
      forma_prawna,
      forma_opodatkowania,
      glowna_stawka_ryczaltu,
      obsluga_kadrowa,
      kadry_umowy_o_prace,
      kadry_umowy_cywilnoprawne,
      kadry_studenci,
      status_klienta,
      abonament,
      kilka_abonamentow,
      abonamenty_od,
      abonamenty_progi,
      model_fakturowania,
      czynny_vat,
      vat_okres_rozliczeniowy,
      vat_ue,
      schemat_zus,
      zus_preferencja_start,
      zus_preferencja_koniec,
      zus_maly_plus_spelnia_warunki,
      zus_maly_plus_skladka_spoleczna,
      limit_dokumentow,
      koszt_dodatkowego_dokumentu,
      pierwszy_okres_rozliczeniowy,
      ostatni_okres_rozliczeniowy,
      koszt_obslugi_pracownika,
      koszt_obslugi_zleceniobiorcy,
      dodatkowe_uslugi,
      notatki,
      opiekun_id,
      profiles!klienci_opiekun_id_fkey (
        full_name,
        email,
        role,
        aktywne
      )
    `;

const CLIENT_SELECT_WITHOUT_ADDRESS = `
      id,
      nazwa,
      nip,
      telefon,
      email,
      osoba_kontaktowa,
      forma_prawna,
      forma_opodatkowania,
      glowna_stawka_ryczaltu,
      obsluga_kadrowa,
      kadry_umowy_o_prace,
      kadry_umowy_cywilnoprawne,
      kadry_studenci,
      status_klienta,
      abonament,
      kilka_abonamentow,
      abonamenty_od,
      abonamenty_progi,
      model_fakturowania,
      czynny_vat,
      vat_okres_rozliczeniowy,
      vat_ue,
      schemat_zus,
      zus_preferencja_start,
      zus_preferencja_koniec,
      zus_maly_plus_spelnia_warunki,
      zus_maly_plus_skladka_spoleczna,
      limit_dokumentow,
      koszt_dodatkowego_dokumentu,
      pierwszy_okres_rozliczeniowy,
      ostatni_okres_rozliczeniowy,
      koszt_obslugi_pracownika,
      koszt_obslugi_zleceniobiorcy,
      dodatkowe_uslugi,
      notatki,
      opiekun_id,
      profiles!klienci_opiekun_id_fkey (
        full_name,
        email,
        role,
        aktywne
      )
    `;

type ClientCaregiver = {
  id: string;
  full_name: string | null;
  email: string | null;
  role: string | null;
  aktywne?: boolean | null;
};

type ClientProfile = Omit<ClientCaregiver, "id">;

type ClientCaregiversResult = {
  data: ClientCaregiver[];
  error: Error | null;
};

type ClientRow = {
  opiekun_id?: string | null;
  profiles?: ClientProfile | ClientProfile[] | null;
  [key: string]: unknown;
};

async function hydrateClientsWithCaregivers<T extends ClientRow>(
  clients: T[] | null,
  caregiversRequest?: Promise<ClientCaregiversResult>
): Promise<T[] | null> {
  if (!clients?.some(client => client.opiekun_id && !(Array.isArray(client.profiles) ? client.profiles[0] : client.profiles))) return clients;

  const { data: caregivers, error } = await (caregiversRequest || fetchClientCaregivers());
  if (error || !caregivers.length) return clients;

  return clients.map((client) => {
    const profile = Array.isArray(client.profiles)
      ? client.profiles[0]
      : client.profiles;

    if (profile || !client.opiekun_id) return client;

    const caregiver = caregivers.find((item) => item.id === client.opiekun_id);
    if (!caregiver) return client;

    return {
      ...client,
      profiles: {
        full_name: caregiver.full_name,
        email: caregiver.email,
        role: caregiver.role,
        aktywne: caregiver.aktywne,
      },
    };
  });
}

export async function fetchClientCaregivers(): Promise<ClientCaregiversResult> {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;

    if (!token) {
      return { data: [], error: new Error("Brak aktywnej sesji użytkownika.") };
    }

    const response = await fetch("/api/onboarding/caregivers", {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      const body = await response.json().catch(() => null);
      return {
        data: [],
        error: new Error(body?.error || "Nie udało się pobrać listy opiekunów."),
      };
    }

    const body = (await response.json()) as { caregivers?: ClientCaregiver[] };
    return { data: body.caregivers || [], error: null };
  } catch (error) {
    return { data: [], error: error instanceof Error ? error : new Error("Nie udało się pobrać listy opiekunów.") };
  }
}

export async function fetchClients(caregiversRequest?: Promise<ClientCaregiversResult>) {
  return fetchClientList(caregiversRequest);
}

// Historical records still need client identity after service has ended.
export async function fetchClientsForRecords(clientIds: string[]) {
  if (!clientIds.length) return { data: [], error: null };
  const ids = [...new Set(clientIds)];
  const result = await fetchClientList(undefined, ids);
  if (result.error) return result;
  const found = new Set(result.data.map((row: { id: string }) => row.id));
  const missing = ids.filter(id => !found.has(id));
  if (!missing.length) return result;
  // Archived A1 entries need a label, even when full client cards are restricted.
  const labels = await supabase.rpc("archived_a1_client_labels", { client_ids: missing });
  if (labels.error) return { ...result, error: labels.error };
  return { ...result, data: [...result.data, ...(labels.data ?? [])] };
}

const ARCHIVE_FILTER = "status_klienta.is.null,and(status_klienta.not.ilike.aktywny,status_klienta.not.ilike.onboarding)";

export async function fetchArchivedClients(caregiversRequest?: Promise<ClientCaregiversResult>) {
  const rows = [];
  for (let offset = 0; ; offset += archivePageSize) {
    const result = await fetchClientList(caregiversRequest, undefined, offset);
    if (result.error) return result;
    for (const row of result.data) {
      if (!isCurrentClient(row)) rows.push(row);
    }
    if (result.data.length < archivePageSize) return { data: rows, error: null };
  }
}

const archivePageSize = 500;

async function fetchClientList(caregiversRequest?: Promise<ClientCaregiversResult>, clientIds?: string[], archiveOffset?: number) {
  const query = supabase.from("klienci").select(CLIENT_SELECT);
  if (archiveOffset !== undefined) query.range(archiveOffset, archiveOffset + archivePageSize - 1);
  const filter = archiveOffset === undefined ? CURRENT_CLIENT_FILTER : ARCHIVE_FILTER;
  const sortBy = archiveOffset === undefined ? "nazwa" : "id";
  let result: Awaited<ReturnType<typeof supabase.from>> | any = await (clientIds
    ? query.in("id", clientIds)
    : query.or(filter)).order(sortBy, { ascending: true });

  if (isMissingBusinessAddressColumn(result.error)) {
    const fallback = supabase.from("klienci").select(CLIENT_SELECT_WITHOUT_ADDRESS);
    if (archiveOffset !== undefined) fallback.range(archiveOffset, archiveOffset + archivePageSize - 1);
    result = await (clientIds
      ? fallback.in("id", clientIds)
      : fallback.or(filter)).order(sortBy, { ascending: true });
  }

  if (result.error) return result;

  return {
    ...result,
    data: (await hydrateClientsWithCaregivers(
      result.data as unknown as ClientRow[] | null, caregiversRequest
    )) as unknown as typeof result.data,
  };
}

export async function updateClient(clientId: string, payload: Record<string, unknown>) {
  let result = await supabase
    .from("klienci")
    .update(payload)
    .eq("id", clientId)
    .select(CLIENT_SELECT)
    .single();

  if (isMissingBusinessAddressColumn(result.error)) {
    const { adres_dzialalnosci, ...payloadWithoutAddress } = payload;
    if (Object.keys(payloadWithoutAddress).length === 0) return result;

    result = await supabase
      .from("klienci")
      .update(payloadWithoutAddress)
      .eq("id", clientId)
      .select(CLIENT_SELECT_WITHOUT_ADDRESS)
      .single();
  }

  if (result.error) return result;

  const hydrated = await hydrateClientsWithCaregivers(
    result.data ? ([result.data] as unknown as ClientRow[]) : null
  );

  return {
    ...result,
    data: (hydrated?.[0] || result.data) as typeof result.data,
  };
}

export function normalizeClientNip(value: unknown) {
  return typeof value === "string" ? value.replace(/\D/g, "") : "";
}

export async function findClientByNip(nip: string | null | undefined) {
  const normalizedNip = normalizeClientNip(nip);
  if (!normalizedNip) return { data: null, error: null };

  const result = await supabase
    .from("klienci")
    .select("id,nazwa,nip,opiekun_id,status_klienta")
    .not("nip", "is", null);

  if (result.error) return { data: null, error: result.error };

  return {
    data:
      (result.data || []).find((client) => normalizeClientNip(client.nip) === normalizedNip) ||
      null,
    error: null,
  };
}

export async function createClient(payload: Record<string, unknown>) {
  return supabase
    .from("klienci")
    .insert(payload)
    .select("*")
    .single();
}

function isMissingBusinessAddressColumn(error: unknown) {
  const message = String((error as { message?: unknown } | null)?.message || "");
  return message.includes("adres_dzialalnosci");
}
