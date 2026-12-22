"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { colors, radius } from "@/app/design";
import { useCurrentUserRole } from "@/hooks/useCurrentUserRole";
import { canAccessModule, type AppModule } from "@/lib/permissions";
import { createDueNotifications, fetchUnreadNotifications, fetchUnreadNotificationsCount, type AppNotification } from "@/lib/notificationService";
import UserAccessPanel from "@/components/UserAccessPanel";
import ContractRegisterSplitWidget from "@/components/ContractRegisterSplitWidget";
import CrmDetailsLayoutFixWidget from "@/components/CrmDetailsLayoutFixWidget";
import RodoRegisterPrintWidget from "@/components/RodoRegisterPrintWidget";
import {
  Home,
  BookOpen,
  Users,
  ListTodo,
  BarChart3,
  CalendarClock,
  TriangleAlert,
  Rocket,
  FolderCheck,
  Wallet,
  WalletCards,
  ShieldCheck,
  LockKeyhole,
  UserCog,
  BriefcaseBusiness,
  FileText,
  Bell,
  Megaphone,
} from "lucide-react";

type ActivePage = AppModule;

type AppLayoutProps = {
  children: React.ReactNode;
  activePage: ActivePage;
};

const menu = [
  {
    title: null,
    items: [
      { href: "/dashboard", label: "Dashboard", icon: Home, page: "dashboard" },
      { href: "/powiadomienia", label: "Powiadomienia", icon: Bell, page: "powiadomienia" },
    ],
  },
  {
    title: "Operacyjne",
    items: [
      { href: "/klienci", label: "Klienci", icon: Users, page: "klienci" },
      { href: "/zadania", label: "Zadania", icon: ListTodo, page: "zadania" },
      { href: "/rozliczenia", label: "Rozliczenia", icon: BarChart3, page: "rozliczenia" },
      { href: "/procedury", label: "Procedury/wzory", icon: BookOpen, page: "procedury" },
      { href: "/komunikaty", label: "Komunikaty", icon: Megaphone, page: "komunikaty" },
      { href: "/kadry", label: "Kadry i ZUS", icon: CalendarClock, page: "kadry" },
      { href: "/limity", label: "Limity", icon: TriangleAlert, page: "limity" },
      { href: "/onboarding", label: "Onboarding", icon: Rocket, page: "onboarding" },
      { href: "/zamykanie-roku", label: "Zamykanie roku", icon: FolderCheck, page: "zamykanie-roku" },
    ],
  },
  {
    title: "Zarządzanie",
    items: [
      { href: "/crm", label: "CRM", icon: BriefcaseBusiness, page: "crm" },
      { href: "/crm/umowy", label: "Umowy", icon: FileText, page: "umowy" },
      { href: "/faktury", label: "Faktury", icon: FileText, page: "faktury" },
      { href: "/cso", label: "CSO", icon: Megaphone, page: "cso" },
      { href: "/cfo", label: "CFO", icon: Wallet, page: "cfo" },
      { href: "/budzet", label: "Budżet", icon: WalletCards, page: "budzet" },
      { href: "/aml", label: "AML", icon: ShieldCheck, page: "aml" },
      { href: "/rodo", label: "RODO", icon: LockKeyhole, page: "rodo" },
    ],
  },
  {
    title: "Ustawienia",
    items: [{ href: "/uzytkownicy", label: "Ustawienia", icon: UserCog, page: "uzytkownicy" }],
  },
] as const;

