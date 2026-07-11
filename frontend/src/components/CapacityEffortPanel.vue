<script setup lang="ts">
import { computed } from "vue";
import type { Release } from "@/classes/businessObjects";

type EffortRow = { total: number; frontend: number; backend: number };

const props = defineProps<{
  release: Release;
  plan: any | null;
  sortedTeamEfforts: Array<[string, EffortRow]>;
  getTeamLabel: (teamKey: string) => string;
  getEffortCapForTeam: (release: Release, teamKey: string) => any | null;
  getTotalEffortCap: (release: Release) => any | null;
}>();

const emit = defineEmits<{
  (e: "open-team", teamKey: string): void;
  (e: "open-total"): void;
}>();

/* ── helpers ─────────────────────────────────────────────────────────────── */

const capCache = new Map<string, any>();
const capFor = (teamKey: string) => {
  if (!props.plan || teamKey === "unassigned") return null;
  if (!capCache.has(teamKey)) {
    capCache.set(teamKey, props.getEffortCapForTeam(props.release, teamKey));
  }
  return capCache.get(teamKey);
};

const totals = () => (props.plan ? props.getTotalEffortCap(props.release) : null);

/** Spare NET capacity across all real teams (excludes “Unassigned”). */
const overcap = computed(() => {
  let fe = 0, be = 0;
  for (const [teamKey, row] of props.sortedTeamEfforts) {
    if (teamKey === "unassigned") continue;
    const c = capFor(teamKey);
    if (!c) continue;
    fe += Math.max(0, (c.cap?.netFE ?? 0) - (row.frontend ?? 0));
    be += Math.max(0, (c.cap?.netBE ?? 0) - (row.backend  ?? 0));
  }
  return { fe: Math.round(fe), be: Math.round(be) };
});
</script>

<template>
  <details class="group w-full max-w-full overflow-hidden border border-gray-300 mb-4 box-border">
    <summary class="flex items-center justify-between p-2 cursor-pointer w-full box-border">
      <span class="truncate min-w-0">Capacity and Effort</span>
      <svg class="w-5 h-5 transition-transform group-open:rotate-90 flex-shrink-0" fill="none"
           stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
      </svg>
    </summary>

    <div class="w-full max-w-full overflow-hidden box-border bg-gray-300">
      <div class="w-full">
        <!-- Header -->
        <div
            class="grid [grid-template-columns:minmax(140px,1fr)_repeat(4,minmax(64px,0.6fr))] gap-x-2
                 text-xs font-mono font-bold text-center bg-gray-300 px-2 py-1"
        >
          <div class="text-left">Team</div>
          <div class="text-right" v-tippy="'Front-end share of NET capacity, based on effort split'">FE C</div>
          <div class="text-right" v-tippy="'Front-end effort'">FE E</div>
          <div class="text-right" v-tippy="'Back-end share of NET capacity, based on effort split'">BE C</div>
          <div class="text-right" v-tippy="'Back-end effort'">BE E</div>
        </div>

        <!-- Rows -->
        <div
            v-for="([teamKey, row], index) in sortedTeamEfforts"
            :key="teamKey"
            class="grid [grid-template-columns:minmax(140px,1fr)_repeat(4,minmax(64px,0.6fr))] gap-x-2
                 text-xs font-mono text-center px-2 py-1 box-border w-full select-none cursor-pointer"
            :class="[
            teamKey === 'unassigned'
              ? 'bg-amber-50 font-semibold'
              : index % 2 === 0
                ? 'bg-gray-100'
                : 'bg-white'
          ]"
            @click="teamKey !== 'unassigned' && emit('open-team', teamKey)"
            v-tippy="'Click for capacity chart'"
        >
          <div class="text-left font-bold truncate text-[11px]">
            {{ teamKey === 'unassigned' ? 'Unassigned' : getTeamLabel(teamKey) }}
          </div>

          <!-- Capacity available -->
          <template v-if="capFor(teamKey)">
            <div class="text-right">{{ capFor(teamKey)!.cap.netFE.toFixed(0) }}</div>
            <div
                class="text-right"
                :class="row.frontend > capFor(teamKey)!.cap.netFE ? 'text-red-600 font-bold' : ''"
            >
              {{ Math.round(row.frontend) }}
            </div>

            <div class="text-right">{{ capFor(teamKey)!.cap.netBE.toFixed(0) }}</div>
            <div
                class="text-right"
                :class="row.backend > capFor(teamKey)!.cap.netBE ? 'text-red-600 font-bold' : ''"
            >
              {{ Math.round(row.backend) }}
            </div>
          </template>

          <!-- Unassigned or team not in plan: blank caps, red effort if > 0 -->
          <template v-else>
            <div class="text-right">&nbsp;</div>
            <div class="text-right" :class="row.frontend > 0 ? 'text-red-600 font-bold' : ''">
              {{ Math.round(row.frontend) }}
            </div>
            <div class="text-right">&nbsp;</div>
            <div class="text-right" :class="row.backend > 0 ? 'text-red-600 font-bold' : ''">
              {{ Math.round(row.backend) }}
            </div>
          </template>
        </div>

        <!-- Totals -->
        <div
            class="grid [grid-template-columns:minmax(140px,1fr)_repeat(4,minmax(64px,0.6fr))] gap-x-2
                 text-xs font-mono font-bold text-center bg-gray-300 px-2 py-1 box-border
                 w-full cursor-pointer"
            @click="emit('open-total')"
        >
          <template v-if="totals()">
            <div class="text-left">Total</div>
            <div class="text-right" v-tippy="'Total front-end NET capacity share'">
              {{ totals()!.cap.netFE.toFixed(0) }}
            </div>
            <div class="text-right" v-tippy="'Total front-end effort'">
              {{ totals()!.effort.frontend.toFixed(0) }}
            </div>
            <div class="text-right" v-tippy="'Total back-end NET capacity share'">
              {{ totals()!.cap.netBE.toFixed(0) }}
            </div>
            <div class="text-right" v-tippy="'Total back-end effort'">
              {{ totals()!.effort.backend.toFixed(0) }}
            </div>
          </template>
          <template v-else>
            <div class="text-left col-span-5 text-gray-400">No totals available</div>
          </template>
        </div>

        <!-- Overcapacity (only when spare > 0) -->
        <div
            v-if="overcap.fe > 0 || overcap.be > 0"
            class="grid [grid-template-columns:minmax(140px,1fr)_repeat(4,minmax(64px,0.6fr))] gap-x-2
                 text-xs font-mono text-center px-2 py-1 box-border w-full
                 bg-slate-100 border-t border-gray-300"
        >
          <div class="text-left font-bold">Overcapacity</div>
          <div class="text-right">{{ overcap.fe }}</div>
          <div class="text-right">&nbsp;</div>
          <div class="text-right">{{ overcap.be }}</div>
          <div class="text-right">&nbsp;</div>
        </div>
      </div>
    </div>
  </details>
</template>