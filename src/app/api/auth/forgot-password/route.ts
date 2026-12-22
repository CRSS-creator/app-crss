import { after, NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { linkWebhook, sendPasswordLink } from "@/lib/passwordLinks";

export async function POST(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !linkWebhook()) {
    return NextResponse.json({ error: "Wysyłka linków jest chwilowo niedostępna." }, { status: 503 });
  }
  const body = await request.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || email.length > 254) {
    return NextResponse.json({ error: "Podaj adres email." }, { status: 400 });
  }

  // Account lookup, throttling and mail delivery must not change the public response time.
  after(async () => {
    const admin = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data, error } = await admin.from("profiles")
      .select("id, full_name, email, role, aktywne").eq("email", email).maybeSingle();
    if (error || await sendPasswordLink(admin, data) === "failed") {
      console.error("Nie udało się obsłużyć prośby o link do zmiany hasła.");
    }
  });
  return NextResponse.json({
    ok: true,
    message: "Jeżeli konto istnieje i jest aktywne, otrzymasz link do ustawienia hasła. Sprawdź również folder spam.",
  });
}
