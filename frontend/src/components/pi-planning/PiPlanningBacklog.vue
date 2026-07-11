<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Release } from '@/classes/businessObjects';
import BoSectionHeader from '@/components/BoSectionHeader.vue';
import BoRow from '@/components/BoRow.vue';
import PlanningBacklogEpicGroup from '@/components/planning/PlanningBacklogEpicGroup.vue';
import type { Initiative } from '@/classes/businessObjects';
import { themes } from '@/constants/themes';
import { drivers } from '@/constants/drivers';
import type { FilterState } from '@/composables/useMultiFilter';
import {
  getPiBacklogIn,
  groupPiBacklogByEpic,
} from '@/composables/usePiPlanningBacklog';
import { usePlanningEpicExpansion } from '@/composables/usePlanningEpicExpansion';
import { planningSelectionId } from '@/composables/usePlanningItems';
import { processData } from '@/composables/processData';
import { normalizeStoryPoints } from '@/constants/storyPoints';
import debounce from 'lodash.debounce';
import {
  buildPiFrDependencyOptions,
  collectPiFrCatalog,
} from '@/composables/usePiPlanningDependencies';
import {
  createDebouncedSectionSaver,
  frLayoutKey,
  loadUiLayoutSection,
} from '@/composables/useUiLayoutPrefs';

const props = defineProps<{
  release: Release;
  releases: Release[];
  filters: FilterState;
  sprintByFr: Record<string, unknown>;
  teams: unknown[];
  resources: unknown[];
  productManagers: unknown[];
  allInitiatives: unknown[];
}>();

const emit = defineEmits<{
  'update-bo': [payload: { issueKey: string; [key: string]: unknown }];
  'update-initiative': [initiative: Initiative];
  'fr-drag-start': [payload: { frKey: string; epicLink: string; issueKey: string }];
}>();

const { isEpicExpanded, setEpicExpanded } = usePlanningEpicExpansion({ autoPersist: true });
const { updateBOStoryPoints } = processData();

const storyPointsSavers = new Map<string, ReturnType<typeof debounce>>();

const expandedFrKeys = ref(new Set(loadUiLayoutSection('planning').expandedFrs));
const savePlanningLayout = createDebouncedSectionSaver('planning');

watch(expandedFrKeys, () => {
  const planning = loadUiLayoutSection('planning');
  savePlanningLayout({ ...planning, expandedFrs: [...expandedFrKeys.value] });
}, { deep: true });

const inOpen = ref(true);
const viewModeIn = ref<'global' | 'byPi'>('byPi');

const prioritiesIn = computed(() => getPiBacklogIn(props.release, props.filters));
const inGroups = computed(() => groupPiBacklogByEpic(prioritiesIn.value));

const frCatalog = computed(() =>
  collectPiFrCatalog(props.release, props.sprintByFr as Record<string, unknown>),
);

function frDependencyOptionsFor(bo: PiBacklogBo) {
  const frKey = frKeyForBo(bo);
  return buildPiFrDependencyOptions(frCatalog.value, frKey);
}

function frKeyForBo(bo: { issueKey: string; initiativeLink?: string; planningItemType?: string }) {
  const epicLink = bo.initiativeLink || '';
  return planningSelectionId(
    epicLink,
    (bo.planningItemType as 'featureRequest' | 'issue') || 'featureRequest',
    bo.issueKey,
  );
}

function handleFrDragStart(bo: unknown, _release: unknown, evt: DragEvent) {
  const row = bo as {
    issueKey: string;
    initiativeLink?: string;
    planningItemType?: string;
  };
  const epicLink = row.initiativeLink || '';
  if (!epicLink || !row.issueKey) return;
  const frKey = frKeyForBo(row);
  const payload = {
    type: 'pi-sprint-fr',
    frKey,
    epicLink,
    issueKey: row.issueKey,
    planningItemType: row.planningItemType || 'featureRequest',
  };
  const json = JSON.stringify(payload);
  evt.dataTransfer?.setData('application/json', json);
  evt.dataTransfer?.setData('text/plain', json);
  if (evt.dataTransfer) evt.dataTransfer.effectAllowed = 'move';
  emit('fr-drag-start', { frKey, epicLink, issueKey: row.issueKey });
}

