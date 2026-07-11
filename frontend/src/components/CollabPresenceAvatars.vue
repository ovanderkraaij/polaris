<script setup lang="ts">
import { computed } from 'vue';
import type { CollabPresence } from '@/composables/collab/types';
import { collabUserColor } from '@/composables/collab/collabUserColor';

const props = withDefaults(
  defineProps<{
    users: CollabPresence[];
    /** Max avatars before showing a +N overflow chip. */
    maxVisible?: number;
    /** Overlap avatars slightly (stacked pill style). */
    stacked?: boolean;
  }>(),
  {
    maxVisible: 8,
    stacked: false,
  },
);

/** One entry per username (multiple tabs → single avatar). */
const uniqueUsers = computed(() => {
  const byName = new Map<string, CollabPresence>();
  for (const p of props.users) {
    if (!p.username) continue;
    byName.set(p.username.toLowerCase(), p);
  }
  return [...byName.values()].sort((a, b) =>
    a.username.localeCompare(b.username),
  );
});

const visibleUsers = computed(() => uniqueUsers.value.slice(0, props.maxVisible));
const overflowUsers = computed(() => uniqueUsers.value.slice(props.maxVisible));

const overflowLabel = computed(() =>
  overflowUsers.value.map((p) => p.username).join(', '),
);
</script>

<template>
  <div
      v-if="uniqueUsers.length"
      class="flex items-center shrink-0"
      :class="stacked ? '-space-x-1' : 'gap-1.5'"
  >
    <span
        v-for="p in visibleUsers"
        :key="p.clientId || p.username"
        class="w-6 h-6 rounded-full flex items-center justify-center text-white font-bold uppercase text-xs border-2 border-white shadow-sm ring-1 ring-black/10"
        :style="{ backgroundColor: collabUserColor(p.username) }"
        v-tippy="p.username"
    >
      {{ p.username[0] }}
    </span>
    <span
        v-if="overflowUsers.length"
        class="w-6 h-6 rounded-full flex items-center justify-center text-white font-bold text-[10px] border-2 border-white shadow-sm ring-1 ring-black/10 bg-gray-500"
        v-tippy="overflowLabel"
    >
      +{{ overflowUsers.length }}
    </span>
  </div>
</template>
