import { statuses, normalizeLifecycleStatus } from '@/constants/statuses';
import type { Ref, ComputedRef } from 'vue';
import type { Release, Initiative, MarketValue } from '@/types';
import {computed} from "vue";

function trackerTypeName(initiative: Initiative): string {
    return (initiative.trackerType || initiative.jiraType || '').toLowerCase();
}

/** Epics (and local candidates) on the Epic Lifecycle board — not legacy Product Initiatives. */
export function isEpicLifecycleItem(initiative: Initiative): boolean {
    if (initiative.candidate === true) return true;
    return trackerTypeName(initiative) === 'epic';
}

export function useStatuses(releases: Ref<Release[]>) {
    const getStatusBgColor = (statusValue: number): string => {
        const foundStatus = statuses.find((status) => status.value === statusValue);
        return foundStatus ? foundStatus.bgColor : '#cccccc';
    };

    const getInitiativesByStatus = computed(() => {
        const grouped: Record<number, Initiative[]> = {};

        statuses.forEach((status) => {
            grouped[status.value] = [];
        });

        for (const release of releases.value) {
            for (const initiative of release.initiatives ?? []) {
                const statusValue = normalizeLifecycleStatus(initiative.status);
                if (!grouped[statusValue]) {
                    grouped[statusValue] = [];
                }
                if (isEpicLifecycleItem(initiative)) {
                grouped[statusValue].push({
                    ...initiative,
                    marketValue: typeof initiative.marketValue === 'object'
                        ? initiative.marketValue
                        : { total: initiative.marketValue ?? 0, breakdown: {} },
                });
                }
            }
        }

        for (const key in grouped) {
            grouped[key].sort((a, b) => {
                const aHasIndex = typeof a.statusIndex === 'number';
                const bHasIndex = typeof b.statusIndex === 'number';

                if (aHasIndex && bHasIndex) return a.statusIndex - b.statusIndex;
                if (aHasIndex) return -1;
                if (bHasIndex) return 1;
                return (b.marketValue?.total ?? 0) - (a.marketValue?.total ?? 0);
            });
        }

        return grouped;
    });

    return { statuses, getInitiativesByStatus, getStatusBgColor };
}

export const getInitiativeBgColor = (initiative: Initiative): string => {
    const statusValue = normalizeLifecycleStatus(initiative.status);
    const type = trackerTypeName(initiative);
    if (initiative.commercial || type === 'epic' || type === 'product initiative') {
        if (statusValue < 2) return '#000000';
        if (statusValue > 1 && statusValue < 4) return '#f8bd12';
        if (statusValue > 3) return '#80cc3e';
    }
    return '#ccc';
};

export const geInitiativeContentCardColor = (initiative: Initiative): string => {
    return initiative.candidate?"#FFF8E2":"white";
}