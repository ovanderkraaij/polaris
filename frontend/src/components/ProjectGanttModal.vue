<template>
  <div class="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
    <div class="bg-white rounded-lg shadow-lg p-6 w-[600px] max-h-[90vh] overflow-y-auto">
      <h2 class="text-xl font-bold mb-4">Project</h2>

      <!-- PI Keys -->
      <label class="block mb-2 font-semibold">Product Initiative keys:</label>
      <input
          v-model="localKeys"
          placeholder="Enter comma-separated Product Initiative keys"
          class="border rounded p-2 w-full mb-4"
      />

      <!-- Query Name -->
      <label class="block mb-2 font-semibold">Query name:</label>
      <input
          v-model="queryName"
          @input="nameDirty = true"
          placeholder="Query name (auto-filled)"
          class="border rounded p-2 w-full mb-4"
      />

      <!-- Load button -->
      <button
          @click="fetchInitiatives"
          class="bg-brand text-white px-4 py-2 rounded mb-4"
          :disabled="loading || !localKeys.trim()"
      >
        {{ loading ? 'Loading...' : 'Load Initiatives' }}
      </button>

      <!-- Theme Selector -->
      <div v-if="localAvailableThemes.length > 0">
        <label class="block mb-2 font-semibold">Select themes:</label>
        <Multiselect
            v-model="localThemes"
            mode="tags"
            :close-on-select="false"
            :searchable="true"
            :options="localAvailableThemes.map(theme => ({ value: theme, label: theme }))"
            placeholder="Select themes"
            class="w-full mb-4"
        />
      </div>
      <!-- Save Scope Toggle -->
      <label class="block font-semibold mb-2">Save scope:</label>
      <div class="mb-4">
        <label class="inline-flex items-center space-x-2">
          <input type="checkbox" v-model="isGlobal" />
          <span>Make this query global</span>
        </label>
      </div>
      <!-- Actions -->
      <div class="flex justify-between mt-6">
        <div class="space-x-2">
          <button @click="save" class="bg-gray-700 text-white px-4 py-2 rounded">Save</button>
          <button @click="close" class="bg-gray-300 px-4 py-2 rounded">Cancel</button>
        </div>
        <button
            @click="apply"
            :disabled="!localThemes.length"
            class="bg-blue-950 text-white px-4 py-2 rounded"
        >
          Apply
        </button>
      </div>

      <!-- Saved Queries -->
      <div v-if="props.savedQueries.length" class="mt-6">
        <p class="font-semibold mb-2">Saved Queries:</p>
        <ul class="space-y-1">
          <li v-for="q in props.savedQueries" :key="q.name" class="flex justify-between items-center">
            <span>{{ q.name }}</span>
            <div class="flex items-center space-x-2">
              <button @click="load(q)" class="text-brand hover:text-brand-hover" title="Load">
                <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a2 2 0 002 2h12a2 2 0 002-2v-1M12 12v9m0 0l-3-3m3 3l3-3M12 3v9" />
                </svg>
              </button>
              <button @click="del(q.name)" class="text-red-500 hover:text-red-700" title="Delete">
                <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import Multiselect from '@vueform/multiselect';
import { processData } from '@/composables/processData';
const { fetchInitiativesDrivingPI } = processData();

const props = defineProps<{
  piKeys: string;
  themes: string[];
  availableThemes: string[];
  savedQueries: { name: string; keys: string; themes: string[] }[];
}>();

const emit = defineEmits(['update:piKeys', 'update:themes', 'apply', 'close', 'save', 'load', 'delete']);

const localKeys = ref(props.piKeys);
const localThemes = ref<string[]>([...props.themes]);
const localAvailableThemes = ref<string[]>([...props.availableThemes]);
const isGlobal = ref(false);

const queryName = ref(props.piKeys);
const nameDirty = ref(false);
const loading = ref(false);

// Auto-sync query name unless manually changed
watch(() => localKeys.value, (val) => {
  if (!nameDirty.value) {
    queryName.value = val;
  }
});

async function fetchInitiatives() {
  loading.value = true;
  const keys = localKeys.value.split(',').map(k => k.trim()).filter(Boolean);
  const raw = await fetchInitiativesDrivingPI(keys);
  const themeLabels = new Set<string>();
  raw.forEach(i => (i.labels || []).forEach(l => themeLabels.add(l)));
  localAvailableThemes.value = Array.from(themeLabels);
  localThemes.value = [];
  loading.value = false;
}

function apply() {
  emit('update:piKeys', localKeys.value);
  emit('update:themes', localThemes.value);
  emit('apply');
}

function close() {
  emit('close');
}

function save() {
  if (!queryName.value.trim()) return;
  emit('save', {
    name: queryName.value.trim(),
    keys: localKeys.value,
    themes: [...localThemes.value],
    global: isGlobal.value
  });
}

function load(query: { name: string; keys: string; themes: string[] }) {
  localKeys.value = query.keys;
  localThemes.value = query.themes;
  localAvailableThemes.value = [...query.themes];
  queryName.value = query.name;
  nameDirty.value = true;
  emit('load', query);
}

function del(name: string) {
  emit('delete', name);
}
</script>