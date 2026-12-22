import { randomUUID } from "node:crypto";
import { passwordError } from "@/lib/passwordPolicy";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { linkDigest } from "@/lib/passwordLinks";

export async function POST(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: "Usługa niedostępna." }, { status: 503 });
  const body = await request.json().catch(() => null);
  const password = body?.password;
  const invalidPassword = passwordError(password);
  if (invalidPassword) return NextResponse.json({ error: invalidPassword }, { status: 400 });
  const invalid = () => NextResponse.json({
    error: "Link jest nieprawidłowy, wykorzystany lub wygasł. Poproś o nowy link na stronie logowania.",
  }, { status: 400 });
  if (typeof body.token !== "string" || !/^[0-9a-f]{64}$/.test(body.token)) return invalid();
  const admin = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: userId, error } = await admin.rpc("crss_consume_password_link", { p_digest: linkDigest(body.token) });
  if (error) return NextResponse.json({ error: "Usługa niedostępna. Spróbuj ponownie." }, { status: 503 });
  if (!userId) return invalid();

  // Supabase Auth revokes refresh sessions on an admin password update.
  // Patch only these metadata keys, leaving roles and account status untouched.
  const result = await admin.auth.admin.updateUserById(userId, {
    password, email_confirm: true,
    user_metadata: { must_change_password: false },
    app_metadata: { must_change_password: false, crss_password_v3: randomUUID() },
  });
  if (result.error) {
    return NextResponse.json({ error: "Nie udało się zapisać hasła. Poproś o nowy link i wybierz inne hasło." }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
