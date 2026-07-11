<script setup lang="ts">
import { computed } from 'vue';
import { TrashIcon } from 'lucide-vue-next';
import type {
    PiPlanningObjectiveKind,
    PiPlanningRisk,
    PiPlanningState,
    Release,
    ResourcePlan,
    Team,
} from '@/classes/businessObjects';
import type { PiPlanWeekColumn, PiSprintColumn } from '@/composables/useCapacity';
import type { PiPlanningColumnId, PiPlanningSprintColumn1Mode } from '@/composables/useUiLayoutPrefs';
import PiPlanningTeamSprintBoard from '@/components/pi-planning/PiPlanningTeamSprintBoard.vue';
import {
    confidenceLabel,
    confidenceVoteStyle,
    getResourceConfidence,
    getTeamObjectives,
    getTeamRisks,
    roamRiskStyle,
    roamStatusLabel,
    teamDisplayLabel,
    teamFeBeTotals,
} from '@/composables/usePiPlanningBoard';
import type { CollabPresence } from '@/composables/collab/types';
import { collabUserColor } from '@/composables/collab/collabUserColor';
import { resourcePlanningRowStyle, teamPlanningRowStyle } from '@/constants/planningItemColors';

function presenceColor(username: string) {
  return collabUserColor(username);
}

const props = defineProps<{
  team: Team;
  release: Release;
  resourcePlan?: ResourcePlan;
  sprintColumns: PiSprintColumn[];
  planWeeks: PiPlanWeekColumn[];
  sprintByFr: PiPlanningState['sprintByFr'];
  sprintIdxUnit?: PiPlanningState['sprintIdxUnit'];
  piState: PiPlanningState;
  dropHover: { teamId: string; weekIdx: number } | null;
  collapsed: boolean;
  column1Mode: PiPlanningSprintColumn1Mode;
  columnVisible: Partial<Record<PiPlanningColumnId, boolean>>;
  gridStyle: Record<string, string>;
  rosterExpanded: boolean;
  /** Other users currently editing this team row (live collab). */
  presenceOthers?: CollabPresence[];
}>();

const emit = defineEmits<{
  'toggle-collapse': [];
  'toggle-column1': [];
  'toggle-roster': [];
  'drag-over': [teamId: string, weekIdx: number, event: DragEvent];
  'drag-leave': [];
  drop: [teamId: string, weekIdx: number, event: DragEvent];
  'resize-week-range': [frKey: string, teamId: string, startWeekIdx: number, endWeekIdx: number];
  'open-distribution': [frKey: string, teamId: string];
  'clear-fr': [frKey: string, teamId: string];
  'toggle-fr-dependencies': [frKey: string];
  'add-risk': [teamId: string];
  'update-risk': [teamId: string, id: string, text: string];
  'remove-risk': [teamId: string, id: string];
  'add-objective': [teamId: string, kind: PiPlanningObjectiveKind];
  'update-objective': [teamId: string, id: string, text: string];
  'remove-objective': [teamId: string, id: string];
  'set-confidence': [resourceId: string, vote: number];
}>();

const label = computed(() => teamDisplayLabel(props.team));
const capacity = computed(() => teamFeBeTotals(props.resourcePlan, props.team));
const risks = computed(() => getTeamRisks(props.piState, props.team.id));

function riskVisual(risk: PiPlanningRisk) {
  return roamRiskStyle(risk.roam);
}
const committedObjectives = computed(() =>
  getTeamObjectives(props.piState, props.team.id, 'committed'),
);
const stretchObjectives = computed(() =>
  getTeamObjectives(props.piState, props.team.id, 'stretch'),
);
const members = computed(() => props.team.resources || []);
const memberCount = computed(() => members.value.length);
</script>

