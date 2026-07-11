<script setup lang="ts">
import {computed, ref} from "vue";
import {
  getLaneBudgetTotal,
  getLaneIdForPi,
  getLaneNeededUpToRelease,
  getPiBudgetTotal,
  getPiNeededUpToRelease,
  getReleaseIndex,
  getLaneBaseSpentTotal,
  getPiBaseSpent
} from "@/composables/useBudget";

type TipData = {
  capTotal: number
  effortTotal: number
  capDelta: number
  budgetTotal: number
  spendForecast: number
  budgetDelta: number
} | null

type CapBars = {
  feEff: number
  feCap: number
  beEff: number
  beCap: number
} | null

type CapTableRow = {
  team: string
  feCap: number
  feEff: number
  beCap: number
  beEff: number
}

const props = withDefaults(defineProps<{
  label: string
  overCapacity?: boolean
  overBudget?: boolean
  fixedWidthClass?: string
  titleHint?: string
  tipData?: TipData
  capBars?: CapBars
  capTable?: CapTableRow[] | null   // per-team rows for this PI only
  releases?: any[]                 // array of Release with initiatives[]
  currentReleaseId?: string | number
  piKey?: string                   // Jira key (preferred); else your keyOf(..)
  laneIdOverride?: string          // explicitly tell us the laneId if you have it
}>(), {
  overCapacity: false,
  overBudget: false,
  fixedWidthClass: 'w-[12ch]',
  titleHint: '',
  tipData: null,
  capBars: null,
  capTable: null,
  releases: undefined,
  currentReleaseId: undefined,
  piKey: undefined,
  laneIdOverride: undefined
});

const emit = defineEmits<{ (e:'open-pi', payload:{ piLink:string }): void }>()

/* ────────────────────────────────────────────────────────────────────────────
 * Left = over capacity, Right = over budget
 * ──────────────────────────────────────────────────────────────────────────── */
const pillStyle = computed(() => {
  // No horizontal hairlines; vertical rails only
  return {} as Record<string, string>;
});

/* ────────────────────────────────────────────────────────────────────────────
 * Tooltip mounting (v-tippy rich content)
 * ──────────────────────────────────────────────────────────────────────────── */
const tipEl = ref<HTMLElement | null>(null);

const tipBinding = computed(() => {
  if (props.tipData || props.capTable) {
    return {
      content: tipEl.value,
      appendTo: () => document.body,
      theme: 'light-border',
      placement: 'bottom',
      interactive: true,
      allowHTML: true,
      maxWidth: 520,
      offset: [0, 8]
    };
  }
  return props.titleHint || props.label;
});

/* ────────────────────────────────────────────────────────────────────────────
 * Capacity rail (left) — used% in dark gray, free% in light gray,
 * turns fully red if FE or BE exceeds capacity.
 * ──────────────────────────────────────────────────────────────────────────── */
const capUsed = computed(() =>
    Math.max(0, (props.capBars?.feEff ?? 0) + (props.capBars?.beEff ?? 0))
);
const capTotal = computed(() =>
    Math.max(0, (props.capBars?.feCap ?? 0) + (props.capBars?.beCap ?? 0))
);
const capUsedPct = computed(() => {
  if (capTotal.value <= 0) return 0;
  const pct = (capUsed.value / capTotal.value) * 100;
  return Math.max(0, Math.min(100, Math.round(pct)));
});

const eps = 1e-6;

// true if any team row exceeds its own FE or BE capacity
const anyRowBreach = computed(() => {
  const rows = props.capTable || [];
  for (const r of rows) {
    if ((r.feEff - r.feCap) > eps || (r.beEff - r.beCap) > eps) return true;
  }
  return false;
});

// Red if aggregate breaches OR any team breaches
const overAnyCap = computed(() => {
  const feEff = props.capBars?.feEff ?? 0;
  const feCap = props.capBars?.feCap ?? 0;
  const beEff = props.capBars?.beEff ?? 0;
  const beCap = props.capBars?.beCap ?? 0;
  return anyRowBreach.value || (feEff - feCap) > eps || (beEff - beCap) > eps;
});

/* ────────────────────────────────────────────────────────────────────────────
 * Budget rail (right) — used% in dark gray, free% in light gray,
 * turns fully red if forecast > budget.
 * ──────────────────────────────────────────────────────────────────────────── */
// When enough context is provided, derive Budget/Needed from lane/own logic (same as RoadmapBudget).
// Otherwise, fall back to the provided tipData numbers.

