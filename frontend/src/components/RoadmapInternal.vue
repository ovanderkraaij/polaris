<template>
  <div class="flex items-start overflow-x-auto gap-2" id="releases">
    <div
        v-for="release in props.releases"
        :key="release.id"
        class="release bg-gray-100 p-1 rounded min-w-[400px] max-w-[400px]"
    >
      <header class="font-bold mb-1 ml-[6px] mt-2 text-center ">
        <div>{{ release.title }}</div>
      </header>

      <div v-for="initiative in release.initiatives"
           :key="initiative.id">
        <div v-show="shouldShowInitiative(initiative)">
          <div
              class="flex text-gray-800 p-2 mb-2 border rounded-lg m-1 shadow-sm  bg-white"
          >
            <div class="w-full">
              <!-- Title + Jira status pill -->
              <div class="flex items-start justify-between gap-3">
                <div class="flex items-start gap-2 min-w-0">
                  <img
                      src="/images/product_initiative.png"
                      alt=""
                      class="w-5 h-5 mt-0.5 shrink-0"
                  />
                  <p class="font-bold leading-snug tracking-wide text-[15px] truncate">
                    {{ initiative.title }}
                  </p>
                </div>

                <span
                    v-if="initiative.jiraStatus"
                    class="px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap"
                >
                  {{ initiative.jiraStatus }}
                </span>
              </div>

              <!-- Description -->
              <TrackerHtmlDescription
                  v-if="initiative.description"
                  class="mt-1 mb-2"
                  :html="initiative.description"
              />

              <!-- Programs row -->
              <div class="mb-2">
                <div class="grid grid-flow-col auto-cols-max gap-1 place-items-center text-xs">
                    <span
                        v-for="domain in domainList"
                        :key="domain.value"
                        v-tippy="domain.label"
                        class="w-5 h-5 flex items-center justify-center rounded-full text-[7px] font-bold border opacity-80"
                        :style="{
                        backgroundColor: isDomainSelected(initiative, domain.value) ? domain.bgColor : '#fff',
                        borderColor: isDomainSelected(initiative, domain.value) ? domain.bgColor : '#9ca3af',
                        color: isDomainSelected(initiative, domain.value) ? '#111827' : '#6b7280'
                      }"
                    >
                      {{ domain.abbrev || domain.label[0] }}
                    </span>
                  <!-- spacer -->
                  <span class="flex-1"></span>
                </div>
              </div>

              <!-- Section divider (only if there are BOs in THIS release for THIS initiative) -->
              <div v-if="hasBOsInRelease(initiative, release)" class="relative mt-5">
                <div class="border-t border-gray-200"></div>
                <span
                    class="absolute -top-2 left-0 bg-white px-1 text-[10px] font-semibold tracking-wider text-gray-500">
    Feature requests
  </span>
              </div>

              <!-- BO list (sorted by market value desc) -->
              <div class="space-y-2 mt-3">
                <div
                    v-for="bo in bosForInitiativeInReleaseSorted(initiative, release)"
                    :key="bo.id || bo.issueKey"
                    class="relative rounded-md border bg-gray-100 p-2 pl-3"
                >
                  <!-- status stripe -->
                  <div
                      class="absolute left-0 top-0 h-full w-1 rounded-l-md"

                  ></div>

                  <div class="flex items-start justify-between gap-3">
                    <div class="min-w-0">
                      <div class="font-semibold text-[14px] leading-tight flex items-start gap-2">
                        <img
                            :src="planningItemIcon(bo.planningItemType)"
                            alt=""
                            class="w-4 h-4 mt-0.5 shrink-0"
                        />
                        <span
                            v-if="bo.marketValue != null"
                            class="px-2 py-0.5 rounded text-[11px] font-semibold  bg-gray-100"
                            title="Market value"
                        >
                          {{ bo.marketValue }}
                        </span>
                        <span class="truncate">
                          {{ bo.title || bo.rTitle || bo.summary || bo.issueKey }}
                        </span>
                      </div>
                      <div
                          v-if="bo.summary || bo.rSummary"
                          class="text-xs text-gray-700 mt-0.5 leading-snug"
                      >
                        {{ bo.rSummary || bo.summary }}
                      </div>
                    </div>

                    <div class="flex items-center gap-2 shrink-0">
                      <!-- Market value badge (if present) -->
                      <!-- BO status pill -->
                      <span
                          v-if="bo.status"
                          class="px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap"
                      >
                        {{ bo.status }}
                      </span>
                    </div>
                  </div>
                </div>
                <!-- Optional empty state inside card -->
                <div
                    v-if="sortedBOsByValue(initiative).length === 0"
                    class="text-xs text-gray-400 italic"
                >
                  No feature requests linked yet.
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {toRef} from 'vue';
import {type FilterState, useMultiFilter} from '@/composables/useMultiFilter';
import {useThemes} from "@/composables/useThemes";
import {domains} from "@/constants/domains";
import {getUniqueBOsForRelease} from "../composables/useBusinessObjectives";
import { planningItemIcon } from '@/composables/usePlanningItems';
import TrackerHtmlDescription from '@/components/TrackerHtmlDescription.vue';

