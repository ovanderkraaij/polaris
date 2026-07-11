<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { appColor } from '@/config/env';
import {
    fetchPortfolioTemplates,
    type PortfolioTemplate,
} from '@/composables/usePortfolioTemplates';

const templates = ref<PortfolioTemplate[]>([]);
const loading = ref(true);
const error = ref('');

onMounted(async () => {
    try {
        templates.value = await fetchPortfolioTemplates();
    } catch (e: unknown) {
        error.value = e instanceof Error ? e.message : 'Failed to load templates';
    } finally {
        loading.value = false;
    }
});
</script>

<template>
  <div class="max-w-4xl mx-auto space-y-6">
    <header>
      <h2 class="text-xl font-bold text-gray-900">Templates</h2>
      <p class="text-sm text-gray-600 mt-1">
        Official Polaris templates for product process artifacts. Download a file, fill it in
        locally, and use it in your pitch or board workflow.
      </p>
    </header>

    <p v-if="loading" class="text-sm text-gray-500">Loading templates…</p>
    <p v-else-if="error" class="text-sm text-red-600">{{ error }}</p>

    <div v-else class="space-y-3">
      <article
          v-for="template in templates"
          :key="template.id"
          class="rounded-lg border border-gray-200 bg-white p-4 shadow-sm flex flex-col sm:flex-row sm:items-center gap-4"
      >
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-2 flex-wrap">
            <h3 class="text-sm font-bold text-gray-900">{{ template.name }}</h3>
            <span class="text-[11px] font-semibold uppercase tracking-wide text-gray-500 bg-gray-100 px-2 py-0.5 rounded">
              {{ template.format }}
            </span>
          </div>
          <p class="text-sm text-gray-600 mt-1">{{ template.description }}</p>
        </div>
        <a
            :href="template.downloadPath"
            class="inline-flex shrink-0 items-center justify-center px-4 py-2 rounded-md text-white text-sm font-semibold hover:opacity-90 transition-opacity"
            :style="{ backgroundColor: appColor }"
            download
        >
          Download{{ template.extension }}
        </a>
      </article>

      <p v-if="templates.length === 0" class="text-sm text-gray-500">
        No templates are available yet.
      </p>
    </div>
  </div>
</template>
