<script setup lang="ts">
import { computed } from 'vue';
import type { PiPlanningRisk } from '@/classes/businessObjects';
import { roamRiskStyle, roamStatusLabel, ROAM_BOARD_CHIP_STYLE } from '@/composables/usePiPlanningBoard';

const props = defineProps<{
  risk: PiPlanningRisk;
  teamLabel?: string;
  compact?: boolean;
  /** On ROAM board: neutral card, no status badge (quadrant shows status). */
  onBoard?: boolean;
}>();

const label = computed(() => {
  const text = (props.risk.text || '').trim();
  return text || 'Empty risk';
});

const teamTag = computed(() => props.teamLabel || props.risk.teamId);

const style = computed(() => (props.onBoard ? ROAM_BOARD_CHIP_STYLE : roamRiskStyle(props.risk.roam)));
</script>

<template>
  <div
      class="rounded-md border shadow-sm overflow-hidden cursor-grab active:cursor-grabbing select-none"
      :class="[
        style.cardBg,
        style.cardBorder,
        compact ? 'min-w-[8rem] max-w-[12rem]' : 'w-full max-w-full',
      ]"
  >
    <div class="px-2 py-1.5">
      <div class="flex items-center gap-1.5 min-w-0">
        <span
            class="shrink-0 text-[9px] font-bold uppercase tracking-wide px-1 py-0.5 rounded"
            :class="[style.teamTagBg, style.teamTagText]"
            :title="teamTag"
        >
          {{ teamTag }}
        </span>
        <span
            v-if="risk.roam && !onBoard"
            class="shrink-0 text-[9px] font-semibold px-1 py-0.5 rounded border"
            :class="[style.badgeBg, style.badgeText, style.badgeBorder]"
        >
          {{ roamStatusLabel(risk.roam) }}
        </span>
      </div>
      <p
          class="mt-1 text-[11px] text-gray-800 leading-snug line-clamp-3"
          :title="label"
      >
        {{ label }}
      </p>
    </div>
  </div>
</template>
