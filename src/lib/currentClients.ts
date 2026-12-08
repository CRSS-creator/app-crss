// Lists and selectors follow the client status; the legacy aktywny flag may be stale.
export const CURRENT_CLIENT_FILTER = "status_klienta.ilike.aktywny,status_klienta.ilike.onboarding";

export function isCurrentClient(client: { status_klienta?: unknown }) {
  const status = typeof client.status_klienta === "string" ? client.status_klienta.trim().toLowerCase() : "";
  return status === "aktywny" || status === "onboarding";
}
