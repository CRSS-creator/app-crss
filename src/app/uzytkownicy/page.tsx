"use client";
import { UserArchiveButton, UserAccessButton } from "@/components/UserAccessPanel";
import { useCurrentUserRole } from "@/hooks/useCurrentUserRole";
import { useOwnerMfa } from "@/components/OwnerMfa";
import NotificationDeliveryStatus from "@/components/NotificationDeliveryStatus";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type ReactNode, type SetStateAction } from "react";
import AppLayout from "@/components/AppLayout";
import AccessGuard from "@/components/AccessGuard";
import AppSelect from "@/components/AppSelect";
import { AppMonthInput } from "@/components/AppDateInputs";
import AdditionalFeesSettingsPanel from "@/components/AdditionalFeesSettingsPanel";
import { colors, radius, shadow } from "@/app/design";
import { supabase } from "@/lib/supabaseClient";
import { fetchClients } from "@/lib/clientService";
import { LEGAL_FORM_OPTIONS, TAXATION_FORM_OPTIONS } from "@/lib/clientDictionaries";
import {
  createRecurringTask,
  createRecurringTasks,
  deleteRecurringTask,
  fetchRecurringTaskTemplates,
  recurringFrequencyLabel,
  recurringTaskMatchesClient,
  updateRecurringTask,
  type RecurringTask,
} from "@/lib/recurringTasksService";
import type { ProfileSummary } from "@/lib/taskService";
import type { UserRole } from "@/lib/permissions";

const ROLE_OPTIONS = [
  { value: "owner", label: "Owner" },
  { value: "manager", label: "Manager" },
  { value: "admin", label: "Admin" },
  { value: "accountant", label: "Accountant" },
  { value: "handlowiec", label: "Handlowiec" },
];

const VAT_OPTIONS = [
  { value: "any", label: "Dowolny VAT" },
  { value: "active", label: "Tylko czynny VAT" },
  { value: "inactive", label: "Tylko bez VAT" },
] as const;

const VAT_UE_OPTIONS = [
  { value: "any", label: "Dowolny VAT-UE" },
  { value: "active", label: "Tylko VAT-UE" },
  { value: "inactive", label: "Tylko bez VAT-UE" },
] as const;

const PAYROLL_OPTIONS = [
  { value: "any", label: "Dowolne kadry" },
  { value: "active", label: "Tylko z kadrami" },
  { value: "inactive", label: "Tylko bez kadr" },
] as const;

const FREQUENCY_OPTIONS = [
  { value: "miesieczne", label: "Miesięczne" },
  { value: "roczne", label: "Roczne" },
] as const;

const MONTH_OPTIONS = [
  { value: 1, label: "Styczeń" },
  { value: 2, label: "Luty" },
  { value: 3, label: "Marzec" },
  { value: 4, label: "Kwiecień" },
  { value: 5, label: "Maj" },
  { value: 6, label: "Czerwiec" },
  { value: 7, label: "Lipiec" },
  { value: 8, label: "Sierpień" },
  { value: 9, label: "Wrzesień" },
  { value: 10, label: "Październik" },
  { value: 11, label: "Listopad" },
  { value: 12, label: "Grudzień" },
] as const;

type SettingsTab = "templates" | "fees" | "users" | "taxHistory";
type VatMode = typeof VAT_OPTIONS[number]["value"];
type VatUeMode = typeof VAT_UE_OPTIONS[number]["value"];
type PayrollMode = typeof PAYROLL_OPTIONS[number]["value"];
type FrequencyMode = typeof FREQUENCY_OPTIONS[number]["value"];
type UserProfile = ProfileSummary & { id: string; role: string | null; phone: string | null };
type NewUserDraft = { fullName: string; email: string; phone: string; role: string };
type ClientRow = {
  id: string;
  nazwa: string | null;
  nip: string | null;
  forma_prawna: string | null;
  forma_opodatkowania: string | null;
  czynny_vat: boolean | null;
  vat_ue: boolean | null;
  obsluga_kadrowa: boolean | null;
  ma_a1?: boolean | null;
  opiekun_id: string | null;
};

type TaxObligationHistoryRow = {
  id: string;
  created_at: string;
  channel: "email" | "sms";
  client_id: string | null;
  client_name: string | null;
  client_nip: string | null;
  period: string;
  period_label: string;
  subject: string | null;
  recipient_email: string | null;
  recipient_phone: string | null;
  obligations: Array<{ name?: string; amountLabel?: string | null; dueDateLabel?: string | null }>;
  sent_by_name: string | null;
};

type TemplateDraft = {
  id: string | null;
  tytul: string;
  opis: string;
  klient_ids: string[];
  clientSearch: string;
  formy_prawne: string[];
  formy_opodatkowania: string[];
  vatMode: VatMode;
  vatUeMode: VatUeMode;
  payrollMode: PayrollMode;
  requiresA1: boolean;
  czestotliwosc: FrequencyMode;
  miesiac_roczny: string;
  dzien_miesiaca: string;
  osoba_id: string;
  aktywne: boolean;
};

const emptyDraft: TemplateDraft = {
  id: null,
  tytul: "",
  opis: "",
  klient_ids: [],
  clientSearch: "",
  formy_prawne: [],
  formy_opodatkowania: [],
  vatMode: "any",
  vatUeMode: "any",
  payrollMode: "any",
  requiresA1: false,
  czestotliwosc: "miesieczne",
  miesiac_roczny: "3",
  dzien_miesiaca: "10",
  osoba_id: "",
  aktywne: true,
};

const emptyNewUserDraft: NewUserDraft = {
  fullName: "",
  email: "",
  phone: "",
  role: "accountant",
};

export default function SettingsPage() {
  return (
    <AppLayout activePage="uzytkownicy">
      <AccessGuard moduleName="uzytkownicy">
        {(role) => <SettingsContent role={role} />}
      </AccessGuard>
    </AppLayout>
  );
}