<template>
  <div
      class="pi-team-row grid border-b border-gray-300 last:border-b-0 transition-shadow"
      :class="(presenceOthers?.length ?? 0) > 0 ? 'ring-2 ring-inset ring-sky-300/70 bg-sky-50/30' : ''"
      :style="gridStyle"
  >
    <div
        v-if="columnVisible.team !== false"
        class="border-r border-gray-200 min-h-[5rem] overflow-hidden"
    >
      <button
          type="button"
          class="w-full text-left px-3 py-2 flex items-center justify-between gap-2 hover:brightness-[0.98]"
          :style="teamPlanningRowStyle()"
          @click="emit('toggle-roster')"
      >
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2 min-w-0">
            <div class="text-sm font-bold text-gray-900 truncate" :title="label">{{ label }}</div>
            <div
                v-if="presenceOthers?.length"
                class="flex items-center -space-x-1 shrink-0"
                :title="presenceOthers.map(p => p.username).join(', ')"
            >
              <span
                  v-for="p in presenceOthers"
                  :key="p.clientId || p.username"
                  class="w-5 h-5 rounded-full border border-white flex items-center justify-center text-white text-[9px] font-bold uppercase"
                  :style="{ backgroundColor: presenceColor(p.username) }"
              >
                {{ p.username[0] }}
              </span>
            </div>
          </div>
          <div class="text-[11px] text-gray-600 mt-0.5 tabular-nums">
            FE {{ capacity.fe }}h · BE {{ capacity.be }}h
          </div>
        </div>
        <span class="text-xs text-gray-600 shrink-0">
          {{ memberCount }} · {{ rosterExpanded ? '▾' : '▸' }}
        </span>
      </button>
      <ul v-if="rosterExpanded" class="bg-white/70 border-t border-gray-200/80">
        <li
            v-for="res in members"
            :key="res.id"
            class="px-3 py-2 text-xs border-b border-gray-100 last:border-0"
            :style="resourcePlanningRowStyle()"
        >
          <div class="font-medium text-gray-900">{{ res.name }}</div>
          <div class="text-gray-500 mt-0.5">
            {{ res.initials }} · {{ res.contract }}h/wk · {{ res.availability }}%
            <span v-if="res.frontEnd && res.backEnd"> · FE+BE</span>
            <span v-else-if="res.frontEnd"> · FE</span>
            <span v-else-if="res.backEnd"> · BE</span>
          </div>
        </li>
        <li v-if="!members.length" class="px-3 py-2 text-[11px] text-gray-400 italic">
          No members in plan
        </li>
      </ul>
    </div>

    <div
        v-if="columnVisible.sprints !== false"
        class="px-2 py-2 border-r border-gray-200 min-w-0 overflow-hidden"
    >
      <PiPlanningTeamSprintBoard
          embedded
          :team="team"
          :release="release"
          :resource-plan="resourcePlan"
          :sprint-columns="sprintColumns"
          :plan-weeks="planWeeks"
          :sprint-by-fr="sprintByFr"
          :sprint-idx-unit="sprintIdxUnit"
          :drop-hover="dropHover"
          :collapsed="collapsed"
          :column1-mode="column1Mode"
          @toggle-collapse="emit('toggle-collapse')"
          @toggle-column1="emit('toggle-column1')"
          @drag-over="(teamId, weekIdx, e) => emit('drag-over', teamId, weekIdx, e)"
          @drag-leave="emit('drag-leave')"
          @drop="(teamId, weekIdx, e) => emit('drop', teamId, weekIdx, e)"
          @resize-week-range="(frKey, teamId, start, end) => emit('resize-week-range', frKey, teamId, start, end)"
          @open-distribution="(frKey, teamId) => emit('open-distribution', frKey, teamId)"
          @clear-fr="(frKey, teamId) => emit('clear-fr', frKey, teamId)"
          @toggle-fr-dependencies="(frKey) => emit('toggle-fr-dependencies', frKey)"
      />
    </div>

    <div
        v-if="columnVisible.objectives !== false"
        class="px-2 py-2 border-r border-gray-200 min-w-0"
    >
      <div class="space-y-3">
        <div>
          <div class="text-[10px] font-bold uppercase tracking-wide text-gray-500 mb-1.5">
            PI Objectives
          </div>
          <div class="space-y-1.5">
            <div
                v-for="obj in committedObjectives"
                :key="obj.id"
                class="rounded-md border border-gray-200 bg-white p-2"
            >
              <textarea
                  :value="obj.text"
                  rows="2"
                  class="w-full text-xs rounded border border-gray-200 px-2 py-1.5 resize-y"
                  placeholder="Committed outcome…"
                  @input="emit('update-objective', team.id, obj.id, ($event.target as HTMLTextAreaElement).value)"
              />
              <button
                  type="button"
                  class="mt-1 text-[11px] text-gray-500 hover:text-red-600"
                  @click="emit('remove-objective', team.id, obj.id)"
              >
                Remove
              </button>
            </div>
            <button
                type="button"
                class="w-full py-1 rounded-md border border-dashed border-gray-300 text-[11px] text-gray-600 hover:bg-white"
                @click="emit('add-objective', team.id, 'committed')"
            >
              + PI Objective
            </button>
          </div>
        </div>
        <div>
          <div class="text-[10px] font-bold uppercase tracking-wide text-gray-500 mb-1.5">
            Stretch Objectives
          </div>
          <div class="space-y-1.5">
            <div
                v-for="obj in stretchObjectives"
                :key="obj.id"
                class="rounded-md border border-gray-200 bg-white p-2"
            >
              <textarea
                  :value="obj.text"
                  rows="2"
                  class="w-full text-xs rounded border border-gray-200 px-2 py-1.5 resize-y"
                  placeholder="Stretch outcome…"
                  @input="emit('update-objective', team.id, obj.id, ($event.target as HTMLTextAreaElement).value)"
              />
              <button
                  type="button"
                  class="mt-1 text-[11px] text-gray-500 hover:text-red-600"
                  @click="emit('remove-objective', team.id, obj.id)"
              >
                Remove
              </button>
            </div>
            <button
                type="button"
                class="w-full py-1 rounded-md border border-dashed border-gray-300 text-[11px] text-gray-600 hover:bg-white"
                @click="emit('add-objective', team.id, 'stretch')"
            >
              + Stretch Objective
            </button>
          </div>
        </div>
      </div>
    </div>

    <div
        v-if="columnVisible.risks !== false"
        class="px-2 py-2 border-r border-gray-200 min-w-0"
    >
      <div class="space-y-2">
        <div
            v-for="risk in risks"
            :key="risk.id"
            class="rounded-md border border-gray-200 bg-white p-2"
        >
          <div class="flex items-center justify-between gap-2 mb-1.5">
            <span
                class="text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0"
                :class="[
                  riskVisual(risk).badgeBg,
                  riskVisual(risk).badgeText,
                  riskVisual(risk).badgeBorder,
                ]"
            >
              {{ risk.roam ? roamStatusLabel(risk.roam) : 'In ROAM inbox' }}
            </span>
            <button
                type="button"
                class="shrink-0 text-gray-400 hover:text-red-600 transition-colors"
                aria-label="Remove risk"
                @click="emit('remove-risk', team.id, risk.id)"
            >
              <TrashIcon class="w-4 h-4" />
            </button>
          </div>
          <textarea
              :value="risk.text"
              rows="2"
              class="w-full text-xs rounded border border-gray-200 bg-white px-2 py-1.5 resize-y"
              placeholder="Describe the risk and impact…"
              @input="emit('update-risk', team.id, risk.id, ($event.target as HTMLTextAreaElement).value)"
          />
        </div>
        <button
            type="button"
            class="w-full py-1.5 rounded-md border border-dashed border-gray-300 text-[11px] font-medium text-gray-600 hover:bg-white"
            @click="emit('add-risk', team.id)"
        >
          + Add risk
        </button>
      </div>
    </div>

    <div
        v-if="columnVisible.confidence !== false"
        class="px-2 py-2 min-w-0"
    >
      <template v-if="members.length">
        <div
            v-for="res in members"
            :key="res.id"
            class="rounded-md border border-gray-200 bg-white px-2 py-2 mb-2 last:mb-0"
        >
          <div class="text-xs font-semibold text-gray-900 truncate" :title="res.name">
            {{ res.name }}
          </div>
          <div class="flex gap-1 mt-1.5">
            <button
                v-for="vote in [5, 4, 3, 2, 1]"
                :key="vote"
                type="button"
                class="flex-1 py-1 rounded text-xs font-bold border transition-colors"
                :style="getResourceConfidence(piState, res.id) === vote
                  ? {
                    backgroundColor: confidenceVoteStyle(vote).bg,
                    color: confidenceVoteStyle(vote).text,
                    borderColor: confidenceVoteStyle(vote).bg,
                  }
                  : {
                    backgroundColor: confidenceVoteStyle(vote).bgMuted,
                    color: confidenceVoteStyle(vote).textMuted,
                    borderColor: confidenceVoteStyle(vote).border,
                  }"
                :title="confidenceLabel(vote)"
                @click="emit('set-confidence', res.id, vote)"
            >
              {{ vote }}
            </button>
          </div>
          <p
              v-if="getResourceConfidence(piState, res.id)"
              class="text-[10px] mt-1 text-gray-500"
          >
            {{ confidenceLabel(getResourceConfidence(piState, res.id)!) }}
          </p>
        </div>
      </template>
      <p v-else class="text-[11px] text-gray-400 italic px-1">
        No members to vote
      </p>
    </div>
  </div>
</template>
