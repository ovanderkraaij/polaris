<script setup lang="ts">
defineProps<{
  html?: string | null;
  emptyText?: string;
}>();
</script>

<template>
  <div
      v-if="html"
      class="tracker-html text-sm text-gray-800 leading-relaxed max-h-80 overflow-y-auto"
      v-html="html"
  />
  <p v-else class="text-sm text-gray-500 italic m-0">
    {{ emptyText || 'No description in tracker.' }}
  </p>
</template>

<style scoped>
.tracker-html :deep(h2),
.tracker-html :deep(h3),
.tracker-html :deep(h4) {
  font-weight: 600;
  margin: 0.75em 0 0.35em;
}

.tracker-html :deep(h2) {
  font-size: 1em;
}

.tracker-html :deep(h3),
.tracker-html :deep(h4) {
  font-size: 0.95em;
}

.tracker-html :deep(p) {
  margin: 0.35em 0;
}

.tracker-html :deep(ul),
.tracker-html :deep(ol) {
  margin: 0.35em 0;
  padding-left: 1.25rem;
}

.tracker-html :deep(ul) {
  list-style: disc;
}

.tracker-html :deep(ol) {
  list-style: decimal;
}

.tracker-html :deep(li) {
  margin: 0.15em 0;
}

.tracker-html :deep(a) {
  color: inherit;
  text-decoration: underline;
}

.tracker-html :deep(strong) {
  font-weight: 600;
}

.tracker-html :deep(blockquote) {
  margin: 0.35em 0;
  padding-left: 0.75rem;
  border-left: 3px solid #e5e7eb;
  color: #4b5563;
}

.tracker-html :deep(table) {
  width: 100%;
  border-collapse: collapse;
  margin: 0.35em 0;
  font-size: 0.92em;
}

.tracker-html :deep(th),
.tracker-html :deep(td) {
  border: 1px solid #e5e7eb;
  padding: 0.25rem 0.5rem;
  text-align: left;
}
</style>
