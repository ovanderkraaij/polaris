<template>
  <transition name="fade">
    <div v-if="visible" class="fixed inset-0 z-50 flex items-center justify-center">
      <div class="absolute inset-0 bg-black/40" @click="onCancel" />

      <div
          class="relative w-full max-w-xl bg-white rounded-lg shadow-lg p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add team"
      >
        <div class="flex items-center justify-between mb-3">
          <h2 class="text-lg font-semibold">Add team</h2>
          <button class="text-gray-500 hover:text-gray-700" @click="onCancel" aria-label="Close">✕</button>
        </div>

        <div class="space-y-4">
          <div>
            <label class="block text-sm font-medium mb-1">
              Short (ABB) <span class="text-red-600">*</span>
            </label>
            <input
                v-model.trim="abb"
                type="text"
                class="w-full p-2 border rounded"
                @input="abb = abb.toLowerCase()"
                placeholder="e.g. fe"
            />
            <p v-if="abbError" class="text-xs text-red-600 mt-1">{{ abbError }}</p>
          </div>

          <div>
            <label class="block text-sm font-medium mb-1">
              Team name <span class="text-red-600">*</span>
            </label>
            <input
                v-model.trim="teamName"
                type="text"
                class="w-full p-2 border rounded"
                placeholder="e.g. Frontend"
            />
            <p v-if="nameError" class="text-xs text-red-600 mt-1">{{ nameError }}</p>
          </div>
        </div>

        <div class="mt-5 flex items-center justify-end space-x-2">
          <button class="px-4 py-2 rounded border" @click="onCancel" type="button">Cancel</button>
          <button
              class="px-4 py-2 rounded text-white"
              :class="canAdd ? 'bg-brand hover:bg-brand-hover' : 'bg-gray-400 cursor-not-allowed'"
              :disabled="!canAdd"
              @click="onAdd"
              type="button"
          >
            Add
          </button>
        </div>
      </div>
    </div>
  </transition>
</template>

<script setup lang="ts">
import { ref, computed, watch, onBeforeUnmount } from 'vue'

type ExistingTeam = {
  abb?: string
  label?: string
  name?: string
}

type TeamPickerPayload = {
  abb: string
  label: string
}

const props = defineProps<{
  visible: boolean
  existingTeams: ExistingTeam[]
}>()

const emit = defineEmits<{
  (e: 'cancel'): void
  (e: 'close'): void
  (e: 'add', payload: TeamPickerPayload): void
  (e: 'confirm', payload: TeamPickerPayload): void
}>()

const abb = ref('')
const teamName = ref('')

const existingAbbs = computed(() => new Set(
    (props.existingTeams || [])
        .map(t => (t.abb || '').trim().toLowerCase())
        .filter(Boolean)
))
const existingNames = computed(() => new Set(
    (props.existingTeams || [])
        .map(t => (t.label || t.name || '').trim().toLowerCase())
        .filter(Boolean)
))

const abbError = computed(() => {
  const v = abb.value.trim().toLowerCase()
  if (!v) return 'Short (ABB) is required.'
  if (existingAbbs.value.has(v)) return 'This Short (ABB) already exists.'
  return ''
})

const nameError = computed(() => {
  const v = teamName.value.trim()
  if (!v) return 'Team name is required.'
  if (existingNames.value.has(v.toLowerCase())) return 'A team with this name already exists.'
  return ''
})

const canAdd = computed(() => !abbError.value && !nameError.value)

function closeAndReset() {
  abb.value = ''
  teamName.value = ''
}

function onCancel() {
  emit('cancel')
  emit('close')
  closeAndReset()
}

function onAdd() {
  if (!canAdd.value) return
  const payload: TeamPickerPayload = {
    abb: abb.value.trim().toLowerCase(),
    label: teamName.value.trim(),
  }
  emit('add', payload)
  emit('confirm', payload)
  emit('cancel')
  emit('close')
  closeAndReset()
}

function handleEsc(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.visible) onCancel()
}

watch(() => props.visible, (v) => {
  if (v) {
    closeAndReset()
    window.addEventListener('keydown', handleEsc)
  } else {
    window.removeEventListener('keydown', handleEsc)
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleEsc)
})
</script>

<style scoped>
.fade-enter-active, .fade-leave-active { transition: opacity .15s }
.fade-enter-from, .fade-leave-to { opacity: 0 }
</style>
