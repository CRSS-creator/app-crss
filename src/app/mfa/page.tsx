"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { colors, radius, shadow } from "@/app/design";

type Factor = { id: string; qr?: string };

export default function AuthenticatorPage() {
  const started = useRef(false);
  const [factor, setFactor] = useState<Factor | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    async function prepare() {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw error;
      const verified = data.totp[0];
      if (verified) {
        setFactor({ id: verified.id });
        return;
      }
      // A refresh can leave an unfinished enrollment. Never remove verified factors.
      for (const old of data.all) {
        if (old.status === "unverified" && old.factor_type === "totp" && old.friendly_name === "CRSS") {
          const result = await supabase.auth.mfa.unenroll({ factorId: old.id });
          if (result.error) throw result.error;
        }
      }
      const result = await supabase.auth.mfa.enroll({ factorType: "totp", issuer: "CRSS", friendlyName: "CRSS" });
      if (result.error) throw result.error;
      setFactor({ id: result.data.id, qr: result.data.totp.qr_code });
    }
    void prepare().catch(() => setError("Nie udało się przygotować weryfikacji. Odśwież stronę lub skontaktuj się z administratorem."));
  }, []);

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    if (!factor || busy || code.length !== 6) return;
    setBusy(true);
    setError("");
    try {
      const result = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
      setCode("");
      if (result.error) {
        setError("Nie udało się potwierdzić kodu. Poczekaj na nowy kod i sprawdź automatyczne ustawienie czasu w telefonie.");
        return;
      }
      const response = await fetch("/api/auth/mfa/confirm", {
        method: "POST",
        headers: { Authorization: "Bearer " + result.data.access_token, "x-crss-mfa": "confirm" },
      });
      const data = await response.json();
      if (!response.ok || !data.next) throw new Error();
      window.location.replace(data.next);
    } catch {
      setError("Nie udało się potwierdzić sesji. Odśwież stronę i spróbuj ponownie.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ display: "grid", minHeight: "100vh", placeItems: "center", background: colors.background, padding: 18 }}>
      <section style={{ width: "min(100%, 480px)", padding: 28, borderRadius: radius.card, background: colors.card, boxShadow: shadow.card, color: colors.navy }}>
        <img src="/logo-crss.svg" alt="CRSS" width="104" />
        <h1 style={{ fontSize: 26, fontWeight: 800, margin: "18px 0 10px" }}>Google Authenticator</h1>
        {!factor && !error && <p role="status">Przygotowuję weryfikację…</p>}
        {factor?.qr && <>
          <p>Na telefonie służbowym otwórz Google Authenticator. Naciśnij „+” i wybierz „Zeskanuj kod QR”.</p>
          <img alt="Kod QR do konfiguracji Google Authenticator" src={factor.qr} style={{ width: 204, margin: "14px auto", display: "block", background: "white" }} />
          <p style={{ color: colors.muted }}>Nie udostępniaj kodu QR. Po zeskanowaniu wybierz w telefonie wpis CRSS.</p>
        </>}
        {factor && <form onSubmit={verify} style={{ display: "grid", gap: 14, marginTop: 16 }}>
          <label style={{ fontWeight: 700 }}>Kod z Google Authenticator
            <input required type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
              placeholder="000000" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              style={{ display: "block", width: "100%", marginTop: 7, textAlign: "center", letterSpacing: 8, padding: 12, fontSize: 24, border: "1px solid " + colors.border, borderRadius: radius.input }} />
          </label>
          <button type="submit" disabled={busy || code.length !== 6}
            style={{ cursor: "pointer", padding: 13, background: colors.red, color: colors.white, fontWeight: 750, borderRadius: radius.button, opacity: busy || code.length !== 6 ? 0.6 : 1 }}>
            {busy ? "Sprawdzanie…" : "Potwierdź kod"}
          </button>
          <p style={{ fontSize: 14, color: colors.muted }}>Ta przeglądarka zapamięta potwierdzenie do północy czasu polskiego. Jeśli nie masz telefonu, skontaktuj się z administratorem.</p>
        </form>}
        {error && <p role="alert" style={{ color: colors.danger, marginTop: 14 }}>{error}</p>}
        <button type="button" style={{ cursor: "pointer", marginTop: 20, textDecoration: "underline" }}
          onClick={async () => { await supabase.auth.signOut({ scope: "local" }); window.location.replace("/login"); }}>Wyloguj się</button>
      </section>
    </main>
  );
}
