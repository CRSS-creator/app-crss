import { randomUUID } from "node:crypto";
import { passwordError } from "@/lib/passwordPolicy";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

type PasswordChangePayload = {
  password?: string;
};

export async function POST(request: NextRequest) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json({ error: "Brak konfiguracji administracyjnej Supabase." }, { status: 500 });
  }

  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) {
    return NextResponse.json({ error: "Brak aktywnej sesji użytkownika." }, { status: 401 });
  }

  let payload: PasswordChangePayload;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Nieprawidłowe dane zmiany hasła." }, { status: 400 });
  }

  const password = payload?.password;
  const invalidPassword = passwordError(password);
  if (invalidPassword) return NextResponse.json({ error: invalidPassword }, { status: 400 });

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  const { data: requesterData, error: requesterError } = await admin.auth.getUser(token);
  const user = requesterData.user;
  if (requesterError || !user) {
    return NextResponse.json({ error: "Nie udało się potwierdzić sesji użytkownika." }, { status: 401 });
  }

  if (user.app_metadata?.crss_password_v3) {
    return NextResponse.json({ error: "Zmiana została już wykonana." }, { status: 403 });
  }

  // Use the signed-in user's Auth endpoint so Auth also rejects the previous password.
  const changed = await fetch(supabaseUrl + "/auth/v1/user", {
    method: "PUT",
    headers: {
      apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ password }),
    redirect: "error",
  });
  if (!changed.ok) {
    const result = await changed.json().catch(() => null);
    return NextResponse.json({ error: result?.error_code === "same_password"
      ? "Nowe hasło musi różnić się od dotychczasowego."
      : "Nie udało się zmienić hasła. Wybierz inne hasło lub zaloguj się ponownie." }, { status: 400 });
  }
  const { error: updateError } = await admin.auth.admin.updateUserById(user.id, {
    user_metadata: { must_change_password: false },
    app_metadata: { must_change_password: false, crss_password_v3: randomUUID() },
  });
  await admin.auth.admin.signOut(token, "global");
  if (updateError) {
    return NextResponse.json({ error: "Hasło zapisano. Zaloguj się nowym hasłem, aby dokończyć konfigurację." }, { status: 409 });
  }
  return NextResponse.json({ ok: true });
}
