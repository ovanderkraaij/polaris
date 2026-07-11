<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import type { FeatureRequest, Release } from '@/classes/businessObjects';
import { appColor } from '@/config/env';
import {
    PLANNING_EPIC_BORDER,
    PLANNING_EPIC_COLOR,
    PLANNING_EPIC_TINT_BG,
    PLANNING_FR_BORDER,
    PLANNING_FR_COLOR,
    PLANNING_FR_TINT_BG_ACTIVE,
    PLANNING_RELEASE_BAND_BORDER,
    PLANNING_RELEASE_BAND_COLOR,
    planningRowAccentColor,
    planningRowHoverBg,
} from '@/constants/planningItemColors';
import { fetchGanttReleaseBands, type GanttScheduleResponse } from '@/composables/useGanttApi';
import {
    getFrGanttRange,
    patchFrGanttAcrossReleases,
    type ReleaseBand,
} from '@/composables/useGanttWeeks';
import { processData } from '@/composables/processData';
import LoadingSpinner from '@/components/LoadingSpinner.vue';
import {
    compareYearWeek,
    getISOWeek,
    indexOfYearWeek,
    weekSpanInclusive,
    yearWeekKey,
    type YearWeek,
} from '@/utils/isoWeek';
import debounce from 'lodash.debounce';
import {
    createDebouncedSectionSaver,
    DEFAULT_TREE_WIDTH,
    filterGanttLayout,
    loadUiLayoutSection,
    type GanttUiLayout,
} from '@/composables/useUiLayoutPrefs';

const WEEK_COL_PX = 34;
const YEAR_COL_PX = 16;
const CHART_HEADER_H_PX = 36;
const ROW_H_RELEASE_PX = 40;
const ROW_H_DEFAULT_PX = 36;
const BAR_LABEL_MIN_PX = 40;
const BAR_LABEL_MAX_CHARS = 32;

type ChartColumn =
    | { kind: 'year'; year: number; key: string }
    | { kind: 'week'; week: YearWeek; weekIdx: number; key: string };

const MIN_TREE_WIDTH = 220;
const MAX_TREE_WIDTH = 520;

const props = defineProps<{
    releases: Release[];
}>();

const emit = defineEmits<{ (e: 'update-releases', value: Release[]): void }>();

const { saveData } = processData();

const savedGanttLayout = ref<GanttUiLayout>(loadUiLayoutSection('gantt'));
const saveGanttLayout = createDebouncedSectionSaver('gantt');

const loading = ref(false);
const error = ref('');
const schedule = ref<GanttScheduleResponse | null>(null);
const treeWidth = ref(savedGanttLayout.value.treeWidth || DEFAULT_TREE_WIDTH);
const selectedFrKey = ref<string | null>(null);
const hoveredRowId = ref<string | null>(null);
const expandedReleases = ref<Record<string, boolean>>({...savedGanttLayout.value.expandedReleases});
const treeScrollTop = ref(savedGanttLayout.value.treeScrollTop);
const chartScrollTop = ref(savedGanttLayout.value.chartScrollTop);
const chartScrollLeft = ref(savedGanttLayout.value.chartScrollLeft);
const treeScrollEl = ref<HTMLElement | null>(null);
const chartScrollEl = ref<HTMLElement | null>(null);
let scrollSyncLock = false;

type BarDragState = {
    issueKey: string;
    band: ReleaseBand;
    edge: 'in' | 'out';
    inIdx: number;
    outIdx: number;
};
const barDrag = ref<BarDragState | null>(null);

const debouncedSave = debounce(() => {
    void saveData();
}, 600);

type GanttRow = {
    id: string;
    kind: 'release' | 'epic' | 'fr';
    depth: number;
    releaseId: string;
    releaseTitle: string;
    epicLink?: string;
    issueKey?: string;
    label: string;
    band: ReleaseBand;
    barIn?: YearWeek;
    barOut?: YearWeek;
};

function dtoToBand(dto: GanttScheduleResponse['releases'][0]): ReleaseBand {
    return {
        title: dto.title,
        start: { year: dto.startYear, week: dto.startWeek },
        end: { year: dto.endYear, week: dto.endWeek },
        weeks: dto.weeks,
    };
}