export default function AppLayout({ children, activePage }: AppLayoutProps) {
  const { role, userId, loading: roleLoading } = useCurrentUserRole();
  const [dayExpired, setDayExpired] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const knownNotificationIdsRef = useRef<Set<string>>(new Set());
  const notificationsPrimedRef = useRef(false);

  const showNewBrowserNotifications = useCallback(async () => {
    const { data, error } = await fetchUnreadNotifications(10);
    if (error) {
      console.error("Błąd pobierania nieprzeczytanych powiadomień:", error);
      return;
    }

    const notifications = (data || []) as AppNotification[];
    const currentIds = new Set(notifications.map((notification) => notification.id));

    if (!notificationsPrimedRef.current) {
      knownNotificationIdsRef.current = currentIds;
      notificationsPrimedRef.current = true;
      return;
    }

    const newNotifications = notifications
      .filter((notification) => !knownNotificationIdsRef.current.has(notification.id))
      .sort((first, second) => String(first.created_at).localeCompare(String(second.created_at)));

    knownNotificationIdsRef.current = new Set([...knownNotificationIdsRef.current, ...currentIds]);

    if (!canShowBrowserNotification()) return;

    newNotifications.forEach((notification) => {
      const browserNotification = new Notification(notification.title || "Nowe powiadomienie CRSS", {
        body: notification.body || "Masz nowe powiadomienie w aplikacji CRSS.",
        icon: "/logo-crss.svg",
        tag: `crss-${notification.id}`,
      });
      browserNotification.onclick = () => {
        window.focus();
        window.location.href = "/powiadomienia";
      };
    });
  }, []);

  const loadUnreadCount = useCallback(async () => {
    const generated = await createDueNotifications();
    if (generated.error) console.error("Błąd przygotowania powiadomień:", generated.error);
    const [{ count }] = await Promise.all([
      fetchUnreadNotificationsCount(),
      showNewBrowserNotifications(),
    ]);
    setUnreadCount(count || 0);
  }, [showNewBrowserNotifications]);

  useEffect(() => {
    if (roleLoading || !role || !canAccessModule(role, "powiadomienia")) return;

    requestBrowserNotificationPermissionOnce();
    const initialLoadId = window.setTimeout(loadUnreadCount, 0);

    const intervalId = window.setInterval(loadUnreadCount, 5 * 60 * 1000);

    function refreshWhenVisible() {
      if (document.visibilityState === "visible") {
        loadUnreadCount();
      }
    }

    window.addEventListener("focus", loadUnreadCount);
    window.addEventListener("notifications-changed", loadUnreadCount);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      window.clearTimeout(initialLoadId);
      window.clearInterval(intervalId);
      window.removeEventListener("focus", loadUnreadCount);
      window.removeEventListener("notifications-changed", loadUnreadCount);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [loadUnreadCount, roleLoading, role]);

  useEffect(() => {
    const clock = new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw" });
    let day = clock.format(new Date());
    async function checkDay() {
      const current = clock.format(new Date());
      if (current === day) return;
      setDayExpired(true);
      // A separate tab can reverify this session without discarding unsaved edits.
      const response = await fetch("/api/auth/mfa/status", { cache: "no-store" }).catch(() => null);
      if (response?.ok && (await response.json().catch(() => null))?.verified) {
        day = current;
        setDayExpired(false);
      }
    }
    const timer = window.setInterval(checkDay, 15000);
    window.addEventListener("focus", checkDay);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", checkDay);
    };
  }, []);

  const visibleMenu = menu
    .map((section) => ({
      ...section,
      items: roleLoading ? [] : section.items.filter((item) => canAccessModule(role, item.page, userId)),
    }))
    .filter((section) => section.items.length > 0);

  async function handleLogout() {
    await supabase.auth.signOut();
    window.location.href = "/login";
  }

  return (
    <main style={appStyle}>
      {dayExpired && <div role="dialog" aria-modal="true" aria-label="Ponowna weryfikacja"
        style={{ position: "fixed", inset: 0, zIndex: 99999, display: "grid", placeItems: "center", background: colors.background }}>
        <div style={{ maxWidth: 430, padding: 24 }}>
          <h2 style={{ fontSize: 24, fontWeight: 800 }}>Potwierdź dostęp na nowy dzień</h2>
          <p style={{ margin: "16px 0" }}>Wpisz kod z Google Authenticator w nowej karcie i wróć tutaj, aby kontynuować pracę.</p>
          <a style={{ textDecoration: "underline" }} href="/mfa" target="_blank" rel="noopener noreferrer">Otwórz weryfikację</a>
        </div>
      </div>}
      <aside style={sidebarStyle}>
        <div style={brandStyle}>
          <div style={logoBoxStyle}>
            <img src="/logo-crss.svg" alt="CRSS" style={logoStyle} />
          </div>

          <div>
            <div style={appNameStyle}>Aplikacja CRSS</div>
            <div style={appSubtitleStyle}>Panel operacyjny</div>
          </div>
        </div>

        <button onClick={handleLogout} style={logoutButtonStyle}>
          Wyloguj
        </button>

        <nav style={navStyle}>
          {visibleMenu.map((section) => (
            <div key={section.title ?? "main"}>
              {section.title && <div style={sectionTitleStyle}>{section.title}</div>}

              <div style={sectionItemsStyle}>
                {section.items.map((item) => (
                  <NavItem
                    key={item.href}
                    href={item.href}
                    icon={item.icon}
                    label={item.label}
                    active={activePage === item.page}
                    badge={item.page === "powiadomienia" ? unreadCount : 0}
                    highlighted={item.page === "powiadomienia" && unreadCount > 0}
                  />
                ))}
              </div>
            </div>
          ))}
        </nav>
      </aside>

      <section data-active-page={activePage} style={contentStyle}>
        {children}
        {activePage === "crm" && <CrmDetailsLayoutFixWidget />}
        {activePage === "umowy" && <ContractRegisterSplitWidget />}
        {activePage === "rodo" && <RodoRegisterPrintWidget />}
        {activePage === "uzytkownicy" && (role === "owner" || role === "admin") && <UserAccessPanel />}
      </section>
    </main>
  );
}

