<!-- GenericAdder.vue (or inline in the same file) -->
<script setup lang="ts">
import { ref } from 'vue';

const props = defineProps<{
  placeholder: string;
  buttonText?: string;
  autoClear?: boolean;          // default true
  splitOn?: RegExp | null;      // e.g. /[\s,]+/ to support multiple entries
  payload?: Record<string, any> // extra keys to pass back on add (e.g., { boIssueKey })
}>();

const emit = defineEmits<{
  (e: 'add', value: string, payload?: Record<string, any>): void
}>();

const draft = ref('');

function addOne(v: string) {
  const val = v.trim();
  if (!val) return;
  emit('add', val, props.payload);
}

function add() {
  const v = draft.value || '';
  if (!v.trim()) return;

  if (props.splitOn) {
    v.split(props.splitOn).filter(Boolean).forEach(addOne);
  } else {
    addOne(v);
  }

  if (props.autoClear !== false) draft.value = '';
}
</script>

<template>
  <div class="flex items-center gap-2">
    <input
        :placeholder="placeholder"
        v-model="draft"
        class="px-2 py-1 border border-slate-300 rounded text-sm"
        @keydown.enter.prevent="add"
    />
    <button class="text-xs px-2 py-1 rounded bg-slate-900 text-white" @click="add">
      {{ buttonText || 'Add' }}
    </button>
  </div>
</template>