<script setup lang="ts">
import EpicRow from '@/components/EpicRow.vue';
import type { Initiative, Release } from '@/classes/businessObjects';
import { epicGroupHeaderStyle } from '@/constants/planningItemColors';

defineProps<{
  release: Release;
  epicLink: string;
  epicTitle: string;
  initiative?: Initiative | null;
  detailsOpen: boolean;
  frCount: number;
  teams: unknown[];
  resources: unknown[];
  productManagers: unknown[];
  allInitiatives: unknown[];
  releases: Release[];
  piPill?: Record<string, unknown> | null;
  rowContext?: 'default' | 'piBacklog';
}>();

const emit = defineEmits<{
  'details-open-change': [open: boolean];
  'update-initiative': [initiative: Initiative];
}>();
</script>

<template>
  <div class="mb-3">
    <EpicRow
        v-if="initiative"
        :initiative="initiative"
        :all-teams="teams"
        :all-resources="resources"
        :all-productManagers="productManagers"
        :all-initiatives="allInitiatives"
        :releases="releases"
        :current-release-id="release.id"
        :pi-pill="piPill"
        :details-open="detailsOpen"
        :row-context="rowContext"
        @details-open-change="emit('details-open-change', $event)"
        @update-initiative="emit('update-initiative', $event)"
    />

    <div
        v-else
        class="flex items-center gap-2 px-2 py-2 border rounded-md mb-1"
        :style="epicGroupHeaderStyle()"
    >
      <img src="/images/epic.png" alt="" class="w-4 h-4 shrink-0 opacity-70" />
      <span class="truncate text-sm font-semibold min-w-0 flex-1" :title="epicTitle">{{ epicTitle }}</span>
      <span class="text-xs text-gray-500 shrink-0">{{ frCount }}</span>
    </div>

    <div class="mt-1">
      <slot />
    </div>
  </div>
</template>
