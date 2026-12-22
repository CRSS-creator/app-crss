"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { colors, radius } from "@/app/design";

type Person = { id: string; email: string | null; full_name: string | null; role: string | null };
type Account = { registered: string | null; canReset: boolean; active: boolean };
type Entry = { actor_id: string; target_id: string; completed_at: string };
type Report = { accounts: Record<string, Account>; history: Entry[] };
const date = new Intl.DateTimeFormat("pl-PL", { dateStyle: "short", timeZone: "Europe/Warsaw" });
const time = new Intl.DateTimeFormat("pl-PL", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Warsaw" });

export function useOwnerMfa(enabled: boolean, users: Person[]) {
  const [report, setReport] = useState<Report | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<Person | null>(null);
  const [message, setMessage] = useState("");
  const request = useRef(0);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const seq = ++request.current;
    setFailed(false);
    try {
      const { data, error } = await supabase.rpc("crss_owner_mfa", { op: "status" });
      if (seq !== request.current) return;
      if (error || !data?.accounts || !Array.isArray(data.history)) throw new Error();
      setReport(data);
    } catch {
      if (seq === request.current) { setFailed(true); setReport(null); }
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    window.addEventListener("focus", refresh);
    return () => { ++request.current; window.removeEventListener("focus", refresh); };
  }, [enabled, refresh, users]);

  function cell(user: Person) {
    const status = report?.accounts[user.id];
    if (!status) return failed || report ? "Brak danych" : "Sprawdzanie…";
    if (!status.registered) return <span style={{ color: colors.muted }}>Nieskonfigurowane</span>;
    return <div style={{ display: "grid", gap: 5, justifyItems: "start", minWidth: 134 }}>
      <strong style={{ color: "#136241" }}>Aktywne</strong>
      <small style={{ color: colors.muted }}>Dodano {date.format(new Date(status.registered))}</small>
      {status.canReset && user.role !== "owner" && <button type="button" style={link}
        onClick={() => { setMessage(""); setSelected(user); }}>Zresetuj MFA</button>}
    </div>;
  }
  const name = (id: string) => {
    const person = users.find(user => user.id === id);
    return person?.full_name || person?.email || "Usunięte konto";
  };
  const controls = enabled && <>
    {message && <p role="status" style={{ margin: "12px 0", color: colors.navy }}>{message}</p>}
    {failed && <p role="alert">Nie udało się odczytać statusów MFA. <button style={link} onClick={refresh}>Ponów</button></p>}
    {report && <details style={{ marginTop: 16, color: colors.navy }}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>Historia resetów MFA</summary>
      {!report.history.length && <p>Nie odnotowano jeszcze resetów MFA.</p>}
      {report.history.length === 20 && <p>Ostatnie 20 operacji</p>}
      {report.history.map(entry => <p key={entry.completed_at + entry.target_id} style={{ marginTop: 10 }}>
        {time.format(new Date(entry.completed_at))} · {name(entry.actor_id)} → {name(entry.target_id)}
      </p>)}
    </details>}
    {selected && <ConfirmReset person={selected} onClose={done => {
      setSelected(null);
      if (done) {
        setMessage("Zresetowano MFA dla " + (selected.email || selected.full_name) + ". Przy kolejnym logowaniu pracownik skonfiguruje Google Authenticator.");
        setReport(null);
        void refresh();
      }
    }} />}
  </>;
  return { cell, controls };
}

function ConfirmReset({ person, onClose }: { person: Person; onClose: (done: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !/^\d{6}$/.test(code)) return;
    setBusy(true);
    setError("");
    try {
      const factors = await supabase.auth.mfa.listFactors();
      const factor = factors.data?.totp[0];
      if (!factor) throw new Error();
      const start = await supabase.rpc("crss_owner_mfa", { op: "begin", target: person.id });
      if (start.error || !start.data?.ticket) throw new Error();
      const proof = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
      if (proof.error) {
        setError("Nie potwierdzono kodu właściciela. Poczekaj na nowy kod i spróbuj ponownie.");
        return;
      }
      const result = await supabase.rpc("crss_owner_mfa", { op: "confirm", target: person.id, ticket: start.data.ticket });
      if (result.error || result.data?.reset !== true) throw new Error();
      onClose(true);
    } catch {
      setError("Nie udało się potwierdzić resetu. Zamknij okno i sprawdź status po odświeżeniu strony.");
    } finally { setCode(""); setBusy(false); }
  }

  return <dialog ref={dialog} aria-labelledby="mfa-title" onCancel={event => {
    event.preventDefault();
    if (!busy) onClose(false);
  }} style={{ margin: "auto", width: "min(92vw, 460px)", border: "none", padding: 26, borderRadius: radius.card, color: colors.navy, boxShadow: "0 16px 70px #11284a45" }}>
    <form onSubmit={submit} style={{ display: "grid", gap: 15 }}>
      <h2 id="mfa-title" style={{ fontSize: 23, fontWeight: 800 }}>Reset Google Authenticator</h2>
      <div style={{ overflowWrap: "anywhere" }}><strong>{person.full_name}</strong><br />{person.email}</div>
      <p>Potwierdź tożsamość pracownika przed resetem. Reset wyloguje go ze wszystkich urządzeń, unieważni linki do zmiany hasła i usunie powiązanie z aplikacją. Hasło pozostanie bez zmian.</p>
      <label style={{ fontWeight: 700 }}>Twój kod Google Authenticator
        <input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
          value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0,6))}
          style={{ marginTop: 7, display: "block", width: "100%", padding: 12, textAlign: "center", fontSize: 22, letterSpacing: 7, borderRadius: radius.input, border: "1px solid " + colors.border }} />
      </label>
      {error && <p role="alert" style={{ color: colors.danger }}>{error}</p>}
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
        <button type="button" disabled={busy} onClick={() => onClose(false)} style={{ ...link, color: colors.navy }}>Anuluj</button>
        <button disabled={busy || code.length !== 6} style={{ padding: "12px 16px", borderRadius: radius.button, background: colors.red, color: colors.white, opacity: busy || code.length !== 6 ? .55 : 1, fontWeight: 700, cursor: "pointer" }}>
          {busy ? "Weryfikacja…" : "Potwierdź reset MFA"}
        </button>
      </div>
    </form>
  </dialog>;
}

const link = { color: colors.danger, fontWeight: 700, cursor: "pointer", textDecoration: "underline" } as const;