const releaseBandsById = computed(() => {
    const map = new Map<string, ReleaseBand>();
    const rels = props.releases || [];
    const bands = schedule.value?.releases || [];
    rels.forEach((r, i) => {
        const dto = bands[i];
        if (dto) map.set(r.id, dtoToBand(dto));
    });
    return map;
});

const chartWeeks = computed<YearWeek[]>(() => {
    const cw = schedule.value?.chartWeeks || [];
    return cw.map((w) => ({ year: w.year, week: w.week }));
});

const chartColumns = computed<ChartColumn[]>(() => {
    const cols: ChartColumn[] = [];
    const weeks = chartWeeks.value;
    for (let i = 0; i < weeks.length; i++) {
        const w = weeks[i];
        const prev = weeks[i - 1];
        if (!prev || prev.year !== w.year) {
            cols.push({ kind: 'year', year: w.year, key: `year-${w.year}-at-${i}` });
        }
        cols.push({
            kind: 'week',
            week: w,
            weekIdx: i,
            key: yearWeekKey(w),
        });
    }
    return cols;
});

function colWidthPx(col: ChartColumn): number {
    return col.kind === 'year' ? YEAR_COL_PX : WEEK_COL_PX;
}

const chartWidthPx = computed(() =>
    chartColumns.value.reduce((sum, col) => sum + colWidthPx(col), 0)
);

function weekColumnLeftPx(weekIdx: number): number {
    let left = 0;
    for (const col of chartColumns.value) {
        if (col.kind === 'week' && col.weekIdx === weekIdx) return left;
        left += colWidthPx(col);
    }
    return left;
}

function pixelXToWeekIdx(x: number): number {
    let acc = 0;
    let lastWeekIdx = 0;
    for (const col of chartColumns.value) {
        const w = colWidthPx(col);
        if (col.kind === 'week') {
            if (x >= acc && x < acc + w) return col.weekIdx;
            lastWeekIdx = col.weekIdx;
        }
        acc += w;
    }
    return lastWeekIdx;
}

const todayWeek = computed(() => getISOWeek(new Date()));
const todayColumnIdx = computed(() =>
    indexOfYearWeek(chartWeeks.value, todayWeek.value)
);

const ganttRows = computed<GanttRow[]>(() => {
    const rows: GanttRow[] = [];
    for (const release of props.releases || []) {
        const band = releaseBandsById.value.get(release.id);
        if (!band) {
            rows.push({
                id: `rel-${release.id}`,
                kind: 'release',
                depth: 0,
                releaseId: release.id,
                releaseTitle: release.title || release.id,
                label: release.title || release.id,
                band: {
                    title: release.title,
                    start: { year: 0, week: 1 },
                    end: { year: 0, week: 1 },
                    weeks: [],
                },
            });
            continue;
        }

        rows.push({
            id: `rel-${release.id}`,
            kind: 'release',
            depth: 0,
            releaseId: release.id,
            releaseTitle: release.title || release.id,
            label: release.title || release.id,
            band,
        });

        if (expandedReleases.value[release.id] === false) continue;

        const epicMap = new Map<
            string,
            { title: string; frs: FeatureRequest[] }
        >();

        for (const pi of release.initiatives || []) {
            const epicLink = String(pi.link || '');
            if (!epicLink) continue;
            const frs = (pi.businessObjectives || []).filter(
                (bo) => bo.deliveredInRelease && bo.planningItemType !== 'issue'
            );
            if (!frs.length) continue;
            const title =
                pi.trackerTitle || pi.jiraTitle || pi.title || epicLink;
            epicMap.set(epicLink, { title, frs });
        }

        const epicEntries = [...epicMap.entries()].sort((a, b) =>
            a[1].title.localeCompare(b[1].title)
        );

        for (const [epicLink, group] of epicEntries) {
            let epicIn: YearWeek | undefined;
            let epicOut: YearWeek | undefined;

            for (const fr of group.frs) {
                const range = getFrGanttRange(fr, band);
                if (!epicIn || compareYearWeek(range.in, epicIn) < 0) epicIn = range.in;
                if (!epicOut || compareYearWeek(range.out, epicOut) > 0) epicOut = range.out;
            }

            rows.push({
                id: `epic-${release.id}-${epicLink}`,
                kind: 'epic',
                depth: 1,
                releaseId: release.id,
                releaseTitle: release.title || release.id,
                epicLink,
                label: `${epicLink} — ${group.title}`,
                band,
                barIn: epicIn,
                barOut: epicOut,
            });

            const sortedFrs = [...group.frs].sort((a, b) =>
                String(a.summary || a.issueKey).localeCompare(
                    String(b.summary || b.issueKey)
                )
            );

            for (const fr of sortedFrs) {
                const range = getFrGanttRange(fr, band);
                rows.push({
                    id: `fr-${release.id}-${fr.issueKey}`,
                    kind: 'fr',
                    depth: 2,
                    releaseId: release.id,
                    releaseTitle: release.title || release.id,
                    epicLink,
                    issueKey: String(fr.issueKey),
                    label: `${fr.issueKey} — ${fr.summary || fr.rTitle || ''}`,
                    band,
                    barIn: range.in,
                    barOut: range.out,
                });
            }
        }
    }
    return rows;
});

