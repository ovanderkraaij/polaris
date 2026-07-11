<script setup lang="ts">
import { computed } from 'vue';
import Multiselect from '@vueform/multiselect';
import { trackerIssueUrl } from '@/config/env';
import { planningTypeLabel, planningItemIcon, linkedWorkIcon } from '@/composables/usePlanningItems';
import TrackerHtmlDescription from '@/components/TrackerHtmlDescription.vue';
import StoryPointsPicker from '@/components/StoryPointsPicker.vue';
import { normalizeStoryPoints } from '@/constants/storyPoints';

type BO = Record<string, any>;
type Release = Record<string, any>;

const props = defineProps<{
  bo: BO;
  release: Release;
  // callbacks from parent
  onUpdateBO: (bo: BO, release: Release, field: string, value: any) => void;
  connectedEpicsForBO: (bo: BO) => Array<{ key: string; summary: string; kind?: string }>;
  // options
  themes: Array<{ value: string; label: string } | string>;
  drivers: Array<{ value: string; label: string } | string>;
  /** PI Planning: prerequisite FR options (planningSelectionId values). */
  frDependencyOptions?: Array<{ value: string; label: string }>;
  /** Current FR key — excluded from dependency picker. */
  frKey?: string;
}>();

function clamp0to10(v: number) {
  const n = Number(v);
  if (Number.isNaN(n)) return 0;
  return Math.min(10, Math.max(0, Math.round(n)));
}

function updateMarketValue(raw: number) {
  props.onUpdateBO(props.bo, props.release, 'marketValue', clamp0to10(raw));
}

/** Coerce to a non-negative integer (hours) */
function asHours(v: any) {
  const n = Math.max(0, Number(v) || 0);
  return Math.round(n);
}

/** FE/BE updaters (per-BO) */
function updateBoFE(raw: any) {
  props.onUpdateBO(props.bo, props.release, 'bFrontEnd', asHours(raw));
}
function updateBoBE(raw: any) {
  props.onUpdateBO(props.bo, props.release, 'bBackEnd', asHours(raw));
}

/** UI guard: keep inReleaseId aligned with deliveredInRelease */
function handleDeliveredToggle(evt: Event) {
  const checked = (evt.target as HTMLInputElement).checked;

  // 1) flip delivered flag
  props.onUpdateBO(props.bo, props.release, 'deliveredInRelease', checked);

  if (!checked) {
    props.onUpdateBO(props.bo, props.release, 'showOnRoadmap', false);
  }
}

/** Extra guard: roadmap checkbox should never turn on if not delivered */
function handleShowOnRoadmapToggle(evt: Event) {
  const checked = (evt.target as HTMLInputElement).checked;
  if (props.bo.deliveredInRelease !== true && checked) {
    (evt.target as HTMLInputElement).checked = false;
    return;
  }
  props.onUpdateBO(props.bo, props.release, 'showOnRoadmap', checked);
}

const issueSectionLabel = computed(() => {
  const type = props.bo?.planningItemType === 'issue' ? 'Issue' : planningTypeLabel(props.bo?.planningItemType);
  return `${type} # and title`;
});

const itemIcon = computed(() => planningItemIcon(props.bo?.planningItemType));

const isFeatureRequest = computed(
    () => !props.bo?.planningItemType || props.bo.planningItemType === 'featureRequest',
);

const storyPointsValue = computed(() => normalizeStoryPoints(props.bo?.storyPoints));

function updateStoryPoints(value: number) {
  props.onUpdateBO(props.bo, props.release, 'storyPoints', value);
}

const showFrDependencies = computed(() => Array.isArray(props.frDependencyOptions));

const frDependencyValues = computed({
  get: () => {
    const deps = props.bo?.dependencies;
    return Array.isArray(deps) ? deps.map((d: unknown) => String(d)) : [];
  },
  set: (val: string[]) => {
    props.onUpdateBO(props.bo, props.release, 'dependencies', val);
  },
});

function toggleFrDependencyVisible() {
  props.onUpdateBO(
    props.bo,
    props.release,
    'dependency_visible',
    !props.bo?.dependency_visible,
  );
}
</script>

