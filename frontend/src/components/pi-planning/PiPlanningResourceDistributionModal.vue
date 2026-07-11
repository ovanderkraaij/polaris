<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { PiPlanningWeekEffortEntry } from '@/classes/businessObjects';
import type { PiPlanWeekColumn } from '@/composables/useCapacity';
import {
    buildEvenWeekEffort,
    weekEffortDiffersFromEven,
} from '@/composables/usePiPlanningWeekEffort';

const props = defineProps<{
    issueKey: string;
    title: string;
    teamLabel: string;
    startWeekIdx: number;
    endWeekIdx: number;
    feTotal: number;
    beTotal: number;
    planWeeks: PiPlanWeekColumn[];
    initialWeekEffort: PiPlanningWeekEffortEntry[];
}>();

const emit = defineEmits<{
    save: [weekEffort: PiPlanningWeekEffortEntry[] | null];
    cancel: [];
}>();

const rows = ref<PiPlanningWeekEffortEntry[]>([]);

watch(
    () => props.initialWeekEffort,
    (next) => {
        rows.value = next.map((w) => ({
            fe: Math.max(0, Math.round(Number(w.fe) || 0)),
            be: Math.max(0, Math.round(Number(w.be) || 0)),
        }));
    },
    { immediate: true, deep: true },
);

const weekLabels = computed(() => {
    const labels: Array<{ offset: number; weekIdx: number; label: string }> = [];
    for (let weekIdx = props.startWeekIdx; weekIdx <= props.endWeekIdx; weekIdx += 1) {
        const col = props.planWeeks.find((w) => w.weekIdx === weekIdx);
        labels.push({
            offset: weekIdx - props.startWeekIdx,
            weekIdx,
            label: col ? `W${col.week}` : `Week ${weekIdx + 1}`,
        });
    }
    return labels;
});

const sumFe = computed(() =>
    rows.value.reduce((n, w) => n + (Math.round(Number(w.fe) || 0)), 0),
);
const sumBe = computed(() =>
    rows.value.reduce((n, w) => n + (Math.round(Number(w.be) || 0)), 0),
);

const feMismatch = computed(() => sumFe.value !== Math.round(props.feTotal));
const beMismatch = computed(() => sumBe.value !== Math.round(props.beTotal));
const hasMismatch = computed(() => feMismatch.value || beMismatch.value);

const diffFe = computed(() => Math.round(props.feTotal) - sumFe.value);
const diffBe = computed(() => Math.round(props.beTotal) - sumBe.value);

function balanceColor(value: number): string {
    return value < 0 ? 'text-red-600' : 'text-gray-900';
}

function formatBalance(value: number): string {
    if (value > 0) return `+${value}`;
    return String(value);
}

function clampHours(raw: unknown): number {
    return Math.max(0, Math.round(Number(raw) || 0));
}

function onFeInput(offset: number, raw: string) {
    if (!rows.value[offset]) return;
    rows.value[offset].fe = clampHours(raw);
}

function onBeInput(offset: number, raw: string) {
    if (!rows.value[offset]) return;
    rows.value[offset].be = clampHours(raw);
}

function resetToEven() {
    rows.value = buildEvenWeekEffort(props.feTotal, props.beTotal, rows.value.length);
}

function onSave() {
    const normalized = rows.value.map((w) => ({
        fe: clampHours(w.fe),
        be: clampHours(w.be),
    }));
    if (weekEffortDiffersFromEven(normalized, props.feTotal, props.beTotal)) {
        emit('save', normalized);
    } else {
        emit('save', null);
    }
}
</script>

