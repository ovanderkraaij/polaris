<template>
  <transition name="fade">
    <div v-if="visible" class="fixed inset-0 z-[60] flex items-center justify-center">
      <div class="absolute inset-0 bg-black/40" @click="onCancel" />

      <div
          class="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white rounded-lg shadow-lg p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Create Epic"
      >
        <div class="flex items-center justify-between mb-3">
          <h2 class="text-lg font-semibold">Create Epic</h2>
          <button class="text-gray-500 hover:text-gray-700" @click="onCancel" aria-label="Close">✕</button>
        </div>

        <div class="space-y-4">
          <div>
            <label class="block text-sm font-medium mb-1">
              Title <span class="text-red-600">*</span>
            </label>
            <input
                v-model.trim="title"
                type="text"
                class="w-full p-2 border rounded"
                placeholder="Epic title"
            />
          </div>

          <div>
            <label class="block text-sm font-medium mb-1">
              Description <span class="text-red-600">*</span>
            </label>
            <textarea
                v-model.trim="description"
                rows="4"
                class="w-full p-2 border rounded resize-y"
                placeholder="Epic description (plain text)"
            />
          </div>

          <div>
            <label class="block text-sm font-medium mb-1">Product Manager</label>
            <Multiselect
                v-model="productManagers"
                mode="tags"
                :close-on-select="false"
                :searchable="true"
                :options="pmOptions"
                placeholder="Product managers"
                :append-to-body="true"
            />
          </div>

          <div>
            <label class="block text-sm font-medium mb-1">Teams</label>
            <Multiselect
                v-model="teams"
                mode="tags"
                :close-on-select="false"
                :searchable="true"
                :options="teamOptions"
                placeholder="Teams"
                :append-to-body="true"
            />
          </div>

          <div>
            <label class="block text-sm font-medium mb-1">Resources</label>
            <Multiselect
                v-model="resources"
                mode="tags"
                :close-on-select="false"
                :searchable="true"
                :options="resourceOptions"
                placeholder="Resources"
                :append-to-body="true"
            />
          </div>

          <div>
            <label class="block text-sm font-medium mb-1">Dependencies</label>
            <Multiselect
                v-model="dependencies"
                mode="tags"
                :close-on-select="false"
                :searchable="true"
                :options="dependencyOptions"
                placeholder="Depends on epics on this roadmap"
                :append-to-body="true"
            />
          </div>

          <div>
            <label class="block text-sm font-medium mb-1">Program</label>
            <Multiselect
                v-model="programs"
                mode="tags"
                :close-on-select="false"
                :searchable="true"
                :options="domainOptions"
                placeholder="Program"
                :append-to-body="true"
            />
          </div>

          <div>
            <label class="block text-sm font-medium mb-1">Themes</label>
            <Multiselect
                v-model="themeIds"
                mode="tags"
                :close-on-select="false"
                :searchable="true"
                :options="themeOptions"
                placeholder="Themes"
                :append-to-body="true"
            />
          </div>

          <div class="border-t border-gray-200 pt-4">
            <label class="block text-sm font-medium mb-1">Link feature requests (optional)</label>
            <p class="text-xs text-gray-500 mb-2">
              <template v-if="unlinkedLoading">Loading unlinked feature requests…</template>
              <template v-else-if="unlinkedError">{{ unlinkedError }}</template>
              <template v-else-if="unlinkedFrOptions.length">
                {{ unlinkedFrOptions.length }} unlinked feature request{{ unlinkedFrOptions.length === 1 ? '' : 's' }}
                in Portfolio — search by id or title.
              </template>
              <template v-else>
                No unlinked feature requests in Portfolio.
              </template>
            </p>
            <Multiselect
                v-model="linkedFeatureRequestIds"
                mode="tags"
                :close-on-select="false"
                :searchable="true"
                :options="unlinkedFrOptions"
                :disabled="unlinkedLoading || !!unlinkedError"
                placeholder="Search by id or title…"
                :append-to-body="true"
            />
          </div>

          <p v-if="error" class="text-sm text-red-600">{{ error }}</p>
        </div>

        <div class="mt-5 flex items-center justify-end space-x-2">
          <button class="px-4 py-2 rounded border" @click="onCancel" type="button" :disabled="saving">
            Cancel
          </button>
          <button
              class="px-4 py-2 rounded text-white"
              :class="canSave ? 'bg-brand hover:bg-brand-hover' : 'bg-gray-400 cursor-not-allowed'"
              :disabled="!canSave || saving"
              @click="onSave"
              type="button"
          >
            {{ saving ? 'Creating…' : 'Create Epic' }}
          </button>
        </div>
      </div>
    </div>
  </transition>
</template>

