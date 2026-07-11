<script setup lang="ts">
import { computed } from 'vue';

export type CatalogPillDef = {
  value: string;
  label: string;
  abbrev?: string;
  bgColor: string;
  color?: string;
};

const props = defineProps<{
  values: string[];
  catalog: CatalogPillDef[];
}>();

const resolved = computed(() =>
  (props.values || []).map((value) => {
    const found = props.catalog.find((t) => t.value === value);
    if (found) return found;
    return {
      value,
      label: value,
      abbrev: value.slice(0, 3).toUpperCase(),
      bgColor: '#64748b',
      color: '#fff',
    };
  }),
);
</script>

<template>
  <div v-if="resolved.length" class="flex flex-wrap gap-0.5 items-center min-w-0 max-w-full">
    <span
        v-for="item in resolved"
        :key="item.value"
        class="text-[9px] font-semibold px-1 py-0.5 rounded leading-none truncate max-w-[5.5rem]"
        :style="{ backgroundColor: item.bgColor, color: item.color || '#fff' }"
        v-tippy="item.label"
    >
      {{ item.abbrev || item.label }}
    </span>
  </div>
</template>