function barPixels(inYw: YearWeek | undefined, outYw: YearWeek | undefined) {
    if (!inYw || !outYw || !chartWeeks.value.length) {
        return { left: 0, width: 0 };
    }
    const startIdx = indexOfYearWeek(chartWeeks.value, inYw);
    const endIdx = indexOfYearWeek(chartWeeks.value, outYw);
    if (startIdx < 0 || endIdx < 0) return { left: 0, width: 0 };
    const left = weekColumnLeftPx(startIdx);
    const width = weekColumnLeftPx(endIdx) - left + WEEK_COL_PX;
    return { left, width };
}

function releaseBandPixels(band: ReleaseBand) {
    return barPixels(band.start, band.end);
}

function isRowHovered(row: GanttRow) {
    return hoveredRowId.value === row.id;
}

function isFrSelected(row: GanttRow) {
    return row.kind === 'fr' && selectedFrKey.value === row.issueKey;
}

function treeRowStyle(row: GanttRow): Record<string, string> {
    const hovered = isRowHovered(row);
    const selected = isFrSelected(row);
    let backgroundColor: string | undefined;
    if (selected) backgroundColor = PLANNING_FR_TINT_BG_ACTIVE;
    else if (hovered) backgroundColor = planningRowHoverBg(row.kind);
    else if (row.kind === 'epic') backgroundColor = PLANNING_EPIC_TINT_BG;

    return {
        paddingLeft: `${8 + row.depth * 16}px`,
        ...(backgroundColor ? { backgroundColor } : {}),
        borderLeft: `3px solid ${
            hovered || selected ? planningRowAccentColor(row.kind) : 'transparent'
        }`,
    };
}

function barLiftStyle(row: GanttRow): Record<string, string> {
    if (!isRowHovered(row)) return {};
    return {
        boxShadow: '0 2px 10px rgba(0, 0, 0, 0.18)',
        filter: 'brightness(1.04)',
    };
}

function clearRowHover() {
    hoveredRowId.value = null;
}

function rowHeightPx(kind: GanttRow['kind']): number {
    return kind === 'release' ? ROW_H_RELEASE_PX : ROW_H_DEFAULT_PX;
}

function capBarLabel(text: string, maxChars: number): string {
    const t = String(text || '').trim();
    if (t.length <= maxChars) return t;
    return `${t.slice(0, Math.max(1, maxChars - 1))}…`;
}

function barDisplayLabel(row: GanttRow, barWidthPx: number): string {
    const full = String(row.label || '').trim();
    if (!full) return '';
    if (barWidthPx < 56 && row.issueKey) {
        return capBarLabel(row.issueKey, 10);
    }
    if (barWidthPx < 56 && row.epicLink) {
        return capBarLabel(row.epicLink, 10);
    }
    const maxChars =
        barWidthPx < 72 ? 12 : barWidthPx < 110 ? 18 : BAR_LABEL_MAX_CHARS;
    return capBarLabel(full, maxChars);
}

function barLabelVisible(barWidthPx: number): boolean {
    return barWidthPx >= BAR_LABEL_MIN_PX;
}

