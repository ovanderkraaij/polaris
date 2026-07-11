<template>
  <!-- Backdrop (clicking outside closes the modal) -->
  <div
      class="fixed inset-0 z-[9999] bg-black/40 flex items-center justify-center"
      @click.self="requestClose"
  >
    <div
        ref="modalCaptureEl"
        class="bg-white rounded-lg shadow-xl w-[820px] max-w-[95vw] p-5 relative"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pi-modal-title"
    >
      <!-- Close -->
      <button
          class="absolute top-2 right-3 text-gray-400 hover:text-black text-2xl leading-none"
          @click="requestClose"
          aria-label="Close"
      >
        &times;
      </button>

      <!-- Mode toggle (appears only when pooled budget with >1 members) -->
      <button
          v-if="isTrulyCombined"
      class="absolute top-2 right-12 text-xs px-2 py-1 rounded border bg-white/90 hover:bg-gray-50 shadow-sm flex items-center gap-1"
      @click="toggleMode"
      :title="mode === 'individual' ? ($t ? $t('Switch to combined view') : 'Switch to combined view') : ($t ? $t('Switch to individual view') : 'Switch to individual view')"
      aria-label="Toggle view mode"
      >
      <span v-if="mode === 'individual'" class="inline-block">{{ $t ? $t('PI') : 'Individual' }}</span>
      <span v-else class="inline-block">{{ $t ? $t('Combined') : 'Combined' }}</span>
      </button>

      <!-- Header -->
      <header class="mb-4 pr-16">
        <h2 id="pi-modal-title" class="text-lg font-semibold truncate mb-2" data-capture-title>
          <a
              :href="trackerIssueUrl(piLink)"
              target="_blank"
              rel="noopener"
              class="hover:underline"
          >
            {{ piLink }}: {{ headerTitle }}
          </a>
        </h2>

        <!-- Mode-aware header metrics -->
        <template v-if="mode === 'combined' && isTrulyCombined">  <!-- CHANGED: use isTrulyCombined -->
          <p class="text-sm text-gray-700">
            <span class="font-medium">{{ $t ? $t('Shared budget') : 'Combined budget' }}:</span>
            <span class="ml-1">{{ fmt(aggregatedBudget) }}</span>

            <span class="mx-2">·</span>
            <span class="font-medium">{{ $t ? $t('Spent (all combined)') : 'Combined spent' }}:</span>
            <span class="ml-1">{{ fmt(aggregatedSpent) }}</span>

            <span class="mx-2">·</span>
            <span class="font-medium">{{ $t ? $t('Future') : 'Combined future' }}:</span>
            <span class="ml-1">{{ fmt(aggregatedFuture) }}</span>

            <span class="mx-2">·</span>
            <span class="font-medium">{{ $t ? $t('Remaining') : 'Combined left' }}:</span>
            <span :class="aggregatedRemaining < 0 ? 'text-red-600 font-semibold ml-1' : 'ml-1'">
              {{ fmt(aggregatedRemaining) }}
            </span>
          </p>
        </template>
        <template v-else>
          <p class="text-sm text-gray-500">
            {{ $t ? $t('Individual budget') : 'Individual budget:' }}
            <span class="font-medium">{{ fmt(individualBudget) }}</span>

            <span v-if="individualSpent > 0" class="ml-3">
              {{ $t ? $t('Historical spent') : 'Historical spent:' }}
              <span class="font-medium">{{ fmt(individualSpent) }}</span>
            </span>

            <span class="ml-3">
              {{ $t ? $t('Future spend') : 'Future spend:' }}
              <span class="font-medium">{{ fmt(individualFuture) }}</span>
            </span>

            <span class="ml-3">
              {{ $t ? $t('Remaining') : 'Remaining:' }}
              <span :class="individualRemaining < 0 ? 'text-red-600 font-semibold' : ''">{{ fmt(individualRemaining) }}</span>
            </span>
          </p>
        </template>
      </header>

      <!-- Timeline + Pie in one row -->
      <section class="mb-6">
        <div class="grid grid-cols-1 md:grid-cols-4 gap-4 items-stretch">
          <!-- Timeline (3/4) -->
          <div class="md:col-span-3">
            <h3 class="text-sm font-semibold mb-2">
              {{ $t ? $t('Burndown (Remaining budget over time)') : 'Burndown (Remaining budget over time)' }}
            </h3>

            <div v-if="points.length >= 1" class="relative" ref="timelineEl">
              <svg
                  :viewBox="`0 0 ${svgW} ${svgH}`"
                  :width="svgW"
                  :height="svgH"
                  role="img"
                  aria-label="PI burndown chart"
              >
                <!-- axes background -->
                <rect x="0" y="0" :width="svgW" :height="svgH" fill="white"/>
                <!-- plot area frame -->
                <rect :x="padL" :y="padT" :width="plotW" :height="plotH" fill="#fafafa" stroke="#e5e7eb"/>
                <!-- zero baseline -->
                <line :x1="padL" :x2="padL + plotW" :y1="yScale(0)" :y2="yScale(0)" stroke="#9ca3af"
                      stroke-dasharray="4 4"/>

                <!-- gridlines -->
                <g v-for="(t, i) in yTicks" :key="`yt-${i}`">
                  <line :x1="padL" :x2="padL + plotW" :y1="yScale(t)" :y2="yScale(t)" stroke="#e5e7eb"/>
                  <text :x="padL - 6" :y="yScale(t) + 4" text-anchor="end" font-size="10" fill="#6b7280">
                    {{ fmt(t) }}
                  </text>
                </g>

                <!-- positive segment -->
                <polyline
                    v-if="polylinePos.length > 0"
                    :points="polylinePos"
                    fill="none"
                    stroke="#2563eb"
                    stroke-width="2"
                    stroke-linejoin="round"
                    stroke-linecap="round"
                />
                <!-- negative segment -->
                <polyline
                    v-if="polylineNeg.length > 0"
                    :points="polylineNeg"
                    fill="none"
                    stroke="#ef4444"
                    stroke-width="2"
                    stroke-linejoin="round"
                    stroke-linecap="round"
                    stroke-dasharray="6 4"
                />

                <!-- points + hover hitboxes -->
                <g v-for="(p, idx) in pointsPx" :key="`pt-${idx}`">
                  <circle
                      :cx="p.x"
                      :cy="p.y"
                      r="10"
                      fill="transparent"
                      @mouseenter="hoverIndex = idx"
                      @mouseleave="hoverIndex = null"
                  />
                  <circle
                      :cx="p.x"
                      :cy="p.y"
                      r="3.5"
                      :fill="p.raw.remaining < 0 ? '#ef4444' : '#2563eb'"
                      stroke="white"
                      stroke-width="1"
                  />
                </g>

                <!-- x labels -->
                <g v-for="(p, idx) in pointsPx" :key="`xl-${idx}`">
                  <text :x="p.x" :y="padT + plotH + 16" text-anchor="middle" font-size="10" fill="#374151">
                    {{ p.raw.label }}
                  </text>
                </g>
              </svg>

              <!-- timeline tooltip -->
              <div
                  v-if="hoverIndex !== null"
                  class="pointer-events-none absolute rounded-md border border-gray-200 bg-white px-2 py-1 shadow text-xs"
                  :style="tooltipStyle"
              >
                <div class="font-semibold">{{ points[hoverIndex].label }}</div>
                <div>
                  {{ $t ? $t('Remaining') : 'Remaining:' }}
                  <span :class="points[hoverIndex].remaining < 0 ? 'text-red-600 font-medium' : ''">
                    {{ fmt(points[hoverIndex].remaining) }}
                  </span>
                </div>
                <div>{{ $t ? $t('Total consumed') : 'Total consumed:' }} {{ fmt(points[hoverIndex].consumed) }}</div>
                <div v-if="points[hoverIndex].remaining < 0" class="text-red-600">
                  {{ $t ? $t('Over budget by') : 'Over budget by' }} {{ fmt(-points[hoverIndex].remaining) }}
                </div>
              </div>
            </div>

            <p v-else class="text-sm text-gray-500">
              {{ $t ? $t('Not enough data to render the burndown.') : 'Not enough data to render the burndown.' }}
            </p>
          </div>

          <!-- Pie (1/4) -->
          <div class="md:col-span-1 flex flex-col items-center justify-center">
            <h3 class="text-sm font-semibold mb-2">
              {{ $t ? $t('Effort breakdown') : 'Effort breakdown' }}
            </h3>

            <div v-if="hasHistoryForMode" class="relative inline-block">
              <svg
                  :width="140"
                  :height="140"
                  viewBox="0 0 140 140"
                  role="img"
                  aria-label="Historical effort breakdown pie"
                  @mouseleave="pieHover = null"
              >
                <g>
                  <path
                      v-for="(s, i) in pieSlices"
                      :key="s.key"
                      :d="s.d"
                      :fill="s.color"
                      class="cursor-pointer transition-opacity"
                      :opacity="pieHover === null || pieHover === i ? 1 : 0.5"
                      @mouseenter="pieHover = i"
                      @mousemove="onPieMove"
                  />
                </g>
              </svg>

              <!-- pie tooltip -->
              <div
                  v-if="pieHover !== null"
                  class="pointer-events-none absolute z-10 rounded-md border border-gray-200 bg-white px-2 py-1 shadow text-xs"
                  :style="pieTipStyle"
              >
                <div class="font-semibold">{{ pieSlices[pieHover].label }}</div>
                <div>
                  {{ fmt(Math.round(pieSlices[pieHover].value / 3600)) }}&nbsp;h ·
                  {{ fmtPercent(pieSlices[pieHover].percent) }}
                </div>
              </div>
            </div>
            <p v-else class="text-sm text-gray-500">
              {{ $t ? $t('No historical effort cache available.') : 'No historical effort cache available.' }}
            </p>
          </div>
        </div>
      </section>

      <!-- Combined members (collapsible), only when grouped budget is active -->
      <section class="mb-6">
        <h3 class="text-sm font-semibold mb-2 cp">
          {{ isCombinedMode
            ? ($t ? $t('Combined budget') : 'Combined budget')
            : ($t ? $t('Individual budget') : 'Individual budget') }}
          <span v-if="isCombinedMode" class="text-gray-500 font-normal">({{ tableMembers.length }})</span>
        </h3>

        <div class="overflow-auto max-h-[10vh] md:max-h-[15vh]" data-scroll-capture>
          <table class="w-full text-sm">
            <thead>
            <tr class="text-left text-gray-600 border-b">
              <th class="py-2 pr-2 w-[36px] sticky top-0 z-10 bg-gray-50 cp"></th>
              <th class="py-2 pr-2 sticky top-0 z-10 bg-gray-50 cp">{{ $t ? $t('PI Key') : 'PI Key' }}</th>
              <th class="py-2 pr-2 sticky top-0 z-10 bg-gray-50 cp">{{ $t ? $t('Title') : 'Title' }}</th>
              <th class="py-2 pr-2 text-right sticky top-0 z-10 bg-gray-50 cp">{{ $t ? $t('Budget') : 'Budget' }}</th>
              <th class="py-2 pr-2 text-right sticky top-0 z-10 bg-gray-50 cp">{{ $t ? $t('Spent') : 'Spent' }}</th>
              <th class="py-2 pr-2 text-right sticky top-0 z-10 bg-gray-50 cp">FE</th>
              <th class="py-2 pr-2 text-right sticky top-0 z-10 bg-gray-50 cp">BE</th>
              <th class="py-2 pr-2 text-right sticky top-0 z-10 bg-gray-50 cp">
                {{ $t ? $t('Remaining') : 'Remaining' }}
              </th>
            </tr>
            </thead>

            <tbody>
            <tr v-for="m in tableMembers" :key="m.key" class="border-b last:border-b-0">
              <!-- "this" badge shows only in combined mode -->
              <td class="py-1.5 pr-2 text-center">
          <span
              v-if="showThisBadge(m)"
              class="inline-block text-[10px] ml-1 px-1 py-0.5 rounded bg-blue-100 text-blue-700 cp"
          >
            {{ $t ? $t('this') : 'this' }}
          </span>
              </td>

              <td class="py-1.5 pr-2 cp">
                <a :href="trackerIssueUrl(m.key)" target="_blank" rel="noopener"
                   class="hover:underline">{{ m.key }}</a>
              </td>
              <td class="py-1.5 pr-2 truncate cp">{{ m.title }}</td>
              <td class="py-1.5 pr-2 text-right tabular-nums cp">{{ fmt(m.budget) }}</td>
              <td class="py-1.5 pr-2 text-right tabular-nums cp">{{ fmt(m.spent) }}</td>
              <td class="py-1.5 pr-2 text-right tabular-nums cp">{{ fmt(m.front) }}</td>
              <td class="py-1.5 pr-2 text-right tabular-nums cp">{{ fmt(m.back) }}</td>
              <td
                  class="py-1.5 pr-2 text-right tabular-nums cp"
                  :class="remainingFor(m) < 0 ? 'text-red-600 font-semibold' : ''"
              >
                {{ fmt(remainingFor(m)) }}
              </td>
            </tr>
            </tbody>

            <tfoot>
            <tr class="border-t font-semibold">
              <td class="py-2 pr-2 sticky bottom-0 z-10 bg-gray-50 cp" ></td>
              <td class="py-2 pr-2 sticky bottom-0 z-10 bg-gray-50 cp" colspan="2">
                {{ $t ? $t('Total') : 'Total' }}
              </td>
              <td class="py-2 pr-2 text-right tabular-nums sticky bottom-0 z-10 bg-gray-50 cp">
                {{ fmt(tableTotals.budget) }}
              </td>
              <td class="py-2 pr-2 text-right tabular-nums sticky bottom-0 z-10 bg-gray-50 cp">
                {{ fmt(tableTotals.spent) }}
              </td>
              <td class="py-2 pr-2 text-right tabular-nums sticky bottom-0 z-10 bg-gray-50 cp">
                {{ fmt(tableTotals.front) }}
              </td>
              <td class="py-2 pr-2 text-right tabular-nums sticky bottom-0 z-10 bg-gray-50 cp">
                {{ fmt(tableTotals.back) }}
              </td>
              <td
                  class="py-2 pr-2 text-right tabular-nums sticky bottom-0 z-10 bg-gray-50 cp"
                  :class="tableTotalsRemaining < 0 ? 'text-red-600 font-semibold' : ''"
              >
                {{ fmt(tableTotalsRemaining) }}
              </td>
            </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <!-- Where spent (history; from timeSpent buckets if present) -->
      <section>
        <h3 class="text-sm font-semibold mb-2 cp">
          Current effort spent
        </h3>

        <div v-if="hasHistoryForMode" class="overflow-auto max-h-[10vh] md:max-h-[17.1vh]" data-scroll-capture>
          <table class="min-w-[560px] w-full text-sm">
            <thead>
            <tr class="text-left text-gray-600 border-b">
              <th class="py-2 pr-2 w-8 sticky top-0 z-10 bg-gray-50 cp"></th>
              <th class="py-2 pr-2 sticky top-0 z-10 bg-gray-50 cp">{{ $t ? $t('Category') : 'Category' }}</th>
              <th class="py-2 pr-2 text-right sticky top-0 z-10 bg-gray-50 cp">{{ $t ? $t('Hours') : 'Hours' }}</th>
              <th class="py-2 pr-2 text-right sticky top-0 z-10 bg-gray-50 cp">{{ $t ? $t('Days') : 'Days' }}</th>
            </tr>
            </thead>
            <tbody>
            <tr v-for="r in rows" :key="r.key" class="border-b last:border-b-0">
              <!-- rounded color square (legend inline) -->
              <td class="py-1.5 pr-2 text-center">
                  <span
                      class="inline-block w-3 h-3 rounded-sm"
                      :style="{ background: colorForBucket(r.key) }"
                  ></span>
              </td>
              <td class="py-1.5 pr-2 cp">{{ r.label }}</td>
              <td class="py-1.5 pr-2 text-right cp">{{ fmt(Math.round((r.seconds || 0) / 3600)) }}</td>
              <td class="py-1.5 pr-2 text-right cp">
                {{ fmtD((r.seconds || 0) / 3600 / 8) }}
              </td>
            </tr>

            <!-- Fallback when there is historic total but no per-bucket breakdown -->
            <tr v-if="rows.length === 0" class="border-b last:border-b-0 text-gray-600">
              <td class="py-1.5 pr-2 text-center cp">
                <span class="inline-block w-3 h-3 rounded-sm bg-gray-300 cp"></span>
              </td>
              <td class="py-1.5 pr-2 cp">{{ $t ? $t('Total (no breakdown)') : 'Total (no breakdown)' }}</td>
              <td class="py-1.5 pr-2 text-right cp">{{ fmt(historyTotalHours) }}</td>
              <td class="py-1.5 pr-2 text-right cp">{{ fmtD(historyTotalHours / 8) }}</td>
            </tr>
            </tbody>

            <tfoot>
            <tr class="border-t font-semibold">
              <td class="py-2 pr-2 sticky bottom-0 z-10 bg-gray-50 cp"></td>
              <td class="py-2 pr-2 sticky bottom-0 z-10 bg-gray-50 cp">{{ $t ? $t('Total') : 'Total' }}</td>
              <td class="py-2 pr-2 text-right sticky bottom-0 z-10 bg-gray-50 cp">{{ fmt(historyTotalHours) }}</td>
              <td class="py-2 pr-2 text-right sticky bottom-0 z-10 bg-gray-50 cp">{{ fmtD(historyTotalHours / 8) }}</td>
            </tr>
            </tfoot>
          </table>
        </div>

        <p v-else class="text-sm text-gray-500">
          {{ $t ? $t('No historical effort cache available.') : 'No historical effort cache available.' }}
        </p>
      </section>
      <div class="mt-5 pt-3 border-t flex items-center justify-center gap-2">
        <button
            @click="captureAndDownloadModal"
            class="px-3 py-2 bg-gray-700 hover:bg-gray-800 text-xs font-bold text-white rounded w-[100px] uppercase shadow-lg"
            data-hide-on-capture
        >
          {{ $t ? $t('Image') : 'Image' }}
        </button>

        <!-- NEW: Excel export -->
        <button
            @click="exportExcel"
            class="px-3 py-2 bg-white text-xs font-bold text-brand border border-brand rounded w-[100px] uppercase shadow-sm"
            title="Download Excel"
            data-hide-on-capture
        >
          {{ $t ? $t('Excel') : 'Excel' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * PiOverviewModal — mode-aware (Individual ↔ Combined)
 * - Toggle near the close button switches what the header/timeline/buckets represent.
 * - Combined mode uses pooled budget and sums consumption across all PIs in the same budget lane.
 * - IMPORTANT: "Combined" UI shows only when isTrulyCombined (i.e., >1 PI share the lane).
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";
import html2canvas from 'html2canvas'
// Budget helpers
import {getGroupStats, groupMembersByJiraKey, keyOf, normBid} from "@/composables/useBudget";

import * as XLSX from 'xlsx';
import { trackerIssueUrl } from '@/config/env';

/* ────────────────────────────────────────────────────────────────────────────
   Props & Emits
   ──────────────────────────────────────────────────────────────────────────── */
const props = defineProps<{
  locale?: string;
  open?: boolean;
  piLink: string;
  title?: string;
  releases: any[];
  allInitiatives?: any[]; // optional: broader pool
  getEffort: (r: any, link: string) => { fe: number; be: number; teams: Set<string> };
  getCapacity: (r: any, teams: Set<string>) => { capFe: number; capBe: number };
  getSharedBudget: (link: string) => number; // legacy; used in individual if desired
  getHistoric?: (link: string) => { totalSeconds: number; meta?: any } | null;
  getHistoricBreakdown: (link: string) => {
    spendSeconds?: Record<string, number>;
    buckets?: Record<string, number>;
    byType?: Record<string, number>;
    types?: Record<string, number>;
    included?: { spendSeconds?: Record<string, number> };
    meta?: any;
  } | null;
}>();
const emit = defineEmits<{ (e: "close"): void; (e: "update:open", v: boolean): void }>();
// UI should treat as combined only when > 1
const isTrulyCombined = computed(() => currentBudgetId.value !== '0' && memberCount.value > 1);


function requestClose() {
  emit("update:open", false);
  emit("close");
}

/* ────────────────────────────────────────────────────────────────────────────
   Mode state & toggling
   ──────────────────────────────────────────────────────────────────────────── */
const mode = ref<'individual' | 'combined'>('combined');
const toggleMode = () => {
  if (!isTrulyCombined.value) return; // CHANGED: only toggle if truly combined
  mode.value = (mode.value === 'individual' ? 'combined' : 'individual');
};
/* ────────────────────────────────────────────────────────────────────────────
   Locale & formatters (European defaults)
   ──────────────────────────────────────────────────────────────────────────── */
const LOCALE = computed(() => props.locale || navigator.language || "de-DE");
const nf0 = computed(() => new Intl.NumberFormat(LOCALE.value, {maximumFractionDigits: 0}));
const nf2 = computed(() => new Intl.NumberFormat(LOCALE.value, {minimumFractionDigits: 2, maximumFractionDigits: 2}));
const fmt = (n: number) => nf0.value.format(Math.round(Number(n) || 0));
const fmtD = (n: number) => nf2.value.format(Number(n) || 0);
const fmtPercent = (n: number) => nf0.value.format(Number(n) || 0) + "%";

/* ────────────────────────────────────────────────────────────────────────────
   Identify current PI instance & budget lane
   ──────────────────────────────────────────────────────────────────────────── */
const headerTitle = computed(() => props.title || props.piLink);
const combinedTotals = computed(() => {
  let budget = 0, spent = 0, front = 0, back = 0;
  for (const m of combinedMembers.value) {
    budget += Number(m.budget) || 0;
    spent  += Number(m.spent)  || 0;
    front  += Number(m.front)  || 0;
    back   += Number(m.back)   || 0;
  }
  return { budget, spent, front, back };
});

function firstPiOnBoard(): any | null {
  const matches: any[] = [];
  for (const r of (props.releases || [])) for (const it of (r?.initiatives || []))
    if (it?.link === props.piLink) matches.push(it);
  if (matches.length === 0) return null;
  const withBuckets = matches.find((m: any) => !!(m?.timeSpent && (m.timeSpent.buckets || m.timeSpent.spendSeconds || m.timeSpent.types || m.timeSpent.byType)));
  if (withBuckets) return withBuckets;
  const nonMirror = matches.find((m: any) => !m?._mirrorShell);
  if (nonMirror) return nonMirror;
  return matches.reduce((best, cur) => (Number(cur?.spent || 0) > Number(best?.spent || 0) ? cur : best), matches[0]);
}

const currentPi = computed(() => firstPiOnBoard());
const currentBudgetId = computed(() => normBid(currentPi.value?.budgetId ?? '0'));
const isCombined = computed(() => currentBudgetId.value !== '0'); // data-level indicator (may still be only 1 member)

/* ────────────────────────────────────────────────────────────────────────────
   Sources for grouping
   ──────────────────────────────────────────────────────────────────────────── */
const groupSource = computed<any[]>(() => {
  const fromProp = (props.allInitiatives || []) as any[];
  const fromBoard: any[] = [];
  for (const r of (props.releases || [])) for (const it of (r?.initiatives || [])) fromBoard.push(it);
  const both = [...fromProp, ...fromBoard];
  const byKey = new Map<string, any>();
  for (const it of both) {
    const k = keyOf(it);
    if (!byKey.has(k)) byKey.set(k, it);
  }
  return Array.from(byKey.values());
});

/* ────────────────────────────────────────────────────────────────────────────
   Individual metrics
   ──────────────────────────────────────────────────────────────────────────── */
const individualBudget = computed(() => Number(currentPi.value?.budget || 0));

const individualSpent = computed(() => {
  // 1) API: getHistoric returns seconds
  const api = props.getHistoric ? props.getHistoric(props.piLink) : null;
  if (api && Number(api.totalSeconds) > 0) return Math.round(Number(api.totalSeconds) / 3600);

  // 2) Inline timeSpent.totalSeconds (if present)
  const ts = (currentPi.value as any)?.timeSpent;
  const tsSeconds = Number(ts?.totalSeconds || 0);
  if (tsSeconds > 0) return Math.round(tsSeconds / 3600);

  // 3) Fallback to PI.spent
  return Math.round(Number(currentPi.value?.spent || 0));
});

/* ────────────────────────────────────────────────────────────────────────────
   Combined metrics (group stats)
   ──────────────────────────────────────────────────────────────────────────── */
const groupStats = computed(() => {
  if (!isTrulyCombined.value) return null; // CHANGED: only compute for truly combined
  return getGroupStats(currentBudgetId.value, groupSource.value, {includeCandidates: false});
});
const aggregatedBudget = computed(() => Number(groupStats.value?.budget || 0));
const aggregatedSpent = computed(() => Number(groupStats.value?.spent || 0));

// How many distinct PI keys share this budget lane?
const memberCount = computed(() => {
  const map = groupMembersByJiraKey(currentBudgetId.value, groupSource.value, { includeCandidates: false });
  return Array.from(map.keys()).length;
});

watch(isTrulyCombined, (val) => {   // CHANGED: watch isTrulyCombined
  if (!val) mode.value = 'individual';
}, { immediate: true });

/* ────────────────────────────────────────────────────────────────────────────
   Combined members list
   ──────────────────────────────────────────────────────────────────────────── */
const combinedMembers = computed(() => {
  if (!isCombined.value) return [] as Array<{ key: string; title: string; link: string; budget: number; spent: number; front: number; back: number }>;
  const buckets = groupMembersByJiraKey(currentBudgetId.value, groupSource.value, {includeCandidates: false});
  const out: Array<{ key: string; title: string; link: string; budget: number; spent: number; front: number; back: number }> = [];

  for (const [k, group] of buckets.entries()) {
    let budget = 0, spent = 0, title = '', link = '';

    // keep budget/spent logic (MAX at ticket level)
    for (const it of group) {
      title = (it as any)?.title || title;
      link = (it as any)?.link || link;
      const b = Number((it as any)?.budget) || 0;
      const s = Number((it as any)?.spent) || 0;
      if (b > budget) budget = b;
      if (s > spent)  spent  = s;
    }

    // FE/BE overall across all releases using getEffort
    let front = 0, back = 0;
    for (const r of (props.releases || [])) {
      const e = props.getEffort(r, k) || { fe: 0, be: 0, teams: new Set<string>() };
      front += Number(e.fe) || 0;
      back  += Number(e.be) || 0;
    }

    out.push({ key: k, title, link, budget, spent, front, back });
  }
  return out.sort((a, b) => a.key.localeCompare(b.key));
});

/* ────────────────────────────────────────────────────────────────────────────
   Burndown points (mode-aware)
   ──────────────────────────────────────────────────────────────────────────── */
// Helper: effort for one release and one PI key
const effortFor = (r: any, key: string) => {
  const e = props.getEffort(r, key) || {fe: 0, be: 0, teams: new Set<string>()};
  return (Number(e.fe) || 0) + (Number(e.be) || 0);
};

// Helper: combined effort for a release across pooled members
const combinedEffortFor = (r: any) => {
  let sum = 0;
  for (const m of combinedMembers.value) sum += effortFor(r, m.key);
  return sum;
};

type Point = { label: string; remaining: number; consumed: number };
const points = computed<Point[]>(() => {
  const rels = props.releases || [];
  const labels: string[] = ["Start"];
  let budgetLine = 0;
  let baseHistoric = 0; // starting consumed value at "Previous"

  if (mode.value === 'combined' && isTrulyCombined.value) {  // CHANGED: use isTrulyCombined
    budgetLine = aggregatedBudget.value;
    baseHistoric = aggregatedSpent.value; // all members historic
  } else {
    budgetLine = individualBudget.value;
    baseHistoric = individualSpent.value;  // this PI historic
  }

  const consumptions: number[] = [0];
  if (baseHistoric > 0) {
    labels.push("Previous");
    consumptions.push(baseHistoric);
  }
  for (const r of rels) {
    const inc = (mode.value === 'combined' && isTrulyCombined.value) ? combinedEffortFor(r) : effortFor(r, props.piLink); // CHANGED
    consumptions.push(inc);
    labels.push(r?.title || "Release");
  }

  const out: Point[] = [];
  let cum = 0;
  for (let i = 0; i < labels.length; i++) {
    cum += Number(consumptions[i] || 0);
    out.push({label: labels[i], consumed: cum, remaining: budgetLine - cum});
  }
  return out;
});

/* ────────────────────────────────────────────────────────────────────────────
   Timeline SVG scaffolding
   ──────────────────────────────────────────────────────────────────────────── */

const timelineEl = ref<HTMLElement | null>(null);
const svgW = ref(600);
const svgH = 260;
const padL = 56, padR = 20, padT = 20, padB = 38;
const plotW = computed(() => svgW.value - padL - padR);
const plotH = computed(() => svgH - padT - padB);

const yDomain = computed(() => {
  if (points.value.length === 0) return {min: 0, max: 1};
  const ys = points.value.map((p) => p.remaining);
  const minY = Math.min(0, ...ys);
  const maxY = Math.max(...ys, (mode.value === 'combined' && isTrulyCombined.value) ? aggregatedBudget.value : individualBudget.value); // CHANGED
  const pad = Math.max(1, Math.round((maxY - minY) * 0.06));
  return {min: minY - pad, max: maxY + pad};
});
const yTicks = computed(() => {
  const {min, max} = yDomain.value;
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) return [min];
  const steps = 4;
  const span = max - min;
  const rawStep = span / steps;
  const step = Math.max(1, Math.round(rawStep / 10) * 10);
  const start = Math.ceil(min / step) * step;
  const list: number[] = [];
  for (let v = start; v <= max; v += step) list.push(v);
  if (!list.includes(0)) list.push(0);
  return list.sort((a, b) => b - a);
});
const xScale = (i: number) => {
  const n = Math.max(1, points.value.length - 1);
  const t = n === 0 ? 0 : i / n;
  return padL + t * plotW.value;
};
const yScale = (v: number) => {
  const {min, max} = yDomain.value;
  const t = (v - min) / (max - min || 1);
  return padT + (1 - t) * plotH.value;
};
const pointsPx = computed(() => points.value.map((p, i) => ({x: xScale(i), y: yScale(p.remaining), raw: p})));

function splitBySign(arr: Array<{ x: number; y: number; raw: Point }>) {
  const posRuns: Array<Array<{ x: number; y: number }>> = [];
  const negRuns: Array<Array<{ x: number; y: number }>> = [];
  let current: Array<{ x: number; y: number }> = [];
  let currentIsNeg: boolean | null = null;
  for (let i = 0; i < arr.length; i++) {
    const pt = arr[i];
    const isNeg = pt.raw.remaining < 0;
    if (currentIsNeg === null) {
      currentIsNeg = isNeg;
      current = [{x: pt.x, y: pt.y}];
      continue;
    }
    const prev = arr[i - 1];
    const prevIsNeg = prev.raw.remaining < 0;
    if (isNeg === prevIsNeg) {
      current.push({x: pt.x, y: pt.y});
    } else {
      const r0 = prev.raw.remaining;
      const r1 = pt.raw.remaining;
      const t = r0 === r1 ? 0.5 : r0 / (r0 - r1);
      const xCross = prev.x + (pt.x - prev.x) * t;
      const yZero = yScale(0);
      current.push({x: xCross, y: yZero});
      (currentIsNeg ? negRuns : posRuns).push(current);
      currentIsNeg = isNeg;
      current = [{x: xCross, y: yZero}, {x: pt.x, y: pt.y}];
    }
  }
  if (current.length > 0) (currentIsNeg ? negRuns : posRuns).push(current);
  return {
    pos: posRuns.map(run => run.map(p => `${p.x},${p.y}`).join(" ")),
    neg: negRuns.map(run => run.map(p => `${p.x},${p.y}`).join(" "))
  };
}

const split = computed(() => splitBySign(pointsPx.value));
const polylinePos = computed(() => split.value.pos.join(" "));
const polylineNeg = computed(() => split.value.neg.join(" "));

/* Timeline tooltip */
const hoverIndex = ref<number | null>(null);
const tooltipStyle = computed(() => {
  if (hoverIndex.value === null) return {} as Record<string, string>;
  const TIP_W = 180, TIP_H = 60, PAD = 8;
  const p = pointsPx.value[hoverIndex.value];
  const left = Math.max(PAD, Math.min(svgW.value - TIP_W - PAD, p.x - 60));
  const top = Math.max(PAD, Math.min(svgH - TIP_H - PAD, p.y - 48));
  return {left: `${left}px`, top: `${top}px`} as Record<string, string>;
});

/* ────────────────────────────────────────────────────────────────────────────
   Historic buckets (mode-aware)
   ──────────────────────────────────────────────────────────────────────────── */
const bucketLabels = {
  pi: "Product Initiative (own)",
  initiatives: "Initiatives (own)",
  epics: "Epics (own)",
  nfr: "New feature",
  improvements: "Improvements",
  tasks: "Tasks",
  bugs: "Bugs",
  incidents: "Incidents",
  stories: "Stories",
  clarifications: "Clarifications",
  specifications: "Specifications",
  documentation: "Documentation",
  misc: "Misc",
} as const;

type BucketKey = keyof typeof bucketLabels;
const bucketOrder: BucketKey[] = ["pi", "initiatives", "epics", "nfr", "improvements", "tasks", "bugs", "incidents", "stories", "clarifications", "specifications", "documentation", "misc"];

const colorForBucket = (key: BucketKey) => ({
  pi: "#2ea86a", initiatives: "#758191", epics: "#523bb3", nfr: "#6b4fd6", improvements: "#2ea86b",
  tasks: "#1f69ff", bugs: "#fa3c26", incidents: "#fd861a", stories: "#1f68ff",
  clarifications: "#533bb3", specifications: "#2ea86b", documentation: "#fd861a",
  misc: "#adadad"
}[key] || "#adadad");

// normalize alias
const aliasToCanonical = (raw: string): BucketKey => {
  const k = String(raw || "").toLowerCase();
  const map: Record<string, BucketKey> = {
    pi: "pi", initiatives: "initiatives", epics: "epics", improvements: "improvements", tasks: "tasks",
    bugs: "bugs", incidents: "incidents", stories: "stories", clarifications: "clarifications",
    specifications: "specifications", documentation: "documentation", nfr: "nfr", misc: "misc"
  } as any;
  return map[k] || "misc";
};

// Individual buckets (from current PI only)
const individualBuckets = computed<Record<BucketKey, number>>(() => {
  const ts = (currentPi.value as any)?.timeSpent;
  const fromPi = ts ? (ts.buckets || ts.spendSeconds || ts.types || ts.byType) : null;
  const fromAPI = props.getHistoricBreakdown(props.piLink) || null;
  const src = (fromAPI && (fromAPI.spendSeconds || (fromAPI as any).buckets || (fromAPI as any).byType || (fromAPI as any).types || (fromAPI as any).included?.spendSeconds)) || fromPi || null;
  const out: Record<BucketKey, number> = {
    pi: 0,
    initiatives: 0,
    epics: 0,
    nfr: 0,
    improvements: 0,
    tasks: 0,
    bugs: 0,
    incidents: 0,
    stories: 0,
    clarifications: 0,
    specifications: 0,
    documentation: 0,
    misc: 0
  };
  if (!src) return out;
  for (const [k, v] of Object.entries(src as any)) out[aliasToCanonical(k)] += Number(v) || 0;
  return out;
});

// Combined buckets: sum across pooled members using getHistoricBreakdown (fallback to member.timeSpent)
const combinedBuckets = computed<Record<BucketKey, number>>(() => {
  const out: Record<BucketKey, number> = {
    pi: 0,
    initiatives: 0,
    epics: 0,
    nfr: 0,
    improvements: 0,
    tasks: 0,
    bugs: 0,
    incidents: 0,
    stories: 0,
    clarifications: 0,
    specifications: 0,
    documentation: 0,
    misc: 0
  };
  if (!(isTrulyCombined.value && combinedMembers.value.length)) return out; // CHANGED
  for (const m of combinedMembers.value) {
    const hb = props.getHistoricBreakdown(m.key) || null;
    const ts = (groupSource.value.find(i => keyOf(i) === m.key) as any)?.timeSpent;
    const src = (hb && (hb.spendSeconds || (hb as any).buckets || (hb as any).byType || (hb as any).types || (hb as any).included?.spendSeconds)) || (ts && (ts.buckets || ts.spendSeconds || ts.types || ts.byType)) || null;
    if (!src) continue;
    for (const [k, v] of Object.entries(src as any)) out[aliasToCanonical(k as string)] += Number(v) || 0;
  }
  return out;
});

const bucketsForMode = computed(() =>
    (mode.value === 'combined' && isTrulyCombined.value) ? combinedBuckets.value : individualBuckets.value // CHANGED
);

const rows = computed(() => bucketOrder
    .filter((k) => (bucketsForMode.value[k] || 0) > 0)
    .map((k) => ({key: k, label: bucketLabels[k], seconds: bucketsForMode.value[k]}))
);

const historyTotalSeconds = computed(() => rows.value.reduce((s, r) => s + (Number(r.seconds) || 0), 0));
const historyTotalHours = computed(() => Math.round(historyTotalSeconds.value / 3600));
const hasHistoryForMode = computed(() =>
    historyTotalSeconds.value > 0 || (mode.value === 'combined' ? aggregatedSpent.value > 0 : individualSpent.value > 0)
); // OK as aggregatedSpent=0 when not truly combined

/* ────────────────────────────────────────────────────────────────────────────
   Resize observers & download capture (unchanged)
   ──────────────────────────────────────────────────────────────────────────── */
function onKeydown(e: KeyboardEvent) {
  if (e.key === "Escape") requestClose();
}

onMounted(() => window.addEventListener("keydown", onKeydown));
onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));

