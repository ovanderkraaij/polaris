import type {
    EpicFetchPayload,
    LegacyBusinessObjective,
    LegacyTrackerTicket,
    PlanningItem,
    PlanningItemsResponse,
    PortfolioBacklogResponse,
} from '@/types/tracker';
import type { EffortResponse } from '@/classes/businessObjects';

async function parseJson<T>(res: Response): Promise<T> {
    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw Object.assign(new Error((err as { error?: string }).error || `HTTP ${res.status}`), {
            status: res.status,
            payload: err,
        });
    }
    return res.json() as Promise<T>;
}

/** Fetch Epic for add-to-roadmap (numeric id or legacy key). */
export async function fetchEpicByKey(key: string): Promise<EpicFetchPayload> {
    const res = await fetch(`/api/tracker/issue/${encodeURIComponent(key)}`);
    if (res.status === 422 || res.status === 404) {
        const payload = await res.json().catch(() => ({}));
        return {
            key,
            allowed: false,
            issuetype: (payload as EpicFetchPayload).issuetype || 'unknown',
            summary: '',
            status: 'unknown',
            error: (payload as { error?: string }).error || 'EPIC_NOT_FOUND',
            message:
                (payload as { message?: string }).message ||
                (res.status === 404
                    ? 'Epic no longer exists in the tracker.'
                    : 'Only Epic tickets can be added to the roadmap.'),
        };
    }
    return parseJson<EpicFetchPayload>(res);
}

export async function fetchPlanningItemsForEpic(
    epicId: string | number,
    opts?: { includeExcludedFr?: boolean; refresh?: boolean }
): Promise<PlanningItemsResponse> {
    const params = new URLSearchParams();
    if (opts?.includeExcludedFr) params.set('includeExcludedFr', '1');
    if (opts?.refresh) params.set('refresh', '1');
    const q = params.toString() ? `?${params}` : '';
    const res = await fetch(`/api/tracker/epic/${encodeURIComponent(String(epicId))}/planning-items${q}`);
    return parseJson<PlanningItemsResponse>(res);
}

export async function fetchFeatureRequestsForEpic(
    epicId: string | number
): Promise<LegacyBusinessObjective[]> {
    const res = await fetch(
        `/api/tracker/epic/${encodeURIComponent(String(epicId))}/feature-requests`
    );
    return parseJson<LegacyBusinessObjective[]>(res);
}

export async function fetchLinkedFeatureRequests(
    epicLink: string
): Promise<LegacyBusinessObjective[]> {
    const res = await fetch(
        `/api/tracker/linked-business-objectives/${encodeURIComponent(epicLink)}`
    );
    return parseJson<LegacyBusinessObjective[]>(res);
}

export async function refreshAllFeatureRequestsBulk(
    epicLinks: string[]
): Promise<LegacyBusinessObjective[]> {
    const res = await fetch('/api/tracker/bulk-business-objectives', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ issueKeys: epicLinks }),
    });
    const data = await parseJson<{ results: LegacyBusinessObjective[] }>(res);
    return data.results || [];
}

export async function fetchBulkLabels(issueKeys: string[]): Promise<
    Array<{ issueKey: string; tags: string[]; labels?: string[] }>
> {
    const res = await fetch('/api/tracker/bulk-issue-labels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ issueKeys }),
    });
    const data = await parseJson<{
        results: Array<{ issueKey: string; tags?: string[]; labels?: string[] }>;
    }>(res);
    return (data.results || []).map((r) => ({
        issueKey: r.issueKey,
        tags: r.tags ?? r.labels ?? [],
        labels: r.labels ?? r.tags ?? [],
    }));
}

/** Push epic commercial themes to Redmine Theme CF. */
export async function updateEpicThemes(
    epicLink: string | number,
    themes: string[]
): Promise<boolean> {
    const res = await fetch(
        `/api/tracker/epic/${encodeURIComponent(String(epicLink))}/themes`,
        {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ themes }),
        }
    );
    if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        console.warn(
            '[tracker] Epic themes write failed:',
            (body as { error?: string }).error || res.status
        );
        return false;
    }
    const body = await res.json();
    if (!(body as { success?: boolean }).success) {
        console.warn('[tracker] Epic themes write rejected:', body);
        return false;
    }
    return true;
}