const releaseIndex = computed(() => {
  if (!props.releases || props.currentReleaseId === undefined) return -1;
  return getReleaseIndex(props.releases, props.currentReleaseId);
});

const effectiveLaneId = computed(() => {
  if (props.laneIdOverride) return String(props.laneIdOverride);
  if (props.piKey && props.releases) return getLaneIdForPi(props.piKey, props.releases);
  return '0';
});

const derivedBudgetTotal = computed(() => {
  // Lane budget: sum of unique-card budgets in the lane
  if (props.releases && effectiveLaneId.value !== '0') {
    return getLaneBudgetTotal(effectiveLaneId.value, props.releases);
  }
  // Own budget: PI budget (deduped across releases for this key)
  if (props.releases && props.piKey) {
    return getPiBudgetTotal(props.piKey, props.releases);
  }
  // Fallback to tipData
  return Math.max(0, props.tipData?.budgetTotal ?? 0);
});

const derivedNeeded = computed(() => {
  // If we have releases + position, compute:
  // NEEDED = Jira SPENT (base) + cumulative EFFORT up to this release
  if (props.releases && releaseIndex.value >= 0) {
    if (effectiveLaneId.value !== '0') {
      const baseSpent = getLaneBaseSpentTotal(effectiveLaneId.value, props.releases);
      const cumEffort = getLaneNeededUpToRelease(effectiveLaneId.value, props.releases, releaseIndex.value);
      return Math.max(0, baseSpent + cumEffort);
    }
    if (props.piKey) {
      const baseSpent = getPiBaseSpent(props.piKey, props.releases);
      const cumEffort = getPiNeededUpToRelease(props.piKey, props.releases, releaseIndex.value);
      return Math.max(0, baseSpent + cumEffort);
    }
  }
  // Fallback to tipData (spentForecast already includes spent + effort)
  return Math.max(0, props.tipData?.spendForecast ?? 0);
});

// The pill's rails use these derived values
const budgetUsed = computed(() => Math.max(0, derivedNeeded.value));
const budgetTotal = computed(() => Math.max(0, derivedBudgetTotal.value));
const budgetPct = computed(() => {
  if (budgetTotal.value <= 0) return 0;
  const pct = (budgetUsed.value / budgetTotal.value) * 100;
  return Math.max(0, Math.min(100, Math.round(pct)));
});
const overBudget = computed(() => budgetUsed.value > budgetTotal.value);

// (Optional) delta if you want to show it in the tooltip text somewhere
const budgetDelta = computed(() => budgetTotal.value - budgetUsed.value);


/* ────────────────────────────────────────────────────────────────────────────
 * Totals for the capacity table in tooltip
 * ──────────────────────────────────────────────────────────────────────────── */
const capTotals = computed(() => {
  const rows = props.capTable || [];
  const sum = (k: keyof CapTableRow) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  return {
    feCap: Math.round(sum('feCap')),
    feEff: Math.round(sum('feEff')),
    beCap: Math.round(sum('beCap')),
    beEff: Math.round(sum('beEff')),
  };
});

</script>

