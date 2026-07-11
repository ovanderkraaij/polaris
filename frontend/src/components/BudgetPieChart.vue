<template>
  <div class="relative  w-full h-full">
    <svg viewBox="0 0 36 36" class="w-full h-full transform">
      <!-- Background Circle -->
      <circle
          cx="18"
          cy="18"
          r="16"
          fill="none"
          stroke="#e5e7eb"
          stroke-width="4"
      />

      <!-- Full green circle if spent is 0 and budget > 0 -->
      <circle
          v-if="props.budget > 0 && props.spent === 0"
          cx="18"
          cy="18"
          r="16"
          fill="none"
          stroke="green"
          stroke-width="4"
      />

      <!-- Spent Arc (dark gray) -->
      <path
          v-else
          :d="describeArc(18, 18, 16, 0, Math.min(spentAngle, 360))"
          fill="none"
          stroke="#999"
          stroke-width="4"
          stroke-linecap="round"
      />

      <!-- Remaining Arc (green/orange), only if under budget and has room -->
      <path
          v-if="!isOverBudget && remainingAngle > 0 && props.spent !== 0"
          :d="describeArc(18, 18, 16, spentAngle, 360)"
          fill="none"
          :stroke="strokeColor"
          stroke-width="4"
          stroke-linecap="round"
      />

      <!-- Red circle if over budget or fully spent -->
      <circle
          v-if="isOverBudget || percentSpent === 100"
          cx="18"
          cy="18"
          r="16"
          fill="none"
          stroke="red"
          stroke-width="4"
      />
    </svg>

    <!-- Center Label -->
    <div class="absolute inset-0 flex items-center justify-center">
      <span
          class="text-xs font-medium"
          :class="{ 'text-red-600': isOverBudget, 'text-gray-700': !isOverBudget }"
      >
        {{ 100 - percentSpent }}%
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps({
  budget: { type: Number, required: true },
  spent: { type: Number, required: true },
});

const isOverBudget = computed(() => props.spent > props.budget);

const percentSpent = computed(() => {
  if (props.budget === 0) return 0;
  return Math.round((props.spent / props.budget) * 100);
});

const spentAngle = computed(() => {
  if (props.budget === 0) return 0;
  return (360 * props.spent) / props.budget;
});

const remainingAngle = computed(() => 360 - spentAngle.value);

const strokeColor = computed(() => {
  if (percentSpent.value >= 100) return "#999";
  if (percentSpent.value >= 80) return "orange";
  return "green";
});

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const angleRad = ((angleDeg - 90) * Math.PI) / 180.0;
  return {
    x: cx + r * Math.cos(angleRad),
    y: cy + r * Math.sin(angleRad),
  };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArcFlag = endAngle - startAngle > 180 ? '1' : '0';
  return [
    'M', start.x, start.y,
    'A', r, r, 0, largeArcFlag, 0, end.x, end.y
  ].join(' ');
}
</script>