function SettingsContent({ role }: { role: UserRole | null }) {
  const [activeTab, setActiveTab] = useState<SettingsTab>("templates");
  const [templates, setTemplates] = useState<RecurringTask[]>([]);
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [taxHistory, setTaxHistory] = useState<TaxObligationHistoryRow[]>([]);
  const [draft, setDraft] = useState<TemplateDraft>(emptyDraft);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const canManageUsers = role === "owner" || role === "admin";
  const canManageFees = role === "owner" || role === "manager" || role === "admin";
  const visibleTabs = useMemo(
    () => [
      "templates" as const,
      ...(canManageFees ? (["fees"] as const) : []),
      ...(canManageUsers ? (["users"] as const) : []),
      "taxHistory" as const,
    ],
    [canManageFees, canManageUsers]
  );

  useEffect(() => {
    loadSettings();
  }, []);

  useEffect(() => {
    if (!visibleTabs.some((tab) => tab === activeTab)) {
      setActiveTab("templates");
    }
  }, [activeTab, visibleTabs]);

  async function loadSettings() {
    setLoading(true);
    const [templatesResult, clientsResult, usersResult, taxHistoryResult, a1Result] = await Promise.all([
      fetchRecurringTaskTemplates(),
      fetchClients(),
      supabase.from("profiles").select("id, full_name, email, phone, role, aktywne").order("full_name", { ascending: true }),
      supabase.from("zobowiazania_wysylki_historia").select("*").order("created_at", { ascending: false }).limit(250),
      supabase.from("kadry_a1").select("klient_id"),
    ]);

    if (templatesResult.error) console.error("Błąd pobierania szablonów:", templatesResult.error);
    if (clientsResult.error) console.error("Błąd pobierania klientów:", clientsResult.error);
    if (usersResult.error) console.error("Błąd pobierania użytkowników:", usersResult.error);
    if (a1Result.error) console.error("Błąd pobierania listy A1:", a1Result.error);

    const a1ClientIds = new Set((a1Result.data || []).map((row) => row.klient_id));
    setTemplates((templatesResult.data || []) as RecurringTask[]);
    setClients(((clientsResult.data || []) as ClientRow[]).map((client) => ({ ...client, ma_a1: a1ClientIds.has(client.id) })));
    setUsers((usersResult.data || []) as UserProfile[]);
    setTaxHistory((taxHistoryResult.data || []) as TaxObligationHistoryRow[]);
    setLoading(false);
  }

  async function saveTemplate() {
    if (!draft.tytul.trim()) return alert("Wpisz nazwę zadania cyklicznego.");

    const day = Math.min(31, Math.max(1, Number(draft.dzien_miesiaca || 10)));
    const annualMonth = draft.czestotliwosc === "roczne" ? Math.min(12, Math.max(1, Number(draft.miesiac_roczny || 1))) : null;
    const hasClientSelection = draft.klient_ids.length > 0;
    const payload = {
      tytul: draft.tytul.trim(),
      opis: draft.opis.trim() || null,
      forma_prawna: !hasClientSelection && draft.formy_prawne.length === 1 ? draft.formy_prawne[0] : null,
      forma_opodatkowania: !hasClientSelection && draft.formy_opodatkowania.length === 1 ? draft.formy_opodatkowania[0] : null,
      formy_prawne: !hasClientSelection && draft.formy_prawne.length ? draft.formy_prawne : null,
      formy_opodatkowania: !hasClientSelection && draft.formy_opodatkowania.length ? draft.formy_opodatkowania : null,
      wymaga_czynnego_vat: hasClientSelection ? null : vatModeToValue(draft.vatMode),
      wymaga_vat_ue: hasClientSelection ? null : vatUeModeToValue(draft.vatUeMode),
      wymaga_obslugi_kadrowej: hasClientSelection ? null : payrollModeToValue(draft.payrollMode),
      wymaga_a1: hasClientSelection ? null : draft.requiresA1 ? true : null,
      czestotliwosc: draft.czestotliwosc,
      miesiac_roczny: annualMonth,
      dzien_miesiaca: day,
      priorytet: "normalny" as const,
      osoba_id: draft.osoba_id || null,
      aktywne: draft.aktywne,
    };

    setSaving(true);
    const result = draft.id
      ? await updateRecurringTask(draft.id, { ...payload, klient_id: draft.klient_ids[0] || null })
      : hasClientSelection
        ? await createRecurringTasks(draft.klient_ids.map((clientId) => ({ ...payload, klient_id: clientId })))
        : await createRecurringTask({ ...payload, klient_id: null });
    setSaving(false);

    if (result.error) {
      console.error("Błąd zapisu szablonu:", result.error);
      alert("Nie udało się zapisać szablonu.");
      return;
    }

    const savedRows = Array.isArray(result.data) ? result.data as RecurringTask[] : [result.data as RecurringTask];
    setTemplates((current) => draft.id ? current.map((item) => item.id === savedRows[0].id ? savedRows[0] : item) : [...savedRows, ...current]);
    setDraft(emptyDraft);
  }

  async function toggleTemplate(template: RecurringTask) {
    const result = await updateRecurringTask(template.id, { aktywne: !template.aktywne });
    if (result.error) return alert("Nie udało się zmienić statusu szablonu.");
    const updated = result.data as RecurringTask;
    setTemplates((current) => current.map((item) => item.id === updated.id ? updated : item));
  }

  async function removeTemplate(template: RecurringTask) {
    if (!confirm(`Usunąć szablon: ${template.tytul}?`)) return;
    const result = await deleteRecurringTask(template.id);
    if (result.error) return alert("Nie udało się usunąć szablonu.");
    setTemplates((current) => current.filter((item) => item.id !== template.id));
    if (draft.id === template.id) setDraft(emptyDraft);
  }

  function editTemplate(template: RecurringTask) {
    setDraft({
      id: template.id,
      tytul: template.tytul,
      opis: template.opis || "",
      klient_ids: template.klient_id ? [template.klient_id] : [],
      clientSearch: "",
      formy_prawne: template.formy_prawne?.length ? template.formy_prawne : template.forma_prawna ? [template.forma_prawna] : [],
      formy_opodatkowania: template.formy_opodatkowania?.length ? template.formy_opodatkowania : template.forma_opodatkowania ? [template.forma_opodatkowania] : [],
      vatMode: valueToVatMode(template.wymaga_czynnego_vat),
      vatUeMode: valueToVatUeMode(template.wymaga_vat_ue),
      payrollMode: valueToPayrollMode(template.wymaga_obslugi_kadrowej),
      requiresA1: template.wymaga_a1 === true,
      czestotliwosc: template.czestotliwosc || "miesieczne",
      miesiac_roczny: String(template.miesiac_roczny || 3),
      dzien_miesiaca: String(template.dzien_miesiaca || 10),
      osoba_id: template.osoba_id || "",
      aktywne: template.aktywne,
    });
  }

  const activeTemplates = templates.filter((template) => template.aktywne).length;

  return (
    <>
      <section style={headerStyle}>
        <div>
          <p style={eyebrowStyle}>Administracja</p>
          <h1 style={titleStyle}>Ustawienia</h1>
        </div>
        <div style={summaryGridStyle}>
          <Summary label="Szablony" value={templates.length} />
          <Summary label="Aktywne" value={activeTemplates} />
          {canManageUsers ? <Summary label="Użytkownicy" value={users.length} /> : null}
        </div>
      </section>

      <div style={tabsStyle}>
        <button style={activeTab === "templates" ? activeTabStyle : tabStyle} onClick={() => setActiveTab("templates")}>Szablony cykliczne</button>
        {canManageFees ? <button style={activeTab === "fees" ? activeTabStyle : tabStyle} onClick={() => setActiveTab("fees")}>Opłaty dodatkowe</button> : null}
        {canManageUsers ? <button style={activeTab === "users" ? activeTabStyle : tabStyle} onClick={() => setActiveTab("users")}>Użytkownicy</button> : null}
        <button style={activeTab === "taxHistory" ? activeTabStyle : tabStyle} onClick={() => setActiveTab("taxHistory")}>Historia podatków</button>
      </div>

      {activeTab === "templates" ? (
        <TemplatesTab
          templates={templates}
          clients={clients}
          users={users}
          draft={draft}
          loading={loading}
          saving={saving}
          setDraft={setDraft}
          onSave={saveTemplate}
          onEdit={editTemplate}
          onToggle={toggleTemplate}
          onRemove={removeTemplate}
        />
      ) : activeTab === "fees" && canManageFees ? (
        <AdditionalFeesSettingsPanel />
      ) : activeTab === "taxHistory" ? (
        <TaxHistoryTab entries={taxHistory} loading={loading} />
      ) : canManageUsers ? (
        <UsersTab
          owner={role === "owner"}
          users={users}
          loading={loading}
          onUserCreated={(user) => setUsers((current) => [user, ...current])}
          onUserUpdated={(user) => setUsers((current) => current.map((item) => item.id === user.id ? user : item))}
        />
      ) : (
        <TemplatesTab
          templates={templates}
          clients={clients}
          users={users}
          draft={draft}
          loading={loading}
          saving={saving}
          setDraft={setDraft}
          onSave={saveTemplate}
          onEdit={editTemplate}
          onToggle={toggleTemplate}
          onRemove={removeTemplate}
        />
      )}
    </>
  );
}

