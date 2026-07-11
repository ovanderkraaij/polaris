<!-- components/BoSectionHeader.vue -->
<script setup lang="ts">
withDefaults(defineProps<{
  title: string
  count: number | string
  isGlobal: boolean
  onToggle: () => void
  showViewToggle?: boolean
}>(), {
  showViewToggle: true,
})
</script>

<template>
  <summary class="flex items-center justify-between p-2 cursor-pointer w-full">
    <div class="flex justify-between items-center w-full">
      <span>{{ title }}</span>
    </div>

    <button
        v-if="showViewToggle"
        type="button"
        class="ml-2 inline-flex items-center justify-center w-6 h-6 rounded hover:bg-gray-200 focus:outline-none"
        @click.stop.prevent="onToggle()"
        :aria-label="isGlobal ? 'Switch to: Group by Epic' : 'Switch to: Global list'"
        v-tippy="isGlobal ? 'Group by Epic' : 'Global list'"
    >
      <svg v-if="isGlobal" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" class="w-4 h-4 opacity-70">
        <path fill="currentColor" d="M4 6h10v2H4zM4 11h14v2H4zM4 16h8v2H4z"/>
      </svg>
      <svg v-else xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" class="w-4 h-4 opacity-70">
        <path fill="currentColor" d="M4 6h4v12H4zM10 9h4v9h-4zM16 12h4v6h-4z"/>
      </svg>
    </button>

    <span>{{ count }}</span>

    <svg class="w-5 h-5 transition-transform group-open:rotate-90 ml-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
    </svg>
  </summary>
</template>