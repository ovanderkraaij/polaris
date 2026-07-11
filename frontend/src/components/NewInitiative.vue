<script setup lang="ts">
import { ref, computed } from 'vue';
import { nanoid } from 'nanoid';
import type { Initiative } from '../classes/businessObjects';
import { processData } from "@/composables/processData";
import { useInitiativeCreation } from "@/composables/useInitiativeCreation";
import LoadingSpinner from '@/components/LoadingSpinner.vue';

const { normalizeInitiative, createEpicFromKey } = useInitiativeCreation();
const { fetchEpicByKey, convertTrackerEpicToInitiative } = processData();

const props = defineProps({
  isCandidate: {
    type: Boolean,
    default: false
  },
  allTeams: {
    type: Array,
    default: () => []
  }
});

const emit = defineEmits<{ (e: 'add', payload: Initiative): void }>();

const title = ref('');
const focused = ref(false);
const isLoading = ref(false);

const placeholderText = computed(() =>
    !focused.value
        ? props.isCandidate
            ? '+ Add roadmap candidate'
            : '+ Import Epic'
        : props.isCandidate
            ? 'Enter a title for the candidate'
            : 'Enter Epic id (e.g. 100)'
);

/** Epic id (mock/Redmine) or legacy PROJECT-123 key */
function isTrackerEpicRef(str: string): boolean {
  const s = str.trim();
  return /^\d+$/.test(s) || /^[A-Z][A-Z0-9]+-\d+$/.test(s);
}

async function createInitiative(e: Event) {
  e.preventDefault();
  const input = title.value.trim();
  if (!input || isLoading.value) return;

  let initiative: Initiative;

  if (isTrackerEpicRef(input)) {
    try {
      isLoading.value = true;
      // Restrict on BE to PI/I when adding via NewInitiative
      const ticket = await fetchEpicByKey(input);
      if (ticket && ticket.allowed !== false) {
        initiative = normalizeInitiative(
            convertTrackerEpicToInitiative(ticket, props.allTeams),
            props.isCandidate
        );
      } else {
        // fallback: plain candidate with typed title
        initiative = normalizeInitiative({ title: input }, props.isCandidate);
      }
    } catch {
      initiative = normalizeInitiative({ title: input }, props.isCandidate);
    } finally {
      isLoading.value = false;
    }
  } else {
    initiative = normalizeInitiative({ title: input }, props.isCandidate);
  }

  emit('add', initiative);
  title.value = '';
}
</script>

<template>
  <div class="relative">
    <textarea
        style="outline: none !important"
        :placeholder="placeholderText"
        class="focus:bg-white focus:shadow resize-none rounded w-full border-none bg-transparent p-2 cursor-pointer"
        v-model="title"
        :disabled="isLoading"
        @focus="focused = true"
        @blur="focused = false"
        @keydown.tab="createInitiative($event)"
        @keyup.enter="createInitiative($event)"
        :class="{ 'h-7': !focused, 'h-20': focused, 'opacity-60 cursor-wait': isLoading }"
    />
    <!-- Consistent spinner overlay reused from RoadmapFilter -->
    <LoadingSpinner :visible="isLoading" overlay label="Fetching Epic from tracker…" />
  </div>
</template>