// src/composables/useBusinessObjectives.ts
import type { FilterState } from '@/composables/useMultiFilter';

/** BO/FR/issue themes: own tags when set, otherwise inherit from owning epic. */
export function getBoThemes(bo: any): string[] {
    const boThemes = Array.isArray(bo?.themes) ? bo.themes : [];
    if (boThemes.length > 0) {
        return boThemes.map((t: unknown) => String(t)).filter(Boolean);
    }
    const parentThemes = Array.isArray(bo?.parentThemes) ? bo.parentThemes : [];
    return parentThemes.map((t: unknown) => String(t)).filter(Boolean);
}

export function getUniqueBOsForRelease(
    release: any,
    mode: 'planning' | 'product' = 'planning',
    filters?: Partial<FilterState>
) {
    const initiatives = release?.initiatives || [];

    const allBOs = initiatives.flatMap(parent => {
        const parentKey = parent.link || parent.id || '[unknown]';
        const parentThemes = Array.isArray(parent.themes) ? parent.themes : [];

        return (parent.businessObjectives || []).map((bo: any) => {
            // prefer any normalized fields already present on the BO, then parent fallbacks
            const initiativeLink =
                bo?.initiativeLink != null ? bo.initiativeLink : parent.link;
            const initiativeTitle =
                bo?.initiativeTitle != null
                    ? bo.initiativeTitle
                    : (parent.jiraTitle || parent.title || initiativeLink);

            return {
                ...bo,
                compositeKey: `${parentKey}_${bo.issueKey}`,
                parentThemes,
                initiativeId: parent.id,
                initiativeTitle,
                initiativeLink
            };
        });
    });

    // ── Canonical BO numeric value (0–10) ───────────────────────────────────────
    const getBoNumeric = (bo: any) => {
        const mv = bo?.marketValue ?? bo?.value ?? bo?.score ?? 0;
        if (typeof mv === 'number') return mv;
        if (mv && typeof mv === 'object') return Number(mv.total ?? 0); // tolerate { total }
        return 0;
    };

    // ── Theme inheritance + matching (BO overrides; else inherit from PI) ──────
    const normalizeFilterArray = (input: unknown): string[] => {
        if (!Array.isArray(input)) return [];
        return input
            .map((item) => (typeof item === 'string' ? item : (item as any)?.value))
            .filter(Boolean) as string[];
    };

    const selectedThemes = normalizeFilterArray(filters?.themes ?? []);

    const boMatchesThemes = (bo: any): boolean => {
        if (selectedThemes.length === 0) return true;
        const effective = getBoThemes(bo)
            .map((t) => (typeof t === 'string' ? t : (t as any)?.value))
            .filter(Boolean) as string[];
        // OR semantics: at least one selected theme must be present
        return effective.some(t => selectedThemes.includes(t));
    };

    const minFromFilters = Number(filters?.bo_min_value ?? 0);
    const requireShown = !!filters?.bo_shown_on_roadmap;

    const filtered = allBOs.filter((bo: any) => {
        // Base gating by mode:
        // - planning: show the BOs selected (delivered) in THIS release
        // - product : show only BOs selected *and* marked to show on roadmap in THIS release
        const byMode =
            mode === 'planning'
                ? bo.deliveredInRelease === true
                : (bo.deliveredInRelease === true && bo.showOnRoadmap === true);

        if (!byMode) return false;

        // Optional extra filter knobs
        if (requireShown && !(bo.showOnRoadmap === true && bo.deliveredInRelease === true)) {
            return false;
        }
        if (minFromFilters > 0 && getBoNumeric(bo) < minFromFilters) {
            return false;
        }
        if (!boMatchesThemes(bo)) return false;

        return true;
    });

    // Unique by issueKey, keep first occurrence
    const seen = new Set<string>();
    const uniques: any[] = [];
    for (const bo of filtered) {
        if (!seen.has(bo.issueKey)) {
            seen.add(bo.issueKey);
            uniques.push(bo);
        }
    }

    // Sort by BO market value desc, then PI title, then issueKey
    return uniques.sort((a, b) => {
        const av = getBoNumeric(a);
        const bv = getBoNumeric(b);
        if (bv !== av) return bv - av;
        const ta = String(a.initiativeTitle || '');
        const tb = String(b.initiativeTitle || '');
        if (ta !== tb) return ta.localeCompare(tb);
        return String(a.issueKey).localeCompare(String(b.issueKey));
    });
}