async function loadSchedule() {
    const titles = (props.releases || []).map((r) => String(r.title || '').trim());
    if (!titles.length) {
        schedule.value = null;
        return;
    }
    loading.value = true;
    error.value = '';
    try {
        schedule.value = await fetchGanttReleaseBands(titles);
        const expanded: Record<string, boolean> = {};
        for (const r of props.releases || []) {
            expanded[r.id] = expandedReleases.value[r.id] !== false;
        }
        expandedReleases.value = expanded;
    } catch (e: unknown) {
        error.value = e instanceof Error ? e.message : 'Failed to load Gantt schedule';
        schedule.value = null;
    } finally {
        loading.value = false;
    }
}

function toggleRelease(releaseId: string) {
    expandedReleases.value = {
        ...expandedReleases.value,
        [releaseId]: !expandedReleases.value[releaseId],
    };
}

function selectFr(issueKey: string) {
    selectedFrKey.value = selectedFrKey.value === issueKey ? null : issueKey;
}

const selectedFrContext = computed(() => {
    const key = selectedFrKey.value;
    if (!key) return null;
    const row = ganttRows.value.find((r) => r.kind === 'fr' && r.issueKey === key);
    if (!row) return null;
    const band = row.band;
    const inIdx = indexOfYearWeek(band.weeks, row.barIn!);
    const outIdx = indexOfYearWeek(band.weeks, row.barOut!);
    return {
        issueKey: key,
        releaseId: row.releaseId,
        band,
        inIdx: Math.max(0, inIdx),
        outIdx: Math.max(0, outIdx),
        maxIdx: Math.max(0, band.weeks.length - 1),
    };
});

function applyFrRangeByIdx(
    issueKey: string,
    band: ReleaseBand,
    inIdx: number,
    outIdx: number,
    edge?: 'in' | 'out'
) {
    let i = Math.max(0, Math.min(inIdx, band.weeks.length - 1));
    let o = Math.max(0, Math.min(outIdx, band.weeks.length - 1));
    if (i > o) {
        if (edge === 'in') o = i;
        else if (edge === 'out') i = o;
        else [i, o] = [o, i];
    }
    const inn = band.weeks[i] || band.start;
    const out = band.weeks[o] || band.end;
    patchFrGanttAcrossReleases(props.releases, issueKey, inn, out);
    emit('update-releases', [...props.releases]);
    debouncedSave();
}

function onFrSliderChange(which: 'in' | 'out', raw: number) {
    const ctx = selectedFrContext.value;
    if (!ctx) return;
    let inIdx = ctx.inIdx;
    let outIdx = ctx.outIdx;
    if (which === 'in') inIdx = raw;
    else outIdx = raw;
    applyFrRangeByIdx(ctx.issueKey, ctx.band, inIdx, outIdx, which);
}

function clientXToBandWeekIdx(clientX: number, band: ReleaseBand): number {
    const chart = chartScrollEl.value;
    if (!chart || !band.weeks.length) return 0;
    const rect = chart.getBoundingClientRect();
    const x = clientX - rect.left + chart.scrollLeft;
    const globalIdx = pixelXToWeekIdx(x);
    const globalWeek = chartWeeks.value[globalIdx];
    let bandIdx = indexOfYearWeek(band.weeks, globalWeek);
    if (bandIdx < 0) {
        bandIdx =
            compareYearWeek(globalWeek, band.start) < 0
                ? 0
                : band.weeks.length - 1;
    }
    return bandIdx;
}

function onBarHandleStart(e: MouseEvent, row: GanttRow, edge: 'in' | 'out') {
    e.stopPropagation();
    e.preventDefault();
    if (!row.issueKey || !row.barIn || !row.barOut) return;
    selectedFrKey.value = row.issueKey;
    const inIdx = Math.max(0, indexOfYearWeek(row.band.weeks, row.barIn));
    const outIdx = Math.max(0, indexOfYearWeek(row.band.weeks, row.barOut));
    barDrag.value = {
        issueKey: row.issueKey,
        band: row.band,
        edge,
        inIdx,
        outIdx,
    };
    document.body.style.cursor = 'ew-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onBarHandleMove);
    window.addEventListener('mouseup', onBarHandleEnd);
}

function onBarHandleMove(e: MouseEvent) {
    const drag = barDrag.value;
    if (!drag) return;
    const idx = clientXToBandWeekIdx(e.clientX, drag.band);
    let inIdx = drag.inIdx;
    let outIdx = drag.outIdx;
    if (drag.edge === 'in') inIdx = idx;
    else outIdx = idx;
    applyFrRangeByIdx(drag.issueKey, drag.band, inIdx, outIdx, drag.edge);
    barDrag.value = { ...drag, inIdx, outIdx };
}