/** Push epic programs (roadmap program domains) to Redmine Program CF. */
export async function updateEpicPrograms(
    epicLink: string | number,
    programs: string[]
): Promise<boolean> {
    const res = await fetch(
        `/api/tracker/epic/${encodeURIComponent(String(epicLink))}/programs`,
        {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ programs }),
        }
    );
    if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        console.warn(
            '[tracker] Epic programs write failed:',
            (body as { error?: string }).error || res.status
        );
        return false;
    }
    const body = await res.json();
    if (!(body as { success?: boolean }).success) {
        console.warn('[tracker] Epic programs write rejected:', body);
        return false;
    }
    return true;
}

/** Push Epic market value total to Redmine (breakdown stays on the roadmap only). */
export async function updateEpicMarketValue(
    epicLink: string | number,
    total: number
): Promise<boolean> {
    const res = await fetch(
        `/api/tracker/epic/${encodeURIComponent(String(epicLink))}/market-value`,
        {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ total }),
        }
    );
    if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        console.warn(
            '[tracker] Epic market value write failed:',
            (body as { error?: string }).error || res.status
        );
        return false;
    }
    const body = await res.json();
    if (!(body as { success?: boolean }).success) {
        console.warn('[tracker] Epic market value write rejected:', body);
        return false;
    }
    return true;
}

/** Push FR milestone (Redmine target version) from Polaris release column title. */
export async function updateFeatureRequestMilestone(
    issueKey: string,
    releaseTitle: string
): Promise<boolean> {
    const title = String(releaseTitle || '').trim();
    if (!title) return false;
    const res = await fetch('/api/tracker/update-fr-milestone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ issueKey, releaseTitle: title }),
    });
    if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        console.warn(
            '[tracker] FR milestone write failed:',
            (body as { error?: string; releaseTitle?: string }).error || res.status,
            title
        );
        return false;
    }
    const body = await res.json();
    if (!(body as { success?: boolean }).success) {
        console.warn('[tracker] FR milestone write rejected:', body);
        return false;
    }
    return true;
}

export async function updatePlanningItemValue(
    issueKey: string,
    value: number
): Promise<boolean> {
    const res = await fetch('/api/tracker/update-bo-value', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ issueKey, value }),
    });
    if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        console.warn(
            '[tracker] FR business value write failed:',
            (body as { error?: string }).error || res.status
        );
        return false;
    }
    const body = await res.json();
    if (!(body as { success?: boolean }).success) {
        console.warn('[tracker] FR business value write rejected:', body);
        return false;
    }
    return true;
}

export async function updateFeatureRequestStoryPoints(
    issueKey: string,
    value: number
): Promise<boolean> {
    const res = await fetch('/api/tracker/update-fr-story-points', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ issueKey, value }),
    });
    if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        console.warn(
            '[tracker] FR story points write failed:',
            (body as { error?: string }).error || res.status
        );
        return false;
    }
    const body = await res.json();
    if (!(body as { success?: boolean }).success) {
        console.warn('[tracker] FR story points write rejected:', body);
        return false;
    }
    return true;
}

export async function updatePlanningItemValueTyped(
    type: 'featureRequest' | 'issue',
    id: number | string,
    value: number
): Promise<boolean> {
    const res = await fetch(`/api/tracker/planning-items/${type}/${id}/value`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value }),
    });
    if (!res.ok) return false;
    const body = await res.json();
    return !!(body as { success?: boolean }).success;
}

export async function updateIssueSummary(
    issueKey: string,
    summary: string
): Promise<void> {
    const res = await fetch('/api/tracker/update-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ issueKey, summary }),
    });
    if (!res.ok) {
        const result = await res.json().catch(() => ({}));
        console.error('Failed to update issue summary:', result);
    }
}

