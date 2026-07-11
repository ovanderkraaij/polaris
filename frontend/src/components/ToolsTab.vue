<script setup lang="ts">
import { ref } from 'vue';
import { appColor } from '@/config/env';
import FeatureRequestTool from '@/components/tools/FeatureRequestTool.vue';
import MarketValueTool from '@/components/tools/MarketValueTool.vue';
import TemplatesTool from '@/components/tools/TemplatesTool.vue';

type ToolId = 'features' | 'market-value' | 'templates';

const tools: Array<{ id: ToolId; label: string; description: string }> = [
  {
    id: 'features',
    label: 'Features',
    description: 'AI-assisted Portfolio feature request intake',
  },
  {
    id: 'market-value',
    label: 'Market value',
    description: 'Theoretical epic score for pitch preparation',
  },
  {
    id: 'templates',
    label: 'Templates',
    description: 'Pitch packs and process document downloads',
  },
];

const activeTool = ref<ToolId>('features');
</script>

<template>
  <div>
    <div class="rounded-lg border border-gray-200 bg-white shadow-sm overflow-hidden min-h-[calc(100vh-200px)]">
      <div class="flex flex-col md:flex-row min-h-[inherit]">
        <aside class="md:w-56 shrink-0 bg-gradient-to-b from-gray-50 to-gray-100/80 border-b md:border-b-0 md:border-r border-gray-200">
          <div class="px-4 py-4 border-b border-gray-200/80">
            <h2 class="text-xs font-bold uppercase tracking-widest text-gray-500">Tools</h2>
            <p class="text-xs text-gray-500 mt-1">Utilities for Polaris &amp; Portfolio</p>
          </div>
          <nav class="p-2 space-y-1">
            <button
                v-for="tool in tools"
                :key="tool.id"
                type="button"
                class="w-full text-left rounded-lg px-3 py-3 transition-colors"
                :class="activeTool === tool.id
                  ? 'text-white shadow-md'
                  : 'text-gray-700 hover:bg-white/80'"
                :style="activeTool === tool.id ? { backgroundColor: appColor } : {}"
                @click="activeTool = tool.id"
            >
              <span class="block text-sm font-semibold">{{ tool.label }}</span>
              <span
                  class="block text-xs mt-0.5"
                  :class="activeTool === tool.id ? 'text-white/90' : 'text-gray-500'"
              >
                {{ tool.description }}
              </span>
            </button>
          </nav>
        </aside>

        <main class="flex-1 p-6 md:p-8 overflow-y-auto bg-white">
          <FeatureRequestTool v-if="activeTool === 'features'" />
          <MarketValueTool v-else-if="activeTool === 'market-value'" />
          <TemplatesTool v-else-if="activeTool === 'templates'" />
        </main>
      </div>
    </div>
  </div>
</template>
