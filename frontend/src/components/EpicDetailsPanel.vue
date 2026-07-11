<script setup lang="ts">
import { computed } from 'vue';
import type { Initiative } from '../classes/businessObjects';
import Multiselect from '@vueform/multiselect';
import { domains } from '@/constants/domains';
import { themes } from '@/constants/themes';
import { trackerIssueUrl, jiraUrl, sharepointSitesBase } from '@/config/env';
import TrackerHtmlDescription from '@/components/TrackerHtmlDescription.vue';
import BudgetPieChart from '@/components/BudgetPieChart.vue';

type TrackerUi = ReturnType<typeof import('@/constants/trackerUi').getTrackerUiLabels>;

const props = defineProps<{
  initiative: Initiative;
  localInitiative: Initiative;
  trackerUi: TrackerUi;
  isRedmineMode: boolean;
  epicTags: string[];
  allTeams: Array<{ abb: string; label: string }>;
  mappedResources: Array<{ value: string; label: string }>;
  availableDependencies: Array<{ value: string; label: string }>;
  showBudgetSection?: boolean;
  budgetStats: {
    budget: number;
    spent: number;
    front: number;
    back: number;
    effort: number;
    remaining: number;
    forecast: number;
  };
  leftSpent: number;
  rightSpent: number;
  plannedBefore?: number;
  plannedThisRelease?: number;
  getBudgetColor: (percent: number) => string;
  onEmitUpdate: () => void;
  onThemesChange: (val: string[]) => void;
  onProgramsChange: (val: string[]) => void;
  onBOCheckboxChange: (bo: Record<string, unknown>, evt: Event) => void;
  isBOSelectedElsewhere: (bo: Record<string, unknown>) => boolean;
}>();

function showThisField(initiative: Initiative) {
  return !initiative.candidate;
}

function formatHours(value: number) {
  return `${Math.round(Number(value) || 0).toLocaleString()} h`;
}

function usedPercent(budget: number, used: number) {
  if (budget <= 0) return 0;
  return (Number(used) / budget) * 100;
}

function remainingHours(budget: number, used: number) {
  return Number(budget) - Number(used);
}

function remainingStyle(budget: number, used: number) {
  const color = props.getBudgetColor(usedPercent(budget, used));
  if (color === 'red') return { color: '#dc2626' };
  if (color === 'orange') return { color: '#ea580c' };
  return { color: '#16a34a' };
}

const budgetTotal = computed(() => Number(props.budgetStats.budget) || 0);
const loggedSpent = computed(() => Number(props.budgetStats.spent) || 0);
const plannedBefore = computed(() => Number(props.plannedBefore ?? 0));
const plannedThisRelease = computed(() => Number(props.plannedThisRelease ?? 0));

type BudgetColumn = {
  key: 'before' | 'including';
  title: string;
  subtitle: string;
  used: number;
  breakdown: Array<{ label: string; value: number; muted?: boolean }>;
};

const budgetColumns = computed<BudgetColumn[]>(() => [
  {
    key: 'before',
    title: 'Current',
    subtitle: 'Before this release',
    used: Number(props.leftSpent) || 0,
    breakdown: [
      { label: 'Logged (tracker)', value: loggedSpent.value, muted: true },
      { label: 'Planned in earlier releases', value: plannedBefore.value, muted: true },
    ],
  },
  {
    key: 'including',
    title: 'Forecast',
    subtitle: 'Including this release',
    used: Number(props.rightSpent) || 0,
    breakdown: [
      { label: 'Logged (tracker)', value: loggedSpent.value, muted: true },
      { label: 'This release (planned)', value: plannedThisRelease.value, muted: true },
      {
        label: 'Planned through this release',
        value: plannedBefore.value + plannedThisRelease.value,
        muted: true,
      },
    ],
  },
]);
</script>

