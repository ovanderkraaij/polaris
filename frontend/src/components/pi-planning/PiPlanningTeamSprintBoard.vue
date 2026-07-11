<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { PiPlanningState, Release, ResourcePlan, Team } from '@/classes/businessObjects';
import type { PiPlanWeekColumn, PiSprintColumn } from '@/composables/useCapacity';
import type { PiPlanningSprintColumn1Mode } from '@/composables/useUiLayoutPrefs';
import PiPlanningFrWeekBar from '@/components/pi-planning/PiPlanningFrWeekBar.vue';
import PiPlanningCatalogPills from '@/components/pi-planning/PiPlanningCatalogPills.vue';
import { countTeamSprintAssignments } from '@/composables/usePiPlanningSprintAssignments';
import {
  buildSprintBoardRowsForTeam,
  buildWeekCapacityBalancesForTeam,
  sprintFrBusinessValue,
  sprintFrTitle,
  type SprintBoardRow,
} from '@/composables/usePiPlanningSprints';
import { normalizeFrDependencyIds } from '@/composables/usePiPlanningDependencies';
import { isPiFrDependencyLinesOn } from '@/composables/usePiPlanningDependencyLines';
import { domains as programCatalog } from '@/constants/domains';
import { themes as themeCatalog } from '@/constants/themes';
import { teamPlanningRowStyle } from '@/constants/planningItemColors';

const CATALOG_COL = 'minmax(5rem, 7rem)';

const props = defineProps<{
  team: Team;
  release: Release;
  resourcePlan?: ResourcePlan;
  sprintColumns: PiSprintColumn[];
  planWeeks: PiPlanWeekColumn[];
  sprintByFr: PiPlanningState['sprintByFr'];
  sprintIdxUnit?: PiPlanningState['sprintIdxUnit'];
  dropHover: { teamId: string; weekIdx: number } | null;
  collapsed: boolean;
  column1Mode: PiPlanningSprintColumn1Mode;
  embedded?: boolean;
}>();

const emit = defineEmits<{
  'toggle-collapse': [];
  'toggle-column1': [];
  'drag-over': [teamId: string, weekIdx: number, event: DragEvent];
  'drag-leave': [];
  drop: [teamId: string, weekIdx: number, event: DragEvent];
  'clear-fr': [frKey: string, teamId: string];
  'toggle-fr-dependencies': [frKey: string];
  'open-distribution': [frKey: string, teamId: string];
  'resize-week-range': [frKey: string, teamId: string, startWeekIdx: number, endWeekIdx: number];
}>();

const rows = computed(() =>
  buildSprintBoardRowsForTeam(
    props.release,
    props.sprintByFr,
    props.team.id,
    props.sprintIdxUnit,
  ),
);

const assignedCount = computed(() =>
  countTeamSprintAssignments(props.sprintByFr, props.team.id, props.sprintIdxUnit),
);

const weekBalances = computed(() =>
  buildWeekCapacityBalancesForTeam(
    props.resourcePlan,
    props.team,
    props.release,
    props.sprintByFr,
    props.planWeeks,
    props.sprintIdxUnit,
  ),
);

const column1Label = computed(() =>
  props.column1Mode === 'programs' ? 'Program' : 'Themes',
);

const weekGridStyle = computed(() => ({
  gridTemplateColumns: `${CATALOG_COL} repeat(${Math.max(props.planWeeks.length, 1)}, minmax(0, 1fr))`,
  width: '100%',
  minWidth: 0,
}));

const weekCount = computed(() => Math.max(props.planWeeks.length, 1));

function balanceFor(weekIdx: number): { fe: number; be: number } {
  return weekBalances.value.find((b) => b.weekIdx === weekIdx) ?? { fe: 0, be: 0 };
}

function balanceColor(value: number): string {
  return value < 0 ? 'text-red-600' : 'text-gray-900';
}

function formatBalance(value: number): string {
  if (value > 0) return `+${value}`;
  return String(value);
}

function cellHover(weekIdx: number): boolean {
  return (
    props.dropHover?.teamId === props.team.id && props.dropHover?.weekIdx === weekIdx
  );
}

function onDragOver(weekIdx: number, e: DragEvent) {
  emit('drag-over', props.team.id, weekIdx, e);
}

function onDrop(weekIdx: number, e: DragEvent) {
  emit('drop', props.team.id, weekIdx, e);
}

function clearFr(frKey: string) {
  emit('clear-fr', frKey, props.team.id);
}

function frHasDependencies(bo: Record<string, unknown>): boolean {
  return normalizeFrDependencyIds(bo.dependencies).length > 0;
}

function frDependencyLinesOn(frKey: string, bo: Record<string, unknown>): boolean {
  return isPiFrDependencyLinesOn(frKey, bo.dependency_visible === true);
}

function sprintHeaderColumn(col: PiSprintColumn): string {
  let weekOffset = 0;
  for (const c of props.sprintColumns) {
    if (c.sprintIdx === col.sprintIdx) break;
    weekOffset += c.weeks.length;
  }
  return `${weekOffset + 2} / span ${col.weeks.length}`;
}

