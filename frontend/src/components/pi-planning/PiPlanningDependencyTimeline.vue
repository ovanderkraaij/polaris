<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { PiPlanWeekColumn, PiSprintColumn } from '@/composables/useCapacity';
import { MIN_PI_DEPS_WEEK_COL_WIDTH } from '@/composables/usePiPlanningBoard';
import {
    countPiSchedulingConflicts,
    type PiDependencyEdge,
    type PiTimelineRow,
} from '@/composables/usePiPlanningDependencies';
import {
    clearPiDepTimelineLines,
    piDepTimelineAnchorId,
    repositionPiDepTimelineLines,
    schedulePiDepTimelineRedraw,
} from '@/composables/usePiPlanningDependencyLines';
import { PLANNING_FR_COLOR } from '@/constants/planningItemColors';

const props = defineProps<{
    rows: PiTimelineRow[];
    edges: PiDependencyEdge[];
    sprintColumns: PiSprintColumn[];
    planWeeks: PiPlanWeekColumn[];
    labelWidth: number;
    chartWidth: number;
}>();

const emit = defineEmits<{
    'resize-label-start': [event: MouseEvent];
    'resize-chart-start': [event: MouseEvent];
}>();

const ROW_H_PX = 30;
const SPRINT_HEADER_H_PX = 22;
const WEEK_HEADER_H_PX = 14;
const HEADER_H_PX = SPRINT_HEADER_H_PX + WEEK_HEADER_H_PX;
const BAR_H_PX = 18;
const BAR_INSET_PX = 2;

const labelsScrollRef = ref<HTMLElement | null>(null);
const chartScrollRef = ref<HTMLElement | null>(null);
const chartPaneRef = ref<HTMLElement | null>(null);
const availableChartWidth = ref(0);
let scrollSyncLock = false;

const weekCount = computed(() => Math.max(props.planWeeks.length, 1));

const minChartWidth = computed(() =>
    Math.max(
        MIN_PI_DEPS_WEEK_COL_WIDTH * weekCount.value,
        200,
    ),
);

const chartInnerWidth = computed(() => {
    const explicit = props.chartWidth > 0 ? props.chartWidth : 0;
    const fill = Math.max(availableChartWidth.value, minChartWidth.value);
    if (explicit > 0) return Math.max(explicit, minChartWidth.value);
    return fill;
});

const bodyHeight = computed(() => HEADER_H_PX + props.rows.length * ROW_H_PX);

const chartGridStyle = computed(() => ({
    gridTemplateColumns: `repeat(${weekCount.value}, minmax(0, 1fr))`,
}));

const conflictCount = computed(() => countPiSchedulingConflicts(props.edges));

function sprintHeaderColumn(col: PiSprintColumn): string {
    let weekOffset = 0;
    for (const c of props.sprintColumns) {
        if (c.sprintIdx === col.sprintIdx) break;
        weekOffset += c.weeks.length;
    }
    return `${weekOffset + 1} / span ${col.weeks.length}`;
}

function barGridStyle(row: PiTimelineRow): Record<string, string> {
    const start = row.startWeekIdx + 1;
    const span = Math.max(1, row.endWeekIdx - row.startWeekIdx + 1);
    return {
        gridColumn: `${start} / span ${span}`,
    };
}

function scheduleRedraw() {
    nextTick(() => schedulePiDepTimelineRedraw(props.edges));
}

function syncScrollFromChart() {
    if (scrollSyncLock || !labelsScrollRef.value || !chartScrollRef.value) return;
    scrollSyncLock = true;
    labelsScrollRef.value.scrollTop = chartScrollRef.value.scrollTop;
    repositionPiDepTimelineLines();
    requestAnimationFrame(() => {
        scrollSyncLock = false;
    });
}

function syncScrollFromLabels() {
    if (scrollSyncLock || !labelsScrollRef.value || !chartScrollRef.value) return;
    scrollSyncLock = true;
    chartScrollRef.value.scrollTop = labelsScrollRef.value.scrollTop;
    repositionPiDepTimelineLines();
    requestAnimationFrame(() => {
        scrollSyncLock = false;
    });
}

let resizeObserver: ResizeObserver | null = null;

watch(
    () => [props.rows, props.edges, props.planWeeks.length, chartInnerWidth.value],
    scheduleRedraw,
    { deep: true },
);

onMounted(() => {
    if (chartPaneRef.value) {
        resizeObserver = new ResizeObserver(() => {
            if (chartPaneRef.value) {
                availableChartWidth.value = chartPaneRef.value.clientWidth;
            }
            repositionPiDepTimelineLines();
        });
        resizeObserver.observe(chartPaneRef.value);
        availableChartWidth.value = chartPaneRef.value.clientWidth;
    }
    scheduleRedraw();
});

onBeforeUnmount(() => {
    resizeObserver?.disconnect();
    resizeObserver = null;
    clearPiDepTimelineLines();
});

defineExpose({
    getChartInnerWidth: () => chartInnerWidth.value,
});
</script>

