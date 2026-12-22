import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getUserLandingPage } from "./src/lib/userLandingPage";

import { deviceCookie, loginStep, verifiedSessionId } from "./src/lib/loginGate";

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isLoginPage = pathname === "/login";
  const isPasswordLink = ["/ustaw-haslo", "/api/auth/forgot-password", "/api/auth/set-password"].includes(pathname);
  const isPublicClientCardPage = pathname.startsWith("/karta-klienta/");
  const isPublicAmlInitialFormPage = pathname.startsWith("/aml/formularz-wstepny/");
  const isPublicApiPage = pathname.startsWith("/api/public/");

  if (isPasswordLink || isPublicClientCardPage || isPublicAmlInitialFormPage || isPublicApiPage) {
    return NextResponse.next();
  }
  const api = pathname.startsWith("/api/");
  const confirm = pathname === "/api/auth/mfa/confirm";
  const change = pathname === "/api/admin/users/password-change";
  const deny = (status: number) => NextResponse.json({ error: "Wymagane ponowne logowanie lub potwierdzenie kodem." }, { status });

  let response = NextResponse.next({
    request,
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );

          response = NextResponse.next({
            request,
          });

          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  function redirect(path: string) {
    const result = NextResponse.redirect(new URL(path, request.url));
    response.cookies.getAll().forEach(cookie => result.cookies.set(cookie));
    result.headers.set("Cache-Control", "no-store");
    return result;
  }

  const bearer = api ? request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") : null;
  const token = bearer || (await supabase.auth.getSession()).data.session?.access_token;
  const user = token ? (await supabase.auth.getUser(token)).data.user : null;
  const sid = token && user ? verifiedSessionId(token, user.id) : null;
  if (!user || !sid) return api ? deny(401) : isLoginPage ? response : redirect("/login");

  if (confirm && (request.method !== "POST" || !bearer || request.headers.get("x-crss-mfa") !== "confirm")) {
    return deny(403);
  }
  const device = confirm
    ? Array.from(crypto.getRandomValues(new Uint8Array(32)), x => x.toString(16).padStart(2, "0")).join("")
    : request.cookies.get(deviceCookie)?.value || "";
  let step;
  try {
    step = await loginStep(user.id, sid, device, confirm);
  } catch {
    return NextResponse.json({ error: "Nie można potwierdzić dostępu. Spróbuj ponownie za chwilę." }, { status: 503 });
  }
  if (step === "blocked" || step === "reauth") {
    return api ? deny(403) : isLoginPage ? response : redirect("/login?ponownie=1");
  }
  if (confirm) {
    if (step === "mfa") return deny(403);
    const result = NextResponse.json({ next: step === "password" ? "/zmiana-hasla" : getUserLandingPage(user.id) });
    if (step === "ok") {
      // The database enforces Warsaw midnight, even for browsers with an incorrect clock.
      result.cookies.set(deviceCookie, device, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 90000 });
    }
    return result;
  }
  if (api) {
    if (pathname === "/api/auth/mfa/status") {
      return NextResponse.json({ verified: step === "ok" }, { headers: { "Cache-Control": "no-store" } });
    }
    if (change) return step === "password" && bearer ? response : deny(403);
    return step === "ok" ? response : deny(403);
  }
  if (step === "password") return pathname === "/zmiana-hasla" ? response : redirect("/zmiana-hasla");
  if (step === "mfa") return pathname === "/mfa" ? response : redirect("/mfa");
  if (isLoginPage || pathname === "/zmiana-hasla" || pathname === "/mfa") return redirect(getUserLandingPage(user.id));
  return response;
}

export const config = {
  matcher: ["/api/:path*", "/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