<template>
  <div class="w-full bg-gray-50 border-t border-gray-200 overflow-hidden">
    <!-- Value / Market Value (0–10) -->
    <p class="text-sm text-left bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold">Value (0–10)</p>
    <div class="px-3 py-2">
      <div class="flex items-center gap-3">
        <input
            type="range"
            min="0"
            max="10"
            :value="Number(bo.marketValue) || 0"
            class="w-full slider-green"
            :style="{ '--value': (((Number(bo.marketValue) || 0) / 10) * 100) + '%' }"
            @input="updateMarketValue(Number(($event.target as HTMLInputElement).value))"
        />
        <input
            type="number"
            min="0"
            max="10"
            step="1"
            class="w-16 text-center border border-gray-300 rounded text-right p-0"
            :value="Number(bo.marketValue) || 0"
            @change="updateMarketValue(Number(($event.target as HTMLInputElement).value))"
        />
      </div>
    </div>

    <!-- Effort (hours) for this BO -->
    <p class="text-sm text-left bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold">Effort (hours)</p>
    <div class="px-3 py-2">
      <div class="grid grid-cols-2 gap-3 w-full">
        <label class="text-xs text-gray-700 flex flex-col gap-1">
          <span>Frontend</span>
          <input
              type="number"
              inputmode="numeric"
              min="0"
              step="1"
              class="text-sm bg-white border border-gray-300 rounded px-2 py-1 w-full text-right"
              :value="Number(bo.bFrontEnd) || 0"
              @change="updateBoFE(($event.target as HTMLInputElement).value)"
          />
        </label>

        <label class="text-xs text-gray-700 flex flex-col gap-1">
          <span>Backend</span>
          <input
              type="number"
              inputmode="numeric"
              min="0"
              step="1"
              class="text-sm bg-white border border-gray-300 rounded px-2 py-1 w-full text-right"
              :value="Number(bo.bBackEnd) || 0"
              @change="updateBoBE(($event.target as HTMLInputElement).value)"
          />
        </label>
      </div>

      <p class="mt-2 text-[11px] text-gray-500">
        These hours are used for roadmap planning. During PI planning, effort will come from EPICs linked to this BO.
      </p>
    </div>

    <template v-if="isFeatureRequest">
      <p class="text-sm text-left bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold">Story points</p>
      <div class="px-3 py-2">
        <StoryPointsPicker
            :model-value="storyPointsValue"
            @update:model-value="updateStoryPoints"
        />
        <p class="mt-2 text-[11px] text-gray-500">
          Use when FE/BE hour estimates are not available. Synced to Easy 8.
        </p>
      </div>
    </template>

    <!-- Delivered in this release -->
    <p class="text-sm text-left bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold">Delivered in this release</p>
    <div class="px-3 py-2">
      <label class="inline-flex items-center gap-2 text-sm">
        <input
            type="checkbox"
            class="h-4 w-4"
            :checked="bo.deliveredInRelease"
            :disabled="!bo.deliveredInRelease && bo._lockedElsewhere"
            :title="!bo.deliveredInRelease && bo._lockedElsewhere ? 'Selected in another release for this PI' : ''"
            @change="handleDeliveredToggle"
        />
        <span
            class="text-gray-700"
            :class="!bo.deliveredInRelease && bo._lockedElsewhere ? 'opacity-60' : ''"
        >Delivered in this release</span>
      </label>
    </div>

    <!-- Show on roadmap -->
    <p class="text-sm text-left bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold">Show on roadmap</p>
    <div class="px-3 py-2">
      <label class="inline-flex items-center gap-2 text-sm">
        <input
            type="checkbox"
            class="h-4 w-4"
            :checked="bo.showOnRoadmap"
            :disabled="bo.deliveredInRelease !== true"
            @change="handleShowOnRoadmapToggle"
        />
        <span class="text-gray-700">Show on roadmap</span>
      </label>
    </div>

    <!-- Roadmap title -->
    <p class="text-sm text-left bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold">Roadmap title</p>
    <div class="px-3 py-2">
      <input
          :id="`bo-title-${bo.issueKey}`"
          class="text-sm bg-white border border-gray-300 rounded px-2 py-1 w-full"
          :value="bo.rTitle"
          placeholder="Title on roadmap"
          @blur="props.onUpdateBO(bo, release, 'rTitle', ($event.target as HTMLInputElement).value)"
      />
    </div>

    <!-- Roadmap description -->
    <p class="text-sm text-left bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold">Roadmap description</p>
    <div class="px-3 py-2">
      <input
          :id="`bo-summary-${bo.issueKey}`"
          class="text-sm bg-white border border-gray-300 rounded px-2 py-1 w-full"
          :value="bo.rSummary"
          :placeholder="bo.summary"
          @blur="props.onUpdateBO(bo, release, 'rSummary', ($event.target as HTMLInputElement).value)"
      />
    </div>

    <!-- Redmine description (read-only) -->
    <p class="text-sm text-left bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold">Description</p>
    <div class="px-3 py-2">
      <TrackerHtmlDescription :html="bo.description" />
    </div>

    <!-- Themes -->
    <p class="text-sm text-left pl-3 pt-1 pb-1 pr-0 m-0 w-full bg-gray-100 font-bold">Themes</p>
    <div class="pt-0 mt-0 w-full">
      <Multiselect
          class="mb-0 w-full"
          mode="tags"
          :model-value="bo.themes"
          :close-on-select="false"
          :searchable="true"
          :options="themes"
          placeholder="Themes"
          @update:modelValue="val => props.onUpdateBO(bo, release, 'themes', val)"
      />
    </div>

    <!-- Issue # and title (feature request or execution issue) -->
    <p class="text-sm text-left bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold">{{ issueSectionLabel }}</p>
    <div class="px-3 py-2">
      <div class="flex items-start gap-2 rounded border border-gray-200 bg-white px-2 py-1 shadow-sm">
        <img :src="itemIcon" alt="" class="w-4 h-4 opacity-80 mt-0.5" />
        <a
            class="text-sm text-gray-900 hover:underline break-words"
            :href="trackerIssueUrl(bo.issueKey)"
            target="_blank"
            rel="noopener"
            v-tippy="`[${bo.issueKey}] - ${bo.summary}`"
        >{{ bo.issueKey }} - {{ bo.summary }}</a>
      </div>
    </div>

    <!-- Epic -->
    <p class="text-sm text-left bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold">Epic</p>
    <div class="px-3 py-2">
      <template v-if="bo.initiativeLink">
        <div class="flex items-center gap-2 rounded border border-gray-200 bg-white px-2 py-1 shadow-sm">
          <img src="/images/epic.png" alt="" class="w-4 h-4 opacity-80" />
          <a
              class="truncate text-sm text-gray-900 hover:underline"
              :href="trackerIssueUrl(bo.initiativeLink)"
              target="_blank"
              rel="noopener"
              :title="bo.initiativeTitle || bo.initiativeLink"
              v-tippy="`[${bo.initiativeLink}] - ${bo.initiativeTitle || bo.initiativeLink}`"
          >{{ bo.initiativeLink }} - {{ bo.initiativeTitle || bo.initiativeLink }}</a>
        </div>
      </template>
      <span v-else class="text-sm text-gray-400">Unknown</span>
    </div>

    <!-- Dependencies (PI Planning) -->
    <template v-if="showFrDependencies">
      <div class="flex items-center justify-between bg-gray-100 pl-3 pr-2 pt-1 pb-1">
        <p class="text-sm text-left m-0 font-bold">Dependencies</p>
        <button
            type="button"
            class="p-0.5 rounded hover:bg-gray-200"
            v-tippy="'Show dependency lines on sprint board'"
            @click="toggleFrDependencyVisible"
        >
          <img
              :src="bo.dependency_visible ? '/images/dependency_on.png' : '/images/dependency_off.png'"
              alt=""
              class="w-4 h-4"
          />
        </button>
      </div>
      <div class="px-3 py-2">
        <Multiselect
            v-model="frDependencyValues"
            mode="tags"
            :close-on-select="false"
            :searchable="true"
            :options="frDependencyOptions || []"
            placeholder="Prerequisite feature requests…"
            :append-to-body="true"
        />
        <p class="mt-1 text-[11px] text-gray-500">
          Prerequisite must finish before this FR. Lines appear on the PI sprint board when toggled on.
        </p>
      </div>
    </template>

    <!-- Linked work (FR / execution issues) -->
    <p class="text-sm text-left bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold">Linked work</p>
    <div class="px-3 py-2">
      <template v-if="connectedEpicsForBO(bo).length">
        <div class="grid gap-2">
          <div
              v-for="ep in connectedEpicsForBO(bo)"
              :key="ep.key"
              class="flex items-center gap-2 rounded border border-gray-200 bg-white px-2 py-1 shadow-sm"
          >
            <img :src="linkedWorkIcon(ep.kind)" alt="" class="w-4 h-4 opacity-80" />
            <span
                v-if="ep.kind"
                class="shrink-0 text-[10px] text-gray-500 border border-gray-200 rounded px-1"
            >{{ ep.kind }}</span>
            <a
                class="truncate text-sm text-gray-900 hover:underline"
                :href="trackerIssueUrl(ep.key)"
                target="_blank"
                rel="noopener"
                :title="ep.summary"
                v-tippy="`[${ep.key}] - ${ep.summary}`"
            >{{ ep.summary }}</a>
          </div>
        </div>
      </template>
      <span v-else class="text-sm text-gray-400">None</span>
    </div>
  </div>
</template>

<style>
/* … existing styles … */
.slider-green{
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 6px;
  border-radius: 4px;
  background: linear-gradient(
      to right,
      rgb(140,201,165) var(--value, 0%),
      #e5e7eb var(--value, 0%)
  );
  outline: none;
}
.slider-green::-webkit-slider-thumb{
  -webkit-appearance: none;
  appearance: none;
  height: 16px;
  width: 16px;
  border-radius: 50%;
  background: rgb(140,201,165);
  cursor: pointer;
  border: none;
}
.slider-green::-moz-range-track{ height: 6px; border-radius: 4px; background: #e5e7eb; }
.slider-green::-moz-range-progress{ height: 6px; border-radius: 4px; background: rgb(242,253,245); }
.slider-green::-moz-range-thumb{
  height: 16px; width: 16px; border-radius: 50%;
  background: rgb(242,253,245); border: none; cursor: pointer;
}
input[type="checkbox"] { accent-color: rgb(140,201,165); }
</style>