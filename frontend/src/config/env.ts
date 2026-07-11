/** Easy Redmine base URL for “open in tracker” links (optional in mock mode). */
function normalizeTrackerBaseUrl(raw: string | undefined): string {
    const trimmed = String(raw || '').trim();
    // Missing env must not become "/" — that produces same-origin /issues/… links on Polaris.
    if (!trimmed || trimmed === '/') return '';
    return trimmed.replace(/\/?$/, '/');
}

export const trackerUrl = normalizeTrackerBaseUrl(import.meta.env.VITE_TRACKER_URL);

/** Build issue detail URL (#fallback when URL not configured). */
export function trackerIssueUrl(issueId: string | number): string {
    const id = String(issueId);
    if (!trackerUrl) return `#issue-${id}`;
    return `${trackerUrl}issues/${id}`;
}

/** @deprecated Use trackerUrl / trackerIssueUrl */
export const jiraUrl = trackerUrl || '#';

/** SharePoint “sites” base for pitch / business-case links (optional). */
export const sharepointSitesBase = (() => {
    const raw = String(import.meta.env.VITE_SHAREPOINT_SITES_BASE || '').trim();
    if (!raw) return '';
    return raw.replace(/\/?$/, '/');
})();

export const appColor = import.meta.env.VITE_APP_COLOR || '#BC0106';

function darkenHex(hex: string, amount = 0.15): string {
    const h = hex.replace('#', '');
    if (h.length !== 6) return hex;
    const f = (n: number) =>
        Math.max(0, Math.min(255, Math.round(n * (1 - amount))))
            .toString(16)
            .padStart(2, '0');
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return `#${f(r)}${f(g)}${f(b)}`;
}

/** Darker shade for button/link hover (or override via VITE_APP_COLOR_HOVER). */
export const appColorHover =
    import.meta.env.VITE_APP_COLOR_HOVER || darkenHex(appColor, 0.15);
