<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { appColor } from '@/config/env';
import { useMarketCriteria } from '@/composables/useMarketCriteria';
import {
    hasStrategicPinTotal,
    MARKET_VALUE_BASE_MAX,
    strategicPinDisplayScore,
    STRATEGIC_PIN_OVERRIDE,
} from '@/constants/marketValue';
import {
    buildMarketValueBreakdown,
    computeMarketValueTotal,
    keyifyMarketCriterionName,
} from '@/utils/marketValueScore';

const STORAGE_KEY = 'polaris.tools.marketValue.v1';

const { criteria } = useMarketCriteria();
const savedAt = ref<string | null>(null);

const calculatedValue = computed(() => computeMarketValueTotal(criteria.value));

const coreComplete = computed(() => {
    const names = ['Evidence Importance', 'Product Impact', 'Organization Importance'];
    return names.every((n) => {
        const c = criteria.value.find((item) => item.name.includes(n));
        return typeof c?.selected === 'number';
    });
});

const baseScore = computed(() => {
    if (!coreComplete.value) return 0;
    const evidence = criteria.value.find((c) => c.name.includes('Evidence Importance'))?.selected ?? 0;
    const productImpact = criteria.value.find((c) => c.name.includes('Product Impact'))?.selected ?? 0;
    const orgImportance = criteria.value.find((c) => c.name.includes('Organization Importance'))?.selected ?? 0;
    const multiplier = ['Buying', 'Using', 'Vision', 'Competition'].reduce((sum, key) => {
        const c = criteria.value.find((item) => item.name.includes(key));
        return sum + (c?.selected ?? 0);
    }, 0);
    return evidence * productImpact * orgImportance * multiplier;
});

const hasStrategicPin = computed(() =>
    criteria.value.some((c) => c.name.includes('Strategic Pin') && c.selected === 1)
);

function loadFromStorage() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as { breakdown?: Record<string, number>; savedAt?: string };
        if (!parsed?.breakdown) return;
        for (const c of criteria.value) {
            const key = keyifyMarketCriterionName(c.name);
            const score = parsed.breakdown[key];
            c.selected = typeof score === 'number' ? score : null;
        }
        savedAt.value = parsed.savedAt ?? null;
    } catch {
        /* ignore corrupt storage */
    }
}

function saveToStorage() {
    try {
        const payload = {
            breakdown: buildMarketValueBreakdown(criteria.value),
            savedAt: new Date().toISOString(),
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        savedAt.value = payload.savedAt;
    } catch {
        /* quota / private mode */
    }
}

function resetScores() {
    for (const c of criteria.value) {
        c.selected = null;
    }
    try {
        localStorage.removeItem(STORAGE_KEY);
    } catch {
        /* ignore */
    }
    savedAt.value = null;
}

function copySummary() {
    const lines = [
        'Market value (theoretical)',
        `Total: ${calculatedValue.value}`,
    ];
    if (hasStrategicPinTotal(calculatedValue.value)) {
        lines.push(`Base score: ${strategicPinDisplayScore(calculatedValue.value)} + strategic pin (${STRATEGIC_PIN_OVERRIDE})`);
    }
    lines.push('');
    for (const c of criteria.value) {
        const sel = c.selected;
        const label = typeof sel === 'number' ? (c.options[sel] ?? sel) : '—';
        lines.push(`${c.name}: ${label}`);
    }
    void navigator.clipboard?.writeText(lines.join('\n'));
}

onMounted(loadFromStorage);

let saveTimer: ReturnType<typeof setTimeout> | null = null;
watch(
    criteria,
    () => {
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(saveToStorage, 300);
    },
    { deep: true }
);
</script>

<template>
  <div class="max-w-4xl mx-auto space-y-6">
    <header>
      <h2 class="text-xl font-bold text-gray-900">Market value calculator</h2>
      <p class="text-sm text-gray-600 mt-1">
        Score a pitch or idea before it exists as a roadmap epic. Uses the same criteria and
        formula as Roadmap Planning. Saved locally in your browser only — nothing is sent to the
        server or Easy 8.
      </p>
    </header>

    <section
        class="rounded-lg border border-gray-200 bg-gradient-to-r from-gray-50 to-white p-4 shadow-sm"
    >
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p class="text-xs font-bold uppercase tracking-wide text-gray-500">Calculated total</p>
          <p class="text-3xl font-bold tabular-nums mt-1" :style="{ color: appColor }">
            <template v-if="!hasStrategicPinTotal(calculatedValue)">
              {{ calculatedValue }}
            </template>
            <template v-else>
              {{ strategicPinDisplayScore(calculatedValue) }}<span class="text-amber-500">★</span>
              <span class="text-lg text-gray-500 font-semibold ml-2">({{ calculatedValue }} with pin)</span>
            </template>
          </p>
        </div>
        <div class="text-right text-xs text-gray-500 space-y-1">
          <p>Max unpinned score: {{ MARKET_VALUE_BASE_MAX }}</p>
          <p v-if="coreComplete && baseScore > 0">
            Base: {{ baseScore }}
            <span v-if="hasStrategicPin"> + pin {{ STRATEGIC_PIN_OVERRIDE }}</span>
          </p>
          <p v-else-if="!coreComplete" class="text-amber-700">
            Set the three core criteria for a full score
          </p>
        </div>
      </div>
    </section>

    <section class="rounded-lg border border-gray-200 bg-white p-4 space-y-4 shadow-sm">
      <h3 class="text-sm font-bold uppercase tracking-wide text-gray-500">Criteria</h3>

      <div
          v-for="(criterion, index) in criteria"
          :key="index"
          class="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 py-2 border-b border-gray-100 last:border-0"
      >
        <label
            class="sm:w-2/5 text-sm font-semibold text-gray-800"
            v-tippy="criterion.tooltip"
        >
          {{ criterion.name }}
        </label>
        <select
            v-model="criterion.selected"
            class="sm:w-3/5 rounded-md border border-gray-300 px-3 py-2 text-sm bg-white focus:ring-2 focus:ring-offset-1"
        >
          <option :value="null" disabled>Select a score</option>
          <option
              v-for="(desc, val) in criterion.options"
              :key="val"
              :value="Number(val)"
          >
            {{ desc }}
          </option>
        </select>
      </div>
    </section>

    <div class="flex flex-wrap items-center gap-3">
      <button
          type="button"
          class="px-4 py-2 rounded-md border border-gray-300 text-sm text-gray-700 hover:bg-gray-50"
          @click="copySummary"
      >
        Copy to clipboard
      </button>
      <button
          type="button"
          class="px-4 py-2 rounded-md border border-gray-300 text-sm text-gray-700 hover:bg-gray-50"
          @click="resetScores"
      >
        Reset
      </button>
      <p v-if="savedAt" class="text-xs text-gray-500 ml-auto">
        Saved locally {{ new Date(savedAt).toLocaleString() }}
      </p>
    </div>
  </div>
</template>
