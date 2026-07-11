import { ref, watch, type Ref } from 'vue';
import {
    createDebouncedSectionSaver,
    epicLayoutKey,
    loadUiLayoutSection,
    type PlanningUiLayout,
} from '@/composables/useUiLayoutPrefs';

export type PlanningEpicExpansion = {
    expandedEpics: Ref<string[]>;
    isEpicExpanded: (releaseId: string, epicLink: string) => boolean;
    setEpicExpanded: (releaseId: string, epicLink: string, open: boolean) => void;
    toggleEpicExpanded: (releaseId: string, epicLink: string) => void;
    setExpandedEpicKeys: (keys: string[]) => void;
    snapshotExpandedEpics: () => PlanningUiLayout['expandedEpics'];
};

let sharedExpandedEpics: Ref<string[]> | null = null;
let sharedAutoPersistAttached = false;
const savePlanningLayout = createDebouncedSectionSaver('planning');

function ensureSharedExpandedEpics(): Ref<string[]> {
    if (!sharedExpandedEpics) {
        sharedExpandedEpics = ref<string[]>([...loadUiLayoutSection('planning').expandedEpics]);
    }
    return sharedExpandedEpics;
}

function attachAutoPersist(expandedEpics: Ref<string[]>) {
    if (sharedAutoPersistAttached) return;
    sharedAutoPersistAttached = true;
    watch(expandedEpics, () => {
        const planning = loadUiLayoutSection('planning');
        savePlanningLayout({ ...planning, expandedEpics: expandedEpics.value });
    }, { deep: true });
}

/** Shared epic expand/collapse state (Roadmap Planning + PI backlog). */
export function usePlanningEpicExpansion(options?: { autoPersist?: boolean }): PlanningEpicExpansion {
    const expandedEpics = ensureSharedExpandedEpics();

    if (options?.autoPersist) {
        attachAutoPersist(expandedEpics);
    }

    function isEpicExpanded(releaseId: string, epicLink: string): boolean {
        return expandedEpics.value.includes(epicLayoutKey(releaseId, String(epicLink || '')));
    }

    function setEpicExpanded(releaseId: string, epicLink: string, open: boolean): void {
        const key = epicLayoutKey(releaseId, String(epicLink || ''));
        const next = new Set(expandedEpics.value);
        if (open) next.add(key);
        else next.delete(key);
        expandedEpics.value = [...next];
    }

    function toggleEpicExpanded(releaseId: string, epicLink: string): void {
        setEpicExpanded(releaseId, epicLink, !isEpicExpanded(releaseId, epicLink));
    }

    function setExpandedEpicKeys(keys: string[]): void {
        expandedEpics.value = [...keys];
    }

    function snapshotExpandedEpics(): PlanningUiLayout['expandedEpics'] {
        return [...expandedEpics.value];
    }

    return {
        expandedEpics,
        isEpicExpanded,
        setEpicExpanded,
        toggleEpicExpanded,
        setExpandedEpicKeys,
        snapshotExpandedEpics,
    };
}