function handleUpdateBO(bo: unknown, _release: unknown, field: string, value: unknown) {
  const row = bo as { issueKey: string; planningItemType?: string };
  emit('update-bo', { issueKey: row.issueKey, [field]: value });
  if (field === 'storyPoints' && row.planningItemType !== 'issue') {
    const points = normalizeStoryPoints(value);
    if (!storyPointsSavers.has(row.issueKey)) {
      storyPointsSavers.set(
          row.issueKey,
          debounce((v: number) => { void updateBOStoryPoints(row.issueKey, v); }, 250),
      );
    }
    storyPointsSavers.get(row.issueKey)!(points);
  }
}

function connectedEpicsForBO() {
  return [];
}

function isFrExpanded(issueKey: string): boolean {
  return expandedFrKeys.value.has(frLayoutKey(props.release.id, 'in', issueKey));
}

function setFrExpanded(issueKey: string, open: boolean) {
  const key = frLayoutKey(props.release.id, 'in', issueKey);
  const next = new Set(expandedFrKeys.value);
  if (open) next.add(key);
  else next.delete(key);
  expandedFrKeys.value = next;
}

function onFrToggle(e: Event, _release: unknown, bo: { issueKey: string }) {
  const el = e.target as HTMLDetailsElement | null;
  if (el) setFrExpanded(bo.issueKey, el.open);
}

function toggleFrDetails(
    _evt: MouseEvent,
    _release: unknown,
    bo: { issueKey: string },
) {
  setFrExpanded(bo.issueKey, !isFrExpanded(bo.issueKey));
}

function epicForLink(epicLink: string): Initiative | null {
  const key = String(epicLink || '');
  return props.release.initiatives?.find((i) => String(i.link) === key) ?? null;
}
</script>

<template>
  <div class="pi-backlog w-full">
    <details
        class="group w-full max-w-full overflow-hidden border border-gray-300"
        :open="inOpen"
        @toggle="inOpen = ($event.target as HTMLDetailsElement).open"
    >
      <BoSectionHeader
          title="Prioritized"
          :count="prioritiesIn.length"
          :is-global="viewModeIn === 'global'"
          :on-toggle="() => { viewModeIn = viewModeIn === 'global' ? 'byPi' : 'global' }"
      />
      <div class="w-full overflow-hidden px-2 pb-2 max-w-none">
        <template v-if="viewModeIn === 'global'">
          <BoRow
              v-for="bo in prioritiesIn"
              :key="bo.issueKey"
              :bo="bo"
              :release="release"
              mode="in"
              row-context="piBacklog"
              :details-open="isFrExpanded(bo.issueKey)"
              :onToggleIn="onFrToggle"
              :toggleBoDetails="toggleFrDetails"
              :onDragStart="handleFrDragStart"
              :handleUpdateBO="handleUpdateBO"
              :connectedEpicsForBO="connectedEpicsForBO"
              :themes="themes"
              :drivers="drivers"
              :fr-dependency-options="frDependencyOptionsFor(bo)"
              :fr-key="frKeyForBo(bo)"
          />
        </template>
        <template v-else>
          <PlanningBacklogEpicGroup
              v-for="grp in inGroups"
              :key="grp.link"
              :release="release"
              :releases="releases"
              :epic-link="grp.link"
              :epic-title="grp.title"
              :initiative="epicForLink(grp.link)"
              :details-open="isEpicExpanded(release.id, grp.link)"
              :fr-count="grp.items.length"
              :teams="teams"
              :resources="resources"
              :product-managers="productManagers"
              :all-initiatives="allInitiatives"
              row-context="piBacklog"
              @details-open-change="(open) => setEpicExpanded(release.id, grp.link, open)"
              @update-initiative="emit('update-initiative', $event)"
          >
            <BoRow
                v-for="bo in grp.items"
                :key="bo.issueKey"
                :bo="bo"
                :release="release"
                mode="in"
                row-context="piBacklog"
                :details-open="isFrExpanded(bo.issueKey)"
                :onToggleIn="onFrToggle"
                :toggleBoDetails="toggleFrDetails"
                :onDragStart="handleFrDragStart"
                :handleUpdateBO="handleUpdateBO"
                :connectedEpicsForBO="connectedEpicsForBO"
                :themes="themes"
                :drivers="drivers"
                :fr-dependency-options="frDependencyOptionsFor(bo)"
                :fr-key="frKeyForBo(bo)"
            />
          </PlanningBacklogEpicGroup>
        </template>
        <p v-if="!prioritiesIn.length" class="text-xs text-gray-500 italic px-2 py-2">
          No prioritized items for this release.
        </p>
      </div>
    </details>
  </div>
</template>
