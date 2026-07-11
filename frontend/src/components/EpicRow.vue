<script setup lang="ts">
import type { ID, Initiative } from '../classes/businessObjects';
import RoadmapInitiative from '@/components/RoadmapInitiative.vue';

defineProps<{
  initiative: Initiative;
  allInitiatives: unknown[];
  allProductManagers: unknown[];
  allTeams: unknown[];
  allResources: unknown[];
  releases?: unknown[];
  currentReleaseId?: string | number;
  piPill?: Record<string, unknown> | null;
  detailsOpen?: boolean;
  rowContext?: 'default' | 'piBacklog';
}>();

const emit = defineEmits<{
  (e: 'delete', payload: ID): void;
  (e: 'update-initiative', payload: Initiative): void;
  (e: 'move-initiative', payload: Initiative): void;
  (e: 'dragend'): void;
  (e: 'details-open-change', open: boolean): void;
}>();
</script>

<template>
  <RoadmapInitiative
      layout="row"
      v-bind="$props"
      @update-initiative="emit('update-initiative', $event)"
      @delete="emit('delete', $event)"
      @move-initiative="emit('move-initiative', $event)"
      @dragend="emit('dragend')"
      @details-open-change="emit('details-open-change', $event)"
  />
</template>