export async function fetchChildrenOfEpic(
    epicLink: string
): Promise<LegacyTrackerTicket[]> {
    const res = await fetch(`/api/tracker/children/${encodeURIComponent(epicLink)}`);
    return parseJson<LegacyTrackerTicket[]>(res);
}

export async function fetchExecutionItems(
    epicId: string | number
): Promise<LegacyTrackerTicket[]> {
    const res = await fetch(
        `/api/tracker/reading-package/${encodeURIComponent(String(epicId))}/epics`
    );
    return parseJson<LegacyTrackerTicket[]>(res);
}

export async function fetchEpicEffort(
    epicKey: string,
    opts?: { refresh?: boolean }
): Promise<EffortResponse> {
    const params = new URLSearchParams();
    params.set('preferCache', '1');
    if (opts?.refresh) params.set('refresh', '1');
    const res = await fetch(
        `/api/tracker/pi/${encodeURIComponent(epicKey)}/spend?${params}`,
        { headers: { Accept: 'application/json' } }
    );
    return parseJson<EffortResponse>(res);
}

export async function fetchPortfolioBacklog(): Promise<PortfolioBacklogResponse> {
    const res = await fetch('/api/tracker/portfolio/backlog');
    return parseJson<PortfolioBacklogResponse>(res);
}

export type TrackerCapabilities = {
    provider: string;
    canCreateEpic: boolean;
};

export async function fetchTrackerCapabilities(): Promise<TrackerCapabilities> {
    const res = await fetch('/api/tracker/capabilities');
    return parseJson<TrackerCapabilities>(res);
}

export type UnlinkedPortfolioFeatureRequest = {
    id: number;
    subject: string;
    status: string;
    businessValue: number | null;
    updatedOn: string | null;
    descriptionPreview?: string;
};

export type UnlinkedPortfolioFeatureRequestsResponse = {
    projectId: number | null;
    projectName: string;
    provider: string;
    canLink: boolean;
    featureRequests: UnlinkedPortfolioFeatureRequest[];
    meta: { total: number; generatedAt: string };
};

export async function fetchUnlinkedPortfolioFeatureRequests(): Promise<UnlinkedPortfolioFeatureRequestsResponse> {
    const res = await fetch('/api/tracker/portfolio/unlinked-feature-requests');
    return parseJson<UnlinkedPortfolioFeatureRequestsResponse>(res);
}

export type UnlinkFeatureRequestsResult = {
    success: boolean;
    unlinked?: number[];
    errors?: Array<{ id: number; error?: string }>;
    error?: string;
};

/** Clear Epic link on Portfolio FRs still pointing at a deleted epic id. */
export async function unlinkFeatureRequestsFromEpic(
    epicId: string | number
): Promise<UnlinkFeatureRequestsResult> {
    const res = await fetch(
        `/api/tracker/epic/${encodeURIComponent(String(epicId))}/unlink-feature-requests`,
        { method: 'POST' }
    );
    return parseJson<UnlinkFeatureRequestsResult>(res);
}

export type CreatePortfolioEpicPayload = {
    title: string;
    description: string;
    themes?: string[];
    programs?: string[];
    featureRequestIds?: number[];
    role?: string;
};

export type CreatePortfolioEpicResult = {
    success: boolean;
    id: number;
    epicId: number;
    linkedFeatureRequestIds?: number[];
    warnings?: Array<{ field: string; error?: string; details?: unknown }>;
};

export async function createPortfolioEpic(
    payload: CreatePortfolioEpicPayload
): Promise<CreatePortfolioEpicResult> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (payload.role) headers['x-roadmap-role'] = payload.role;
    const res = await fetch('/api/tracker/epics', {
        method: 'POST',
        headers,
        body: JSON.stringify({
            title: payload.title,
            description: payload.description,
            themes: payload.themes,
            programs: payload.programs,
            featureRequestIds: payload.featureRequestIds,
        }),
    });
    return parseJson<CreatePortfolioEpicResult>(res);
}

export type { PlanningItem };