<template>
  <div
      class="fixed inset-0 z-[9999] bg-black/40 flex items-center justify-center p-4"
      @click.self="emit('cancel')"
  >
    <div
        class="bg-white rounded-lg shadow-xl w-[480px] max-w-[95vw] relative"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pi-resource-dist-title"
        @click.stop
    >
      <button
          type="button"
          class="absolute top-2 right-3 text-gray-400 hover:text-black text-2xl leading-none"
          aria-label="Close"
          @click="emit('cancel')"
      >
        &times;
      </button>

      <header class="px-5 pt-5 pb-3 border-b border-gray-200 pr-10">
        <h2 id="pi-resource-dist-title" class="text-base font-semibold text-gray-900">
          Resource distribution
        </h2>
        <p class="text-sm text-gray-600 mt-1 truncate" :title="title">
          {{ teamLabel }} · [{{ issueKey }}] {{ title || issueKey }}
        </p>
      </header>

      <div class="px-5 py-4">
        <div class="grid grid-cols-[1fr_5rem_5rem] gap-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-2">
          <span>Week</span>
          <span class="text-center">FE h</span>
          <span class="text-center">BE h</span>
        </div>

        <div class="max-h-[40vh] overflow-y-auto space-y-1.5">
          <div
              v-for="week in weekLabels"
              :key="week.weekIdx"
              class="grid grid-cols-[1fr_5rem_5rem] gap-2 items-center"
          >
            <span class="text-sm text-gray-800">{{ week.label }}</span>
            <input
                type="number"
                min="0"
                step="1"
                class="w-full rounded border border-gray-300 px-2 py-1 text-sm text-center tabular-nums"
                :value="rows[week.offset]?.fe ?? 0"
                @input="onFeInput(week.offset, ($event.target as HTMLInputElement).value)"
            />
            <input
                type="number"
                min="0"
                step="1"
                class="w-full rounded border border-gray-300 px-2 py-1 text-sm text-center tabular-nums"
                :value="rows[week.offset]?.be ?? 0"
                @input="onBeInput(week.offset, ($event.target as HTMLInputElement).value)"
            />
          </div>
        </div>

        <div class="mt-4 pt-3 border-t border-gray-100 space-y-1.5 text-sm">
          <div class="grid grid-cols-[1fr_5rem_5rem] gap-2 items-center tabular-nums">
            <span class="text-gray-600">FR totals</span>
            <span class="text-center text-gray-900">{{ feTotal }}h</span>
            <span class="text-center text-gray-900">{{ beTotal }}h</span>
          </div>
          <div class="grid grid-cols-[1fr_5rem_5rem] gap-2 items-center tabular-nums text-gray-700">
            <span>Distribution sum</span>
            <span class="text-center">{{ sumFe }}h</span>
            <span class="text-center">{{ sumBe }}h</span>
          </div>
          <div class="grid grid-cols-[1fr_5rem_5rem] gap-2 items-center tabular-nums font-medium">
            <span class="text-gray-600">Balance</span>
            <span class="text-center" :class="balanceColor(diffFe)">{{ formatBalance(diffFe) }}h</span>
            <span class="text-center" :class="balanceColor(diffBe)">{{ formatBalance(diffBe) }}h</span>
          </div>
          <p
              class="text-xs min-h-[1.125rem] text-amber-700"
              :class="hasMismatch ? '' : 'invisible'"
          >
            Weekly hours do not match FR totals.
          </p>
        </div>

        <div class="mt-3">
          <button
              type="button"
              class="text-xs text-gray-600 hover:text-gray-900 underline"
              @click="resetToEven"
          >
            Reset to even split
          </button>
        </div>
      </div>

      <footer class="px-5 py-4 border-t border-gray-200 flex items-center justify-end gap-2">
        <button
            type="button"
            class="px-3 py-1.5 rounded-md border border-gray-300 text-sm text-gray-700 hover:bg-gray-50"
            @click="emit('cancel')"
        >
          Cancel
        </button>
        <button
            type="button"
            class="px-3 py-1.5 rounded-md bg-gray-800 text-white text-sm font-medium hover:bg-gray-900"
            @click="onSave"
        >
          Save
        </button>
      </footer>
    </div>
  </div>
</template>