function TaxHistoryTab({ entries, loading }: { entries: TaxObligationHistoryRow[]; loading: boolean }) {
  const [clientQuery, setClientQuery] = useState("");
  const [periodFilter, setPeriodFilter] = useState("");
  const [channelFilter, setChannelFilter] = useState("all");

  const filteredEntries = useMemo(() => {
    const query = clientQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      const clientText = [entry.client_name, entry.client_nip].filter(Boolean).join(" ").toLowerCase();
      const matchesClient = !query || clientText.includes(query);
      const matchesPeriod = !periodFilter || entry.period?.slice(0, 7) === periodFilter;
      const matchesChannel = channelFilter === "all" || entry.channel === channelFilter;
      return matchesClient && matchesPeriod && matchesChannel;
    });
  }, [channelFilter, clientQuery, entries, periodFilter]);

  return (
    <section style={panelStyle}>
      <div style={panelHeaderStyle}>
        <div>
          <h2 style={sectionTitleStyle}>Historia powiadomień o podatkach</h2>
          <p style={hintStyle}>Rejestr pokazuje kto, kiedy, jakim kanałem i za jaki miesiąc wysłał informacje do klienta.</p>
        </div>
        <Badge>{filteredEntries.length} wpisów</Badge>
      </div>
      <div style={historyFiltersStyle}>
        <input
          style={inputStyle}
          value={clientQuery}
          onChange={(event) => setClientQuery(event.target.value)}
          placeholder="Szukaj po kliencie lub NIP"
        />
        <AppMonthInput
          style={inputStyle}
          value={periodFilter}
          onChange={setPeriodFilter}
        />
        <AppSelect
          style={inputStyle}
          value={channelFilter}
          options={[
            { value: "all", label: "Wszystkie kanały" },
            { value: "email", label: "E-mail" },
            { value: "sms", label: "SMS" },
          ]}
          onChange={setChannelFilter}
        />
      </div>
      <div style={tableShellStyle}>
        <table style={tableStyle}>
          <thead>
            <tr>
              <Th>Data wysyłki</Th>
              <Th>Klient</Th>
              <Th>Miesiąc</Th>
              <Th>Kanał</Th>
              <Th>Zobowiązania</Th>
              <Th>Odbiorca</Th>
              <Th>Wysłał</Th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><TaxHistoryTd colSpan={7}>Ładowanie historii...</TaxHistoryTd></tr>
            ) : filteredEntries.length === 0 ? (
              <tr><TaxHistoryTd colSpan={7}>Brak wysyłek dla wybranych filtrów.</TaxHistoryTd></tr>
            ) : filteredEntries.map((entry) => {
              const obligations = Array.isArray(entry.obligations) ? entry.obligations : [];
              return (
                <tr key={entry.id} style={taxHistoryRowStyle}>
                  <TaxHistoryTd>
                    <span style={taxDateStyle}>{formatDateOnly(entry.created_at)}</span>
                    <span style={taxSubtleTextStyle}>{formatTimeOnly(entry.created_at)}</span>
                  </TaxHistoryTd>
                  <TaxHistoryTd>
                    <span style={taxClientNameStyle}>{entry.client_name || "Brak klienta"}</span>
                    <span style={taxSubtleTextStyle}>{entry.client_nip || "Brak NIP"}</span>
                  </TaxHistoryTd>
                  <TaxHistoryTd>
                    <span style={taxMonthStyle}>{entry.period_label || formatMonthFromDate(entry.period)}</span>
                  </TaxHistoryTd>
                  <TaxHistoryTd>
                    <Badge>{entry.channel === "email" ? "E-mail" : "SMS"}</Badge>
                  </TaxHistoryTd>
                  <TaxHistoryTd>
                    <div style={taxObligationsListStyle}>
                      {obligations.length === 0 ? (
                        <span style={taxSubtleTextStyle}>Brak danych</span>
                      ) : obligations.map((item, index) => (
                        <span key={`${entry.id}-${index}`} style={taxObligationItemStyle}>
                          <span>{item.name || "Zobowiązanie"}</span>
                          {item.amountLabel ? <strong>{item.amountLabel}</strong> : null}
                        </span>
                      ))}
                    </div>
                  </TaxHistoryTd>
                  <TaxHistoryTd>
                    <span style={taxRecipientStyle}>{entry.channel === "email" ? entry.recipient_email || "Brak e-maila" : entry.recipient_phone || "Brak telefonu"}</span>
                  </TaxHistoryTd>
                  <TaxHistoryTd>
                    <NotificationDeliveryStatus sentAt={entry.created_at} sender={entry.sent_by_name} channel={entry.channel === "email" ? "email" : "sms"} />
                  </TaxHistoryTd>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function TemplatesTab({ templates, clients, users, draft, loading, saving, setDraft, onSave, onEdit, onToggle, onRemove }: {
  templates: RecurringTask[];
  clients: ClientRow[];
  users: UserProfile[];
  draft: TemplateDraft;
  loading: boolean;
  saving: boolean;
  setDraft: Dispatch<SetStateAction<TemplateDraft>>;
  onSave: () => void;
  onEdit: (template: RecurringTask) => void;
  onToggle: (template: RecurringTask) => void;
  onRemove: (template: RecurringTask) => void;
}) {
  const formRef = useRef<HTMLDivElement | null>(null);
  const [clientFilter, setClientFilter] = useState("");
  const sortedTemplates = useMemo(() => [...templates].sort((a, b) => Number(b.aktywne) - Number(a.aktywne) || a.dzien_miesiaca - b.dzien_miesiaca), [templates]);
  const filteredTemplates = useMemo(() => {
    const query = clientFilter.trim().toLowerCase();
    if (!query) return sortedTemplates;
    return sortedTemplates.filter((template) => templateMatchesClientSearch(template, clients, query));
  }, [clients, clientFilter, sortedTemplates]);
  const selectedClients = clients.filter((client) => draft.klient_ids.includes(client.id));
  const search = draft.clientSearch.trim().toLowerCase();
  const suggestions = search
    ? clients
        .filter((client) => !draft.klient_ids.includes(client.id))
        .filter((client) => [client.nazwa, client.nip].filter(Boolean).join(" ").toLowerCase().includes(search))
        .slice(0, 8)
    : [];
  const editingTemplate = templates.find((template) => template.id === draft.id);

  function handleEdit(template: RecurringTask) {
    onEdit(template);
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  return (
    <section style={panelStyle}>
      <div style={panelHeaderStyle}>
        <div>
          <h2 style={sectionTitleStyle}>Szablony zadań cyklicznych</h2>
          <p style={hintStyle}>Dodawaj szablony tylko tutaj. Możesz przypisać je do konkretnych klientów albo zostawić warunki według formy prawnej, opodatkowania, VAT i VAT-UE.</p>
        </div>
      </div>

      <div ref={formRef} style={formAnchorStyle}>
        {draft.id && (
          <div style={editNoticeStyle}>
            <div style={editNoticeTextStyle}>
              <strong>Edytujesz szablon</strong>
              <span>{editingTemplate?.tytul || draft.tytul}</span>
            </div>
            <button style={secondaryButtonStyle} type="button" onClick={() => setDraft(emptyDraft)}>Anuluj edycję</button>
          </div>
        )}
      </div>

      <div style={draft.id ? editingFormGridStyle : formGridStyle}>
        <Field label="Nazwa zadania"><input style={inputStyle} value={draft.tytul} onChange={(event) => setDraft((current) => ({ ...current, tytul: event.target.value }))} placeholder="np. Sprawdzenie kompletu dokumentów" /></Field>
        <Field label="Cykl"><AppSelect style={inputStyle} value={draft.czestotliwosc} options={FREQUENCY_OPTIONS} onChange={(value) => setDraft((current) => ({ ...current, czestotliwosc: value as FrequencyMode }))} /></Field>
        {draft.czestotliwosc === "roczne" && <Field label="Miesiąc"><AppSelect style={inputStyle} value={String(draft.miesiac_roczny)} options={MONTH_OPTIONS.map((item) => ({ value: String(item.value), label: item.label }))} onChange={(value) => setDraft((current) => ({ ...current, miesiac_roczny: value }))} /></Field>}
        <Field label="Dzień miesiąca"><input style={inputStyle} type="number" min={1} max={31} value={draft.dzien_miesiaca} onChange={(event) => setDraft((current) => ({ ...current, dzien_miesiaca: event.target.value }))} /></Field>
        <Field label="Osoba odpowiedzialna"><AppSelect style={inputStyle} value={draft.osoba_id} options={[{ value: "", label: "Opiekun klienta" }, ...users.map((user) => ({ value: user.id, label: profileName(user) }))]} onChange={(value) => setDraft((current) => ({ ...current, osoba_id: value }))} /></Field>

        <ClientPicker
          clients={clients}
          selectedClients={selectedClients}
          suggestions={suggestions}
          search={draft.clientSearch}
          onSearch={(clientSearch) => setDraft((current) => ({ ...current, clientSearch }))}
          onAdd={(clientId) => setDraft((current) => ({ ...current, klient_ids: [...current.klient_ids, clientId], clientSearch: "" }))}
          onRemove={(clientId) => setDraft((current) => ({ ...current, klient_ids: current.klient_ids.filter((id) => id !== clientId) }))}
        />

        <div style={legalAndA1BlockStyle}>
          <CheckboxGroup label="Forma prawna" disabled={draft.klient_ids.length > 0} options={LEGAL_FORM_OPTIONS} selected={draft.formy_prawne} fullWidth={false} onChange={(formy_prawne) => setDraft((current) => ({ ...current, formy_prawne }))} />
          <div style={a1FilterStyle}>
            <span style={labelStyle}>A1</span>
            <label style={a1CheckboxStyle}>
              <input
                type="checkbox"
                disabled={draft.klient_ids.length > 0}
                checked={draft.requiresA1}
                onChange={(event) => setDraft((current) => ({ ...current, requiresA1: event.target.checked }))}
              />
              <span>Tylko podmioty z listy A1</span>
            </label>
          </div>
        </div>
        <CheckboxGroup label="Forma opodatkowania" disabled={draft.klient_ids.length > 0} options={TAXATION_FORM_OPTIONS} selected={draft.formy_opodatkowania} onChange={(formy_opodatkowania) => setDraft((current) => ({ ...current, formy_opodatkowania }))} />
        <div style={templateSidePanelStyle}>
          <div style={templateVatGridStyle}>
            <Field label="VAT"><AppSelect style={inputStyle} disabled={draft.klient_ids.length > 0} value={draft.vatMode} options={VAT_OPTIONS} onChange={(value) => setDraft((current) => ({ ...current, vatMode: value as VatMode }))} /></Field>
            <Field label="VAT-UE"><AppSelect style={inputStyle} disabled={draft.klient_ids.length > 0} value={draft.vatUeMode} options={VAT_UE_OPTIONS} onChange={(value) => setDraft((current) => ({ ...current, vatUeMode: value as VatUeMode }))} /></Field>
            <Field label="Kadry"><AppSelect style={inputStyle} disabled={draft.klient_ids.length > 0} value={draft.payrollMode} options={PAYROLL_OPTIONS} onChange={(value) => setDraft((current) => ({ ...current, payrollMode: value as PayrollMode }))} /></Field>
          </div>
        </div>
      </div>

      <div style={buttonRowStyle}>
        <button style={primaryButtonStyle} disabled={saving} onClick={onSave}>{draft.id ? "Zapisz zmiany" : "Dodaj szablon"}</button>
        {draft.id && <button style={secondaryButtonStyle} onClick={() => setDraft(emptyDraft)}>Anuluj edycję</button>}
      </div>

      <div style={templateFilterStyle}>
        <input
          style={inputStyle}
          value={clientFilter}
          onChange={(event) => setClientFilter(event.target.value)}
          placeholder="Szukaj szablonu po kliencie lub NIP"
        />
      </div>

      <div style={tableShellStyle}>
        <table style={tableStyle}>
          <thead><tr><Th>Zadanie</Th><Th>Cykl</Th><Th>Termin</Th><Th>Status</Th><Th>Akcje</Th></tr></thead>
          <tbody>
            {loading ? <tr><Td colSpan={5}>Ładowanie ustawień...</Td></tr> : filteredTemplates.length === 0 ? <tr><Td colSpan={5}>{clientFilter.trim() ? "Brak szablonów dla tego klienta." : "Brak szablonów cyklicznych."}</Td></tr> : filteredTemplates.map((template) => (
              <tr key={template.id} style={rowStyle}>
                <Td strong>{template.tytul}</Td>
                <Td><Badge>{recurringFrequencyLabel(template)}</Badge></Td>
                <Td>{template.czestotliwosc === "roczne" ? `${monthLabel(template.miesiac_roczny)} · ${template.dzien_miesiaca}` : `Dzień ${template.dzien_miesiaca}`}</Td>
                <Td><span style={template.aktywne ? activeBadgeStyle : inactiveBadgeStyle}>{template.aktywne ? "Aktywny" : "Wyłączony"}</span></Td>
                <Td><div style={actionsStyle}><button style={secondaryButtonStyle} onClick={() => handleEdit(template)}>Edytuj</button><button style={secondaryButtonStyle} onClick={() => onToggle(template)}>{template.aktywne ? "Wyłącz" : "Włącz"}</button><button style={dangerButtonStyle} onClick={() => onRemove(template)}>Usuń</button></div></Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ClientPicker({ clients, selectedClients, suggestions, search, onSearch, onAdd, onRemove }: {
  clients: ClientRow[];
  selectedClients: ClientRow[];
  suggestions: ClientRow[];
  search: string;
  onSearch: (value: string) => void;
  onAdd: (clientId: string) => void;
  onRemove: (clientId: string) => void;
}) {
  return (
    <div style={clientPickerStyle}>
      <span style={labelStyle}>Klienci</span>
      <input style={inputStyle} value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Wyszukaj klienta po nazwie albo NIP" />
      {suggestions.length > 0 && <div style={suggestionsStyle}>{suggestions.map((client) => <button key={client.id} type="button" style={suggestionButtonStyle} onClick={() => onAdd(client.id)}><span>{client.nazwa || "Klient"}</span><small>{client.nip || "Brak NIP"}</small></button>)}</div>}
      {selectedClients.length > 0 ? <div style={selectedClientsStyle}>{selectedClients.map((client) => <span key={client.id} style={clientPillStyle}>{client.nazwa || "Klient"}<button type="button" onClick={() => onRemove(client.id)} style={pillRemoveStyle}>×</button></span>)}</div> : <small style={smallTextStyle}>Brak wyboru oznacza szablon według warunków poniżej.</small>}
      <small style={smallTextStyle}>{clients.length} klientów w bazie.</small>
    </div>
  );
}

function UsersTab({ owner, users, loading, onUserCreated, onUserUpdated }: { owner: boolean; users: UserProfile[]; loading: boolean; onUserCreated: (user: UserProfile) => void; onUserUpdated: (user: UserProfile) => void }) {
  const mfa = useOwnerMfa(owner, users);
  const { userId: myId } = useCurrentUserRole();
  const [archived, setArchived] = useState(false);
  const [accessBusy, setAccessBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const inactive = users.filter(user => user.aktywne === false);
  const visibleUsers = archived ? inactive : users.filter(user => user.aktywne !== false);
  const columns = (owner ? 7 : 6) - Number(archived);
  const userRoles = owner ? ROLE_OPTIONS : ROLE_OPTIONS.filter(option => option.value !== "owner");
  const [newUser, setNewUser] = useState<NewUserDraft>(emptyNewUserDraft);
  const [creatingUser, setCreatingUser] = useState(false);
  const [resettingUserId, setResettingUserId] = useState<string | null>(null);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editedFullName, setEditedFullName] = useState("");
  const [editedEmail, setEditedEmail] = useState("");
  const [editedPhone, setEditedPhone] = useState("");
  const [editedRole, setEditedRole] = useState("accountant");
  const [savingUserId, setSavingUserId] = useState<string | null>(null);

  async function createUser() {
    if (!newUser.fullName.trim()) return alert("Wpisz imię i nazwisko użytkownika.");
    if (!newUser.email.trim()) return alert("Wpisz email użytkownika.");

    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) return alert("Sesja wygasła. Zaloguj się ponownie.");

    setCreatingUser(true);
    const response = await fetch("/api/admin/users", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(newUser),
    });
    const result = await response.json().catch(() => null);
    setCreatingUser(false);

    if (!response.ok || !result?.user) {
      alert(result?.error || "Nie udało się dodać użytkownika.");
      return;
    }

    onUserCreated(result.user as UserProfile);
    alert(result.linkSent ? "Wysłano zaproszenie ważne przez 24 godziny." : "Konto utworzono, ale nie potwierdzono wysyłki. Użyj przycisku „Wyślij link” przy koncie.");
    setNewUser(emptyNewUserDraft);
  }

  async function resetPassword(user: UserProfile) {
    if (!user.email) return alert("Ten użytkownik nie ma adresu email.");
    if (!confirm(`Wysłać link do ustawienia hasła na adres ${user.email}?`)) return;

    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) return alert("Sesja wygasła. Zaloguj się ponownie.");

    setResettingUserId(user.id);
    const response = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ userId: user.id, action: "reset_password" }),
    });
    const result = await response.json().catch(() => null);
    setResettingUserId(null);

    if (!response.ok) {
      alert(result?.error || "Nie udało się wysłać linku.");
      return;
    }
    alert("Przekazano link do wysyłki.");
  }

  function startEditingUser(user: UserProfile) {
    setEditingUserId(user.id);
    setEditedFullName(user.full_name || "");
    setEditedEmail(user.email || "");
    setEditedPhone(user.phone || "");
    setEditedRole(user.role || "accountant");
  }

  function cancelEditingUser() {
    setEditingUserId(null);
    setEditedFullName("");
    setEditedEmail("");
    setEditedPhone("");
    setEditedRole("accountant");
  }

  const busy = accessBusy || savingUserId !== null;
  const edited = users.find(user => user.id === editingUserId);
  const dirty = edited && (editedFullName !== (edited.full_name || "") ||
    editedEmail !== (edited.email || "") || editedPhone !== (edited.phone || "") ||
    editedRole !== (edited.role || "accountant"));

  function switchList() {
    if (dirty && !confirm("Odrzucić niezapisane zmiany profilu?")) return;
    cancelEditingUser();
    setNotice("");
    setArchived(current => !current);
  }

  async function changeAccess(user: UserProfile) {
    if (busy || user.id === myId || user.id !== editingUserId) return;
    if (dirty) return alert("Najpierw zapisz zmiany profilu lub anuluj edycję i otwórz ją ponownie.");
    const restore = user.aktywne === false;
    const label = profileName(user);
    if (!confirm(restore ? `Przywrócić dostęp użytkownikowi ${label}?`
      : `Zablokować dostęp użytkownikowi ${label}? Historia czynności pozostanie zachowana.`)) return;
    setAccessBusy(true);
    setNotice("");
    try {
      const { data } = await supabase.auth.getSession();
      if (!data.session) return alert("Sesja wygasła. Zaloguj się ponownie.");
      const response = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` },
        body: JSON.stringify({ userId: user.id, action: restore ? "activate" : "deactivate" }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.user?.id !== user.id || result.user.aktywne !== restore) {
        alert(result?.error || "Nie potwierdzono zmiany dostępu. Odśwież listę i sprawdź status.");
        return;
      }
      onUserUpdated(result.user);
      cancelEditingUser();
      setNotice(restore ? `Przywrócono dostęp. ${label} jest na liście aktywnych.`
        : `Zablokowano dostęp. ${label} jest na liście nieaktywnych.`);
    } catch {
      alert("Nie udało się potwierdzić zmiany. Sprawdź połączenie i odśwież listę.");
    } finally {
      setAccessBusy(false);
    }
  }

  async function saveUser(user: UserProfile) {
    if (busy) return;
    const fullName = editedFullName.trim().replace(/\s+/g, " ");
    const email = editedEmail.trim().toLowerCase();
    if (!fullName) return alert("Wpisz imię i nazwisko użytkownika.");
    if (!email) return alert("Wpisz adres email użytkownika.");

    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) return alert("Sesja wygasła. Zaloguj się ponownie.");

    setSavingUserId(user.id);
    const response = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ userId: user.id, action: "update_profile", fullName, email, phone: editedPhone, role: editedRole }),
    });
    const result = await response.json().catch(() => null);
    setSavingUserId(null);

    if (!response.ok || !result?.user) {
      alert(result?.error || "Nie udało się zmienić danych użytkownika.");
      return;
    }

    onUserUpdated(result.user as UserProfile);
    cancelEditingUser();
  }

  return (
    <section style={panelStyle}>
      <div style={panelHeaderStyle}>
        <div>
          <h2 style={sectionTitleStyle}>{archived ? "Nieaktywni użytkownicy" : "Użytkownicy"}</h2>
          <p style={hintStyle}>{archived ? "Konta z zablokowanym dostępem. Aby przywrócić dostęp, wybierz „Edytuj”." : "Lista osób z dostępem do aplikacji oraz ich role."}</p>
        </div>
        <UserArchiveButton archived={archived} count={inactive.length} disabled={loading || busy || creatingUser} onSwitch={switchList} />
      </div>
      {notice && <p role="status" style={{ color: colors.navy, marginBottom: 14 }}>{notice}</p>}
      {!archived && <div style={userCreateFormStyle}>
        <Field label="Imię i nazwisko"><input style={inputStyle} value={newUser.fullName} onChange={(event) => setNewUser((current) => ({ ...current, fullName: event.target.value }))} placeholder="np. Anna Kowalska" /></Field>
        <Field label="Email"><input style={inputStyle} type="email" value={newUser.email} onChange={(event) => setNewUser((current) => ({ ...current, email: event.target.value }))} placeholder="adres@email.pl" /></Field>
        <Field label="Telefon opiekuna (opcjonalnie)"><input style={inputStyle} type="tel" maxLength={40} value={newUser.phone} onChange={(event) => setNewUser((current) => ({ ...current, phone: event.target.value }))} placeholder="np. +48 600 123 456" /></Field>
        <Field label="Rola"><AppSelect style={inputStyle} value={newUser.role} options={userRoles} onChange={(value) => setNewUser((current) => ({ ...current, role: value }))} /></Field>
        <button style={primaryButtonStyle} type="button" disabled={creatingUser} onClick={createUser}>{creatingUser ? "Dodawanie..." : "Dodaj i wyślij zaproszenie"}</button>
      </div>}
      <div style={tableShellStyle}>
        <table style={tableStyle}>
          <thead><tr><Th>Użytkownik</Th><Th>Email</Th><Th>Telefon opiekuna</Th><Th>Rola</Th>{!archived && <Th>Hasło</Th>}{owner && <Th>MFA</Th>}<Th>Akcje</Th></tr></thead>
          <tbody>
            {loading ? <tr><Td colSpan={columns}>Ładowanie użytkowników...</Td></tr> : visibleUsers.length === 0 ? (
              <tr><Td colSpan={columns}>{archived ? "Brak nieaktywnych użytkowników." : "Brak aktywnych użytkowników."}</Td></tr>
            ) : visibleUsers.map((user) => <tr key={user.id} style={rowStyle}>
              <Td strong>
                {editingUserId === user.id ? (
                  <input
                    style={userNameInputStyle}
                    value={editedFullName}
                    autoFocus
                    maxLength={120}
                    onChange={(event) => setEditedFullName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void saveUser(user);
                      if (!busy && event.key === "Escape") cancelEditingUser();
                    }}
                  />
                ) : (
                  profileName(user)
                )}
              </Td>
              <Td>
                {editingUserId === user.id ? (
                  <input
                    style={userEmailInputStyle}
                    type="email"
                    value={editedEmail}
                    maxLength={254}
                    onChange={(event) => setEditedEmail(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void saveUser(user);
                      if (!busy && event.key === "Escape") cancelEditingUser();
                    }}
                  />
                ) : (
                  user.email || "Brak emaila"
                )}
              </Td>
              <Td>
                {editingUserId === user.id ? (
                  <input
                    style={inputStyle}
                    type="tel"
                    aria-label="Telefon opiekuna"
                    value={editedPhone}
                    maxLength={40}
                    placeholder="Brak — numer biura"
                    onChange={(event) => setEditedPhone(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void saveUser(user);
                      if (!busy && event.key === "Escape") cancelEditingUser();
                    }}
                  />
                ) : (user.phone || "Brak — numer biura")}
              </Td>
              <Td>{editingUserId === user.id ? <AppSelect style={roleSelectStyle} value={editedRole} options={userRoles} onChange={setEditedRole} /> : roleLabel(user.role)}</Td>
              {!archived && <Td><button style={secondaryButtonStyle} type="button" disabled={resettingUserId === user.id} onClick={() => resetPassword(user)}>{resettingUserId === user.id ? "Wysyłanie..." : "Wyślij link"}</button></Td>}
              {owner && <Td>{mfa.cell(user)}</Td>}
              <td style={tdStyle}>
                {editingUserId === user.id ? (
                  <div style={userActionsStyle}>
                    <button style={compactSaveButtonStyle} type="button" disabled={busy} onClick={() => void saveUser(user)}>{savingUserId === user.id ? "Zapisywanie..." : "Zapisz"}</button>
                    <button style={compactCancelButtonStyle} type="button" disabled={busy} onClick={cancelEditingUser}>Anuluj</button>
                    {myId && myId !== user.id && <UserAccessButton restore={archived} disabled={busy} onClick={() => void changeAccess(user)} />}
                  </div>
                ) : (
                  (owner || user.role !== "owner") && <button style={secondaryButtonStyle} type="button" disabled={busy} onClick={() => { if (!dirty || confirm("Odrzucić niezapisane zmiany profilu?")) startEditingUser(user); }}>Edytuj</button>
                )}
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>
      {mfa.controls}
    </section>
  );
}

function CheckboxGroup({ label, options, selected, disabled, fullWidth = true, onChange }: { label: string; options: readonly { value: string; label: string }[]; selected: string[]; disabled?: boolean; fullWidth?: boolean; onChange: (value: string[]) => void }) {
  function toggle(value: string) {
    onChange(selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value]);
  }
  return <div style={fullWidth ? checkboxGroupStyle : compactCheckboxGroupStyle}><span style={labelStyle}>{label}</span><div style={checkboxGridStyle}>{options.map((option) => <label key={option.value} style={checkboxOptionStyle}><input type="checkbox" disabled={disabled} checked={selected.includes(option.value)} onChange={() => toggle(option.value)} /><span>{option.label}</span></label>)}</div></div>;
}

function Field({ label, children }: { label: string; children: ReactNode }) { return <label style={fieldStyle}><span style={labelStyle}>{label}</span>{children}</label>; }
function Summary({ label, value }: { label: string; value: string | number }) { return <div style={summaryStyle}><span>{label}</span><strong>{value}</strong></div>; }
function Th({ children }: { children: ReactNode }) { return <th style={thStyle}>{children}</th>; }
function Td({ children, strong, colSpan }: { children: ReactNode; strong?: boolean; colSpan?: number }) { return <td colSpan={colSpan} style={{ ...tdStyle, fontWeight: strong ? 800 : 600 }}>{children}</td>; }
function TaxHistoryTd({ children, colSpan }: { children: ReactNode; colSpan?: number }) { return <td colSpan={colSpan} style={taxHistoryTdStyle}>{children}</td>; }
function Badge({ children }: { children: ReactNode }) { return <span style={badgeStyle}>{children}</span>; }

function profileName(user: UserProfile | ProfileSummary) { return user.full_name || user.email || "Użytkownik"; }
function roleLabel(role: string | null | undefined) { return ROLE_OPTIONS.find((option) => option.value === role)?.label || "Accountant"; }
function monthLabel(month: number | null | undefined) { return MONTH_OPTIONS.find((item) => item.value === month)?.label || "Rok"; }
function vatModeToValue(mode: VatMode) { return mode === "active" ? true : mode === "inactive" ? false : null; }
function valueToVatMode(value: boolean | null | undefined): VatMode { return value === true ? "active" : value === false ? "inactive" : "any"; }
function vatUeModeToValue(mode: VatUeMode) { return mode === "active" ? true : mode === "inactive" ? false : null; }
function valueToVatUeMode(value: boolean | null | undefined): VatUeMode { return value === true ? "active" : value === false ? "inactive" : "any"; }
function payrollModeToValue(mode: PayrollMode) { return mode === "active" ? true : mode === "inactive" ? false : null; }
function valueToPayrollMode(value: boolean | null | undefined): PayrollMode { return value === true ? "active" : value === false ? "inactive" : "any"; }
function templateMatchesClientSearch(template: RecurringTask, clients: ClientRow[], query: string) {
  return clients
    .filter((client) => [client.nazwa, client.nip].filter(Boolean).join(" ").toLowerCase().includes(query))
    .some((client) => recurringTaskMatchesClient(template, client));
}
function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatDateOnly(value: string) {
  return new Intl.DateTimeFormat("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(value));
}

function formatTimeOnly(value: string) {
  return new Intl.DateTimeFormat("pl-PL", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatMonthFromDate(value: string | null | undefined) {
  return value ? new Intl.DateTimeFormat("pl-PL", { month: "long", year: "numeric" }).format(new Date(`${value.slice(0, 7)}-01T12:00:00`)) : "Brak miesiąca";
}

const headerStyle: CSSProperties = { display: "flex", justifyContent: "space-between", gap: "24px", alignItems: "flex-start", marginBottom: "24px", flexWrap: "wrap" };
const eyebrowStyle: CSSProperties = { margin: "0 0 8px", color: colors.red, fontWeight: 850 };
const titleStyle: CSSProperties = { margin: 0, color: colors.navy, fontSize: "42px", lineHeight: 1.05 };
const subtitleStyle: CSSProperties = { margin: "12px 0 0", color: colors.muted, fontSize: "17px", lineHeight: 1.65, maxWidth: "760px" };
const summaryGridStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(3, minmax(140px, 1fr))", gap: "12px", minWidth: "460px" };
const summaryStyle: CSSProperties = { border: `1px solid ${colors.border}`, borderRadius: radius.input, background: colors.card, padding: "15px", display: "flex", flexDirection: "column", gap: "8px", color: colors.muted, fontWeight: 800, boxShadow: shadow.soft };
const tabsStyle: CSSProperties = { display: "flex", gap: "10px", marginBottom: "18px", flexWrap: "wrap" };
const tabStyle: CSSProperties = { border: `1px solid ${colors.border}`, borderRadius: radius.button, background: colors.card, color: colors.navy, padding: "12px 17px", fontWeight: 850, cursor: "pointer" };
const activeTabStyle: CSSProperties = { ...tabStyle, background: colors.navy, color: colors.white, borderColor: colors.navy };
const panelStyle: CSSProperties = { border: `1px solid ${colors.border}`, borderRadius: radius.card, background: colors.card, padding: "26px", boxShadow: shadow.soft };
const panelHeaderStyle: CSSProperties = { display: "flex", justifyContent: "space-between", gap: "18px", alignItems: "flex-start", marginBottom: "18px", flexWrap: "wrap" };
const sectionTitleStyle: CSSProperties = { margin: 0, color: colors.navy, fontSize: "24px" };
const hintStyle: CSSProperties = { margin: "8px 0 0", color: colors.muted, lineHeight: 1.65 };
const formGridStyle: CSSProperties = { display: "grid", gridTemplateColumns: "minmax(260px, 2fr) repeat(3, minmax(150px, 1fr))", gap: "12px", alignItems: "start", border: `1px solid ${colors.border}`, borderRadius: radius.input, background: colors.inputBackground, padding: "14px", marginBottom: "14px" };
const editingFormGridStyle: CSSProperties = { ...formGridStyle, borderColor: colors.navy, boxShadow: "0 0 0 3px rgba(23, 59, 115, 0.10)" };
const formAnchorStyle: CSSProperties = { scrollMarginTop: "24px" };
const editNoticeStyle: CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", border: `1px solid ${colors.navy}`, borderRadius: radius.input, background: "rgba(23, 59, 115, 0.08)", color: colors.navy, padding: "12px 14px", marginBottom: "12px", flexWrap: "wrap" };
const editNoticeTextStyle: CSSProperties = { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" };
const fieldStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: "7px" };
const labelStyle: CSSProperties = { color: colors.muted, fontSize: "13px", fontWeight: 850 };
const inputStyle: CSSProperties = { border: `1px solid ${colors.border}`, borderRadius: radius.input, background: colors.white, color: colors.text, padding: "10px 12px", fontWeight: 700, minHeight: "42px", width: "100%" };
const checkboxGroupStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: "8px", border: `1px solid ${colors.border}`, borderRadius: radius.input, background: colors.white, padding: "12px", gridColumn: "span 2" };
const compactCheckboxGroupStyle: CSSProperties = { ...checkboxGroupStyle, gridColumn: "auto" };
const legalAndA1BlockStyle: CSSProperties = { gridColumn: "span 2", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "12px" };
const checkboxGridStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "8px" };
const checkboxOptionStyle: CSSProperties = { display: "flex", alignItems: "center", gap: "8px", color: colors.text, fontWeight: 750, fontSize: "13px" };
const clientPickerStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: "8px", border: `1px solid ${colors.border}`, borderRadius: radius.input, background: colors.white, padding: "12px", gridColumn: "span 2" };
const suggestionsStyle: CSSProperties = { display: "grid", gap: "6px", maxHeight: "190px", overflowY: "auto" };
const suggestionButtonStyle: CSSProperties = { border: `1px solid ${colors.border}`, borderRadius: radius.input, background: colors.inputBackground, color: colors.text, padding: "9px 10px", textAlign: "left", cursor: "pointer", display: "flex", justifyContent: "space-between", gap: "10px", fontWeight: 800 };
const selectedClientsStyle: CSSProperties = { display: "flex", gap: "7px", flexWrap: "wrap" };
const clientPillStyle: CSSProperties = { display: "inline-flex", alignItems: "center", gap: "7px", borderRadius: radius.badge, background: "rgba(23, 59, 115, 0.10)", color: colors.navy, padding: "7px 9px", fontWeight: 850, fontSize: "12px" };
const pillRemoveStyle: CSSProperties = { border: "none", background: "transparent", color: colors.navy, cursor: "pointer", fontWeight: 900, fontSize: "15px", lineHeight: 1 };
const templateSidePanelStyle: CSSProperties = { gridColumn: "3 / -1", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "12px", alignSelf: "stretch" };
const templateVatGridStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "12px" };
const a1FilterStyle: CSSProperties = { border: `1px solid ${colors.border}`, borderRadius: radius.input, background: colors.white, padding: "10px 12px", display: "flex", flexDirection: "column", gap: "8px", gridColumn: "auto" };
const a1CheckboxStyle: CSSProperties = { display: "flex", alignItems: "center", gap: "8px", color: colors.text, fontWeight: 750, fontSize: "13px" };
const buttonRowStyle: CSSProperties = { display: "flex", gap: "10px", marginBottom: "18px", flexWrap: "wrap" };
const primaryButtonStyle: CSSProperties = { border: "none", borderRadius: radius.button, background: colors.red, color: colors.white, padding: "11px 15px", minHeight: "42px", fontWeight: 850, cursor: "pointer", whiteSpace: "nowrap" };
const secondaryButtonStyle: CSSProperties = { border: `1px solid ${colors.border}`, borderRadius: radius.button, background: colors.white, color: colors.navy, padding: "9px 12px", fontWeight: 850, cursor: "pointer", whiteSpace: "nowrap" };
const dangerButtonStyle: CSSProperties = { ...secondaryButtonStyle, color: colors.danger, background: "#fff5f5" };
const templateFilterStyle: CSSProperties = { marginBottom: "12px" };
const historyFiltersStyle: CSSProperties = { display: "grid", gridTemplateColumns: "minmax(260px, 1fr) 180px 220px", gap: "12px", marginBottom: "14px", alignItems: "center" };
const tableShellStyle: CSSProperties = { overflowX: "auto", border: `1px solid ${colors.border}`, borderRadius: radius.input, background: colors.white };
const userCreateFormStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "12px", alignItems: "end", border: `1px solid ${colors.border}`, borderRadius: radius.input, background: colors.inputBackground, padding: "14px", marginBottom: "18px" };
const tableStyle: CSSProperties = { width: "100%", borderCollapse: "collapse" };
const thStyle: CSSProperties = { textAlign: "left", padding: "13px 14px", color: colors.muted, fontSize: "12px", textTransform: "uppercase", letterSpacing: "0.04em", borderBottom: `1px solid ${colors.border}`, whiteSpace: "nowrap" };
const tdStyle: CSSProperties = { padding: "14px", borderBottom: `1px solid ${colors.border}`, color: colors.text, verticalAlign: "middle" };
const rowStyle: CSSProperties = { background: colors.white };
const taxHistoryRowStyle: CSSProperties = { background: colors.white };
const taxHistoryTdStyle: CSSProperties = { padding: "14px 15px", borderBottom: `1px solid ${colors.border}`, color: colors.text, verticalAlign: "middle", fontWeight: 550, lineHeight: 1.45 };
const taxDateStyle: CSSProperties = { display: "block", color: colors.navy, fontSize: "14px", fontWeight: 750 };
const taxSubtleTextStyle: CSSProperties = { display: "block", marginTop: "4px", color: colors.muted, fontSize: "12px", fontWeight: 500, lineHeight: 1.35 };
const taxClientNameStyle: CSSProperties = { display: "block", color: colors.navy, fontSize: "15px", fontWeight: 750, lineHeight: 1.35 };
const taxMonthStyle: CSSProperties = { display: "block", color: colors.text, fontSize: "14px", fontWeight: 650, lineHeight: 1.35, textTransform: "lowercase" };
const taxObligationsListStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: "6px", minWidth: "210px" };
const taxObligationItemStyle: CSSProperties = { display: "flex", gap: "8px", alignItems: "baseline", justifyContent: "space-between", borderRadius: radius.badge, background: "rgba(23, 59, 115, 0.06)", color: colors.text, padding: "6px 9px", fontSize: "13px", fontWeight: 600, lineHeight: 1.35 };
const taxRecipientStyle: CSSProperties = { display: "block", maxWidth: "260px", color: colors.text, fontSize: "14px", fontWeight: 600, lineHeight: 1.45, overflowWrap: "anywhere" };
const taxSenderStyle: CSSProperties = { display: "block", color: colors.navy, fontSize: "14px", fontWeight: 700, lineHeight: 1.35 };
const badgeStyle: CSSProperties = { display: "inline-flex", alignItems: "center", borderRadius: radius.badge, padding: "6px 10px", background: "rgba(23, 59, 115, 0.10)", color: colors.navy, fontSize: "12px", fontWeight: 850, whiteSpace: "nowrap" };
const activeBadgeStyle: CSSProperties = { ...badgeStyle, background: "#dcfce7", color: colors.success };
const inactiveBadgeStyle: CSSProperties = { ...badgeStyle, background: "#f1f5f9", color: colors.muted };
const smallTextStyle: CSSProperties = { display: "block", marginTop: "5px", color: colors.muted, fontSize: "12px", fontWeight: 650, lineHeight: 1.35 };
const actionsStyle: CSSProperties = { display: "flex", gap: "8px", flexWrap: "wrap" };
const roleSelectStyle: CSSProperties = { ...inputStyle, maxWidth: "210px" };
const userNameInputStyle: CSSProperties = { ...inputStyle, minWidth: "210px", maxWidth: "270px", minHeight: "38px", padding: "8px 10px" };
const userEmailInputStyle: CSSProperties = { ...inputStyle, minWidth: "230px", maxWidth: "310px", minHeight: "38px", padding: "8px 10px" };
const userActionsStyle: CSSProperties = { display: "grid", gridTemplateColumns: "1fr 1fr", alignItems: "center", gap: "7px", whiteSpace: "nowrap" };
const compactSaveButtonStyle: CSSProperties = { ...primaryButtonStyle, minHeight: "38px", padding: "8px 11px" };
const compactCancelButtonStyle: CSSProperties = { ...secondaryButtonStyle, minHeight: "38px", padding: "8px 11px" };
