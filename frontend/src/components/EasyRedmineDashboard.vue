<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { fetchPortfolioBacklog } from '@/composables/useTracker';
import type {
  PortfolioBacklogEpic,
  PortfolioBacklogFeatureRequest,
  PortfolioBacklogResponse,
} from '@/types/tracker';
import { trackerIssueUrl, appColor } from '@/config/env';
import LoadingSpinner from '@/components/LoadingSpinner.vue';
import TrackerHtmlDescription from '@/components/TrackerHtmlDescription.vue';
import { useThemes } from '@/composables/useThemes';
import { useTrackerProvider } from '@/composables/useTrackerProvider';
import { getTrackerUiLabels } from '@/constants/trackerUi';

const { getThemeBgColor, getThemeColor, getThemeLabel } = useThemes();
const { provider } = useTrackerProvider();
const trackerUi = computed(() => getTrackerUiLabels(provider.value));

const props = defineProps<{
  releases: Array<{ id: string; title?: string; initiatives?: unknown[] }>;
  teams: unknown[];
  importingEpicId?: number | null;
  statusMessage?: string;
}>();

const emit = defineEmits<{
  (e: 'import-epic', epicId: number, importMode: 'initial' | 'reimport'): void;
}>();

const loading = ref(false);
const error = ref('');
const backlog = ref<PortfolioBacklogResponse | null>(null);
const expanded = ref<Record<number, boolean>>({});
const selectedFr = ref<{
  epicId: number;
  fr: PortfolioBacklogFeatureRequest;
} | null>(null);

const epics = computed(() => backlog.value?.epics ?? []);

const firstReleaseTitle = computed(() => {
  const r = props.releases?.[0];
  return r?.title || r?.id || 'first release';
});

function frSelectionKey(epicId: number, frId: number) {
  return `${epicId}::${frId}`;
}

function isFrSelected(epicId: number, fr: PortfolioBacklogFeatureRequest) {
  return (
      selectedFr.value?.epicId === epicId &&
      selectedFr.value?.fr.id === fr.id
  );
}

async function load() {
  loading.value = true;
  error.value = '';
  selectedFr.value = null;
  try {
    backlog.value = await fetchPortfolioBacklog();
    const nextExpanded: Record<number, boolean> = {};
    for (const epic of backlog.value.epics) {
      nextExpanded[epic.id] = true;
    }
    expanded.value = nextExpanded;
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : 'Failed to load portfolio backlog';
    backlog.value = null;
  } finally {
    loading.value = false;
  }
}

function toggleExpanded(epicId: number) {
  expanded.value = { ...expanded.value, [epicId]: !expanded.value[epicId] };
}

function selectFr(epic: PortfolioBacklogEpic, fr: PortfolioBacklogFeatureRequest) {
  if (isFrSelected(epic.id, fr)) {
    selectedFr.value = null;
    return;
  }
  selectedFr.value = { epicId: epic.id, fr };
}

function onImport(epic: PortfolioBacklogEpic) {
  if (props.importingEpicId != null) return;
  emit('import-epic', epic.id, epic.importMode);
}

defineExpose({ reload: load });

onMounted(() => {
  load();
});
</script>

