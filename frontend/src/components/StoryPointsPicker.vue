<script setup lang="ts">
import { computed } from 'vue';
import { appColor } from '@/config/env';
import { STORY_POINT_VALUES, normalizeStoryPoints } from '@/constants/storyPoints';

const props = defineProps<{
  modelValue: number | null | undefined;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: number];
}>();

const selected = computed(() => normalizeStoryPoints(props.modelValue));

const row1 = STORY_POINT_VALUES.slice(0, 4);
const row2 = STORY_POINT_VALUES.slice(4);

function select(value: number) {
  emit('update:modelValue', value);
}
</script>

<template>
  <div class="space-y-2">
    <div class="flex items-center gap-2">
      <button
          v-for="value in row1"
          :key="'sp-' + value"
          type="button"
          class="w-9 h-9 rounded-full border text-sm font-semibold tabular-nums transition-colors"
          :class="selected === value
            ? 'text-white border-transparent'
            : 'bg-white text-gray-700 border-gray-300 hover:border-gray-400'"
          :style="selected === value ? { backgroundColor: appColor } : {}"
          :aria-pressed="selected === value"
          :aria-label="`Story points ${value}`"
          @click="select(value)"
      >
        {{ value }}
      </button>
    </div>
    <div class="flex items-center gap-2">
      <button
          v-for="value in row2"
          :key="'sp-' + value"
          type="button"
          class="w-9 h-9 rounded-full border text-sm font-semibold tabular-nums transition-colors"
          :class="selected === value
            ? 'text-white border-transparent'
            : 'bg-white text-gray-700 border-gray-300 hover:border-gray-400'"
          :style="selected === value ? { backgroundColor: appColor } : {}"
          :aria-pressed="selected === value"
          :aria-label="`Story points ${value}`"
          @click="select(value)"
      >
        {{ value }}
      </button>
    </div>
  </div>
</template>
