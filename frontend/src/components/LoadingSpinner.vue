<template>
  <div
      v-if="visible"
      :class="[
      overlay ? 'absolute inset-0 bg-white/60 z-50 flex' : 'inline-flex',
      'items-center justify-center'
    ]"
  >
    <div class="flex flex-col items-center">
      <svg
          :class="['animate-spin', sizeClass, 'text-gray-600 mb-2']"
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
      >
        <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" />
        <path
            class="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8v4l3-3-3-3v4a8 8 0 00-8 8z"
        />
      </svg>
      <div v-if="label" class="text-xs font-semibold text-gray-600 tracking-wide">
        {{ label }}
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  visible: boolean
  overlay?: boolean
  size?: 'sm' | 'md' | 'lg'
  label?: string
}>()

const sizeClass = computed(() => {
  switch (props.size) {
    case 'lg': return 'h-10 w-10'
    case 'sm': return 'h-4 w-4'
    default:   return 'h-6 w-6'
  }
})
</script>