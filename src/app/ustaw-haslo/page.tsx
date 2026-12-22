"use client";

import { useEffect, useRef, useState } from "react";
import { colors, radius, shadow } from "@/app/design";
import { supabase } from "@/lib/supabaseClient";

export default function SetPasswordPage() {
  const token = useRef("");
  const [state, setState] = useState<"loading" | "ready" | "saving" | "invalid" | "done">("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    if (token.current) return;
    token.current = new URLSearchParams(location.hash.slice(1)).get("token") || "";
    history.replaceState(history.state, "", location.pathname);
    setState(/^[0-9a-f]{64}$/.test(token.current) ? "ready" : "invalid");
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state !== "ready") return;
    const values = new FormData(event.currentTarget);
    const password = String(values.get("password") || "");
    if (Array.from(password).length < 12) return setError("Użyj co najmniej 12 znaków.");
    if (new TextEncoder().encode(password).length > 72) return setError("Hasło jest za długie. Użyj maksymalnie 72 bajtów.");
    if (password !== values.get("repeat")) return setError("Hasła nie są takie same.");
    setError("");
    setState("saving");
    try {
      const response = await fetch("/api/auth/set-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token.current, password }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setError(result.error || "Nie udało się zapisać hasła.");
        setState("ready");
        return;
      }
      token.current = "";
      setState("done");
      await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    } catch {
      setError("Nie udało się potwierdzić zapisu. Sprawdź połączenie lub poproś o nowy link.");
      setState("ready");
    }
  }

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 20, background: colors.background }}>
      <section style={{ width: "min(100%, 460px)", background: colors.card, borderRadius: radius.card, boxShadow: shadow.card, padding: 30, color: colors.navy }}>
        <img src="/logo-crss.svg" width="116" alt="CRSS" />
        <h1 style={{ fontSize: 28, fontWeight: 800, margin: "24px 0 12px" }}>{state === "done" ? "Hasło zapisane" : "Ustaw nowe hasło"}</h1>
        {state === "invalid" && <p role="alert">Brakuje ważnego linku. Otwórz ponownie wiadomość lub poproś o nowy link na stronie logowania.</p>}
        {state === "done" && <p>Zaloguj się ponownie, używając nowego hasła.</p>}
        {(state === "ready" || state === "saving") && (
          <form onSubmit={submit} style={{ display: "grid", gap: 16 }}>
            <p style={{ color: colors.muted }}>Użyj co najmniej 12 znaków. Wybierz hasło, którego nie używasz w innych serwisach.</p>
            {["Nowe hasło", "Powtórz hasło"].map((label, index) => (
              <label key={label} style={{ fontWeight: 650 }}>{label}
                <input type="password" autoComplete="new-password" name={index ? "repeat" : "password"} required
                  style={{ width: "100%", marginTop: 6, padding: 12, border: "1px solid " + colors.border, borderRadius: radius.input }} />
              </label>
            ))}
            {error && <p role="alert" style={{ color: colors.danger }}>{error}</p>}
            <button type="submit" disabled={state === "saving"} style={{ padding: 13, background: colors.red, color: colors.white, borderRadius: radius.button, fontWeight: 750 }}>
              {state === "saving" ? "Zapisywanie..." : "Zapisz hasło"}
            </button>
          </form>
        )}
        <a href="/login" style={{ display: "inline-block", marginTop: 22, textDecoration: "underline" }}>Przejdź do logowania</a>
      </section>
    </main>
  );
}