onMounted(() => {
  const el = timelineEl.value;
  if (!el) return;
  const ro = new ResizeObserver((entries) => {
    for (const e of entries) svgW.value = Math.max(320, Math.floor(e.contentRect.width));
  });
  ro.observe(el);
  (timelineEl as any)._ro = ro;
});
onBeforeUnmount(() => {
  const ro: ResizeObserver | undefined = (timelineEl as any)?._ro;
  if (ro && timelineEl.value) ro.unobserve(timelineEl.value);
});

// Capture target
const modalCaptureEl = ref<HTMLElement | null>(null);

const prepModalForCapture = (active = true) => {
  const root = modalCaptureEl.value;
  if (!root) return () => {};

  type Change =
      | { kind: 'class'; el: HTMLElement; prev: string }
      | { kind: 'style'; el: HTMLElement; prop: keyof CSSStyleDeclaration; prev: string }
      | { kind: 'attr'; el: HTMLElement; name: string; prev: string | null };

  const changes: Change[] = [];

  const setStyle = (el: HTMLElement, prop: keyof CSSStyleDeclaration, value: string) => {
    changes.push({ kind: 'style', el, prop, prev: (el.style[prop] as string) || '' });
    el.style[prop] = value as any;
  };

  const addClass = (el: HTMLElement, cls: string) => {
    changes.push({ kind: 'class', el, prev: el.className });
    el.className = (el.className + ' ' + cls).trim();
  };

  const setAttr = (el: HTMLElement, name: string, value: string) => {
    changes.push({ kind: 'attr', el, name, prev: el.getAttribute(name) });
    el.setAttribute(name, value);
  };

  if (active) {
    // 1) force white background on the capture root (if any theme translucency)
    addClass(root, 'bg-white');

    // 2a) hide tooltips / floating UI
    root.querySelectorAll('[data-tooltip], .pointer-events-none').forEach((el) => {
      setStyle(el as HTMLElement, 'visibility', 'hidden');
    });

    // 2b) hide explicit capture-only elements (e.g., Download button)
    root.querySelectorAll<HTMLElement>('[data-hide-on-capture]').forEach((el) => {
      setStyle(el, 'display', 'none');
    });

    // 2c) fix title clipping: add a little bottom padding + stable line-height
    const titleEl = root.querySelector<HTMLElement>('[data-capture-title]');
    if (titleEl) {
      setStyle(titleEl, 'paddingBottom', '4px'); // avoids ~3px clip
      setStyle(titleEl, 'lineHeight', '1.25');   // makes render more consistent
    }

    // 2d) center table text like on-screen: nudge cell content up by 8px
    // (transform is visual-only; doesn’t break layout in the capture)
    root.querySelectorAll<HTMLElement>('table thead th.cp, table tbody td.cp, table tfoot td.cp, span.cp, h3.cp').forEach((cell) => {
      setStyle(cell, 'transform', 'translateY(-8px)');
    });

    // 3) EXPAND scrollable capture areas (remove height caps)
    root.querySelectorAll<HTMLElement>('[data-scroll-capture]').forEach((wrap) => {
      setStyle(wrap, 'maxHeight', 'none');
      setStyle(wrap, 'overflow', 'visible');
      setStyle(wrap, 'height', 'auto');

      // Also expand any internal tables to their natural width if needed
      const table = wrap.querySelector('table') as HTMLElement | null;
      if (table) {
        setStyle(table, 'tableLayout', 'auto'); // just in case
        setStyle(table, 'width', '100%');
      }
    });

    // 4) Neutralize sticky headers/footers so they render inline
    root.querySelectorAll<HTMLElement>('.sticky').forEach((el) => {
      // remove the sticky behavior in capture
      setStyle(el, 'position', 'static');
      // optional but helps avoid layering artifacts
      setStyle(el, 'top', 'auto');
      setStyle(el, 'bottom', 'auto');
      // if you rely on background for stickies, keep it (we don’t remove)
    });
  }

  // Revert function
  return () => {
    // revert in reverse order
    for (let i = changes.length - 1; i >= 0; i--) {
      const c = changes[i];
      if (c.kind === 'style') c.el.style[c.prop] = c.prev;
      else if (c.kind === 'class') c.el.className = c.prev;
      else if (c.kind === 'attr') {
        if (c.prev === null) c.el.removeAttribute(c.name);
        else c.el.setAttribute(c.name, c.prev);
      }
    }
  };
};