function barStyle(row: SprintBoardRow): Record<string, string> {
  const n = weekCount.value;
  const span = row.endWeekIdx - row.startWeekIdx + 1;
  return {
    left: `calc(7rem + ${row.startWeekIdx} * ((100% - 7rem) / ${n}))`,
    width: `calc(${span} * ((100% - 7rem) / ${n}))`,
  };
}

type BarResizeState = {
  frKey: string;
  edge: 'in' | 'out';
  startWeekIdx: number;
  endWeekIdx: number;
  rowEl: HTMLElement;
};

const barResize = ref<BarResizeState | null>(null);

function weekIdxFromClientX(rowEl: HTMLElement, clientX: number): number {
  const rect = rowEl.getBoundingClientRect();
  const catalogPx = 7 * 16;
  const trackLeft = rect.left + catalogPx;
  const trackWidth = Math.max(1, rect.width - catalogPx);
  const ratio = (clientX - trackLeft) / trackWidth;
  return Math.max(0, Math.min(weekCount.value - 1, Math.floor(ratio * weekCount.value)));
}

function onBarResizeStart(row: SprintBoardRow, edge: 'in' | 'out', e: MouseEvent) {
  const rowEl = (e.currentTarget as HTMLElement).closest('.fr-week-row') as HTMLElement | null;
  if (!rowEl) return;
  barResize.value = {
    frKey: row.frKey,
    edge,
    startWeekIdx: row.startWeekIdx,
    endWeekIdx: row.endWeekIdx,
    rowEl,
  };
  document.body.style.cursor = 'ew-resize';
  document.body.style.userSelect = 'none';
  window.addEventListener('mousemove', onBarResizeMove);
  window.addEventListener('mouseup', onBarResizeEnd);
}

function onBarResizeMove(e: MouseEvent) {
  const drag = barResize.value;
  if (!drag) return;
  const idx = weekIdxFromClientX(drag.rowEl, e.clientX);
  let start = drag.startWeekIdx;
  let end = drag.endWeekIdx;
  if (drag.edge === 'in') start = idx;
  else end = idx;
  if (start > end) {
    if (drag.edge === 'in') end = start;
    else start = end;
  }
  emit('resize-week-range', drag.frKey, props.team.id, start, end);
  barResize.value = { ...drag, startWeekIdx: start, endWeekIdx: end };
}

function onBarResizeEnd() {
  barResize.value = null;
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
  window.removeEventListener('mousemove', onBarResizeMove);
  window.removeEventListener('mouseup', onBarResizeEnd);
}

onBeforeUnmount(() => {
  window.removeEventListener('mousemove', onBarResizeMove);
  window.removeEventListener('mouseup', onBarResizeEnd);
});
</script>

