<template>
  <div class="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
    <div class="bg-white p-6 rounded-lg shadow-xl w-full max-w-2xl">
      <!-- Header with Market Value and Calculated Value aligned left/right -->
      <div class="flex justify-between items-center mb-6">
        <h2 class="text-xl font-bold">Market Value</h2>
        <p class="font-bold text-brand">{{ calculatedValue }}</p>
      </div>

      <!-- Scoring Rows -->
      <div
          v-for="(criterion, index) in criteria"
          :key="index"
          class="mb-4 flex items-center justify-between gap-4"
      >
        <label
            class="block font-semibold w-2/5"
            v-tippy="criterion.tooltip"
        >{{ criterion.name }}</label>
        <select
            v-model="criterion.selected"
            class="w-3/5 p-2 border rounded text-left"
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

      <!-- Action Buttons -->
      <div class="mt-6 flex justify-end gap-2">
        <button
            @click="apply"
            class="bg-brand text-white px-4 py-2 text-xs uppercase rounded font-bold"
        >
          Apply
        </button>
        <button
            @click="$emit('close')"
            class="bg-gray-300 px-4 py-2 rounded text-xs uppercase font-bold"
        >
          Cancel
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue'
import { useMarketCriteria } from '@/composables/useMarketCriteria';
import {
    buildMarketValueBreakdown,
    computeMarketValueTotal,
    keyifyMarketCriterionName,
} from '@/utils/marketValueScore';

const { criteria } = useMarketCriteria();

interface MarketCriterion {
  name: string
  weight: number
  selected: number | null
  options: Record<number, string>
}

interface MarketValueData {
  total: number
  breakdown: Record<string, number>
}

const props = defineProps<{
  initialValue?: MarketValueData
}>()

const emit = defineEmits<{
  (e: 'save', value: MarketValueData): void
  (e: 'close'): void
}>()


watch(
    () => props.initialValue,
    (val) => {
      if (!val || !val.breakdown) return
      Object.entries(val.breakdown).forEach(([key, score]) => {
        const item = criteria.value.find((c) => keyifyMarketCriterionName(c.name) === key)
        if (item) item.selected = score
      })
    },
    { immediate: true }
)

const calculatedValue = computed(() => computeMarketValueTotal(criteria.value))

function apply() {
  emit('save', {
    total: calculatedValue.value,
    breakdown: buildMarketValueBreakdown(criteria.value),
  })
  emit('close')
}
</script>