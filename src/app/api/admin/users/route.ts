import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { linkWebhook, sendPasswordLink } from "@/lib/passwordLinks";

const ALLOWED_ADMIN_ROLES = new Set(["owner", "manager", "admin"]);
const ALLOWED_USER_ROLES = new Set(["owner", "manager", "admin", "accountant", "handlowiec"]);
type CreateUserPayload = {
  fullName?: string;
  email?: string;
  phone?: string | null;
  role?: string;
};

type UserActionPayload = {
  userId?: string;
  fullName?: string;
  email?: string;
  phone?: string | null;
  role?: string;
  action?: "reset_password" | "deactivate" | "activate" | "update_name" | "update_profile";
};

function isValidPhone(phone: unknown) {
  return phone == null || (typeof phone === "string" && (
    phone.trim() === "" || (phone.trim().length <= 40 && /^\+?[0-9 ()-]+$/.test(phone.trim()) &&
      phone.replace(/\D/g, "").length >= 7 && phone.replace(/\D/g, "").length <= 15)
  ));
}

type AuthorizedAdminResult =
  | { admin: SupabaseClient; requesterId: string; isOwner: boolean; error: null }
  | { admin: null; requesterId: null; error: NextResponse };

async function getAuthorizedAdmin(request: NextRequest): Promise<AuthorizedAdminResult> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return { admin: null, requesterId: null, error: NextResponse.json({ error: "Brak konfiguracji administracyjnej Supabase." }, { status: 500 }) };
  }

  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) {
    return { admin: null, requesterId: null, error: NextResponse.json({ error: "Brak aktywnej sesji użytkownika." }, { status: 401 }) };
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  const { data: requesterData, error: requesterError } = await admin.auth.getUser(token);
  const requesterId = requesterData.user?.id;
  if (requesterError || !requesterId) {
    return { admin: null, requesterId: null, error: NextResponse.json({ error: "Nie udało się potwierdzić uprawnień użytkownika." }, { status: 401 }) };
  }

  const { data: requesterProfile } = await admin
    .from("profiles")
    .select("role, aktywne")
    .eq("id", requesterId)
    .single();

  if (requesterProfile?.aktywne !== true) {
    return { admin: null, requesterId: null, error: NextResponse.json({ error: "Konto użytkownika jest nieaktywne." }, { status: 403 }) };
  }

  if (!ALLOWED_ADMIN_ROLES.has(requesterProfile?.role || "")) {
    return { admin: null, requesterId: null, error: NextResponse.json({ error: "Brak uprawnień do zarządzania użytkownikami." }, { status: 403 }) };
  }

  return { admin, requesterId, isOwner: requesterProfile.role === "owner", error: null };
}

async function fetchUserProfile(admin: SupabaseClient, userId: string) {
  const { data } = await admin
    .from("profiles")
    .select("id, full_name, email, phone, role, aktywne")
    .eq("id", userId)
    .single();

  return data;
}

export async function POST(request: NextRequest) {
  const auth = await getAuthorizedAdmin(request);
  if (auth.error) return auth.error;
  const admin = auth.admin;

  if (!linkWebhook()) return NextResponse.json({ error: "Sprawdź konfigurację wysyłki zaproszeń." }, { status: 503 });

  let payload: CreateUserPayload;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Nieprawidłowe dane użytkownika." }, { status: 400 });
  }

  const fullName = payload.fullName?.trim();
  const email = payload.email?.trim().toLowerCase();
  const role = ALLOWED_USER_ROLES.has(payload.role || "") ? payload.role as string : "accountant";

  if (role === "owner" && !auth.isOwner) {
    return NextResponse.json({ error: "Tylko właściciel może nadać rolę owner." }, { status: 403 });
  }

  if (!isValidPhone(payload.phone)) {
    return NextResponse.json({ error: "Wpisz prawidłowy numer telefonu (7–15 cyfr) albo pozostaw pole puste." }, { status: 400 });
  }
  const phone = payload.phone?.trim() || null;

  if (!fullName || !email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Uzupełnij imię i nazwisko oraz poprawny email." }, { status: 400 });
  }

  const { data: createdUser, error: createError } = await admin.auth.admin.createUser({
    email,
    email_confirm: false,
    user_metadata: {
      full_name: fullName,
      must_change_password: true,
    },
    app_metadata: {
      role,
      must_change_password: true,
      account_blocked: false,
    },
  });

  if (createError || !createdUser.user) {
    return NextResponse.json({ error: createError?.message || "Nie udało się utworzyć użytkownika." }, { status: 400 });
  }

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .upsert({
      id: createdUser.user.id,
      full_name: fullName,
      email,
      phone,
      role,
      aktywne: true,
    }, { onConflict: "id" })
    .select("id, full_name, email, phone, role, aktywne")
    .single();

  if (profileError) {
    return NextResponse.json({ error: "Użytkownik został utworzony, ale nie udało się zapisać profilu." }, { status: 500 });
  }

  const delivery = await sendPasswordLink(admin, profile, true);
  return NextResponse.json({ user: profile, linkSent: delivery === "sent" });
}

