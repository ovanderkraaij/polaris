<script setup lang="ts">
import { computed, reactive, watch } from 'vue';
import draggable from 'vuedraggable';
import type { PiPlanningRisk, PiPlanningRoamStatus, PiPlanningState, Team } from '@/classes/businessObjects';
import PiPlanningRiskChip from '@/components/pi-planning/PiPlanningRiskChip.vue';
import {
    ROAM_QUADRANTS,
    getRoamInboxRisks,
    getRoamQuadrantRisks,
    teamDisplayLabel,
} from '@/composables/usePiPlanningBoard';

const props = defineProps<{
  piState: PiPlanningState;
  planTeams: Team[];
  inboxWidth: number;
  boardHeight: number;
  minInboxWidth: number;
}>();

const emit = defineEmits<{
  'set-roam': [riskId: string, roam: PiPlanningRoamStatus | null];
  'resize-inbox-start': [event: MouseEvent];
  'resize-height-start': [event: MouseEvent];
}>();

const ROAM_DRAG_GROUP = { name: 'roam-risks', pull: true, put: true };

type RoamChangeEvent = {
  added?: { element: PiPlanningRisk; newIndex: number };
};

const lists = reactive({
  inbox: [] as PiPlanningRisk[],
  resolved: [] as PiPlanningRisk[],
  owned: [] as PiPlanningRisk[],
  accepted: [] as PiPlanningRisk[],
  mitigated: [] as PiPlanningRisk[],
});

const teamLabelById = computed(() => {
  const m = new Map<string, string>();
  for (const t of props.planTeams) {
    m.set(t.id, teamDisplayLabel(t));
  }
  return m;
});

function teamLabel(risk: PiPlanningRisk): string {
  return teamLabelById.value.get(risk.teamId) || risk.teamId;
}

function refreshLists() {
  lists.inbox = getRoamInboxRisks(props.piState);
  lists.resolved = getRoamQuadrantRisks(props.piState, 'resolved');
  lists.owned = getRoamQuadrantRisks(props.piState, 'owned');
  lists.accepted = getRoamQuadrantRisks(props.piState, 'accepted');
  lists.mitigated = getRoamQuadrantRisks(props.piState, 'mitigated');
}

watch(
  () => props.piState.risks,
  refreshLists,
  { deep: true, immediate: true },
);

function onZoneChange(event: RoamChangeEvent, roam: PiPlanningRoamStatus | null) {
  if (!event.added) return;
  emit('set-roam', event.added.element.id, roam);
}

function listForQuadrant(id: PiPlanningRoamStatus): PiPlanningRisk[] {
  return lists[id];
}
</script>

<template>
  <section class="pi-roam-board rounded-lg border border-gray-300 bg-white p-4">
    <header class="flex flex-wrap items-center justify-between gap-2 mb-3 shrink-0">
      <div>
        <h3 class="text-sm font-bold text-gray-900">ROAM Board</h3>
        <p class="text-xs text-gray-500 mt-0.5">
          Drag risks from the inbox into Resolved, Owned, Accepted, or Mitigated.
        </p>
      </div>
      <span class="text-xs text-gray-600 tabular-nums">
        {{ lists.inbox.length }} in inbox
      </span>
    </header>

    <div
        class="pi-roam-body flex items-stretch gap-3 min-h-0 min-w-0"
        :style="{ height: boardHeight + 'px' }"
    >
      <!-- Inbox column (like Backlog) -->
      <section
          class="pi-roam-inbox shrink-0 flex flex-col rounded-lg bg-gray-100 p-4 relative group/inbox h-full min-h-0"
          :style="{ width: inboxWidth + 'px', minWidth: minInboxWidth + 'px' }"
      >
        <div
            class="absolute inset-y-0 -right-1 w-2 flex items-center justify-center opacity-0 group-hover/inbox:opacity-100 transition-opacity cursor-col-resize z-20 select-none"
            @mousedown.prevent="emit('resize-inbox-start', $event)"
            aria-label="Resize ROAM inbox width"
        >
          <div class="h-8 w-[6px] rounded bg-gray-400/60" />
        </div>
        <div
            class="absolute inset-x-0 -bottom-1 h-2 flex items-center justify-center opacity-0 group-hover/inbox:opacity-100 transition-opacity cursor-row-resize z-20 select-none"
            @mousedown.prevent="emit('resize-height-start', $event)"
            aria-label="Resize ROAM board height"
        >
          <div class="w-10 h-1 rounded bg-gray-400/60" />
        </div>

        <header class="mb-3 shrink-0">
          <h3 class="text-sm font-bold text-gray-900">Inbox</h3>
          <p class="text-xs text-gray-500 mt-0.5">
            Unclassified risks from all teams
          </p>
        </header>

        <div class="relative flex-1 min-h-0 overflow-y-auto">
          <p
              v-if="!lists.inbox.length"
              class="text-xs text-gray-400 italic"
          >
            No risks waiting for ROAM. Add risks in a team row, or they appear here when unclassified.
          </p>
          <draggable
              v-model="lists.inbox"
              :group="ROAM_DRAG_GROUP"
              item-key="id"
              :animation="150"
              :empty-insert-threshold="36"
              ghost-class="roam-risk-ghost"
              chosen-class="roam-risk-chosen"
              drag-class="roam-risk-drag"
              class="flex flex-wrap gap-2 min-h-[3rem] relative z-[1]"
              @change="(e: RoamChangeEvent) => onZoneChange(e, null)"
          >
            <template #item="{ element: risk }">
              <PiPlanningRiskChip
                  :risk="risk"
                  :team-label="teamLabel(risk)"
                  on-board
                  compact
              />
            </template>
          </draggable>
        </div>
      </section>

      <!-- ROAM quadrants -->
      <section class="pi-roam-quadrants flex-1 min-w-0 grid grid-cols-2 grid-rows-2 gap-3 h-full min-h-0">
        <div
            v-for="quad in ROAM_QUADRANTS"
            :key="quad.id"
            class="rounded-md border p-3 min-h-0 flex flex-col overflow-hidden"
            :class="[quad.bgClass, quad.borderClass]"
        >
          <div class="text-xs font-bold text-gray-800 mb-2 shrink-0">{{ quad.label }}</div>
          <div class="relative flex-1 min-h-0 overflow-y-auto">
            <p
                v-if="!listForQuadrant(quad.id).length"
                class="text-[11px] text-gray-400 italic"
            >
              Drop risks here
            </p>
            <draggable
                v-model="lists[quad.id]"
                :group="ROAM_DRAG_GROUP"
                item-key="id"
                :animation="150"
                :empty-insert-threshold="36"
                ghost-class="roam-risk-ghost"
                chosen-class="roam-risk-chosen"
                drag-class="roam-risk-drag"
                class="space-y-2 min-h-[3rem] relative z-[1]"
                @change="(e: RoamChangeEvent) => onZoneChange(e, quad.id)"
            >
              <template #item="{ element: risk }">
                <PiPlanningRiskChip
                    :risk="risk"
                    :team-label="teamLabel(risk)"
                    on-board
                />
              </template>
            </draggable>
          </div>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
:deep(.roam-risk-ghost) {
  opacity: 0.45;
}

:deep(.roam-risk-chosen) {
  cursor: grabbing;
}

:deep(.roam-risk-drag) {
  cursor: grabbing;
}

:deep(.sortable-chosen) {
  cursor: grabbing;
}

:deep(.sortable-drag) {
  cursor: grabbing;
}
</style>
