<!-- src/components/BoRow.vue -->
<script setup lang="ts">
import BoDetailsPanel from '@/components/BoDetailsPanel.vue';
import PIPill from '@/components/PIPill.vue'
import {computed} from "vue";
import { trackerIssueUrl } from '@/config/env';
import { planningTypeLabel, planningTypeAbbrev, planningItemIcon } from '@/composables/usePlanningItems';
import { planningBoRowStyle } from '@/constants/planningItemColors';

type Section = 'in' | 'out';

const props = defineProps<{
  bo: any;
  release: any;
  mode: Section;                       // 'in' | 'out'
  showPiPill?: boolean;                // whether to render the PI chip
  piPill?: {
    label: string;
    overCapacity?: boolean;
    overBudget?: boolean;
    titleHint?: string;
    tipData?: {
      capTotal: number;
      effortTotal: number;
      capDelta: number;
      budgetTotal: number;
      spendForecast: number;
      budgetDelta: number;
    } | null;
    capBars?: {
      feEff: number;
      feCap: number;
      beEff: number;
      beCap: number;
    } | null;
    capTable?: Array<{
      team: string;
      feCap: number;
      feEff: number;
      beCap: number;
      beEff: number;
    }> | null;
    releases?: any[];
    currentReleaseId?: string | number;
    piKey?: string;
    laneIdOverride?: string;
  }
  // callbacks from parent (all optional; no-ops if not provided)
  onToggleIn?: (e: Event, release: any, bo: any) => void;
  onToggleOut?: (e: Event, release: any, bo: any) => void;
  onDragStart?: (bo: any, release: any, evt: DragEvent) => void;
  onDragEnd?: () => void;
  onRowMouseMove?: (evt: MouseEvent) => void;
  onRowClick?: (evt: MouseEvent) => void; // usually your dragGuard click guard
  toggleBoDetails?: (evt: MouseEvent, release: any, bo: any, section?: Section) => void;

  // passthrough for details panel
  handleUpdateBO: (bo: any, release: any, field: string, value: any) => void;
  connectedEpicsForBO: (bo: any) => Array<{ key: string; summary: string }>;
  themes: any[];
  drivers: any[];

  /** When set, details open state is controlled by the parent (for layout persistence). */
  detailsOpen?: boolean;
  /** Slim row for PI Planning backlog. */
  rowContext?: 'default' | 'piBacklog';
  frDependencyOptions?: Array<{ value: string; label: string }>;
  frKey?: string;
}>();


const emit = defineEmits<{
  (e: 'open-pi', payload: { piLink: string; title?: string }): void;
  (e: 'details-open-change', open: boolean): void;
}>()

const typeLabel = computed(() => planningTypeLabel(props.bo?.planningItemType));
const typeAbbrev = computed(() => planningTypeAbbrev(props.bo?.planningItemType));
const itemIcon = computed(() => planningItemIcon(props.bo?.planningItemType));
const rowTintStyle = computed(() => planningBoRowStyle(props.bo?.planningItemType));

const showPiPill = computed<boolean>(() => {
  if (props.rowContext === 'piBacklog') return false;
  // default: show for OUT; for IN let parent decide (pass true/false)
  return props.showPiPill ?? (props.mode === 'out');
});

const isPiBacklogRow = computed(() => props.rowContext === 'piBacklog');

const handleToggle = (e: Event) => {
  if (props.mode === 'in') props.onToggleIn?.(e, props.release, props.bo);
  else props.onToggleOut?.(e, props.release, props.bo);
};

const handleChevronClick = (e: MouseEvent) => {
  props.toggleBoDetails?.(e, props.release, props.bo, props.mode);
};
</script>