<template>
  <button class="inline-flex items-center gap-1" @click="emit('open-pi', { piLink: label })">
    <!-- pill content -->
    <span
        v-tippy="tipBinding"
        class="inline-flex items-center justify-center flex-shrink-0
           text-[9px] font-semibold px-1.5 py-0.5 rounded border border-gray-300
           bg-gray-100 text-gray-700 relative overflow-hidden select-none
           whitespace-nowrap truncate"
        :class="fixedWidthClass || 'w-[12ch] max-w-[12ch]'"
        role="status"
        :aria-label="`${label}${overCapacity ? ' • over capacity' : ''}${overBudget ? ' • over budget' : ''}`"
    >
    <!-- Left vertical rail = Capacity -->
    <span
        v-if="capBars"
        class="absolute inset-y-[3px] left-[2px] w-[3px] rounded bg-gray-200/80 overflow-hidden pointer-events-none"
        aria-hidden="true"
    >
      <span
          class="absolute bottom-0 left-0 w-full rounded"
          :class="overAnyCap ? 'bg-red-500' : 'bg-gray-700'"
          :style="{ height: (overAnyCap ? 100 : capUsedPct) + '%' }"
      ></span>
    </span>

      <!-- Right vertical rail = Budget -->
    <span
        v-if="tipData || (releases && (piKey || laneIdOverride))"
        class="absolute inset-y-[3px] right-[2px] w-[3px] rounded bg-gray-200/80 overflow-hidden pointer-events-none"
        aria-hidden="true"
    >
    <span
        class="absolute bottom-0 left-0 w-full rounded"
        :class="overBudget ? 'bg-red-500' : 'bg-gray-700'"
        :style="{ height: (overBudget ? 100 : budgetPct) + '%' }"
    ></span>
    </span>

    {{ label }}
  </span>

    <!-- Tooltip content: -->
    <div style="position:fixed; left:-10000px; top:-10000px;">
      <div v-if="tipData || capTable" ref="tipEl">
        <div class="text-xs min-w-[300px]">
          <!-- Budget (top) -->
          <div class="overflow-x-auto">
            <div
                class="min-w-[420px]
                   grid [grid-template-columns:minmax(120px,1fr)_repeat(3,minmax(72px,0.7fr))]
                   gap-x-2 font-semibold border-b pb-1 mb-1"
            >
              <div>Hours</div>
              <div class="text-right">Available</div>
              <div class="text-right">Needed</div>
              <div class="text-right pr-1">Balance</div>
            </div>
          </div>

          <div class="overflow-x-auto mb-2">
            <div
                class="min-w-[420px]
                   grid [grid-template-columns:minmax(120px,1fr)_repeat(3,minmax(72px,0.7fr))]
                   gap-x-2 items-center"
            >
              <div>Budget</div>
              <div class="text-right tabular-nums">{{ budgetTotal }}</div>
              <div class="text-right tabular-nums">{{ budgetUsed }}</div>
              <div
                  class="text-right tabular-nums pr-1"
                  :class="budgetDelta < 0 ? 'text-red-600 font-bold'
        : budgetDelta > 0 ? 'text-green-600 font-bold'
        : ''"
              >
                {{ budgetDelta }}
              </div>
            </div>
          </div>

          <!-- Capacity-by-team (bottom) -->
          <template v-if="capTable && capTable.length">
            <div class="overflow-x-auto max-w-[70vw]">
              <div class="min-w-[440px]">
                <!-- Header -->
                <div
                    class="grid [grid-template-columns:minmax(120px,1fr)_repeat(4,minmax(56px,0.6fr))] gap-x-2
                       text-[11px] font-mono font-bold text-center bg-gray-300 px-2 py-1 text-gray-800"
                >
                  <div class="text-left">Team</div>
                  <div class="text-right">FE C</div>
                  <div class="text-right">FE E</div>
                  <div class="text-right">BE C</div>
                  <div class="text-right">BE E</div>
                </div>

                <!-- Rows -->
                <div
                    v-for="(row, idx) in capTable"
                    :key="row.team"
                    class="grid [grid-template-columns:minmax(120px,1fr)_repeat(4,minmax(56px,0.6fr))] gap-x-2
         text-[11px] font-mono text-center px-2 py-1 text-gray-800"
                    :class="row.isUnassigned
            ? 'bg-yellow-50'
            : (idx % 2 === 0 ? 'bg-gray-100' : 'bg-white')"
                >
                  <div class="text-left font-semibold truncate">{{ row.team }}</div>
                  <div class="text-right">
                    {{ row.isUnassigned ? ' ' : Math.round(row.feCap) }}
                  </div>
                  <div class="text-right" :class="(row.isUnassigned || row.feEff > row.feCap) ? 'text-red-600 font-bold' : ''">
                    {{ Math.round(row.feEff) }}
                  </div>
                  <div class="text-right">
                    {{ row.isUnassigned ? ' ' : Math.round(row.beCap) }}
                  </div>
                  <div class="text-right" :class="(row.isUnassigned || row.beEff > row.beCap) ? 'text-red-600 font-bold' : ''">
                    {{ Math.round(row.beEff) }}
                  </div>
                </div>

                <!-- Totals -->
                <div
                    class="grid [grid-template-columns:minmax(120px,1fr)_repeat(4,minmax(56px,0.6fr))] gap-x-2
                       text-[11px] font-mono font-bold text-center bg-gray-300 px-2 py-1 text-gray-800"
                >
                  <div class="text-left">Total</div>
                  <div class="text-right">{{ capTotals.feCap }}</div>
                  <div class="text-right">{{ capTotals.feEff }}</div>
                  <div class="text-right">{{ capTotals.beCap }}</div>
                  <div class="text-right">{{ capTotals.beEff }}</div>
                </div>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>
  </button>

</template>