const captureModalImage = async (): Promise<string> => {
  const undo = prepModalForCapture(true);
  await nextTick();
  try {
    const el = modalCaptureEl.value as HTMLElement;
    const canvas = await html2canvas(el, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
      // keep the viewport aligned with the top of the capture root
      scrollY: -window.scrollY,
      // optional: ensure full element height is considered
      height: el.scrollHeight,
      // width: el.scrollWidth, // usually not needed
    });
    return canvas.toDataURL('image/png');
  } finally {
    undo();
  }
};

const downloadImage = (imageData: string, filename: string) => {
  const a = document.createElement('a');
  a.href = imageData;
  a.download = filename;
  a.click();
};
const getTimestamp = () => {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
};
const captureAndDownloadModal = async () => {
  const dataUrl = await captureModalImage();
  const filename = `${getTimestamp()}_pi-overview_${props.piLink}.png`;
  downloadImage(dataUrl, filename);
};

const toRadians = (deg: number) => (deg * Math.PI) / 180;
function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = { x: cx + r * Math.cos(toRadians(startAngle)), y: cy + r * Math.sin(toRadians(startAngle)) };
  const end   = { x: cx + r * Math.cos(toRadians(endAngle)),   y: cy + r * Math.sin(toRadians(endAngle)) };
  const large = endAngle - startAngle <= 180 ? 0 : 1;
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${large} 1 ${end.x} ${end.y} Z`;
}

const pieSlices = computed(() => {
  const total = historyTotalSeconds.value || 0;
  if (!total) return [];
  let angle = -90; // start at 12 o’clock
  return rows.value.map((r) => {
    const value = Number(r.seconds || 0);
    const slice = (value / total) * 360;
    const start = angle;
    const end = angle + slice;
    angle = end;
    return {
      key: r.key,
      label: r.label,
      value,
      percent: Math.round((value / total) * 100),
      d: describeArc(70, 70, 64, start, end), // matches 140×140 viewBox
      color: colorForBucket(r.key as BucketKey),
    };
  });
});

// constants for the pie box
const PIE_SIZE = 140;

const pieHover = ref<number | null>(null);
// pieTip can stay, but it’s no longer used for top positioning
const pieTip = ref<{ left: number; top: number }>({ left: 0, top: 0 });

// Always put the tooltip directly below the pie, full width (with small side padding)
const pieTipStyle = computed(() => {
  const PAD = 8;          // side padding
  const GAP = 6;          // gap between pie and tooltip
  return {
    left: PAD + 'px',
    right: PAD + 'px',
    top: (PIE_SIZE + GAP) + 'px',
  } as Record<string, string>;
});

// Mouse move no longer needs to reposition; keep as a no-op to avoid extra template edits
function onPieMove(_e: MouseEvent) { /* no-op: tooltip stays below the pie */ }

// Future (planned) effort across releases
const individualFuture = computed(() =>
    (props.releases || []).reduce((sum, r) => sum + effortFor(r, props.piLink), 0)
);

const aggregatedFuture = computed(() => {
  if (!isTrulyCombined.value) return 0; // CHANGED
  return (props.releases || []).reduce((sum, r) => sum + combinedEffortFor(r), 0);
});

const individualRemaining = computed(
    () => individualBudget.value - (individualSpent.value + individualFuture.value)
);

const aggregatedRemaining = computed(
    () => aggregatedBudget.value - (aggregatedSpent.value + aggregatedFuture.value)
);
// True only when user is in combined view and there are >1 members in the lane
const isCombinedMode = computed(() => mode.value === 'combined' && isTrulyCombined.value);

// Mode-aware rows for the budget panel:
// - Combined mode: full pooled list (existing combinedMembers)
// - Individual mode: single row for the current PI with FE/BE summed across releases
const tableMembers = computed(() => {
  if (isCombinedMode.value) {
    return combinedMembers.value;
  }

  // Build the single "individual" row
  const link = props.piLink;
  const title = (currentPi.value as any)?.title || '';
  let front = 0, back = 0;
  for (const r of (props.releases || [])) {
    const e = props.getEffort(r, link) || { fe: 0, be: 0, teams: new Set<string>() };
    front += Number(e.fe) || 0;
    back  += Number(e.be) || 0;
  }

  return [{
    key: link,
    title,
    link,
    budget: Number(currentPi.value?.budget) || 0,
    spent: Number(individualSpent.value) || 0, // already hours
    front,
    back,
  }];
});

// Totals row adapts to the current tableMembers
const tableTotals = computed(() => {
  return tableMembers.value.reduce((acc, m) => {
    acc.budget += Number(m.budget) || 0;
    acc.spent  += Number(m.spent)  || 0;
    acc.front  += Number(m.front)  || 0;
    acc.back   += Number(m.back)   || 0;
    return acc;
  }, { budget: 0, spent: 0, front: 0, back: 0 });
});

// Show the "this" badge only in combined mode
const showThisBadge = (m: { key: string }) =>
    isCombinedMode.value && m.key === props.piLink;

// Row-level remaining = Budget − (Spent + FE + BE)
const remainingFor = (m: { budget: number; spent: number; front: number; back: number }) =>
    (Number(m.budget) || 0) - ((Number(m.spent) || 0) + (Number(m.front) || 0) + (Number(m.back) || 0));

// Totals-row remaining computed from the existing tableTotals aggregate
const tableTotalsRemaining = computed(() =>
    (Number(tableTotals.value.budget) || 0) -
    ((Number(tableTotals.value.spent) || 0) +
        (Number(tableTotals.value.front) || 0) +
        (Number(tableTotals.value.back) || 0))
);

/** Excel export (SheetJS): Summary, Members, Timeline, Buckets
 *  - Mirrors the numbers shown in the UI for the current mode.
 */
function exportExcel() {
  // Mode-resolved header metrics
  const inCombined = isCombinedMode.value;
  const summary = inCombined
      ? {
        Mode: 'Combined',
        'PI Key': props.piLink,
        Title: (headerTitle.value || '').toString(),
        Budget: Number(aggregatedBudget.value) || 0,
        Spent: Number(aggregatedSpent.value) || 0,
        Future: Number(aggregatedFuture.value) || 0,
        Remaining: Number(aggregatedRemaining.value) || 0,
      }
      : {
        Mode: 'Individual',
        'PI Key': props.piLink,
        Title: (headerTitle.value || '').toString(),
        Budget: Number(individualBudget.value) || 0,
        Spent: Number(individualSpent.value) || 0,
        Future: Number(individualFuture.value) || 0,
        Remaining: Number(individualRemaining.value) || 0,
      };

  // 1) Summary sheet
  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.json_to_sheet([summary]);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  // 2) Members sheet (your table: either combined members or single individual row)
  const membersRows = tableMembers.value.map(m => ({
    'PI Key': m.key,
    Title: m.title,
    Budget: Number(m.budget) || 0,
    Spent: Number(m.spent) || 0,
    'Front-end': Number(m.front) || 0,
    'Back-end': Number(m.back) || 0,
    Remaining: (Number(m.budget) || 0) - ((Number(m.spent) || 0) + (Number(m.front) || 0) + (Number(m.back) || 0)),
  }));
  // Totals row (matches your footer)
  membersRows.push({
    'PI Key': 'TOTAL',
    Title: '',
    Budget: Number(tableTotals.value.budget) || 0,
    Spent: Number(tableTotals.value.spent) || 0,
    'Front-end': Number(tableTotals.value.front) || 0,
    'Back-end': Number(tableTotals.value.back) || 0,
    Remaining:
        (Number(tableTotals.value.budget) || 0) -
        ((Number(tableTotals.value.spent) || 0) + (Number(tableTotals.value.front) || 0) + (Number(tableTotals.value.back) || 0)),
  });
  const wsMembers = XLSX.utils.json_to_sheet(membersRows);
  XLSX.utils.book_append_sheet(wb, wsMembers, 'Members');

  // 3) Timeline (burndown points you render)
  const timelineRows = points.value.map(p => ({
    Step: p.label,
    Consumed: Number(p.consumed) || 0,
    Remaining: Number(p.remaining) || 0, // can be negative (kept as-is)
  }));
  const wsTimeline = XLSX.utils.json_to_sheet(timelineRows);
  XLSX.utils.book_append_sheet(wb, wsTimeline, 'Timeline');

  // 4) Buckets (Current effort spent)
  // rows = [{ key, label, seconds }]
  const totalSeconds = Number(historyTotalSeconds.value) || 0;
  const bucketsRows = rows.value.map(r => {
    const sec = Number(r.seconds) || 0;
    const hours = Math.round(sec / 3600);
    const days = hours / 8;
    const percent = totalSeconds > 0 ? Math.round((sec / totalSeconds) * 100) : 0;
    return {
      Key: r.key,
      Category: r.label,
      Seconds: sec,
      Hours: hours,
      Days: Number(days.toFixed(2)),
      Percent: percent,
    };
  });
  // Totals
  bucketsRows.push({
    Key: 'TOTAL',
    Category: '',
    Seconds: totalSeconds,
    Hours: Math.round(totalSeconds / 3600),
    Days: Number((Math.round(totalSeconds / 3600) / 8).toFixed(2)),
    Percent: 100,
  });
  const wsBuckets = XLSX.utils.json_to_sheet(bucketsRows);
  XLSX.utils.book_append_sheet(wb, wsBuckets, 'Buckets');

  // 5) Details — ticket-level rows per category (like Effort.vue)
  //    Columns: PI Key, Category, Issue Key, Summary, Type, Status, Hours, Days, Seconds
  type DetailRow = {
    'PI Key': string;
    'Category': string;
    'Issue Key': string;
    'Summary': string;
    'Type': string;
    'Status': string;
    'Hours': number;
    'Days': number;
    'Seconds': number;
  };

  // Pull the same “member list” you already use (combined = all pooled PIs; individual = the one PI)
  const membersForDetails = tableMembers.value;

  // Helper: get the "included" details blob for a PI key, like Effort.vue uses
  const includedForKey = (piKey: string) => {
    const hb = props.getHistoricBreakdown(piKey) || null;
    // fallback: inline timeSpent included from the initiative on board
    const fromInline = groupSource.value.find(i => keyOf(i) === piKey) as any;
    const tsIncl = fromInline?.timeSpent?.included || null;

    // prefer API, then inline
    const incl = (hb && (hb.included || hb.meta?.included)) || tsIncl || null;
    // shape guard (we expect the Effort.vue structure)
    if (!incl) return null;
    return incl as {
      pi?: any;
      initiatives?: any[];
      epics?: any[];
      featureRequests?: any[];
      children?: {
        improvements?: any[];
        tasks?: any[];
        bugs?: any[];
        incidents?: any[];
        stories?: any[];
        clarifications?: any[];
        specifications?: any[];
        documentation?: any[];
        misc?: any[];
      }
    };
  };

  // Map a raw included item into an Excel row
  const toDetailRow = (
      piKey: string,
      categoryKey: keyof typeof bucketLabels | 'nfr',
      it: any
  ): DetailRow => {
    const seconds = Number(it?.seconds || 0);
    const hours = Math.round((seconds / 3600) * 100) / 100;
    const days = Math.round((seconds / 3600 / 8) * 100) / 100;
    const issueKey = String(it?.key || '');
    const type = String(it?.type || '').trim();
    const status = String(it?.statusName || '').trim();
    const summary = String(it?.summary || issueKey);

    // Use your label map for a friendly name; fall back to the key
    const categoryLabel = (bucketLabels as any)[categoryKey] || categoryKey;

    return {
      'PI Key': piKey,
      'Category': categoryLabel,
      'Issue Key': issueKey,
      'Summary': summary,
      'Type': type,
      'Status': status,
      'Hours': hours,
      'Days': days,
      'Seconds': seconds
    };
  };

  const detailsRows: DetailRow[] = [];

  for (const m of membersForDetails) {
    const incl = includedForKey(m.key);
    if (!incl) continue;

    // 5.1 PI (own)
    if (incl.pi) {
      detailsRows.push(toDetailRow(m.key, 'pi', incl.pi));
    }

    // 5.2 Initiatives (own)
    (incl.initiatives || []).forEach((it: any) => {
      detailsRows.push(toDetailRow(m.key, 'initiatives', it));
    });

    // 5.3 Epics (own)
    (incl.epics || []).forEach((it: any) => {
      detailsRows.push(toDetailRow(m.key, 'epics', it));
    });

    // 5.3b Feature requests (portfolio)
    (incl.featureRequests || []).forEach((it: any) => {
      detailsRows.push(toDetailRow(m.key, 'nfr', it));
    });

    // 5.4 Epic-children buckets (same set you list in Effort.vue)
    const child = incl.children || {};
    (child.improvements || []).forEach((it: any) => detailsRows.push(toDetailRow(m.key, 'improvements', it)));
    (child.tasks || []).forEach((it: any) => detailsRows.push(toDetailRow(m.key, 'tasks', it)));
    (child.bugs || []).forEach((it: any) => detailsRows.push(toDetailRow(m.key, 'bugs', it)));
    (child.incidents || []).forEach((it: any) => detailsRows.push(toDetailRow(m.key, 'incidents', it)));
    (child.stories || []).forEach((it: any) => detailsRows.push(toDetailRow(m.key, 'stories', it)));
    (child.clarifications || []).forEach((it: any) => detailsRows.push(toDetailRow(m.key, 'clarifications', it)));
    (child.specifications || []).forEach((it: any) => detailsRows.push(toDetailRow(m.key, 'specifications', it)));
    (child.documentation || []).forEach((it: any) => detailsRows.push(toDetailRow(m.key, 'documentation', it)));
    (child.misc || []).forEach((it: any) => detailsRows.push(toDetailRow(m.key, 'misc', it)));
  }

  // If nothing was added (no cache), still create an empty sheet with headers
  const wsDetails = XLSX.utils.json_to_sheet(detailsRows.length ? detailsRows : [{
    'PI Key': '',
    'Category': '',
    'Issue Key': '',
    'Summary': '',
    'Type': '',
    'Status': '',
    'Hours': 0,
    'Days': 0,
    'Seconds': 0
  }]);

  XLSX.utils.book_append_sheet(wb, wsDetails, 'Details');


  // File name
  const modeTag = inCombined ? 'combined' : 'individual';
  const filename = `${getTimestamp()}_pi-overview_${props.piLink}_${modeTag}.xlsx`;

  XLSX.writeFile(wb, filename);
}

</script>

<style scoped>
/* minimal styles; relies on Tailwind classes provided by your app */
</style>