<template>
  <div
      class="mb-1 rounded-md border overflow-hidden"
      :style="rowTintStyle"
  >
    <details class="group/bo" :open="detailsOpen" @toggle="handleToggle">
      <summary class="list-none p-0">
        <div
            class="flex items-center gap-2 px-2 py-2 select-none bo-summary cursor-grab min-w-0"
            draggable="true"
            @dragstart="onDragStart?.(bo, release, $event)"
            @dragend="onDragEnd?.()"
            @mousemove="onRowMouseMove?.($event)"
            @click="onRowClick?.($event)"
        >
          <!-- Epic chip -->
          <template v-if="showPiPill">
            <img src="/images/epic.png" alt="" class="w-4 h-4 shrink-0 opacity-70"/>
            <PIPill
                v-if="showPiPill && piPill && piPill.label && piPill.label !== '__no_pi__'"
                :label="piPill.label"
                :overCapacity="!!piPill.overCapacity"
                :overBudget="!!piPill.overBudget"
                :titleHint="piPill.titleHint || piPill.label"
                :tipData="piPill.tipData"
                :capBars="piPill.capBars"
                :capTable="piPill.capTable"
                fixedWidthClass="w-[12ch]"
                :releases="piPill.releases"
                :currentReleaseId="piPill.currentReleaseId"
                :piKey="piPill.piKey"
                :laneIdOverride="piPill.laneIdOverride"
                v-bind="piPill"
                @open-pi="(p) => emit('open-pi', { ...p, title: (bo?.initiativeTitle || bo?.initiativeLink) })"            />
          </template>

          <img
              :src="itemIcon"
              alt=""
              class="w-4 h-4 shrink-0 opacity-70"
          />
          <span
              v-if="!isPiBacklogRow"
              class="inline-flex justify-center items-center w-[3ch] shrink-0 text-[10px] font-semibold px-1 py-0.5 rounded border border-gray-300 bg-gray-50 text-gray-600 leading-none tabular-nums"
              :title="typeLabel"
          >{{ typeAbbrev }}</span>
          <span
              class="inline-flex justify-center items-center w-[3ch] shrink-0 [font-variant-numeric:tabular-nums] text-[11px] font-semibold px-1.5 py-0.5 rounded bg-gray-200 text-gray-800 leading-none"
          >
            {{ bo.marketValue }}
          </span>

          <!-- Title -->
          <a
              class="flex-1 min-w-0 truncate text-sm font-medium text-gray-900 hover:underline"
              :href="trackerIssueUrl(bo.issueKey)"
              target="_blank" rel="noopener"
              :title="bo.summary"
              v-tippy="'[' + bo.issueKey + '] ' + (bo.summary || bo.issueKey || 'Unknown')"
              @click.stop
          >{{ bo.summary }}</a>

          <span
              v-if="$attrs['data-moving-to']"
              class="ml-auto mr-2 text-xs text-gray-500"
          >
  Moving to {{ $attrs['data-moving-to'] === 'in' ? 'Prioritized' : 'Inbox' }}…
</span>

          <!-- Roadmap presence dot (subtle) -->
          <span
              class="ml-1  inline-flex h-2.5 w-2.5 shrink-0 rounded-full"
              :class="bo.deliveredInRelease === true && bo.showOnRoadmap === true
    ? 'bg-[#66c190]'
    : ''"
              v-tippy="bo.deliveredInRelease === true && bo.showOnRoadmap === true
    ? 'Shown on product roadmap'
    : 'Not on product roadmap'"
              aria-label="Roadmap indicator"
          ></span>

          <!-- Chevron toggle (rotates via group-open/bo) -->
          <button
              type="button"
              class="h-6 w-6 rounded hover:bg-gray-100 flex items-center justify-center shrink-0"
              :aria-label="`Toggle details for ${bo.issueKey}`"
              @click.stop="handleChevronClick"
          >
            <svg class="w-4 h-4 opacity-70 transition-transform group-open/bo:rotate-90" viewBox="0 0 24 24" fill="none"
                 stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
            </svg>
          </button>
        </div>
      </summary>

      <!-- Details -->
      <BoDetailsPanel
          :bo="bo"
          :release="release"
          :onUpdateBO="handleUpdateBO"
          :connectedEpicsForBO="connectedEpicsForBO"
          :themes="themes"
          :drivers="drivers"
          :fr-dependency-options="frDependencyOptions"
          :fr-key="frKey"
      />
    </details>
  </div>
</template>

<style scoped>
.bo-summary {
  cursor: grab;
}

.bo-summary:active {
  cursor: grabbing;
}
</style>