<template>
  <div class="team-sprint-board w-full min-w-0" :class="embedded ? '' : 'mb-4 last:mb-1'">
    <button
        v-if="!embedded"
        type="button"
        class="w-full flex items-center justify-between gap-2 px-2 py-2 rounded-t-md border border-b-0 border-gray-300 text-left hover:brightness-[0.98]"
        :class="collapsed ? 'rounded-b-md border-b' : ''"
        :style="teamPlanningRowStyle()"
        @click="emit('toggle-collapse')"
    >
      <span class="text-sm font-bold text-gray-900 truncate">
        Sprint plan · {{ team.label }}
      </span>
      <span class="text-xs text-gray-600 shrink-0 flex items-center gap-2">
        {{ assignedCount }} FR{{ assignedCount === 1 ? '' : 's' }}
        <span aria-hidden="true">{{ collapsed ? '▸' : '▾' }}</span>
      </span>
    </button>

    <div
        v-if="embedded || !collapsed"
        class="border border-gray-300 bg-white/50 overflow-hidden w-full min-w-0"
        :class="embedded ? 'rounded-md' : 'rounded-b-md'"
    >
      <!-- Sprint group headers -->
      <div class="grid border-b border-gray-300 bg-gray-50" :style="weekGridStyle">
        <div class="border-r border-gray-200" />
        <div
            v-for="col in sprintColumns"
            :key="`${team.id}-sprint-hdr-${col.sprintIdx}`"
            class="px-1 py-1.5 text-center text-xs font-bold text-gray-700 border-l border-gray-200 min-w-0"
            :style="{ gridColumn: sprintHeaderColumn(col) }"
            v-tippy="col.endDateTooltip || undefined"
        >
          S{{ col.sprintIdx + 1 }}
          <div class="text-[10px] font-normal text-gray-500 truncate">
            {{ col.weekLabel }}
          </div>
        </div>
      </div>

      <!-- Week sub-headers -->
      <div class="grid border-b border-gray-300 bg-gray-50/80" :style="weekGridStyle">
        <div class="px-1 py-1 border-r border-gray-200 flex items-center min-w-0">
          <button
              type="button"
              class="w-full text-left px-1 py-1 text-xs font-semibold text-gray-600 hover:text-gray-900 hover:bg-gray-100/80 rounded flex items-center justify-between gap-1 min-w-0"
              title="Click to switch Themes / Program"
              @click="emit('toggle-column1')"
          >
            <span class="truncate">{{ column1Label }}</span>
            <span class="text-[10px] text-gray-400 shrink-0" aria-hidden="true">⇄</span>
          </button>
        </div>
        <div
            v-for="w in planWeeks"
            :key="`${team.id}-week-hdr-${w.weekIdx}`"
            class="px-0.5 py-1 text-center text-[10px] font-semibold text-gray-500 border-l border-gray-200 min-w-0"
        >
          W{{ w.week }}
        </div>
      </div>

      <div v-if="!rows.length" class="grid min-h-[3.5rem]" :style="weekGridStyle">
        <div class="px-2 py-4 text-[11px] text-gray-400 italic leading-snug border-r border-gray-100">
          Drop FRs here
        </div>
        <div
            v-for="w in planWeeks"
            :key="'empty-' + team.id + w.weekIdx"
            class="border-l border-dashed border-gray-200 min-h-[3.5rem] transition-colors"
            :class="cellHover(w.weekIdx) ? 'bg-green-50' : 'bg-white/40'"
            @dragover="onDragOver(w.weekIdx, $event)"
            @dragleave="emit('drag-leave')"
            @drop="onDrop(w.weekIdx, $event)"
        />
      </div>

      <div
          v-for="row in rows"
          :key="row.frKey"
          class="fr-week-row relative grid border-b border-gray-100 min-h-[2.5rem]"
          :style="weekGridStyle"
      >
        <div class="px-2 py-1 border-r border-gray-100 min-w-0 flex items-center z-[1]">
          <PiPlanningCatalogPills
              v-if="column1Mode === 'themes'"
              :values="row.themeValues"
              :catalog="themeCatalog"
          />
          <PiPlanningCatalogPills
              v-else
              :values="row.programValues"
              :catalog="programCatalog"
          />
        </div>
        <div
            v-for="w in planWeeks"
            :key="row.frKey + '-cell-' + w.weekIdx"
            class="border-l border-gray-200 min-h-[2.5rem] transition-colors min-w-0"
            :class="cellHover(w.weekIdx) ? 'bg-green-50' : 'bg-white/30'"
            @dragover="onDragOver(w.weekIdx, $event)"
            @dragleave="emit('drag-leave')"
            @drop="onDrop(w.weekIdx, $event)"
        />
        <div
            class="absolute top-1 bottom-1 z-[2] pointer-events-none px-0.5"
            :style="barStyle(row)"
        >
          <PiPlanningFrWeekBar
              class="pointer-events-auto h-full"
              :fr-key="row.frKey"
              :team-id="team.id"
              :issue-key="String(row.bo.issueKey || '')"
              :epic-link="String(row.bo.initiativeLink || '')"
              :title="sprintFrTitle(row.bo)"
              :business-value="sprintFrBusinessValue(row.bo)"
              :start-week-idx="row.startWeekIdx"
              :end-week-idx="row.endWeekIdx"
              :has-custom-distribution="row.hasCustomDistribution"
              :planning-item-type="row.bo.planningItemType as 'featureRequest' | 'issue' | undefined"
              :has-dependencies="frHasDependencies(row.bo)"
              :dependency-lines-on="frDependencyLinesOn(row.frKey, row.bo)"
              @open-distribution="emit('open-distribution', row.frKey, team.id)"
              @toggle-dependencies="emit('toggle-fr-dependencies', row.frKey)"
              @remove="clearFr(row.frKey)"
              @drag-end="emit('drag-leave')"
              @resize-start="(edge, e) => onBarResizeStart(row, edge, e)"
          />
        </div>
      </div>

      <div
          v-if="planWeeks.length"
          class="grid border-t-2 border-gray-300 bg-gray-50 font-semibold text-[10px]"
          :style="weekGridStyle"
      >
        <div
            class="px-2 py-1.5 text-xs text-gray-600 border-r border-gray-200 flex items-center"
            title="Net capacity minus planned FR effort (evenly spread across bar weeks)"
        >
          Balance
        </div>
        <div
            v-for="w in planWeeks"
            :key="'bal-' + team.id + w.weekIdx"
            class="grid grid-cols-2 border-l border-gray-200 min-w-0"
        >
          <div
              class="px-0.5 py-1.5 text-center border-r border-gray-200 tabular-nums"
              :class="balanceColor(balanceFor(w.weekIdx).fe)"
              title="FE balance (net capacity − planned)"
          >
            FE {{ formatBalance(balanceFor(w.weekIdx).fe) }}
          </div>
          <div
              class="px-0.5 py-1.5 text-center tabular-nums"
              :class="balanceColor(balanceFor(w.weekIdx).be)"
              title="BE balance (net capacity − planned)"
          >
            BE {{ formatBalance(balanceFor(w.weekIdx).be) }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