<template>
  <div class="mx-auto w-full max-w-5xl px-4 py-4 space-y-4">
    <div class="flex flex-wrap items-center gap-3">
      <div class="text-left">
        <h2 class="text-lg font-semibold text-gray-900">{{ trackerUi.portfolioHeading }}</h2>
        <p class="text-sm text-gray-600 mt-0.5">
          Epics and feature requests in
          <span class="font-medium">{{ backlog?.projectName || 'Portfolio' }}</span>
          that are new or have new feature requests.
          Import adds epic to release <span class="font-medium">{{ firstReleaseTitle }}</span>.
        </p>
      </div>
      <button
          type="button"
          class="ml-auto px-3 py-1.5 text-sm rounded border border-gray-300 hover:bg-gray-50 disabled:opacity-50"
          :disabled="loading"
          @click="load"
      >
        Refresh
      </button>
    </div>

    <div v-if="backlog?.meta" class="text-xs text-gray-500 flex flex-wrap gap-x-4 gap-y-1 justify-center sm:justify-start">
      <span>{{ backlog.meta.listedEpics }} epic(s) to review</span>
      <span>{{ backlog.roadmapEpicCount }} epic(s) already in Polaris</span>
      <span v-if="backlog.meta.generatedAt">
        Updated {{ new Date(backlog.meta.generatedAt).toLocaleString() }}
      </span>
    </div>

    <p v-if="error" class="text-sm text-red-600 text-center">{{ error }}</p>
    <p
        v-else-if="statusMessage"
        class="text-sm rounded px-3 py-2 bg-green-50 text-green-900 border border-green-200 text-center"
    >{{ statusMessage }}</p>

    <LoadingSpinner :visible="loading" overlay label="Loading portfolio from Easy 8…" />

    <div
        v-if="!loading && !error && epics.length === 0"
        class="rounded border border-dashed border-gray-300 bg-gray-50 px-4 py-8 text-center text-sm text-gray-600"
    >
      Nothing to import — every Portfolio epic is in sync with Polaris.
    </div>

    <div v-else class="space-y-2">
      <div
          v-for="epic in epics"
          :key="epic.id"
          class="rounded border border-gray-200 bg-white shadow-sm overflow-hidden"
      >
        <div class="flex items-center gap-2 px-3 py-2 bg-gray-100 border-b border-gray-200">
          <button
              type="button"
              class="text-gray-500 w-5 shrink-0 text-left cursor-pointer"
              :aria-expanded="expanded[epic.id]"
              @click="toggleExpanded(epic.id)"
          >
            {{ expanded[epic.id] ? '▾' : '▸' }}
          </button>

          <img src="/images/epic.png" alt="Epic" class="w-4 h-4 shrink-0 opacity-80" />

          <div
              class="min-w-0 flex-1 flex flex-wrap items-center gap-2 cursor-pointer"
              @click="toggleExpanded(epic.id)"
          >
            <a
                :href="trackerIssueUrl(epic.id)"
                target="_blank"
                rel="noopener"
                class="text-sm font-semibold hover:underline shrink-0"
                :style="{ color: appColor }"
                @click.stop
            >{{ epic.id }}</a>
            <span class="text-sm font-medium text-gray-900 min-w-0 truncate">{{ epic.subject }}</span>
            <span
                v-if="!epic.onRoadmap"
                class="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 shrink-0"
            >New epic</span>
            <span
                v-else-if="epic.hasNewFeatureRequests"
                class="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 shrink-0"
            >{{ epic.newFeatureRequestCount }} new FR{{ epic.newFeatureRequestCount === 1 ? '' : 's' }}</span>
            <span class="text-xs text-gray-500 capitalize shrink-0">{{ epic.status }}</span>
          </div>

          <div
              v-if="epic.themes?.length"
              class="hidden sm:flex flex-wrap items-center justify-end gap-1 shrink-0 max-w-[280px]"
          >
            <span
                v-for="theme in epic.themes"
                :key="theme"
                class="text-xs py-0.5 px-2 rounded inline-block whitespace-nowrap"
                :style="{ backgroundColor: getThemeBgColor(theme), color: getThemeColor(theme) }"
            >{{ getThemeLabel(theme) }}</span>
          </div>

          <button
              type="button"
              class="shrink-0 px-3 py-1 text-xs font-semibold rounded text-white cursor-pointer disabled:opacity-50"
              :style="{ backgroundColor: appColor }"
              :disabled="importingEpicId === epic.id"
              @click.stop="onImport(epic)"
          >
            {{ epic.importMode === 'reimport' ? 'Re-import' : 'Import' }}
          </button>
        </div>

        <ul v-show="expanded[epic.id]" class="divide-y divide-gray-100">
          <li
              v-for="fr in epic.featureRequests"
              :key="frSelectionKey(epic.id, fr.id)"
          >
            <button
                type="button"
                class="w-full flex items-start gap-2 px-3 py-2 pl-10 text-left transition-colors"
                :class="isFrSelected(epic.id, fr)
                  ? 'bg-blue-50 ring-1 ring-inset ring-blue-200'
                  : 'hover:bg-gray-50'"
                @click="selectFr(epic, fr)"
            >
              <img
                  src="/images/new_feature.png"
                  alt="Feature request"
                  class="w-3.5 h-3.5 mt-0.5 shrink-0 opacity-80"
              />
              <span
                  class="text-xs shrink-0 tabular-nums underline-offset-2"
                  :class="[
                    fr.onRoadmap ? 'text-gray-400' : 'text-gray-900 font-medium',
                    isFrSelected(epic.id, fr) ? 'underline' : '',
                  ]"
              >{{ fr.id }}</span>
              <span
                  class="text-sm min-w-0 flex-1"
                  :class="fr.onRoadmap ? 'text-gray-400' : 'text-gray-900'"
              >{{ fr.subject }}</span>
              <span
                  v-if="fr.businessValue != null"
                  class="inline-flex items-center gap-1 shrink-0 tabular-nums text-xs font-semibold"
                  :class="fr.onRoadmap ? 'text-gray-400' : 'text-gray-800'"
              >
                <img
                    src="/images/business_objective.png"
                    alt=""
                    class="w-3.5 h-3.5 opacity-80"
                    v-tippy="'Business value'"
                />
                {{ fr.businessValue }}
              </span>
            </button>

            <div
                v-if="isFrSelected(epic.id, fr)"
                class="mx-3 mb-3 mt-2 ml-10 mr-3 p-3 rounded-md border border-blue-100 bg-blue-50/50"
            >
              <div class="flex flex-wrap items-center gap-2 mb-2">
                <span class="text-xs font-semibold text-gray-700">Description</span>
                <a
                    :href="trackerIssueUrl(fr.id)"
                    target="_blank"
                    rel="noopener"
                    class="text-xs hover:underline"
                    :style="{ color: appColor }"
                    @click.stop
                >Open in Easy 8 ↗</a>
              </div>
              <TrackerHtmlDescription
                  :html="fr.description"
                  empty-text="No description in tracker."
              />
            </div>
          </li>
          <li
              v-if="!epic.featureRequests.length"
              class="px-3 py-2 pl-10 text-xs text-gray-400 italic"
          >No feature requests under this epic.</li>
        </ul>
      </div>
    </div>

    <p class="text-xs text-gray-500 border-t border-gray-100 pt-3 text-center">
      Click a feature request to read its description.
      <span class="text-gray-900 font-medium"> Black</span> = not in Polaris;
      <span class="text-gray-400"> grey</span> = already imported.
    </p>
  </div>
</template>
