<template>
  <div class="grid grid-cols-2 gap-4">
    <div>
      <div class="flex items-center justify-between text-xs mb-1">
        <span class="font-medium">FE Capacity</span>
        <span>{{ feUsed }} / {{ feAvail }}</span>
      </div>
      <div class="w-full h-3 bg-gray-200 rounded-full overflow-hidden">
        <div
            class="h-3"
            :class="feOver ? 'bg-red-500' : 'bg-gray-900'"
            :style="{ width: feAvail ? Math.min(100, (feUsed / feAvail) * 100) + '%' : '0%' }"
        />
      </div>
    </div>

    <div>
      <div class="flex items-center justify-between text-xs mb-1">
        <span class="font-medium">BE Capacity</span>
        <span>{{ beUsed }} / {{ beAvail }}</span>
      </div>
      <div class="w-full h-3 bg-gray-200 rounded-full overflow-hidden">
        <div
            class="h-3"
            :class="beOver ? 'bg-red-500' : 'bg-gray-900'"
            :style="{ width: beAvail ? Math.min(100, (beUsed / beAvail) * 100) + '%' : '0%' }"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

interface Props {
  feAvail: number
  beAvail: number
  feUsed: number
  beUsed: number
}

const props = defineProps<Props>()

const feOver = computed(() => props.feUsed > props.feAvail)
const beOver = computed(() => props.beUsed > props.beAvail)

// Optional percentages if you want to show tooltips later
const fePct = computed(() => (props.feAvail > 0 ? Math.min(100, Math.round((props.feUsed / props.feAvail) * 100)) : 0))
const bePct = computed(() => (props.beAvail > 0 ? Math.min(100, Math.round((props.beUsed / props.beAvail) * 100)) : 0))
</script>

<style scoped>
/* Keep styling minimal; colors come from Tailwind utility classes */
</style>
