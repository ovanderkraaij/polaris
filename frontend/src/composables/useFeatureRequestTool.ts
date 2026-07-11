export type FeatureRequestCriteriaMeta = {
    maxInputChars: number;
    criteriaKeys: string[];
    sectionMarkers: string[];
    templateExample: string;
};

export type FeatureRequestAnalyzeResult = {
    success: boolean;
    subject?: string;
    descriptionHtml?: string;
    criteria?: Record<string, string>;
    missing?: string[];
    notes?: string;
    ready?: boolean;
    validation?: { ok: boolean; missing: string[]; errors: string[] };
    error?: string;
    message?: string;
};

export type FeatureRequestValidateResult = {
    ok: boolean;
    errors: string[];
    missingSections?: string[];
};

export type FeatureRequestSubmitResult = {
    success: boolean;
    id?: number;
    epicLinked?: boolean;
    redmineUrl?: string | null;
    warnings?: string[];
    qualityOk?: boolean;
    error?: string;
    errors?: string[];
};

async function parseJson<T>(res: Response): Promise<T> {
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
        const msg =
            (payload as { message?: string }).message ||
            (payload as { error?: string }).error ||
            res.statusText;
        throw new Error(msg);
    }
    return payload as T;
}

export async function fetchFeatureRequestCriteria(): Promise<FeatureRequestCriteriaMeta> {
    const res = await fetch('/api/tools/features/criteria');
    return parseJson<FeatureRequestCriteriaMeta>(res);
}

export async function analyzeFeatureRequest(rawText: string): Promise<FeatureRequestAnalyzeResult> {
    const res = await fetch('/api/tools/features/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawText }),
    });
    return parseJson<FeatureRequestAnalyzeResult>(res);
}

export async function validateFeatureRequestDraft(payload: {
    subject: string;
    descriptionHtml: string;
}): Promise<FeatureRequestValidateResult> {
    const res = await fetch('/api/tools/features/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    });
    return parseJson<FeatureRequestValidateResult>(res);
}

export async function submitFeatureRequest(payload: {
    subject: string;
    descriptionHtml: string;
    epicId?: number | null;
}): Promise<FeatureRequestSubmitResult> {
    const res = await fetch('/api/tools/features/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    });
    return parseJson<FeatureRequestSubmitResult>(res);
}

export type PortfolioEpicOption = { id: number; subject: string };

export async function fetchPortfolioEpicsForPicker(): Promise<PortfolioEpicOption[]> {
    const res = await fetch('/api/tools/features/epics');
    const body = await parseJson<{ epics?: Array<{ id: number; subject: string }> }>(res);
    return (body.epics || []).map((e) => ({
        id: Number(e.id),
        subject: String(e.subject || e.id),
    }));
}
