export interface PortfolioTemplate {
    id: string;
    name: string;
    description: string;
    format: string;
    extension: string;
    downloadPath: string;
}

export async function fetchPortfolioTemplates(): Promise<PortfolioTemplate[]> {
    const res = await fetch('/api/tools/templates');
    if (!res.ok) {
        throw new Error('Failed to load templates');
    }
    const body = (await res.json()) as { templates?: PortfolioTemplate[] };
    return body.templates ?? [];
}