export async function PATCH(request: NextRequest) {
  const auth = await getAuthorizedAdmin(request);
  if (auth.error) return auth.error;
  const admin = auth.admin;

  let payload: UserActionPayload;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Nieprawidłowe dane użytkownika." }, { status: 400 });
  }

  const action = payload.action ?? "reset_password";
  const userId = payload.userId?.trim();

  if (!userId) {
    return NextResponse.json({ error: "Brak użytkownika." }, { status: 400 });
  }

  if (action === "deactivate" && userId === auth.requesterId) {
    return NextResponse.json({ error: "Nie możesz zablokować własnego konta." }, { status: 400 });
  }

  const { data: existingUser, error: existingUserError } = await admin.auth.admin.getUserById(userId);
  if (existingUserError || !existingUser.user) {
    return NextResponse.json({ error: "Nie znaleziono użytkownika w Supabase Auth." }, { status: 404 });
  }

  if (action === "deactivate" || action === "activate") {
    const isActive = action === "activate";

    const { error: updateProfileError } = await admin
      .from("profiles")
      .update({ aktywne: isActive })
      .eq("id", userId);

    if (updateProfileError) {
      return NextResponse.json({ error: "Nie udało się zmienić statusu użytkownika." }, { status: 500 });
    }

    const authPayload = {
      ban_duration: isActive ? "none" : "876000h",
      app_metadata: {
        ...(existingUser.user.app_metadata || {}),
        account_blocked: !isActive,
      },
      user_metadata: {
        ...(existingUser.user.user_metadata || {}),
        account_blocked: !isActive,
      },
    };

    const { error: updateAuthError } = await admin.auth.admin.updateUserById(userId, authPayload as never);

    if (updateAuthError) {
      await admin.from("profiles").update({ aktywne: !isActive }).eq("id", userId);
      return NextResponse.json({ error: updateAuthError.message || "Nie udało się zmienić blokady logowania." }, { status: 400 });
    }

    const profile = await fetchUserProfile(admin, userId);
    return NextResponse.json({ user: profile, active: isActive });
  }

  if (action === "update_name" || action === "update_profile") {
    if (action === "update_profile" && !isValidPhone(payload.phone)) {
      return NextResponse.json({ error: "Wpisz prawidłowy numer telefonu (7–15 cyfr) albo pozostaw pole puste." }, { status: 400 });
    }
    const fullName = payload.fullName?.trim().replace(/\s+/g, " ");
    const email = action === "update_profile" ? payload.email?.trim().toLowerCase() : existingUser.user.email;
    const role = action === "update_profile" ? payload.role?.trim() : undefined;
    if (!fullName) {
      return NextResponse.json({ error: "Wpisz imię i nazwisko użytkownika." }, { status: 400 });
    }
    if (fullName.length > 120) {
      return NextResponse.json({ error: "Imię i nazwisko może mieć maksymalnie 120 znaków." }, { status: 400 });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: "Wpisz prawidłowy adres email użytkownika." }, { status: 400 });
    }
    if (email.length > 254) {
      return NextResponse.json({ error: "Adres email może mieć maksymalnie 254 znaki." }, { status: 400 });
    }
    if (action === "update_profile" && (!role || !ALLOWED_USER_ROLES.has(role))) {
      return NextResponse.json({ error: "Wybierz prawidłową rolę użytkownika." }, { status: 400 });
    }

    const previousProfile = await fetchUserProfile(admin, userId);
    if (!auth.isOwner && (!previousProfile || previousProfile.role === "owner" || role === "owner")) {
      return NextResponse.json({ error: "Tylko właściciel może zarządzać rolą i profilem owner." }, { status: 403 });
    }
    const { error: updateAuthError } = await admin.auth.admin.updateUserById(userId, {
      email,
      email_confirm: Boolean(existingUser.user.email_confirmed_at),
      user_metadata: {
        ...(existingUser.user.user_metadata || {}),
        full_name: fullName,
      },
      ...(action === "update_profile" ? {
        app_metadata: {
          ...(existingUser.user.app_metadata || {}),
          role,
        },
      } : {}),
    });

    if (updateAuthError) {
      return NextResponse.json({ error: updateAuthError.message || "Nie udało się zaktualizować danych konta użytkownika." }, { status: 400 });
    }

    const { error: updateProfileError } = await admin
      .from("profiles")
      .update({ full_name: fullName, email, ...(action === "update_profile" ? {
        role,
        ...(payload.phone !== undefined ? { phone: payload.phone?.trim() || null } : {}),
      } : {}) })
      .eq("id", userId);

    if (updateProfileError) {
      await admin.auth.admin.updateUserById(userId, {
        email: existingUser.user.email,
        email_confirm: Boolean(existingUser.user.email_confirmed_at),
        user_metadata: {
          ...(existingUser.user.user_metadata || {}),
          full_name: previousProfile?.full_name || existingUser.user.user_metadata?.full_name || null,
        },
        ...(action === "update_profile" ? {
          app_metadata: {
            ...(existingUser.user.app_metadata || {}),
            role: previousProfile?.role || existingUser.user.app_metadata?.role || null,
          },
        } : {}),
      });
      return NextResponse.json({ error: "Nie udało się zapisać danych użytkownika." }, { status: 500 });
    }

    const updatedProfile = await fetchUserProfile(admin, userId);
    return NextResponse.json({ user: updatedProfile });
  }

  if (action !== "reset_password") {
    return NextResponse.json({ error: "Nieznana operacja." }, { status: 400 });
  }
  const profile = await fetchUserProfile(admin, userId);
  const delivery = await sendPasswordLink(admin, profile, !existingUser.user.email_confirmed_at);
  if (delivery !== "sent") {
    const limited = delivery === "limited";
    return NextResponse.json({
      error: limited ? "Wykorzystano limit 3 linków w ciągu godziny." : "Nie wysłano linku. Sprawdź konto i konfigurację poczty.",
    }, { status: limited ? 429 : 502 });
  }
  return NextResponse.json({ linkSent: true });
}