const {themes, getThemeColor, getThemeBgColor, getThemeLabel} = useThemes();

// ===== Debug knobs =====
const DEBUG_BO = true;          // turn on/off logging
const DEBUG_UI = false;         // show tiny counts in the card UI
const SHOW_ALL_BOS_IN_RELEASE = false; // set true to bypass PI matching (for sanity checks)

// Small helper to prefix logs
function dlog(...args: any[]) {
  if (DEBUG_BO) console.log('[InternalRoadmap]', ...args);
}

// Optional: expose some internals to the window for ad-hoc inspection
// (e.g. window.__ir_debug.inspect(releaseObj))
if (DEBUG_BO && typeof window !== 'undefined') {
  (window as any).__ir_debug = {
    normId,
    bosByPIForRelease,
    piKeys,
    getUniqueBOsForRelease,
  };
}

interface Props {
  filters: FilterState;
  releases: any[];
  allInitiatives: any[];
}

const domainList = domains;

const props = defineProps<Props>();
const filters = toRef(props, 'filters');
const shouldShowInitiative = useMultiFilter(filters, props.allInitiatives);

const isDomainSelected = (initiative, value) => {
  return Array.isArray(initiative.domains) &&
      initiative.domains.includes(value)
}

const isDriverSelected = (initiative, value) => {
  return Array.isArray(initiative.drivers) &&
      initiative.drivers.includes(value)
}

// Extract BOs from an initiative and sort by market value (desc)
function sortedBOsByValue(initiative: any) {
  // Accept several possible shapes
  const raw =
      initiative?.businessObjectives ||
      initiative?.bos ||
      initiative?.businessObjectivesList ||
      [];

  const list = Array.isArray(raw) ? raw : [];
  return [...list].sort((a, b) => {
    const av = Number(a?.marketValue ?? 0);
    const bv = Number(b?.marketValue ?? 0);
    return bv - av;
  });
}

// Normalize any link/key/id into a stable string for grouping/matching
function normId(x?: any): string {
  if (!x) return '';
  let s = String(x).trim().toLowerCase();
  // strip URL-y bits or path prefixes
  s = s.replace(/^[a-z]+:\/\/[^/]+/, '').replace(/[?#].*$/, '').replace(/^[/#]+/, '');
  if (s.includes('/')) s = s.split('/').filter(Boolean).pop()!;
  return s;
}

// Cache per-release grouping so we don't recompute on every BO render
const bosByPICache = new WeakMap<any, Map<string, any[]>>();

function bosByPIForRelease(release: any): Map<string, any[]> {
  const cached = bosByPICache.get(release);
  if (cached) return cached;

  const list = getUniqueBOsForRelease(release, 'planning', props.filters) || [];
  const map = new Map<string, any[]>();

  for (const bo of list) {
    const key =
        normId(bo?.initiativeLink) ||
        normId(bo?.parentLink) ||
        normId(bo?.parentKey) ||
        normId(bo?.initiativeKey) ||
        '';
    if (!key) continue;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(bo);
  }

  bosByPICache.set(release, map);
  return map;
}

// Collect all plausible identifiers for a PI (initiative) to match the BO group
function piKeys(initiative: any): string[] {
  const ids = [
    initiative?.link,
    initiative?.parentLink,
    initiative?.key,
    initiative?.issueKey,
    initiative?.id,
  ]
      .map(normId)
      .filter(Boolean);
  // de-dupe while preserving order
  return Array.from(new Set(ids));
}

function bosForInitiativeInRelease(initiative: any, release: any) {
  const grouped = bosByPIForRelease(release);
  for (const key of piKeys(initiative)) {
    const group = grouped.get(key);
    if (group?.length) return group;
  }
  return [];
}

function bosForInitiativeInReleaseSorted(initiative: any, release: any) {
  return [...bosForInitiativeInRelease(initiative, release)].sort((a, b) => {
    const av = Number(a?.marketValue ?? 0);
    const bv = Number(b?.marketValue ?? 0);
    return bv - av; // desc
  });
}

function hasBOsInRelease(initiative: any, release: any) {
  return bosForInitiativeInRelease(initiative, release).length > 0;
}

</script>