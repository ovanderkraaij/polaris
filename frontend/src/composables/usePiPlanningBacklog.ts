import type { FilterState } from '@/composables/useMultiFilter';
import type { Release } from '@/classes/businessObjects';
import { getUniqueBOsForRelease } from '@/composables/useBusinessObjectives';

export type PiBacklogBo = Record<string, unknown> & {
    issueKey: string;
    initiativeLink?: string;
    initiativeTitle?: string;
    deliveredInRelease?: boolean;
    planningItemType?: string;
};

export function getPiBacklogIn(release: Release | undefined, filters?: Partial<FilterState>): PiBacklogBo[] {
    if (!release) return [];
    return getUniqueBOsForRelease(release, 'planning', filters) as PiBacklogBo[];
}

export function groupPiBacklogByEpic(items: PiBacklogBo[]) {
    const map = new Map<string, { link: string; title: string; items: PiBacklogBo[] }>();
    for (const it of items) {
        const link = it.initiativeLink || '__no_pi__';
        if (!map.has(link)) {
            map.set(link, { link, title: String(it.initiativeTitle || link), items: [] });
        }
        map.get(link)!.items.push(it);
    }
    return Array.from(map.values()).sort((a, b) => a.title.localeCompare(b.title));
}
