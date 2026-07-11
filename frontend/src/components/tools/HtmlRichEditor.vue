<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue';

const props = defineProps<{
  modelValue: string;
  placeholder?: string;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: string];
}>();

const editorRef = ref<HTMLElement | null>(null);
const isFocused = ref(false);

function syncFromModel(value: string) {
  const el = editorRef.value;
  if (!el || el.innerHTML === value) return;
  el.innerHTML = value || '';
}

function onInput() {
  emit('update:modelValue', editorRef.value?.innerHTML || '');
}

function runCommand(command: string) {
  editorRef.value?.focus();
  document.execCommand(command, false);
  onInput();
}

watch(
    () => props.modelValue,
    async (value) => {
      if (!isFocused.value) {
        await nextTick();
        syncFromModel(value || '');
      }
    },
    { immediate: true }
);

onMounted(() => {
  syncFromModel(props.modelValue || '');
});
</script>

<template>
  <div class="html-rich-editor rounded-md border border-gray-300 bg-white overflow-hidden focus-within:ring-2 focus-within:ring-offset-1">
    <div class="flex flex-wrap items-center gap-1 border-b border-gray-200 bg-gray-50 px-2 py-1.5">
      <button
          type="button"
          class="toolbar-btn"
          title="Bold"
          @mousedown.prevent
          @click="runCommand('bold')"
      >
        <strong>B</strong>
      </button>
      <button
          type="button"
          class="toolbar-btn"
          title="Bullet list"
          @mousedown.prevent
          @click="runCommand('insertUnorderedList')"
      >
        • List
      </button>
      <button
          type="button"
          class="toolbar-btn"
          title="Numbered list"
          @mousedown.prevent
          @click="runCommand('insertOrderedList')"
      >
        1. List
      </button>
    </div>

    <div
        ref="editorRef"
        class="editor-body text-sm text-gray-800 leading-relaxed min-h-[20rem] max-h-[32rem] overflow-y-auto px-3 py-2 outline-none"
        contenteditable="true"
        :data-placeholder="placeholder"
        @focus="isFocused = true"
        @blur="isFocused = false; onInput()"
        @input="onInput"
    />
  </div>
</template>

<style scoped>
.toolbar-btn {
  padding: 0.25rem 0.5rem;
  border-radius: 0.25rem;
  font-size: 0.75rem;
  font-weight: 500;
  color: #374151;
  border: 1px solid transparent;
  background: transparent;
  cursor: pointer;
}

.toolbar-btn:hover {
  background: #fff;
  border-color: #e5e7eb;
}

.editor-body:empty::before {
  content: attr(data-placeholder);
  color: #9ca3af;
  pointer-events: none;
}

.editor-body :deep(p) {
  margin: 0.35em 0;
}

.editor-body :deep(ul),
.editor-body :deep(ol) {
  margin: 0.35em 0;
  padding-left: 1.25rem;
}

.editor-body :deep(ul) {
  list-style: disc;
}

.editor-body :deep(ol) {
  list-style: decimal;
}

.editor-body :deep(li) {
  margin: 0.15em 0;
}

.editor-body :deep(strong) {
  font-weight: 600;
}
</style>