<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import Multiselect from '@vueform/multiselect';
import { domains } from '@/constants/domains';
import { themes } from '@/constants/themes';
import { fetchUnlinkedPortfolioFeatureRequests } from '@/composables/useTracker';

export type CreateEpicFormPayload = {
  title: string;
  description: string;
  productManagers: string[];
  teams: string[];
  resources: string[];
  dependencies: string[];
  domains: string[];
  themes: string[];
  featureRequestIds: number[];
};

const props = defineProps<{
  visible: boolean;
  saving?: boolean;
  error?: string;
  productManagers: Array<string | { value?: string; label?: string; initials?: string }>;
  teams: Array<{ abb?: string; label?: string }>;
  resources: Array<{ initials?: string; label?: string }>;
  allInitiatives: Array<{ id?: string; link?: string; title?: string }>;
}>();

const emit = defineEmits<{
  (e: 'cancel'): void;
  (e: 'save', payload: CreateEpicFormPayload): void;
}>();

const title = ref('');
const description = ref('');
const productManagers = ref<string[]>([]);
const teams = ref<string[]>([]);
const resources = ref<string[]>([]);
const dependencies = ref<string[]>([]);
const programs = ref<string[]>([]);
const themeIds = ref<string[]>([]);
const linkedFeatureRequestIds = ref<number[]>([]);
const unlinkedLoading = ref(false);
const unlinkedError = ref('');
const unlinkedFrOptions = ref<Array<{ value: number; label: string }>>([]);

const pmOptions = computed(() =>
    (props.productManagers || []).map((pm) => {
      if (typeof pm === 'string') return { value: pm, label: pm };
      const value = pm.value || pm.initials || pm.label || '';
      return { value, label: pm.label || value };
    }).filter((o) => o.value)
);

const teamOptions = computed(() =>
    (props.teams || []).map((t) => ({
      value: t.abb || '',
      label: t.label || t.abb || '',
    })).filter((o) => o.value)
);

const resourceOptions = computed(() =>
    (props.resources || []).map((r) => ({
      value: r.initials || '',
      label: r.initials || r.label || '',
    })).filter((o) => o.value)
);

const dependencyOptions = computed(() => {
  const extractNumericPart = (link: string | undefined) => {
    const match = link?.match(/\d+$/);
    return match ? parseInt(match[0], 10) : Number.MAX_SAFE_INTEGER;
  };

  return (props.allInitiatives || [])
      .filter((i) => i?.id && i?.link && !(i as { candidate?: boolean }).candidate)
      .sort((a, b) => {
        const numA = extractNumericPart(a.link);
        const numB = extractNumericPart(b.link);
        if (numA !== numB) return numA - numB;
        return String(a.title || '').localeCompare(String(b.title || ''));
      })
      .map((i) => ({
        value: i.id as string,
        label: `${i.link ?? '—'} - ${i.title ?? ''}`,
      }));
});

const domainOptions = domains;
const themeOptions = themes;

const canSave = computed(() => !!title.value.trim() && !!description.value.trim());

async function loadUnlinkedFeatureRequests() {
  unlinkedLoading.value = true;
  unlinkedError.value = '';
  try {
    const data = await fetchUnlinkedPortfolioFeatureRequests();
    unlinkedFrOptions.value = (data.featureRequests || []).map((fr) => ({
      value: fr.id,
      label: `#${fr.id} — ${fr.subject}`,
    }));
  } catch (err: unknown) {
    unlinkedFrOptions.value = [];
    unlinkedError.value =
        err instanceof Error ? err.message : 'Could not load unlinked feature requests';
  } finally {
    unlinkedLoading.value = false;
  }
}

function resetForm() {
  title.value = '';
  description.value = '';
  productManagers.value = [];
  teams.value = [];
  resources.value = [];
  dependencies.value = [];
  programs.value = [];
  themeIds.value = [];
  linkedFeatureRequestIds.value = [];
}

function onCancel() {
  emit('cancel');
}

function onSave() {
  if (!canSave.value) return;
  emit('save', {
    title: title.value.trim(),
    description: description.value.trim(),
    productManagers: [...productManagers.value],
    teams: [...teams.value],
    resources: [...resources.value],
    dependencies: [...dependencies.value],
    domains: [...programs.value],
    themes: [...themeIds.value],
    featureRequestIds: [...linkedFeatureRequestIds.value],
  });
}

watch(
    () => props.visible,
    (open) => {
      if (open) {
        void loadUnlinkedFeatureRequests();
      } else {
        resetForm();
        unlinkedError.value = '';
      }
    }
);

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.visible) onCancel();
}

watch(
    () => props.visible,
    (open) => {
      if (open) window.addEventListener('keydown', onKeydown);
      else window.removeEventListener('keydown', onKeydown);
    }
);

onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
</script>
