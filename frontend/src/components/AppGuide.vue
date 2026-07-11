<template>
  <div class="polaris-guide-wrapper max-w-5xl mx-auto pb-4" v-html="visibleHtml" />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useStore } from '@/composables/useStore';
import guideHtml from '@/content/polaris-guide.html?raw';

const props = defineProps<{
  /** Tab labels the current user can access (from BoardTabs). */
  visibleTabLabels?: string[];
}>();

const store = useStore();

/** Fallback when BoardTabs does not pass visibleTabLabels (should match getTabs in BoardTabs.vue). */
const ROLE_TAB_LABELS: Record<string, string[]> = {
  admin: [
    'Roadmap Planning',
    'Gantt',
    'Budget',
    'Capacity',
    'Commercial Roadmap',
    'Theme Roadmap',
    'PI Planning',
    'Effort',
    'Easy 8',
    'Tools',
    'Guide',
  ],
  pm: [
    'Roadmap Planning',
    'Gantt',
    'Budget',
    'Commercial Roadmap',
    'Theme Roadmap',
    'PI Planning',
    'Effort',
    'Easy 8',
    'Tools',
    'Guide',
  ],
  po: [
    'Roadmap Planning',
    'Gantt',
    'Budget',
    'Commercial Roadmap',
    'Theme Roadmap',
    'PI Planning',
    'Effort',
    'Easy 8',
    'Tools',
    'Guide',
  ],
  director: [
    'Roadmap Planning',
    'Gantt',
    'Capacity',
    'Commercial Roadmap',
    'Theme Roadmap',
    'PI Planning',
    'Effort',
    'Easy 8',
    'Tools',
    'Guide',
  ],
  other: ['Commercial Roadmap', 'Theme Roadmap', 'Tools', 'Guide'],
};

const allowedLabels = computed(() => {
  if (props.visibleTabLabels?.length) {
    return new Set([...props.visibleTabLabels, 'Guide']);
  }
  const role = store.effectiveRole || 'other';
  return new Set(ROLE_TAB_LABELS[role] ?? ROLE_TAB_LABELS.other);
});

const visibleHtml = computed(() => {
  const doc = new DOMParser().parseFromString(guideHtml, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return guideHtml;

  root.querySelectorAll('[data-guide-tab]').forEach((el) => {
    const tab = el.getAttribute('data-guide-tab');
    if (tab && !allowedLabels.value.has(tab)) {
      el.remove();
    }
  });

  return root.outerHTML;
});
</script>

<style scoped>
.polaris-guide-wrapper :deep(.polaris-guide strong) {
  font-weight: 600;
}
</style>