function onBarHandleEnd() {
    barDrag.value = null;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    window.removeEventListener('mousemove', onBarHandleMove);
    window.removeEventListener('mouseup', onBarHandleEnd);
}

/** Tree panel resize */
let resizing = false;
let resizeStartX = 0;
let resizeStartW = 0;

function onResizeStart(e: MouseEvent) {
    resizing = true;
    resizeStartX = e.clientX;
    resizeStartW = treeWidth.value;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onResizeMove);
    window.addEventListener('mouseup', onResizeEnd);
}

function onResizeMove(e: MouseEvent) {
    if (!resizing) return;
    const delta = e.clientX - resizeStartX;
    treeWidth.value = Math.min(
        MAX_TREE_WIDTH,
        Math.max(MIN_TREE_WIDTH, resizeStartW + delta)
    );
}

function onResizeEnd() {
    resizing = false;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    window.removeEventListener('mousemove', onResizeMove);
    window.removeEventListener('mouseup', onResizeEnd);
}

function snapshotGanttLayout(): GanttUiLayout {
    return {
        treeWidth: treeWidth.value,
        expandedReleases: {...expandedReleases.value},
        treeScrollTop: treeScrollTop.value,
        chartScrollTop: chartScrollTop.value,
        chartScrollLeft: chartScrollLeft.value,
    };
}

function persistGanttLayout() {
    saveGanttLayout(snapshotGanttLayout());
}

function restoreGanttScroll() {
    if (treeScrollEl.value) treeScrollEl.value.scrollTop = treeScrollTop.value;
    if (chartScrollEl.value) {
        chartScrollEl.value.scrollTop = chartScrollTop.value;
        chartScrollEl.value.scrollLeft = chartScrollLeft.value;
    }
}

function syncScrollFromTree() {
    if (scrollSyncLock || !treeScrollEl.value || !chartScrollEl.value) return;
    scrollSyncLock = true;
    chartScrollEl.value.scrollTop = treeScrollEl.value.scrollTop;
    treeScrollTop.value = treeScrollEl.value.scrollTop;
    chartScrollTop.value = chartScrollEl.value.scrollTop;
    requestAnimationFrame(() => {
        scrollSyncLock = false;
    });
}

function syncScrollFromChart() {
    if (scrollSyncLock || !treeScrollEl.value || !chartScrollEl.value) return;
    scrollSyncLock = true;
    treeScrollEl.value.scrollTop = chartScrollEl.value.scrollTop;
    treeScrollTop.value = treeScrollEl.value.scrollTop;
    chartScrollTop.value = chartScrollEl.value.scrollTop;
    chartScrollLeft.value = chartScrollEl.value.scrollLeft;
    requestAnimationFrame(() => {
        scrollSyncLock = false;
    });
}

onMounted(() => {
    const releaseIds = (props.releases || []).map((r) => r.id);
    const filtered = filterGanttLayout(savedGanttLayout.value, releaseIds);
    expandedReleases.value = {...filtered.expandedReleases};
    treeWidth.value = filtered.treeWidth || DEFAULT_TREE_WIDTH;
    treeScrollTop.value = filtered.treeScrollTop;
    chartScrollTop.value = filtered.chartScrollTop;
    chartScrollLeft.value = filtered.chartScrollLeft;
    void loadSchedule().then(() => nextTick(restoreGanttScroll));
});

watch([treeWidth, expandedReleases, treeScrollTop, chartScrollTop, chartScrollLeft], persistGanttLayout, {deep: true});

watch(
    () => (props.releases || []).map((r) => r.title).join('|'),
    () => {
        void loadSchedule();
    }
);
</script>

