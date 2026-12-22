// The session id is read only after Supabase Auth has verified this exact token.
export function verifiedSessionId(token: string, userId: string): string | null {
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return payload.sub === userId && typeof payload.session_id === "string" ? payload.session_id : null;
  } catch {
    return null;
  }
}

export const deviceCookie = "__Host-crss-day";

export async function loginStep(userId: string, sessionId: string, device: string, confirm: boolean) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Missing session gate configuration");
  let digest = null;
  if (/^[0-9a-f]{64}$/.test(device)) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(device));
    digest = Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, "0")).join("");
  }
  const response = await fetch(process.env.NEXT_PUBLIC_SUPABASE_URL + "/rest/v1/rpc/crss_login_step", {
    method: "POST",
    headers: {
      apikey: key,
      ...(!key.startsWith("sb_secret_") ? { Authorization: "Bearer " + key } : {}),
      "Content-Type": "application/json",
    },
    cache: "no-store",
    body: JSON.stringify({ p_user: userId, p_session: sessionId, p_device: digest, p_confirm: confirm }),
  });
  if (!response.ok) throw new Error("Session check failed");
  const step = await response.json();
  if (!["ok", "password", "mfa", "blocked", "reauth"].includes(step)) throw new Error("Unknown login step");
  return step as "ok" | "password" | "mfa" | "blocked" | "reauth";
}