function requestBrowserNotificationPermissionOnce() {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "default") return;

  const storageKey = "crss-browser-notification-permission-requested";
  if (window.localStorage.getItem(storageKey) === "1") return;

  window.localStorage.setItem(storageKey, "1");
  void Notification.requestPermission();
}

function canShowBrowserNotification() {
  return typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted";
}

function NavItem({
  href,
  icon: Icon,
  label,
  active,
  badge,
  highlighted,
}: {
  href: string;
  icon: React.ElementType;
  label: string;
  active: boolean;
  badge?: number;
  highlighted?: boolean;
}) {
  const itemStyle = active ? activeNavItem : highlighted ? unreadNavItem : navItem;

  return (
    <Link href={href} prefetch={false} style={itemStyle}>
      <Icon size={18} strokeWidth={2.2} />
      <span style={navLabelStyle}>{label}</span>
      {highlighted && !active && <span style={unreadDotStyle} />}
      {Boolean(badge) && <span style={active ? activeBadgeStyle : badgeStyle}>{badge}</span>}
    </Link>
  );
}

const appStyle: React.CSSProperties = {
  minHeight: "100vh",
  display: "flex",
  background: colors.background,
  color: colors.text,
};

const sidebarStyle: React.CSSProperties = {
  width: "270px",
  minHeight: "100vh",
  padding: "24px",
  background: colors.card,
  borderRight: `1px solid ${colors.border}`,
  boxShadow: "none",
  display: "flex",
  flexDirection: "column",
};

const brandStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "14px",
  marginBottom: "30px",
};

const logoBoxStyle: React.CSSProperties = {
  width: "72px",
  height: "52px",
  borderRadius: radius.card,
  background: colors.card,
  border: `1px solid ${colors.border}`,
  boxShadow: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
};

const logoStyle: React.CSSProperties = {
  width: "52px",
  height: "auto",
};

const appNameStyle: React.CSSProperties = {
  fontSize: "15px",
  fontWeight: 800,
  color: colors.text,
};

const appSubtitleStyle: React.CSSProperties = {
  marginTop: "3px",
  fontSize: "12px",
  color: colors.muted,
};

const navStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "20px",
};

const sectionItemsStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "8px",
};

const sectionTitleStyle: React.CSSProperties = {
  margin: "0 0 9px 10px",
  fontSize: "11px",
  fontWeight: 800,
  textTransform: "uppercase",
  letterSpacing: "0.08em",
  color: colors.muted,
};

const navItem: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "12px",
  padding: "13px 15px",
  borderRadius: radius.button,
  color: colors.text,
  fontWeight: 650,
  cursor: "pointer",
  textDecoration: "none",
  transition: "all 0.18s ease",
  border: "1px solid transparent",
};

const activeNavItem: React.CSSProperties = {
  ...navItem,
  background: colors.navy,
  color: colors.white,
  boxShadow: "0 2px 8px rgba(15, 23, 42, 0.08)",
};

const unreadNavItem: React.CSSProperties = {
  ...navItem,
  background: "rgba(241, 51, 84, 0.08)",
  borderColor: "rgba(241, 51, 84, 0.28)",
  color: colors.navy,
};

const navLabelStyle: React.CSSProperties = { flex: 1 };
const unreadDotStyle: React.CSSProperties = { width: "8px", height: "8px", borderRadius: "999px", background: colors.red, boxShadow: "0 0 0 4px rgba(241, 51, 84, 0.12)" };
const badgeStyle: React.CSSProperties = { minWidth: "22px", height: "22px", borderRadius: radius.badge, background: colors.red, color: colors.white, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: "12px", fontWeight: 850 };
const activeBadgeStyle: React.CSSProperties = { ...badgeStyle, background: colors.white, color: colors.navy };

const logoutButtonStyle: React.CSSProperties = {
  border: "none",
  borderRadius: radius.button,
  padding: "15px 18px",
  marginBottom: "24px",
  background: colors.red,
  color: colors.white,
  fontWeight: 800,
  cursor: "pointer",
  boxShadow: "none",
};

const contentStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  padding: "42px",
};