<template>
  <div class="space-y-3">
    <div class="flex flex-wrap items-center gap-3">
      <h2 class="text-lg font-semibold text-gray-900">Roadmap</h2>
      <button
          type="button"
          class="ml-auto px-3 py-1.5 text-sm rounded text-white shadow disabled:opacity-50"
          :style="{ backgroundColor: appColor }"
          :disabled="loading"
          @click="loadSchedule"
      >
        Refresh
      </button>
    </div>

    <p v-if="error" class="text-sm text-red-600">{{ error }}</p>

    <LoadingSpinner :visible="loading" overlay label="Loading release milestones…" />

    <div
        v-if="!loading && schedule"
        class="rounded border border-gray-200 bg-white shadow-sm overflow-hidden"
    >
      <div
          class="flex min-h-[420px]"
          @mouseleave="clearRowHover"
      >
        <!-- Left tree -->
        <div
            class="shrink-0 border-r border-gray-200 bg-gray-50 flex flex-col overflow-hidden"
            :style="{ width: treeWidth + 'px' }"
        >
          <div
              class="sticky top-0 z-10 px-3 flex items-center text-xs font-bold uppercase tracking-wide text-gray-600 border-b border-gray-200 bg-gray-100 shrink-0"
              :style="{ height: CHART_HEADER_H_PX + 'px' }"
          >
            Release / Epic / FR
          </div>
          <div
              ref="treeScrollEl"
              class="overflow-y-auto flex-1"
              @scroll="syncScrollFromTree"
          >
            <div
                v-for="row in ganttRows"
                :key="row.id"
                class="flex items-center gap-1 px-2 border-b border-gray-100 text-sm shrink-0 transition-colors duration-100"
                :class="{
                  'bg-gray-100': row.kind === 'release' && !isRowHovered(row),
                  'font-semibold': row.kind === 'release',
                  'cursor-pointer': row.kind === 'fr',
                }"
                :style="{ ...treeRowStyle(row), height: rowHeightPx(row.kind) + 'px' }"
                @mouseenter="hoveredRowId = row.id"
                @click="row.kind === 'fr' && row.issueKey && selectFr(row.issueKey)"
            >
              <button
                  v-if="row.kind === 'release'"
                  type="button"
                  class="w-4 shrink-0 text-gray-500 text-xs"
                  @click.stop="toggleRelease(row.releaseId)"
              >
                {{ expandedReleases[row.releaseId] !== false ? '▾' : '▸' }}
              </button>
              <img
                  v-if="row.kind === 'epic'"
                  src="/images/epic.png"
                  alt=""
                  class="w-3.5 h-3.5 shrink-0 opacity-70"
              />
              <img
                  v-if="row.kind === 'fr'"
                  src="/images/new_feature.png"
                  alt=""
                  class="w-3.5 h-3.5 shrink-0 opacity-70"
              />
              <span
                  class="truncate"
                  :class="{
                    'font-semibold text-gray-900': isRowHovered(row) || isFrSelected(row),
                    'text-gray-800': row.kind === 'release' && !isRowHovered(row),
                  }"
                  :title="row.label"
              >{{ row.label }}</span>
            </div>
          </div>
        </div>

        <!-- Resize handle -->
        <div
            class="w-1.5 shrink-0 cursor-col-resize bg-gray-200 hover:bg-gray-300 transition-colors"
            @mousedown="onResizeStart"
        />

        <!-- Right timeline -->
        <div
            ref="chartScrollEl"
            class="flex-1 overflow-auto"
            @scroll="syncScrollFromChart"
        >
          <div class="relative" :style="{ minWidth: chartWidthPx + 'px' }">
            <!-- Week header (+ thin year dividers) -->
            <div
                class="sticky top-0 z-20 flex border-b border-gray-300 bg-white shadow-sm shrink-0"
                :style="{ height: CHART_HEADER_H_PX + 'px' }"
            >
              <template v-for="col in chartColumns" :key="'hdr-' + col.key">
                <div
                    v-if="col.kind === 'year'"
                    class="shrink-0 flex items-center justify-center border-r border-gray-200 bg-gray-50"
                    :style="{ width: YEAR_COL_PX + 'px', height: CHART_HEADER_H_PX + 'px' }"
                >
                  <span
                      class="text-[9px] font-bold text-gray-600 tracking-wide select-none"
                      style="writing-mode: vertical-rl; transform: rotate(180deg);"
                  >{{ col.year }}</span>
                </div>
                <div
                    v-else
                    class="shrink-0 flex items-center justify-center text-[10px] text-gray-700 border-r border-gray-100 font-bold tabular-nums"
                    :style="{ width: WEEK_COL_PX + 'px', height: CHART_HEADER_H_PX + 'px' }"
                    :class="{ 'bg-gray-50/60': col.weekIdx === 0 }"
                >
                  W{{ col.week.week }}
                </div>
              </template>
            </div>

            <!-- Today marker -->
            <div
                v-if="todayColumnIdx >= 0"
                class="absolute top-0 bottom-0 w-0.5 z-10 pointer-events-none opacity-70"
                :style="{
                  left: (weekColumnLeftPx(todayColumnIdx) + WEEK_COL_PX / 2) + 'px',
                  backgroundColor: appColor,
                }"
            />

            <!-- Rows -->
            <div
                v-for="row in ganttRows"
                :key="'chart-' + row.id"
                class="relative border-b border-gray-100 transition-colors duration-100"
                :style="{ height: rowHeightPx(row.kind) + 'px' }"
                @mouseenter="hoveredRowId = row.id"
            >
              <!-- Row hover band -->
              <div
                  v-if="isRowHovered(row)"
                  class="absolute inset-0 pointer-events-none z-[1]"
                  :style="{
                    backgroundColor: planningRowHoverBg(row.kind),
                    borderLeft: `3px solid ${planningRowAccentColor(row.kind)}`,
                  }"
              />

              <!-- Week grid lines (+ year dividers) -->
              <div class="absolute inset-0 flex pointer-events-none">
                <template v-for="col in chartColumns" :key="'grid-' + row.id + col.key">
                  <div
                      v-if="col.kind === 'year'"
                      class="shrink-0 h-full border-r border-gray-200 bg-gray-100/70"
                      :style="{ width: YEAR_COL_PX + 'px' }"
                  />
                  <div
                      v-else
                      class="shrink-0 border-r border-gray-50 h-full"
                      :class="{ 'bg-gray-50/40': col.weekIdx === 0 }"
                      :style="{ width: WEEK_COL_PX + 'px' }"
                  />
                </template>
              </div>

              <!-- Release band shading + centered label -->
              <div
                  v-if="row.kind === 'release'"
                  class="absolute top-1 bottom-1 rounded-sm border z-[2] flex items-center justify-center overflow-hidden pointer-events-none transition-shadow duration-100"
                  :style="{
                    left: releaseBandPixels(row.band).left + 'px',
                    width: releaseBandPixels(row.band).width + 'px',
                    backgroundColor: PLANNING_RELEASE_BAND_COLOR,
                    borderColor: PLANNING_RELEASE_BAND_BORDER,
                    ...barLiftStyle(row),
                  }"
              >
                <span
                    v-if="releaseBandPixels(row.band).width >= 48"
                    class="truncate max-w-full px-2 text-xs font-semibold text-gray-400 select-none"
                    :title="row.releaseTitle"
                >{{ row.releaseTitle }}</span>
              </div>

              <!-- Epic bar + capped label -->
              <div
                  v-if="row.kind === 'epic' && row.barIn && row.barOut"
                  class="absolute top-2 bottom-2 rounded shadow-sm opacity-95 z-[2] flex items-center justify-center overflow-hidden pointer-events-none transition-shadow duration-100"
                  :style="{
                    left: barPixels(row.barIn, row.barOut).left + 'px',
                    width: barPixels(row.barIn, row.barOut).width + 'px',
                    backgroundColor: PLANNING_EPIC_COLOR,
                    border: `1px solid ${PLANNING_EPIC_BORDER}`,
                    ...barLiftStyle(row),
                  }"
              >
                <span
                    v-if="barLabelVisible(barPixels(row.barIn, row.barOut).width)"
                    class="truncate max-w-full px-1.5 text-[10px] font-semibold text-white/90 select-none"
                    :title="row.label"
                >{{ barDisplayLabel(row, barPixels(row.barIn, row.barOut).width) }}</span>
              </div>

              <!-- FR bar with drag handles -->
              <div
                  v-if="row.kind === 'fr' && row.barIn && row.barOut"
                  class="absolute top-2.5 bottom-2.5 group z-[2] transition-shadow duration-100"
                  :class="{ 'z-10': selectedFrKey === row.issueKey || barDrag?.issueKey === row.issueKey }"
                  :style="{
                    left: barPixels(row.barIn, row.barOut).left + 'px',
                    width: barPixels(row.barIn, row.barOut).width + 'px',
                  }"
                  @click.stop="row.issueKey && selectFr(row.issueKey)"
              >
                <div
                    class="relative h-full rounded shadow-sm border border-white/40 flex items-center justify-center overflow-hidden transition-shadow duration-100"
                    :style="{
                      backgroundColor: PLANNING_FR_COLOR,
                      borderColor: PLANNING_FR_BORDER,
                      ...(selectedFrKey === row.issueKey
                          ? { boxShadow: `0 0 0 2px ${PLANNING_FR_BORDER}` }
                          : isRowHovered(row)
                              ? barLiftStyle(row)
                              : {}),
                    }"
                >
                  <span
                      v-if="barLabelVisible(barPixels(row.barIn, row.barOut).width)"
                      class="truncate max-w-full px-3 text-[10px] font-semibold text-white/90 select-none pointer-events-none"
                      :title="row.label"
                  >{{ barDisplayLabel(row, barPixels(row.barIn, row.barOut).width) }}</span>
                </div>
                <div
                    class="absolute left-0 top-0 bottom-0 w-2.5 rounded-l cursor-ew-resize flex items-center justify-center bg-white/90 border-r border-gray-300/80 opacity-0 group-hover:opacity-100 transition-opacity"
                    :class="{ 'opacity-100': selectedFrKey === row.issueKey || barDrag?.issueKey === row.issueKey }"
                    title="Drag to set in week"
                    @mousedown="onBarHandleStart($event, row, 'in')"
                >
                  <span class="w-0.5 h-3 rounded-full bg-gray-500" />
                </div>
                <div
                    class="absolute right-0 top-0 bottom-0 w-2.5 rounded-r cursor-ew-resize flex items-center justify-center bg-white/90 border-l border-gray-300/80 opacity-0 group-hover:opacity-100 transition-opacity"
                    :class="{ 'opacity-100': selectedFrKey === row.issueKey || barDrag?.issueKey === row.issueKey }"
                    title="Drag to set out week"
                    @mousedown="onBarHandleStart($event, row, 'out')"
                >
                  <span class="w-0.5 h-3 rounded-full bg-gray-500" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- FR week sliders -->
      <div
          v-if="selectedFrContext"
          class="border-t border-gray-200 bg-gray-50 px-4 py-3"
      >
        <p class="text-xs font-semibold text-gray-700 mb-2">
          FR {{ selectedFrContext.issueKey }} — week range in
          <span class="font-bold">{{ selectedFrContext.band.title }}</span>
          ({{ weekSpanInclusive(selectedFrContext.band.start, selectedFrContext.band.end) }} weeks)
        </p>
        <div class="flex flex-wrap items-center gap-6 text-sm">
          <label class="flex items-center gap-2">
            <span class="text-gray-600 w-14">In week</span>
            <input
                type="range"
                :min="0"
                :max="selectedFrContext.maxIdx"
                :value="selectedFrContext.inIdx"
                class="w-48"
                @input="onFrSliderChange('in', Number(($event.target as HTMLInputElement).value))"
            />
            <span class="tabular-nums text-gray-800 font-medium">
              {{
                selectedFrContext.band.weeks[selectedFrContext.inIdx]
                    ? `W${selectedFrContext.band.weeks[selectedFrContext.inIdx].week}`
                    : '—'
              }}
            </span>
          </label>
          <label class="flex items-center gap-2">
            <span class="text-gray-600 w-14">Out week</span>
            <input
                type="range"
                :min="0"
                :max="selectedFrContext.maxIdx"
                :value="selectedFrContext.outIdx"
                class="w-48"
                @input="onFrSliderChange('out', Number(($event.target as HTMLInputElement).value))"
            />
            <span class="tabular-nums text-gray-800 font-medium">
              {{
                selectedFrContext.band.weeks[selectedFrContext.outIdx]
                    ? `W${selectedFrContext.band.weeks[selectedFrContext.outIdx].week}`
                    : '—'
              }}
            </span>
          </label>
        </div>
      </div>
    </div>

    <p
        v-else-if="!loading && !(props.releases || []).length"
        class="text-sm text-gray-500 text-center py-8"
    >
      No releases on the roadmap.
    </p>
  </div>
</template>
