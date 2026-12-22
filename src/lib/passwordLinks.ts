import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

const APP_URL = "https://app.crss.com.pl";
const LOGO_URL = `${APP_URL}/logo-crss-mail.png`;

type Profile = {
  id: string;
  email: string | null;
  full_name: string | null;
  aktywne: boolean | null;
  role: string | null;
};

export function linkDigest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function linkWebhook() {
  const url = process.env.N8N_USER_TEMP_PASSWORD_WEBHOOK_URL;
  return url?.startsWith("https://") && !url.includes("/webhook-test/") ? url : null;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function buildLinkEmail(profile: Profile, email: string, url: string, invite: boolean) {
  const recipientName = escapeHtml(profile.full_name || email);
  const recipientEmail = escapeHtml(email);
  const intro = invite ? "utworzyliśmy konto w aplikacji CRSS." : "otrzymaliśmy prośbę o zmianę hasła do aplikacji CRSS.";

  return `
<div style="margin:0;padding:0;background:#f6f8fb;font-family:Arial,sans-serif;color:#173b73;">
  <div style="max-width:640px;margin:0 auto;padding:28px 18px;">
    <div style="background:#ffffff;border:1px solid #c9d6e8;border-radius:18px;padding:28px;">
      <div style="margin-bottom:24px;">
        <img src="${LOGO_URL}" alt="CRSS" style="height:54px;max-width:180px;display:block;">
      </div>

      <p style="margin:0 0 18px 0;font-size:16px;line-height:1.55;color:#173b73;">Dzień dobry,</p>

      <p style="margin:0 0 20px 0;font-size:16px;line-height:1.55;color:#173b73;">
        Dla użytkownika <strong>${recipientName}</strong> ${intro}
      </p>

      <div style="background:#eef3fb;border:1px solid #c9d6e8;border-radius:14px;padding:18px 20px;margin:22px 0;">
        <p style="margin:0 0 10px 0;font-size:13px;font-weight:bold;color:#465675;">Dostęp do aplikacji</p>
        <p style="margin:0 0 12px 0;font-size:15px;line-height:1.5;color:#173b73;">
          Login: <strong>${recipientEmail}</strong>
        </p>
        <p style="margin:0;font-size:15px;line-height:1.5;color:#173b73;">
          Link jest jednorazowy i ważny przez <strong>${invite ? "24 godziny" : "30 minut"}</strong>.
        </p>
      </div>

      <p style="margin:0 0 22px 0;font-size:15px;line-height:1.55;color:#173b73;">
        ${invite ? "Aby aktywować konto, ustaw własne hasło." : "Jeśli nie prosisz o zmianę hasła, pomiń tę wiadomość. Dotychczasowe hasło pozostanie ważne."}
      </p>

      <p style="margin:0 0 24px 0;">
        <a href="${escapeHtml(url)}" style="display:inline-block;background:#f52f57;color:#ffffff;text-decoration:none;border-radius:12px;padding:13px 22px;font-size:15px;font-weight:bold;">
          ${invite ? "Aktywuj konto i ustaw hasło" : "Ustaw nowe hasło"}
        </a>
      </p>

      <p style="margin:0 0 6px 0;font-size:16px;line-height:1.55;color:#173b73;">Pozdrawiamy serdecznie,</p>
      <p style="margin:0;font-size:16px;font-weight:bold;color:#173b73;">Zespół CRSS</p>
    </div>

    <p style="margin:18px 4px 0 4px;font-size:13px;line-height:1.45;color:#7c8799;">
      Wiadomość wysłana automatycznie, prosimy na nią nie odpowiadać.
    </p>
  </div>
</div>`.trim();
}

export async function sendPasswordLink(admin: SupabaseClient, profile: Profile | null, invite = false) {
  const webhook = linkWebhook();
  const email = profile?.email?.trim().toLowerCase();
  if (!webhook || !profile?.aktywne || !email) return "unavailable";
  try {
    const token = randomBytes(32).toString("hex");
    const { data, error } = await admin.rpc("crss_issue_password_link", {
      p_user: profile.id, p_email: email, p_digest: linkDigest(token), p_invite: invite,
    });
    if (error) return "failed";
    if (data !== "issued") return data === "limited" ? "limited" : "unavailable";
    // Preserve the existing n8n routing keys. The token exists only inside the HTML link.
    const response = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        event: "user_temporary_password_requested",
        recipientEmail: email,
        recipientName: profile.full_name || email,
        reason: invite ? "created" : "reset",
        role: profile.role,
        appUrl: APP_URL,
        subject: invite ? "Aktywacja konta w aplikacji CRSS" : "Reset hasła do aplikacji CRSS",
        html: buildLinkEmail(profile, email, APP_URL + "/ustaw-haslo#token=" + token, invite),
        template: { type: "temporary_password", signatureSource: "app_html_template" },
      }),
    });
    return response.ok ? "sent" : "failed";
  } catch {
    // Never log a webhook URL, response body, email address or token.
    return "failed";
  }
}
