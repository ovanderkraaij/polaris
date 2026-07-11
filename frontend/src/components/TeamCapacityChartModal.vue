<template>
  <div v-if="visible" class="fixed inset-0 z-[9999] bg-black bg-opacity-40 flex items-center justify-center z-50">
    <div class="bg-white rounded-lg shadow-xl w-[500px] max-w-full p-5 relative">
      <button class="absolute top-2 right-3 text-gray-400 hover:text-black" @click="$emit('close')">
        &times;
      </button>

      <div v-if="chartData">
        <TeamCapacityPieChart
            ref="chartRef"
            :total-effort="totalCapacity"
            :team-title="teamTitle"
            :release="release"
            :team="team"
            :data="chartData"
            :visible="visible"
        />
      </div>
      <div v-else class="text-center text-gray-500 text-sm">No data available</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import TeamCapacityPieChart from "@/components/TeamCapacityPieChart.vue";
import type { Release, ResourcePlan } from "@/classes/businessObjects";
import {
  getEffortAndCapacityForTeamInRelease,
  getTotalEffortAndCapacityForRelease
} from "@/composables/useCapacity";

const props = defineProps<{
  visible: boolean;
  release: Release | null;
  team: string | null;        // team abbreviation when showing a single team
  teamTitle: string | null;   // display title/chip
  plan: ResourcePlan | null;
  isTotal: boolean;           // true => show totals across all teams
}>();

defineEmits<{ (e: "close"): void }>();

const totalCapacity = ref(0);

const chartData = computed(() => {
  if (!props.release || !props.plan) {
    console.warn("🚫 Missing props for chartData");
    return null;
  }

  const isTotal = !!props.isTotal;
  const result = isTotal
      ? getTotalEffortAndCapacityForRelease(props.release, props.plan)
      : getEffortAndCapacityForTeamInRelease(props.release, props.plan, String(props.team || ""));

  if (!result) return null;

  const { cap, effort } = result;
  const margins = (result as any).margins || { p1: 0, other: 0 };

  totalCapacity.value = cap.gross;

  if (cap.gross === 0) {
    console.warn("🟡 Gross capacity is zero — skipping chart rendering");
    return null;
  }

  const p1 = Math.round((margins.p1 / 100) * cap.gross);
  const other = Math.round((margins.other / 100) * cap.gross);
  const initiativeEffort = Math.round(effort.total || 0);
  const remainder = Math.max(0, cap.gross - p1 - other - initiativeEffort);

  return [
    { name: "Bugs", value: p1 },
    { name: "Maintenance", value: other },
    { name: "Initiatives", value: initiativeEffort },
    { name: "Unassigned", value: remainder }
  ];
});
</script>