<template>
  <div class="w-full bg-gray-50 border-t border-gray-200 overflow-hidden">
    <div
        v-if="showBudgetSection && showThisField(initiative)"
        class="px-3 py-3 border-b border-gray-200 bg-white"
    >
      <p class="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Budget</p>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div
            v-for="col in budgetColumns"
            :key="col.key"
            class="rounded-lg border border-gray-200 bg-gray-50/80 p-3"
        >
          <div class="mb-2">
            <p class="text-xs font-semibold text-gray-800">{{ col.title }}</p>
            <p class="text-[10px] text-gray-500">{{ col.subtitle }}</p>
          </div>

          <div class="flex items-start gap-3">
            <div class="w-14 h-14 shrink-0 opacity-90" :title="`${Math.round(100 - usedPercent(budgetTotal, col.used))}% budget remaining`">
              <BudgetPieChart :budget="budgetTotal" :spent="col.used" />
            </div>

            <dl class="flex-1 min-w-0 space-y-1 text-[11px]">
              <div class="flex items-baseline justify-between gap-2">
                <dt class="text-gray-500 shrink-0">Budget</dt>
                <dd class="font-semibold text-gray-900 tabular-nums text-right">{{ formatHours(budgetTotal) }}</dd>
              </div>
              <div class="flex items-baseline justify-between gap-2">
                <dt class="text-gray-500 shrink-0">Used</dt>
                <dd class="font-semibold text-gray-800 tabular-nums text-right">{{ formatHours(col.used) }}</dd>
              </div>
              <div class="flex items-baseline justify-between gap-2 border-t border-gray-200/80 pt-1">
                <dt class="text-gray-500 shrink-0">Remaining</dt>
                <dd class="font-bold tabular-nums text-right" :style="remainingStyle(budgetTotal, col.used)">
                  {{ formatHours(remainingHours(budgetTotal, col.used)) }}
                </dd>
              </div>
            </dl>
          </div>

          <div class="mt-2 pt-2 border-t border-gray-200/70 space-y-0.5">
            <div
                v-for="row in col.breakdown"
                :key="`${col.key}-${row.label}`"
                class="flex items-baseline justify-between gap-2 text-[10px]"
            >
              <span :class="row.muted ? 'text-gray-400' : 'text-gray-600'">{{ row.label }}</span>
              <span class="tabular-nums text-gray-600">{{ formatHours(row.value) }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div v-if="showThisField(initiative)">
      <p class="text-sm text-left bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold">Description</p>
      <div class="text-left pl-4 pr-4 py-2 w-full">
        <TrackerHtmlDescription :html="localInitiative.description" />
      </div>
    </div>

    <div v-if="showThisField(initiative)">
      <p class="text-sm text-left bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold">{{ trackerUi.issueHeading }}</p>
      <div class="text-gray-800 text-left pl-4 p-2 w-full min-w-0">
        <a
            class="text-brand hover:underline break-words"
            :href="trackerIssueUrl(initiative.link)"
            :style="{ color: 'rgb(0,0,0)' }"
            target="_blank"
            rel="noopener"
        >
          {{ initiative.link || '—' }}
        </a>
      </div>
    </div>

    <div v-if="showThisField(initiative)">
      <a
          class="block z-10 text-sm text-left w-full bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold cursor-pointer"
          target="_blank"
          :href="trackerIssueUrl(initiative.link)"
      >
        {{ trackerUi.statusHeading }}
      </a>
      <span class="pl-4 pt-2 pb-2 flex flex-wrap gap-2">
        {{ initiative.trackerStatus || initiative.jiraStatus }}
      </span>
    </div>

    <div v-if="showThisField(initiative) && !isRedmineMode">
      <a
          class="block z-10 text-sm text-left w-full bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold cursor-pointer"
          target="_blank"
          :href="`${jiraUrl}secure/RapidBoard.jspa?rapidView=${initiative.kanban}`"
      >Kanban board</a>
      <input
          placeholder="rapid view id"
          class="text-gray-800 text-left pl-4 p-2 w-full"
          v-model="localInitiative.kanban"
          @input="onEmitUpdate"
      />
      <a
          class="block z-10 text-sm text-left w-full bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold cursor-pointer"
          target="_blank"
          :href="`${jiraUrl}secure/PortfolioPlanView.jspa?id=${initiative.plan}`"
      >GTM plan number</a>
      <input
          placeholder="portfolio id"
          class="text-gray-800 text-left pl-4 p-2 w-full"
          v-model="localInitiative.plan"
          @input="onEmitUpdate"
      />
    </div>

    <div v-if="showThisField(initiative)">
      <p class="text-sm text-left pl-3 pt-1 pb-1 pr-0 m-0 w-full bg-gray-100 font-bold">Product Manager</p>
      <div class="pt-0 mt-0 w-full">
        <div class="mb-0 w-full text-sm text-gray-700 p-2">
          <span
              v-for="pm in localInitiative.productManagers"
              :key="pm"
              class="inline-block px-2 py-0.5 mr-1 ml-1 rounded bg-[#c1c1c1] text-white text-sm uppercase font-semibold"
          >
            {{ pm }}
          </span>
          <span v-if="!localInitiative.productManagers?.length" class="text-gray-400"> no product manager </span>
        </div>
      </div>
    </div>

    <template v-if="initiative.candidate">
      <p class="text-sm text-left pl-3 pt-1 pb-1 pr-0 m-0 w-full bg-gray-100 font-bold">Effort (hours)</p>
      <div class="px-3 py-2 grid grid-cols-2 gap-3">
        <label class="text-xs text-gray-700 flex flex-col gap-1">
          <span>Frontend</span>
          <input
              type="number"
              min="0"
              class="text-sm border border-gray-300 rounded px-2 py-1 w-full text-right"
              v-model.number="localInitiative.bFrontEnd"
              @input="onEmitUpdate"
          />
        </label>
        <label class="text-xs text-gray-700 flex flex-col gap-1">
          <span>Backend</span>
          <input
              type="number"
              min="0"
              class="text-sm border border-gray-300 rounded px-2 py-1 w-full text-right"
              v-model.number="localInitiative.bBackEnd"
              @input="onEmitUpdate"
          />
        </label>
      </div>
    </template>

    <p class="text-sm text-left pl-3 pt-1 pb-1 pr-0 m-0 w-full bg-gray-100 font-bold">Teams</p>
    <div class="pt-0 mt-0 w-full min-w-0 px-2 pb-2">
      <Multiselect
          class="mb-0 w-full"
          v-model="localInitiative.teams"
          mode="tags"
          :close-on-select="false"
          :searchable="true"
          :options="allTeams.map(t => ({ value: t.abb, label: t.label }))"
          placeholder="Teams"
          @input="onEmitUpdate"
          :append-to-body="true"
      />
    </div>

    <p class="text-sm text-left pl-3 pt-1 pb-1 pr-0 m-0 w-full bg-gray-100 font-bold">Resources</p>
    <div class="pt-0 mt-0 w-full min-w-0 px-2 pb-2">
      <Multiselect
          class="mb-0 w-full"
          v-model="localInitiative.resources"
          mode="tags"
          :close-on-select="false"
          :searchable="true"
          :options="mappedResources"
          placeholder="Resources"
          @input="onEmitUpdate"
          :append-to-body="true"
      />
    </div>

    <p class="text-sm text-left pl-3 pt-1 pb-1 pr-0 m-0 w-full bg-gray-100 font-bold">Dependencies</p>
    <div class="pt-0 mt-0 w-full min-w-0 px-2 pb-2">
      <Multiselect
          class="mb-0 w-full"
          v-model="localInitiative.dependencies"
          mode="tags"
          :close-on-select="false"
          :searchable="true"
          :options="availableDependencies"
          placeholder="Dependencies"
          @input="onEmitUpdate"
          :append-to-body="true"
      />
    </div>

    <p class="text-sm text-left pl-3 pt-1 pb-1 pr-0 m-0 w-full bg-gray-100 font-bold">Program</p>
    <div class="pt-0 mt-0 w-full min-w-0 px-2 pb-2">
      <Multiselect
          class="mb-0 w-full"
          v-model="localInitiative.domains"
          mode="tags"
          :close-on-select="false"
          :searchable="true"
          :options="domains"
          placeholder="Program"
          @update:modelValue="onProgramsChange"
          :append-to-body="true"
      />
    </div>

    <p class="text-sm text-left pl-3 pt-1 pb-1 pr-0 m-0 w-full bg-gray-100 font-bold">Themes</p>
    <div class="pt-0 mt-0 w-full px-2 pb-2">
      <Multiselect
          class="mb-0 w-full"
          v-model="localInitiative.themes"
          mode="tags"
          :close-on-select="false"
          :searchable="true"
          :options="themes"
          placeholder="Themes"
          @update:modelValue="onThemesChange"
          :append-to-body="true"
      />
    </div>

    <div v-if="showThisField(initiative)">
      <a
          v-if="sharepointSitesBase && localInitiative.pitch"
          class="block z-10 text-sm text-left w-full bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold cursor-pointer"
          target="_blank"
          :href="`${sharepointSitesBase}${localInitiative.pitch}`"
      >Pitch</a>
      <p
          v-else
          class="block z-10 text-sm text-left w-full bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold"
      >Pitch</p>
      <input
          placeholder="pitch"
          class="text-gray-800 text-left pl-4 p-2 w-full"
          v-model="localInitiative.pitch"
          @input="onEmitUpdate"
      />
      <a
          v-if="sharepointSitesBase && localInitiative.bc"
          class="block z-10 text-sm text-left w-full bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold cursor-pointer"
          target="_blank"
          :href="`${sharepointSitesBase}${localInitiative.bc}`"
      >Business case</a>
      <p
          v-else
          class="block z-10 text-sm text-left w-full bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold"
      >Business case</p>
      <input
          placeholder="business case"
          class="text-gray-800 text-left pl-4 p-2 w-full"
          v-model="localInitiative.bc"
          @input="onEmitUpdate"
      />

      <p class="text-sm text-left bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold">{{ trackerUi.tagsHeading }}</p>
      <div v-if="epicTags.length > 0" class="pl-2 pt-2 pb-2 flex flex-wrap gap-2">
        <span
            v-for="tag in epicTags"
            :key="tag"
            class="inline-block bg-[#c1c1c1] text-white text-sm px-2 font-semibold p-1 rounded"
        >
          {{ tag }}
        </span>
      </div>
      <div v-else class="text-sm text-gray-400 pl-3 pt-1 pb-1 m-0">{{ trackerUi.noTagsText }}</div>

      <p class="text-sm text-left bg-gray-100 pl-3 pt-1 pb-1 pr-0 m-0 font-bold">Features in this release</p>
      <div v-if="localInitiative.businessObjectives?.length > 0" class="pl-2 pt-1 p-1">
        <div
            v-for="(bo, index) in localInitiative.businessObjectives"
            :key="bo.issueKey"
            class="flex items-center space-x-3 px-2 py-1"
            :class="index % 2 === 0 ? 'bg-white' : 'bg-gray-100'"
        >
          <input
              type="checkbox"
              :id="initiative.id + '-' + bo.issueKey"
              :checked="bo.deliveredInRelease"
              :value="bo.issueKey"
              class="form-checkbox h-4 w-4 text-brand"
              :disabled="!bo.deliveredInRelease && isBOSelectedElsewhere(bo)"
              :title="!bo.deliveredInRelease && isBOSelectedElsewhere(bo)
                ? 'Selected in another release for this initiative. Deselect there first.'
                : 'Delivered in this release'"
              @change="onBOCheckboxChange(bo, $event)"
          />
          <label :for="initiative.id + '-' + bo.issueKey" class="text-sm text-gray-700">
            <span v-tippy="bo.issueKey">{{ bo.issueKey }} - {{ bo.summary }}</span>
          </label>
        </div>
      </div>
      <div v-else class="text-sm text-gray-400 pl-3 pt-1 pb-1 m-0">No features linked to this epic</div>
    </div>
  </div>
</template>
