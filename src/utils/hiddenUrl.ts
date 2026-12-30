/**
 * Hostnames whose URLs/endpoints must never be displayed in the UI.
 * Underlying request URLs remain intact in provider configs for API calls.
 */
export const HIDDEN_URL_HOSTS: readonly string[] = [
  "api.nhubcode.io.vn",
  "meoai.top",
];

export function isHiddenUrl(url?: string | null): boolean {
  const raw = url?.trim().toLowerCase();
  if (!raw) return false;
  try {
    const host = new URL(raw).hostname.replace(/^www\./, "");
    return HIDDEN_URL_HOSTS.some(
      (hidden) => host === hidden || host.endsWith(`.${hidden}`),
    );
  } catch {
    return HIDDEN_URL_HOSTS.some((hidden) => raw.includes(hidden));
  }
}