<template>
  <div class="pi-deps-timeline flex flex-col h-full min-h-0 rounded-lg border border-gray-200 bg-white overflow-hidden">
    <div class="flex items-center justify-between gap-2 px-3 py-2 border-b border-gray-200 bg-gray-50 shrink-0">
      <div>
        <h3 class="text-sm font-bold text-gray-900">Dependency timeline</h3>
        <p class="text-[11px] text-gray-500">
          Linked FRs across teams
          <span v-if="conflictCount" class="text-red-600 font-semibold">
            · {{ conflictCount }} scheduling conflict{{ conflictCount === 1 ? '' : 's' }}
          </span>
        </p>
      </div>
      <span class="text-[11px] text-gray-500 shrink-0">
        {{ rows.length }} row{{ rows.length === 1 ? '' : 's' }}
        · {{ edges.length }} link{{ edges.length === 1 ? '' : 's' }}
      </span>
    </div>

    <p
        v-if="!rows.length"
        class="text-xs text-gray-500 italic px-3 py-6"
    >
      Add dependencies between feature requests and place them on team sprints to see the overview.
    </p>

    <div v-else class="deps-body flex flex-1 min-h-0">
      <!-- Label pane -->
      <div
          class="deps-labels shrink-0 flex flex-col min-h-0 border-r border-gray-200 bg-white"
          :style="{ width: labelWidth + 'px' }"
      >
        <div
            class="shrink-0 px-2 flex items-center border-b border-gray-200 bg-gray-50 text-[10px] font-bold text-gray-600"
            :style="{ height: HEADER_H_PX + 'px' }"
        >
          Team · FR
        </div>
        <div
            ref="labelsScrollRef"
            class="flex-1 min-h-0 overflow-y-auto overflow-x-hidden"
            @scroll.passive="syncScrollFromLabels"
        >
          <div
              v-for="row in rows"
              :key="row.rowId"
              class="px-2 flex items-center gap-1 min-w-0 border-b border-gray-100 text-[10px] text-gray-800"
              :style="{ height: ROW_H_PX + 'px' }"
              :title="`[${row.issueKey}] ${row.title}`"
          >
            <span class="font-semibold text-gray-500 shrink-0">{{ row.teamLabel }}</span>
            <span class="truncate">{{ row.title }}</span>
          </div>
        </div>
      </div>

      <!-- Label / chart split resize -->
      <div
          class="deps-split-resize w-1.5 shrink-0 cursor-col-resize flex items-center justify-center hover:bg-gray-200/80 transition-colors group/split"
          @mousedown.prevent="emit('resize-label-start', $event)"
          aria-label="Resize label column"
      >
        <div class="w-[3px] h-8 rounded bg-gray-400/50 group-hover/split:bg-gray-500/70" />
      </div>

      <!-- Week chart pane -->
      <div ref="chartPaneRef" class="deps-chart-pane flex-1 min-w-0 flex min-h-0 relative">
        <div
            id="pi-dep-timeline-chart"
            ref="chartScrollRef"
            class="flex-1 min-w-0 min-h-0 overflow-auto"
            @scroll.passive="syncScrollFromChart"
        >
          <div
              class="relative"
              :style="{ width: chartInnerWidth + 'px', height: bodyHeight + 'px', minWidth: '100%' }"
          >
            <!-- Sprint group headers -->
            <div
                class="grid border-b border-gray-200 bg-gray-50 text-[10px] font-bold text-gray-600 sticky top-0 z-[2]"
                :style="{ ...chartGridStyle, height: SPRINT_HEADER_H_PX + 'px' }"
            >
              <div
                  v-for="col in sprintColumns"
                  :key="'sprint-hdr-' + col.sprintIdx"
                  class="flex items-center justify-center border-l border-gray-100 first:border-l-0"
                  :style="{ gridColumn: sprintHeaderColumn(col) }"
                  v-tippy="col.endDateTooltip || undefined"
              >
                <span>S{{ col.sprintIdx + 1 }}</span>
              </div>
            </div>

            <!-- Week sub-headers -->
            <div
                class="grid border-b border-gray-200 bg-gray-50/90 text-[9px] font-semibold text-gray-500 sticky z-[1]"
                :style="{ ...chartGridStyle, top: SPRINT_HEADER_H_PX + 'px', height: WEEK_HEADER_H_PX + 'px' }"
            >
              <div
                  v-for="w in planWeeks"
                  :key="'week-hdr-' + w.weekIdx"
                  class="flex items-center justify-center border-l border-gray-100 first:border-l-0"
              >
                W{{ w.week }}
              </div>
            </div>

            <div
                v-for="row in rows"
                :key="row.rowId"
                class="grid border-b border-gray-100"
                :style="{ ...chartGridStyle, height: ROW_H_PX + 'px' }"
            >
              <div
                  class="relative rounded-sm border self-center mx-0.5"
                  :style="{
                    ...barGridStyle(row),
                    height: BAR_H_PX + 'px',
                    marginTop: (ROW_H_PX - BAR_H_PX) / 2 + 'px',
                    marginBottom: (ROW_H_PX - BAR_H_PX) / 2 + 'px',
                    backgroundColor: PLANNING_FR_COLOR + '33',
                    borderColor: PLANNING_FR_COLOR,
                  }"
              >
                <span
                    :id="piDepTimelineAnchorId(row.frKey, row.teamId, 'in')"
                    class="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-3 pointer-events-none"
                    aria-hidden="true"
                />
                <span
                    :id="piDepTimelineAnchorId(row.frKey, row.teamId, 'out')"
                    class="absolute right-0 top-1/2 -translate-y-1/2 w-1 h-3 pointer-events-none"
                    aria-hidden="true"
                />
              </div>
            </div>
          </div>
        </div>

        <!-- Chart width extend resize -->
        <div
            class="deps-chart-resize absolute inset-y-0 -right-1 w-2 flex items-center justify-center cursor-col-resize z-10 group/chart-resize"
            @mousedown.prevent="emit('resize-chart-start', $event)"
            aria-label="Resize chart width"
        >
          <div class="h-8 w-[3px] rounded bg-gray-400/40 group-hover/chart-resize:bg-gray-500/70" />
        </div>
      </div>
    </div>
  </div>
</template>
