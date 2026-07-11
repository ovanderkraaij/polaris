<script setup lang="ts">
/* ============================================================
 * 1) Imports
 * ========================================================== */
import {computed, nextTick, onMounted, ref, watch, watchEffect} from 'vue';
import {BarChartIcon, CopyIcon, PlusIcon, TrashIcon} from 'lucide-vue-next';
import {Release, Resource, ResourcePlan, Team, WeeklyCapacity} from "../classes/businessObjects";
import TeamPickerModal from './TeamPickerModal.vue'
import {
  calculateTeamBugReservation,
  calculateTeamMiscReservation,
  calculateTeamTotal,
  getPlanWeekNumbers,
  resolveWeekFromIndex,
  sumResourceOverVisibleWeeks,
  sumTeamOverVisibleWeeks,
  teamGross,
  teamGrossByCalendarWeek,
  teamNet,
} from '@/composables/useCapacity';
import TeamPlanCapacityPieChart from "./TeamPlanCapacityPieChart.vue";
import cloneDeep from 'lodash/cloneDeep';
import isEqual from 'lodash/isEqual';
import {nanoid} from "nanoid";
import { resourcePlanningRowStyle, teamPlanningRowStyle } from '@/constants/planningItemColors';
import {
  createDebouncedSectionSaver,
  filterCapacityLayout,
  loadUiLayoutSection,
  type CapacityUiLayout,
} from '@/composables/useUiLayoutPrefs';
import {
  clampSidebarWidth,
  MAX_SIDEBAR_WIDTH,
  useSplitPanelResizer,
} from '@/composables/useSplitPanelLayout';

function displayTeamName(team: { label?: string; abb?: string }) {
  return (team?.label || team?.abb || '').trim();
}

function displayResourceName(resource: { name?: string; initials?: string }) {
  const name = (resource?.name || '').trim();
  if (name) return name;
  const initials = (resource?.initials || '').trim();
  return initials ? `Developer ${initials}` : 'Developer';
}

const showTeamPicker = ref(false)
/* ============================================================
 * 3) Constants (colors, calendar)
 * ========================================================== */
const colorCycle: string[] = [
  'bg-white',
  'bg-gray-300',
  'bg-blue-300',
  'bg-red-400',
  'bg-orange-400',
  'bg-green-400',
];

const weeksPerYear: Record<number, number> = {
  2025: 52, 2026: 53, 2027: 52, 2028: 52, 2029: 52,
  2030: 52, 2031: 52, 2032: 53, 2033: 52, 2034: 52,
  2035: 52, 2036: 52, 2037: 52, 2038: 52, 2039: 52,
};

/* ============================================================
 * 4) Props & Emits
 * ========================================================== */
const props = defineProps({
  releases: {type: Array, required: true},
  resourcePlans: {type: Array, required: true},
  teams: {type: Array, required: true},
  resources: {type: Array, required: true},
  store: {type: String, required: true},
});

const emit = defineEmits([
  'update-releases',
  'update-resourcePlans',
  'update-teams',
  'update-resources'
]);


/* ============================================================
 * 5) Local reactive copies of props (source of truth for edits)
 * ========================================================== */
const localReleases = ref<Release[]>(cloneDeep(props.releases));
const localTeams = ref<Team[]>(cloneDeep(props.teams));
const localResources = ref<Resource[]>(cloneDeep(props.resources));
const localResourcePlans = ref<ResourcePlan[]>(cloneDeep(props.resourcePlans));


/* ============================================================
 * 6) UI State (selection, expand/collapse, drag indices)
 * ========================================================== */
const selectedTeam = ref<Team | null>(null);
const selectedPlan = ref<any | null>(null);
const dragPlanIndex = ref<number | null>(null);

const showTeamCapacityModal = ref(false);
const savedCapacityLayout = ref<CapacityUiLayout>(loadUiLayoutSection('capacity'));
const saveCapacityLayout = createDebouncedSectionSaver('capacity');

const parentTeamsExpanded = ref(savedCapacityLayout.value.parentTeamsExpanded);
const parentResourcesExpanded = ref(savedCapacityLayout.value.parentResourcesExpanded);
const parentReleasesExpanded = ref(savedCapacityLayout.value.parentReleasesExpanded);
const expandedPlans = ref(new Set<string>(savedCapacityLayout.value.expandedPlans));
const expandedPlanTeams = ref(new Set<string>(savedCapacityLayout.value.expandedPlanTeams));
const expandedPlanResources = ref(new Set<string>(savedCapacityLayout.value.expandedPlanResources));

const baselineFilter = ref('');
const expandedResources = ref(new Set<string>(savedCapacityLayout.value.expandedResources));
const expandedTeams = ref(new Set<string>(savedCapacityLayout.value.expandedTeams));

const sidebarWidth = ref(clampSidebarWidth(savedCapacityLayout.value.sidebarWidth || MAX_SIDEBAR_WIDTH));
const sidebarScrollTop = ref(savedCapacityLayout.value.sidebarScrollTop);
const rightScrollTop = ref(savedCapacityLayout.value.rightScrollTop);
const sidebarScrollEl = ref<HTMLElement | null>(null);
const rightScrollEl = ref<HTMLElement | null>(null);
const { onResizeStart, resetSidebarWidth } = useSplitPanelResizer(sidebarWidth, MAX_SIDEBAR_WIDTH);


/* ============================================================
 * 7) Lifecycle
 * ========================================================== */
onMounted(() => {
  // existing sorts...
  localTeams.value.sort((a, b) => displayTeamName(a).localeCompare(displayTeamName(b)));

  localTeams.value = localTeams.value
      .filter(t => !!t && typeof t === 'object')
      .map(t => ({
        id: t.id,
        label: t.label ?? t.jira?.name ?? '',
        abb: t.abb ?? '',
        p1: Number.isFinite(t.p1) ? t.p1 : 0,
        other: Number.isFinite(t.other) ? t.other : 0,
      }));

  // normalize legacy resources (your existing block)...
  localResources.value.sort((a, b) => (a.initials || '').localeCompare(b.initials || ''));
  localResources.value = localResources.value
      .filter(r => !!r && typeof r === 'object')
      .map(r => ({
        id: r.id,
        name: r.name ?? '',
        initials: r.initials ?? '',
        frontEnd: r.frontEnd ?? true,
        backEnd: r.backEnd ?? false,
        contract: Number.isFinite(r.contract) ? r.contract : 40,
        availability: Number.isFinite(r.availability) ? r.availability : 100,
        weeklyCapacity: r.weeklyCapacity ?? {},
      }));

  localTeams.value = localTeams.value.map(t => {
    if (!t.color) {
      return { ...t, color: uniqueTeamColor(t.abb || t.label || t.id, localTeams.value) };
    }
    return t;
  });

  applyFilteredCapacityLayout();
  nextTick(() => {
    if (sidebarScrollEl.value) sidebarScrollEl.value.scrollTop = sidebarScrollTop.value;
    if (rightScrollEl.value) rightScrollEl.value.scrollTop = rightScrollTop.value;
  });
});

/* ============================================================
 * 8) Prop-sync Watchers (emit updates when local copies change)
 * ========================================================== */
watch(localTeams, (newTeams) => {
  if (!isEqual(newTeams, props.teams)) emit('update-teams', newTeams);
}, {deep: true});

watch(localResources, (newResources) => {
  if (!isEqual(newResources, props.resources)) emit('update-resources', newResources);
}, {deep: true});

watch(localReleases, (newReleases) => {
  if (!isEqual(newReleases, props.releases)) emit('update-releases', newReleases);
}, {deep: true});

watch(localResourcePlans, (newResourcePlans) => {
  if (!isEqual(newResourcePlans, props.resourcePlans)) emit('update-resourcePlans', newResourcePlans);
}, {deep: true});


/* ============================================================
 * 9) Expand/Collapse Utilities (Releases / Plans / Teams / Resources)
 * ========================================================== */
function planOf(team: any) {
  return getParentPlanForTeam(team) as ResourcePlan | undefined;
}

function toggleParentReleasesExpanded(event: any) {
  parentReleasesExpanded.value = event.target.open;
}

function toggleParentTeamsExpanded(event: any) {
  parentTeamsExpanded.value = event.target.open;
}

function toggleParentResourcesExpanded(event: any) {
  nextTick(() => {
    parentResourcesExpanded.value = event.target.open;
  });
}

function isPlanExpanded(planId: string) {
  return expandedPlans.value.has(planId);
}

function togglePlanExpanded(planId: string, event: Event) {
  const open = (event.target as HTMLDetailsElement).open;
  const wasOpen = expandedPlans.value.has(planId);
  if (open === wasOpen) return;
  const next = new Set(expandedPlans.value);
  if (open) next.add(planId);
  else next.delete(planId);
  expandedPlans.value = next;
}

function isPlanTeamExpanded(planId: string, teamId: string) {
  return expandedPlanTeams.value.has(`${planId}-${teamId}`);
}

function togglePlanTeamExpanded(planId: string, teamId: string, event: Event) {
  const key = `${planId}-${teamId}`;
  const open = (event.target as HTMLDetailsElement).open;
  const wasOpen = expandedPlanTeams.value.has(key);
  if (open === wasOpen) return;
  const next = new Set(expandedPlanTeams.value);
  if (open) next.add(key);
  else next.delete(key);
  expandedPlanTeams.value = next;
}

function isPlanResourceExpanded(planId: string, teamId: string, resourceId: string) {
  return expandedPlanResources.value.has(`${planId}-${teamId}-${resourceId}`);
}

function togglePlanResourceExpanded(planId: string, teamId: string, resourceId: string) {
  const key = `${planId}-${teamId}-${resourceId}`;
  const next = new Set(expandedPlanResources.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  expandedPlanResources.value = next;
}

function isResourceExpanded(resourceId: string) {
  return expandedResources.value.has(resourceId);
}

function toggleResourceExpanded(resourceId: string, event?: Event) {
  const open = event
      ? (event.target as HTMLDetailsElement).open
      : !expandedResources.value.has(resourceId);
  const wasOpen = expandedResources.value.has(resourceId);
  if (open === wasOpen) return;
  const next = new Set(expandedResources.value);
  if (open) next.add(resourceId);
  else next.delete(resourceId);
  expandedResources.value = next;
}

function isTeamExpanded(teamId: string) {
  return expandedTeams.value.has(teamId);
}

function toggleTeamExpanded(teamId: string, event: Event) {
  const open = (event.target as HTMLDetailsElement).open;
  const wasOpen = expandedTeams.value.has(teamId);
  if (open === wasOpen) return;
  const next = new Set(expandedTeams.value);
  if (open) next.add(teamId);
  else next.delete(teamId);
  expandedTeams.value = next;
}

function onSidebarScroll() {
  if (sidebarScrollEl.value) sidebarScrollTop.value = sidebarScrollEl.value.scrollTop;
}

function onRightScroll() {
  if (rightScrollEl.value) rightScrollTop.value = rightScrollEl.value.scrollTop;
}

function applyFilteredCapacityLayout() {
  const filtered = filterCapacityLayout(
      savedCapacityLayout.value,
      localTeams.value.map((t) => t.id),
      localResources.value.map((r) => r.id),
      localResourcePlans.value.map((p) => p.id),
  );
  sidebarWidth.value = clampSidebarWidth(filtered.sidebarWidth || MAX_SIDEBAR_WIDTH);
  parentReleasesExpanded.value = filtered.parentReleasesExpanded;
  parentTeamsExpanded.value = filtered.parentTeamsExpanded;
  parentResourcesExpanded.value = filtered.parentResourcesExpanded;
  expandedTeams.value = new Set(filtered.expandedTeams);
  expandedResources.value = new Set(filtered.expandedResources);
  expandedPlans.value = new Set(filtered.expandedPlans);
  expandedPlanTeams.value = new Set(filtered.expandedPlanTeams);
  expandedPlanResources.value = new Set(filtered.expandedPlanResources);
  sidebarScrollTop.value = filtered.sidebarScrollTop;
  rightScrollTop.value = filtered.rightScrollTop;
}

function persistCapacityLayout() {
  saveCapacityLayout({
    sidebarWidth: sidebarWidth.value,
    parentReleasesExpanded: parentReleasesExpanded.value,
    parentTeamsExpanded: parentTeamsExpanded.value,
    parentResourcesExpanded: parentResourcesExpanded.value,
    expandedTeams: [...expandedTeams.value],
    expandedResources: [...expandedResources.value],
    expandedPlans: [...expandedPlans.value],
    expandedPlanTeams: [...expandedPlanTeams.value],
    expandedPlanResources: [...expandedPlanResources.value],
    sidebarScrollTop: sidebarScrollTop.value,
    rightScrollTop: rightScrollTop.value,
  });
}

watch(
    [
      sidebarWidth,
      parentReleasesExpanded,
      parentTeamsExpanded,
      parentResourcesExpanded,
      expandedTeams,
      expandedResources,
      expandedPlans,
      expandedPlanTeams,
      expandedPlanResources,
      sidebarScrollTop,
      rightScrollTop,
    ],
    persistCapacityLayout,
    {deep: true},
);


/* ============================================================
 * 10) Weeks/Calendar Helpers (ISO week frame & plan weeks)
 * ========================================================== */
/*
function getWeeksInYear(year: number): number {
  return weeksPerYear[year] || 52; // fallback to 52 if out of range
}
*/
/** ISO week number utility (kept intact, not used by template today).

 function getISOWeekNumber(date: Date): number {
  const target = new Date(date.getTime());
  const dayNr = (target.getDay() + 6) % 7; // Monday = 0, Sunday = 6
  target.setDate(target.getDate() - dayNr + 3);
  const jan4 = new Date(target.getFullYear(), 0, 4);
  const diff = target.getTime() - jan4.getTime();
  return 1 + Math.floor(diff / (7 * 24 * 60 * 60 * 1000));
}
 */

/* ============================================================
 * 11) Parent lookup caches & helpers (map team->plan, resource->team)
 * ========================================================== */
const __teamToPlan = new WeakMap<any, any>();
const __resourceToTeam = new WeakMap<any, any>();

function getParentPlanForTeam(team: any) {
  const cached = __teamToPlan.get(team);
  if (cached) return cached;

  for (const plan of localResourcePlans.value) {
    if ((plan.teams || []).includes(team)) {
      __teamToPlan.set(team, plan);
      return plan;
    }
    for (const t of plan.teams || []) {
      if (t === team) {
        __teamToPlan.set(team, plan);
        return plan;
      }
    }
  }
  return null;
}

function getParentTeamForResource(resource: any) {
  const cached = __resourceToTeam.get(resource);
  if (cached) return cached;

  for (const plan of localResourcePlans.value) {
    for (const team of plan.teams || []) {
      if ((team.resources || []).includes(resource)) {
        __resourceToTeam.set(resource, team);
        return team;
      }
    }
  }
  return null;
}

/* ============================================================
 * 12) Baseline Filtered Lists (sidebar)
 * ========================================================== */
const filteredBaselineTeams = computed(() => {
  const list = (localTeams.value || [])
      .filter((t: any) => t && typeof t === 'object')
      .filter(team =>
          displayTeamName(team).toLowerCase().includes(baselineFilter.value.toLowerCase())
      );
  return list.sort((a, b) => displayTeamName(a).localeCompare(displayTeamName(b)));
});

const filteredBaselineResources = computed(() => {
  const q = baselineFilter.value.trim().toLowerCase();
  if (!q) return localResources.value;
  return localResources.value.filter(res =>
      displayResourceName(res).toLowerCase().includes(q)
      || String(res.initials || '').toLowerCase().includes(q)
  );
});

/* const calendarWindow = computed(() => {
  const p = plan.value as any;
  if (!p) return { ready: false };

  const hasWindow =
      Number.isFinite(p.year) &&
      Number.isFinite(p.firstweek) &&
      Number.isFinite(p.weeks) &&
      p.weeks > 0;

  const visibleWeeks: number[] = getVisibleWeeks(p) || [];
  const count = visibleWeeks.length;

  // explicit window end-week (if defined)
  const explicitSeq = hasWindow ? getPlanWeekNumbers(p) : [];
  const explicitEndWeek = explicitSeq.length ? explicitSeq[explicitSeq.length - 1].week : null;

  // inferred window min/max
  const minW = count ? Math.min(...visibleWeeks) : null;
  const maxW = count ? Math.max(...visibleWeeks) : null;

  // a tiny sampler of the raw keys we found (for tooltip when inferred)
  const sampleRawKeys = (() => {
    const keys = new Set<string>();
    for (const t of (p.teams || [])) {
      const rsrcs = Array.isArray((t as any).resources)
          ? (t as any).resources
          : (t as any).resources
              ? [(t as any).resources]
              : [];
      for (const r of rsrcs) {
        const wc = (r?.weeklyCapacity ?? {}) as Record<string, unknown>;
        Object.keys(wc).forEach(k => keys.add(k));
      }
    }
    return Array.from(keys).slice(0, 8); // cap to keep tooltip short
  })();

  return {
    ready: true,
    hasWindow,
    // what to show
    startWeek: hasWindow ? Number(p.firstweek) : minW,
    endWeek: hasWindow ? explicitEndWeek : maxW,
    count,
    year: hasWindow ? Number(p.year) : null,
    inferred: !hasWindow,
    sampleRawKeys,
    // a short human string you can drop anywhere
    shortLabel: hasWindow
        ? `Y${p.year} · W${p.firstweek}–W${explicitEndWeek} (${count})`
        : count
            ? `W${minW}–W${maxW} (${count}) · inferred`
            : 'no weeks',
    // tooltip text
    tooltip: hasWindow
        ? 'Using explicit plan window (year / firstweek / weeks).'
        : sampleRawKeys.length
            ? `Weeks inferred from resource weeklyCapacity keys: ${sampleRawKeys.join(', ')}`
            : 'Weeks inferred from resources, but no weeklyCapacity keys were found.'
  };
});
*/
/* ============================================================
 * 13) Baseline CRUD (Teams/Resources) + ID generator
 * ========================================================== */
function removeBaselineTeam(id: string) {
  localTeams.value = localTeams.value.filter(team => team.id !== id);
}

function addBaselineResource() {
  const newResource: Resource = {
    id: nanoid(),
    name: '',
    initials: '',
    frontEnd: true,
    backEnd: false,
    contract: 40,
    availability: 100,
    daysOff: 0,
    weeklyCapacity: {}
  };

  localResources.value = [newResource, ...localResources.value];
  parentResourcesExpanded.value = true;
  expandedResources.value = new Set([...expandedResources.value, newResource.id]);
  if (baselineFilter.value.trim()) baselineFilter.value = '';
}

function removeBaselineResource(id: string) {
  localResources.value = localResources.value.filter(res => res.id !== id);
}


/* ============================================================
 * 14) Plan/Team/Resource Drag & Drop + Plan reorder
 * ========================================================== */
function onDragStart(ev: DragEvent, item: any, type: string) {
  ev.dataTransfer?.setData('item', JSON.stringify({item, type}));
}

function onDragStartPlan(event: DragEvent, index: number) {
  const draggedPlan = localResourcePlans.value[index];
  if (draggedPlan) {
    dragPlanIndex.value = index;
    event.dataTransfer?.setData('item', JSON.stringify({item: draggedPlan, type: 'plan'}));
  }
}

function onDropPlan(targetIndex: number) {
  if (dragPlanIndex.value === null) return;
  const draggedPlan = localResourcePlans.value[dragPlanIndex.value];
  localResourcePlans.value.splice(dragPlanIndex.value, 1);
  localResourcePlans.value.splice(targetIndex, 0, draggedPlan);
  dragPlanIndex.value = null;
}

function onDropPlanToRelease(event: DragEvent, release: any) {
  const rawData = event.dataTransfer?.getData('item');
  if (!rawData) return;
  try {
    const data = JSON.parse(rawData);
    if (data.type !== 'plan' || !data.item.id) return;
    if (!release) return;
    release.resourcePlanId = data.item.id;
  } catch (error) {
    console.error('Invalid JSON dropped:', error);
  }
}

function removePlanFromRelease(release: any) {
  release.resourcePlanId = null;
}

function onDropTeam(planId: string, event: DragEvent) {
  const data = JSON.parse(event.dataTransfer?.getData('item') || '{}');
  if (data.type !== 'team') return;

  const plan = localResourcePlans.value.find(p => p.id === planId);
  if (!plan) return;

  // don't add same baseline team twice to the same plan
  const already = (plan.teams || []).some(t => t.baselineId === data.item.id);
  if (already) return;

  const teamLocal = cloneTeamForPlan(planId, data.item);
  plan.teams.push(teamLocal);
}


/* ============================================================
 * 15) Plan/Team/Resource CRUD (non-drag)
 * ========================================================== */

function onDropResource(planId: string, teamId: string, event: DragEvent) {
  const data = JSON.parse(event.dataTransfer?.getData('item') || '{}');
  if (data.type !== 'resource') return;

  const plan = localResourcePlans.value.find(p => p.id === planId);
  if (!plan) return;

  const team = plan.teams.find(t => t.id === teamId);
  if (!team) return;

  // don't add same baseline resource twice to the same team
  const exists = (team.resources || []).some(r => r.baselineId === data.item.id);
  if (exists) return;

  const resLocal = cloneResourceForPlan(plan, data.item);
  team.resources.push(resLocal);
}

function removePlan(planId: string) {
  localResourcePlans.value = localResourcePlans.value.filter(p => p.id !== planId);
}

function duplicatePlan(planId: string) {
  const src = localResourcePlans.value.find(p => p.id === planId);
  if (!src) return;

  // deep copy then re-key everything with the new plan id
  const newPlanId = nanoid();
  const copy: any = JSON.parse(JSON.stringify(src));
  copy.id = newPlanId;
  copy.name = `${src.name} (Copy)`;

  copy.teams = (copy.teams || []).map((t: any) => {
    const newTeamId = planScopedId(newPlanId, 'team');
    const team = {...t, id: newTeamId};
    team.resources = (t.resources || []).map((r: any) => ({
      ...r,
      id: planScopedId(newPlanId, 'resource'),
    }));
    return team;
  });

  localResourcePlans.value.push(copy);
}

function removePlanTeam(planId: string, teamId: string) {
  const targetPlan = localResourcePlans.value.find(p => p.id === planId);
  if (targetPlan) {
    targetPlan.teams = targetPlan.teams.filter(team => team.id !== teamId);
  }
}

function removePlanResource(planId: string, teamId: string, resourceId: string) {
  const targetPlan = localResourcePlans.value.find(p => p.id === planId);
  if (!targetPlan) return;
  const targetTeam = targetPlan.teams.find(team => team.id === teamId);
  if (!targetTeam) return;
  targetTeam.resources = targetTeam.resources.filter(res => res.id !== resourceId);
}


/* ============================================================
 * 16) Capacity UI helpers (color cycle, FE/BE existence checks)
 * ========================================================== */
function cycleCellColor(weekData: WeeklyCapacity, skill: 'frontEnd' | 'backEnd') {
  const key = (skill + 'ColorIndex') as keyof WeeklyCapacity;
  // @ts-ignore
  weekData[key] = ((weekData[key] as number) + 1) % colorCycle.length;
}

function teamHasFrontEnd(team: any) {
  const plan = planOf(team);
  if (!plan) return false;
  return teamGross(plan, team).fe > 0;
}

function teamHasBackEnd(team: any) {
  const plan = planOf(team);
  if (!plan) return false;
  return teamGross(plan, team).be > 0;
}


/* ============================================================
 * 17) Capacity Calculations (per-week, totals, reservations)
 *    NOTE: All functions kept identical in name/signature/behavior
 * ========================================================== */
function createWeeklyCapacityForPlan(
    plan: ResourcePlan,
    contract: number,
    frontEnd: boolean,
    backEnd: boolean,
    availability: number
): { [week: number]: WeeklyCapacity } {
  const weeklyCapacity: { [week: number]: WeeklyCapacity } = {};
  const pct = (availability ?? 100) / 100;
  const feBase = (frontEnd && backEnd) ? (contract ?? 0) / 2 : frontEnd ? (contract ?? 0) : 0;
  const beBase = (frontEnd && backEnd) ? (contract ?? 0) / 2 : backEnd ? (contract ?? 0) : 0;

  for (const {week} of getPlanWeekNumbers(plan)) {
    weeklyCapacity[week] = {
      frontEnd: feBase * pct,
      backEnd: beBase * pct,
      frontEndColorIndex: 0,
      backEndColorIndex: 0,
    };
  }
  return weeklyCapacity;
}

// use resolveWeekFromIndex(plan, idx) + teamGrossByCalendarWeek
function calculateReservation(team: any, weekIndex1Based: number, skill: 'frontEnd' | 'backEnd', type: 'p1' | 'other') {
  const plan = planOf(team);
  if (!plan) return '0';
  const wk = resolveWeekFromIndex(plan, Number(weekIndex1Based));
  if (wk == null) return '0';
  const gross = teamGrossByCalendarWeek(team, wk, skill);
  const pct = Number(team?.[type] || 0) / 100;
  return (gross * pct).toFixed(0);
}

function calculateTotal(team: any, weekIndex1Based: number, skill: 'frontEnd' | 'backEnd', decimals = 0) {
  const plan = planOf(team);
  if (!plan) return (0).toFixed(decimals);
  const wk = resolveWeekFromIndex(plan, Number(weekIndex1Based));
  if (wk == null) return (0).toFixed(decimals);
  const gross = teamGrossByCalendarWeek(team, wk, skill);
  const reduction = (Number(team?.p1 || 0) + Number(team?.other || 0)) / 100;
  return (gross * (1 - reduction)).toFixed(decimals);
}

function calculateBugReservation(team: any): string {
  const plan = planOf(team);
  if (!plan) return '0.00';
  const key = (team.abb || team.label) as string;
  return calculateTeamBugReservation(plan, key).toFixed(0);
}

function calculateMiscReservation(team: any): string {
  const plan = planOf(team);
  if (!plan) return '0.00';
  const key = (team.abb || team.label) as string;
  return calculateTeamMiscReservation(plan, key).toFixed(0);
}

function totalCapacity(team: any): string {
  const plan = planOf(team);
  if (!plan) return '0.00';
  const g = teamGross(plan, team);
  return (g.fe + g.be).toFixed(2);
}

function totalPlanCapacity(plan: ResourcePlan) {
  let fe = 0, be = 0;
  for (const team of plan.teams || []) {
    const g = teamGross(plan, team);
    fe += g.fe;
    be += g.be;
  }
  return (fe + be).toFixed(2);
}

function calculatePlanBugReservation(plan: ResourcePlan) {
  let total = 0;
  for (const team of plan.teams || []) {
    const key = (team.abb || (team as any).label) as string;
    total += calculateTeamBugReservation(plan, key);
  }
  return total.toFixed(1);
}

function calculatePlanMiscReservation(plan: ResourcePlan) {
  let total = 0;
  for (const team of plan.teams || []) {
    const key = (team.abb || (team as any).label) as string;
    total += calculateTeamMiscReservation(plan, key);
  }
  return total.toFixed(1);
}

function calculateResourceTotal(resource: any, skill: 'frontEnd' | 'backEnd') {
  const team = getParentTeamForResource(resource);
  const plan = team ? planOf(team) : undefined;
  if (!team || !plan) {
    let total = 0;
    Object.values(resource.weeklyCapacity || {}).forEach((cap: any) => total += Number(cap?.[skill] || 0));
    return total.toFixed(0);
  }
  return sumResourceOverVisibleWeeks(plan, resource, skill).toFixed(0);
}

function calculateGrossTotal(team: any, weekOrAll: any, skill: 'frontEnd' | 'backEnd') {
  const plan = planOf(team);
  if (!plan) return '0';
  if (weekOrAll === 'all') {
    return sumTeamOverVisibleWeeks(plan, team, skill).toFixed(0);
  }
  const wk = Number(weekOrAll?.week);
  return teamGrossByCalendarWeek(team, wk, skill).toFixed(0);
}

function calculateTotalReservation(team: any, skill: 'frontEnd' | 'backEnd', type: 'p1' | 'other') {
  const plan = planOf(team);
  if (!plan) return '0';
  const total = sumTeamOverVisibleWeeks(plan, team, skill);
  const percent = Number(team?.[type] || 0) / 100;
  return (total * percent).toFixed(0);
}

function calculateNetTotal(team: any, skill: 'frontEnd' | 'backEnd') {
  const plan = planOf(team);
  if (!plan) return '0';
  const gross = sumTeamOverVisibleWeeks(plan, team, skill);
  const reduction = (Number(team?.p1 || 0) + Number(team?.other || 0)) / 100;
  return (gross * (1 - reduction)).toFixed(0);
}

function addNewPlan() {
  const currentYear = new Date().getFullYear();
  localResourcePlans.value.push({
    id: nanoid(),
    name: `Plan ${nanoid()}`,
    weeks: 1,
    year: currentYear,
    firstweek: 1,
    teams: []
  });
}


/* ============================================================
 * 18) Charts/Modal helpers (open, sums, dataset)
 * ========================================================== */
function openPlanCapacityModal(plan: any) {
  const totalFE = sumPlanFrontendNet(plan);
  const totalBE = sumPlanBackendNet(plan);
  if (totalFE <= 0 && totalBE <= 0) return;
  selectedPlan.value = plan;
  showTeamCapacityModal.value = true;
}

function openTeamCapacityModal(team: any) {
  const fe = sumFrontendNet(team);
  const be = sumBackendNet(team);
  if (fe <= 0 && be <= 0) return;
  selectedTeam.value = team;
  showTeamCapacityModal.value = true;
}

function sumFrontendNet(team: any) {
  const plan = planOf(team);
  if (!plan) return 0;
  return teamNet(plan, team).fe;
}

function sumBackendNet(team: any) {
  const plan = planOf(team);
  if (!plan) return 0;
  return teamNet(plan, team).be;
}

// Plan-level nets for the modal:
function sumPlanFrontendNet(plan: ResourcePlan) {
  return (plan.teams || []).reduce((acc, t) => acc + teamNet(plan, t).fe, 0);
}

function sumPlanBackendNet(plan: ResourcePlan) {
  return (plan.teams || []).reduce((acc, t) => acc + teamNet(plan, t).be, 0);
}

/* ============================================================
 * 19) Data Shape Maintenance (ensure weekly capacity for visible weeks)
 *     (kept exactly as before)
 * ========================================================== */
watchEffect(() => {
  localResourcePlans.value.forEach(plan => {
    const activeWeeks = getPlanWeekNumbers(plan); // [{ year, week }, ...]
    plan.teams.forEach((team: any) => {
      team.resources.forEach((resource: any) => {
        if (!resource.weeklyCapacity) resource.weeklyCapacity = {};
        activeWeeks.forEach(({week}) => {
          if (!resource.weeklyCapacity[week]) {
            const isFE = resource.frontEnd;
            const isBE = resource.backEnd;
            const contract = resource.contract || 0;
            const frontEndCap = isFE && isBE ? contract / 2 : isFE ? contract : 0;
            const backEndCap = isFE && isBE ? contract / 2 : isBE ? contract : 0;
            resource.weeklyCapacity[week] = {
              frontEnd: frontEndCap,
              backEnd: backEndCap,
              frontEndColorIndex: 0,
              backEndColorIndex: 0,
              // @ts-ignore
              frontendModified: false,
              // @ts-ignore
              backendModified: false
            };
          }
        });
      });
    });
  });
});

/*
Resources
 */

function planScopedId(planId: string, kind: 'team' | 'resource') {
  return `${planId}:${kind}:${nanoid(6)}`;
}

type TeamBaseline = { id: string; label: string; abb?: string; p1?: number; other?: number };
type ResourceBaseline = {
  id: string; initials: string; frontEnd: boolean; backEnd: boolean;
  contract: number; availability: number;
};

function cloneTeamForPlan(planId: string, baselineTeam: TeamBaseline) {
  return {
    ...baselineTeam,
    id: planScopedId(planId, 'team'), // plan-local
    baselineId: baselineTeam.id,      // link back to baseline
    resources: [] as any[],
  };
}

function cloneResourceForPlan(plan: ResourcePlan, baseline: ResourceBaseline) {
  return {
    ...baseline,
    id: planScopedId(plan.id, 'resource'),  // plan-local
    baselineId: baseline.id,                // link back to baseline
    weeklyCapacity: createWeeklyCapacityForPlan(
        plan,
        baseline.contract,
        baseline.frontEnd,
        baseline.backEnd,
        baseline.availability
    ),
  };
}


function openTeamPicker() {
  showTeamPicker.value = true
}

type TeamPickerPayload = {
  abb: string;
  label: string;
};

function onTeamPickerAdd(payload: TeamPickerPayload) {
  const abb = (payload.abb || '').trim().toLowerCase();
  const name = (payload.label || '').trim();

  const abbExists = (localTeams.value || []).some(t => (t?.abb || '').trim().toLowerCase() === abb);
  const nameExists = (localTeams.value || []).some(t =>
      (t?.label || '').trim().toLowerCase() === name.toLowerCase()
  );

  if (abbExists || nameExists) {
    alert('This team already exists (Short or Name).');
    showTeamPicker.value = false;
    return;
  }

  const newTeam = {
    id: nanoid(),
    label: name,
    abb,
    p1: 0,
    other: 0,
    color: uniqueTeamColor(abb || name, localTeams.value),
  };

  localTeams.value = [...localTeams.value, newTeam].sort((a, b) =>
      displayTeamName(a).localeCompare(displayTeamName(b))
  );

  showTeamPicker.value = false;
}

// --- Team color utilities ---
const GOLDEN_ANGLE = 137.508;

// simple stable hash → integer
function hashString(str: string): number {
  let h = 2166136261 >>> 0; // FNV-like
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// build an HSL string with safe saturation/lightness for black text
function hslColor(hue: number, s = 58, l = 82): string {
  // keep it bright & not too saturated; black text remains readable
  return `hsl(${Math.round(hue % 360)}, ${s}%, ${l}%)`;
}

// pick a unique light color for a key, avoiding collisions in existing teams
function uniqueTeamColor(key: string, existing: Array<{ color?: string }> = []): string {
  const used = new Set((existing || []).map(t => (t?.color || '').trim()).filter(Boolean));
  let hue = hashString(String(key || 'team')) % 360;

  // try up to 60 unique hues by stepping golden angle
  for (let i = 0; i < 60; i++) {
    const c = hslColor(hue);
    if (!used.has(c)) return c;
    hue = (hue + GOLDEN_ANGLE) % 360;
  }
  // fallback (should be rare)
  return hslColor(Math.random() * 360);
}


</script>
<template>
  <div>
    <div class="rounded border border-gray-200 bg-white shadow-sm overflow-hidden">
      <div class="flex min-h-[420px]">
        <!-- Left palette -->
        <div
            class="shrink-0 border-r border-gray-200 bg-gray-50 flex flex-col overflow-hidden"
            :style="{ width: sidebarWidth + 'px' }"
        >
          <div
              class="sticky top-0 z-10 px-3 flex items-center text-xs font-bold uppercase tracking-wide text-gray-600 border-b border-gray-200 bg-gray-100 shrink-0 h-9"
          >
            Teams &amp; Resources
          </div>
          <div ref="sidebarScrollEl" class="overflow-y-auto flex-1 p-3" @scroll="onSidebarScroll">
      <input
          v-model="baselineFilter"
          type="text"
          placeholder="Search for teams or resources"
          class="w-full p-2 border rounded mb-4"
      />

      <!-- Releases Section -->
      <section aria-labelledby="releases-heading" class="mb-4">
        <details :open="parentReleasesExpanded" @toggle="toggleParentReleasesExpanded">
          <summary class="flex items-center justify-between mb-1 cursor-pointer select-none">
            <!-- Left: Label -->
            <h3 id="releases-heading" class="font-semibold text-md">Releases</h3>

            <!-- Right: Arrow -->
            <svg
                class="w-5 h-5 transition-transform"
                :class="parentReleasesExpanded ? 'rotate-90' : ''"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
            >
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                    d="M9 5l7 7-7 7"/>
            </svg>
          </summary>

          <div>
            <div
                v-for="release in localReleases"
                :key="release.id"
                class="bg-white border p-2 mb-1 rounded shadow relative"
            >
              <div class="flex items-center justify-between">
                <div class="font-semibold text-sm">{{ release.title }}</div>
              </div>
              <div
                  class="flex items-center justify-center h-[30px] border-2 border-dashed border-gray-400 rounded bg-gray-100 mt-2"
                  @dragover.prevent
                  @drop.prevent="onDropPlanToRelease($event, release)"
              >
                <span class="text-gray-600 text-sm">
                    <template v-if="release.resourcePlanId">
                      <div class="flex items-center justify-between w-full px-2">
                        <span class="text-center flex-1">
                          {{ localResourcePlans.find(plan => plan.id === release.resourcePlanId)?.name || 'Unknown' }}
                        </span>
                        <button
                            class="text-red-500 hover:text-red-700 text-xs ml-2"
                            @click.stop="removePlanFromRelease(release)"
                        >
                          <TrashIcon class="w-4 h-4"/>
                        </button>
                      </div>
                    </template>
                  <template v-else>
                    Drag a plan here
                  </template>
                </span>
              </div>
            </div>
          </div>
        </details>
      </section>

      <!-- Teams -->
      <section aria-labelledby="teams-heading" class="mb-4 text-md">
        <details :open="parentTeamsExpanded" @toggle="toggleParentTeamsExpanded">
          <summary class="flex items-center justify-between mb-1 cursor-pointer select-none">
            <h3 id="teams-heading" class="font-semibold text-md">
              Teams
              <span class="ml-2 text-xs text-gray-500">
          ({{ Array.isArray(filteredBaselineTeams) ? filteredBaselineTeams.length : 0 }})
        </span>
            </h3>
            <div class="flex items-center space-x-2">
              <button @click.stop="openTeamPicker" class="text-green-600 hover:text-green-800">
                <PlusIcon class="w-5 h-5 text-brand mr-1"/>
              </button>
              <svg
                  class="w-5 h-5 transition-transform"
                  :class="parentTeamsExpanded ? 'rotate-90' : ''"
                  fill="none" stroke="currentColor" viewBox="0 0 24 24"
              >
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
              </svg>
            </div>
          </summary>

          <!-- Team cards -->
          <div v-if="(filteredBaselineTeams && filteredBaselineTeams.length) > 0" class="space-y-1">
            <article
                v-for="team in filteredBaselineTeams"
                :key="team?.id || team?.abb || team?.label"
                class="mb-1 rounded-md border overflow-hidden"
                :style="teamPlanningRowStyle()"
            >
              <details :open="isTeamExpanded(team.id)" @toggle="toggleTeamExpanded(team.id, $event)">
                <summary
                    class="list-none p-0 cursor-pointer"
                    draggable="true"
                    @dragstart="onDragStart($event, team, 'team')"
                >
                  <div class="flex items-center gap-1 px-2 py-2 min-w-0">
                    <img src="/images/team.png" alt="" class="w-4 h-4 shrink-0 opacity-70"/>
                    <span
                        class="inline-flex shrink-0 justify-center items-center w-[5ch] text-[10px] font-semibold px-1 py-0.5 rounded border border-gray-300 bg-gray-50 text-gray-600 tabular-nums"
                    >{{ team.abb || '—' }}</span>
                    <span
                        class="truncate text-sm font-semibold text-gray-900 flex-1 min-w-0"
                        v-tippy="displayTeamName(team)"
                    >{{ displayTeamName(team) || '—' }}</span>
                    <svg
                        class="w-5 h-5 shrink-0 transition-transform"
                        :class="isTeamExpanded(team.id) ? 'rotate-90' : ''"
                        fill="none" stroke="currentColor" viewBox="0 0 24 24"
                    >
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
                    </svg>
                  </div>
                </summary>

                <div class="px-3 pb-3 pt-1 text-xs font-semibold space-y-2 border-t border-gray-200/60 bg-white/40">
                  <!-- Short -->
                  <div class="flex items-center">
                    <label class="font-semibold min-w-[100px]">Short:</label>
                    <input
                        v-model="team.abb"
                        type="text"
                        class="font-semibold w-[80px] p-1 border rounded ml-auto text-right"
                        placeholder="web"
                    />
                  </div>

                  <!-- Name -->
                  <div class="flex items-center">
                    <label class="font-semibold w-[60px] shrink-0">Name:</label>
                    <input
                        v-model="team.label"
                        type="text"
                        class="ml-2 flex-1 min-w-0 p-1 border rounded font-normal
           overflow-hidden text-ellipsis whitespace-nowrap"
                        placeholder="Team name"
                    />
                  </div>

                  <!-- Bugs % -->
                  <div class="flex items-center">
                    <label class="font-semibold min-w-[100px]">Bugs %:</label>
                    <input
                        v-model.number="team.p1"
                        type="number"
                        min="0"
                        max="100"
                        class="w-[80px] p-1 border rounded ml-auto font-normal text-right"
                    />
                  </div>

                  <!-- Misc % -->
                  <div class="flex items-center">
                    <label class="font-semibold min-w-[100px]">Misc %:</label>
                    <input
                        v-model.number="team.other"
                        type="number"
                        min="0"
                        max="100"
                        class="w-[80px] p-1 border rounded ml-auto font-normal text-right"
                    />
                  </div>

                  <!-- Actions -->
                  <div class="pt-1 flex items-center justify-end">
                    <button @click="removeBaselineTeam(team.id)"
                            class="text-red-600 hover:text-red-800 text-xs">
                      Remove
                    </button>
                  </div>
                </div>
              </details>
            </article>
          </div>

          <!-- Empty state -->
          <div v-else class="p-3 text-xs text-gray-500 italic">
            No teams found. Adjust your filter or add a team.
          </div>
        </details>
      </section>

      <!-- Resources Section -->
      <section aria-labelledby="resources-heading" class="mb-4">
        <details :open="parentResourcesExpanded" @toggle="toggleParentResourcesExpanded">
          <summary class="flex items-center justify-between mb-1 cursor-pointer select-none">
            <!-- Left: Label -->
            <h3 id="resources-heading" class="font-semibold text-md">
              Resources
              <span class="ml-2 text-xs text-gray-500">
                ({{ filteredBaselineResources.length }})
              </span>
            </h3>

            <!-- Right: Plus icon and arrow -->
            <div class="flex items-center space-x-2">
              <button
                  type="button"
                  @click.prevent.stop="addBaselineResource"
                  class="text-green-600 hover:text-green-800"
                  aria-label="Add resource"
              >
                <PlusIcon class="w-5 h-5 text-brand mr-1"/>
              </button>
              <svg
                  class="w-5 h-5 transition-transform"
                  :class="parentResourcesExpanded ? 'rotate-90' : ''"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
              >
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                      d="M9 5l7 7-7 7"/>
              </svg>
            </div>
          </summary>

          <!-- Inner content -->
          <div class="space-y-1">
            <div
                v-for="resource in filteredBaselineResources"
                :key="resource.id"
                class="mb-1 rounded-md border overflow-hidden"
                :style="resourcePlanningRowStyle()"
            >
              <details
                  :open="isResourceExpanded(resource.id)"
                  @toggle="toggleResourceExpanded(resource.id, $event)"
              >
                <summary
                    class="list-none p-0 cursor-pointer"
                    draggable="true"
                    @dragstart="onDragStart($event, resource, 'resource')"
                >
                  <div class="flex items-center gap-1 px-2 py-2 min-w-0">
                    <img src="/images/team.png" alt="" class="w-4 h-4 shrink-0 opacity-70"/>
                    <span
                        class="inline-flex shrink-0 justify-center items-center w-[5ch] text-[11px] font-semibold px-1.5 py-0.5 rounded border border-gray-300 bg-gray-100 text-gray-700 tabular-nums"
                    >{{ resource.initials || '—' }}</span>
                    <span
                        class="truncate text-sm font-semibold text-gray-900 flex-1 min-w-0"
                        v-tippy="displayResourceName(resource)"
                    >{{ displayResourceName(resource) }}</span>
                    <svg
                        class="w-5 h-5 shrink-0 transition-transform"
                        :class="isResourceExpanded(resource.id) ? 'rotate-90' : ''"
                        fill="none" stroke="currentColor" viewBox="0 0 24 24"
                    >
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
                    </svg>
                  </div>
                </summary>

                <div class="px-3 pb-3 pt-1 text-xs font-semibold space-y-2 border-t border-gray-200/60 bg-white/40">
                  <div class="flex items-center">
                    <label class="font-semibold w-[100px]">Name:</label>
                    <input
                        v-model="resource.name"
                        type="text"
                        class="w-[220px] p-1 border rounded font-normal ml-auto"
                        placeholder="Developer name"
                    />
                  </div>

                  <div class="flex items-center">
                    <label class="font-semibold w-[100px]">Initials:</label>
                    <input
                        v-model="resource.initials"
                        type="text"
                        class="w-[100px] p-1 border rounded font-semibold ml-auto text-right"
                        placeholder="ABB"
                    />
                  </div>

                  <!-- Frontend -->
                  <div class="flex items-center">
                    <label class="font-semibold w-[100px]">Frontend:</label>
                    <input type="checkbox" v-model="resource.frontEnd" class="ml-auto"/>
                  </div>

                  <!-- Backend -->
                  <div class="flex items-center">
                    <label class="font-semibold w-[100px]">Backend:</label>
                    <input type="checkbox" v-model="resource.backEnd" class="ml-auto"/>
                  </div>

                  <!-- Contract -->
                  <div class="flex items-center">
                    <label class="font-semibold w-[100px]">Contract:</label>
                    <input
                        v-model.number="resource.contract"
                        type="number"
                        min="0"
                        class="w-[100px] p-1 border rounded font-normal ml-auto text-right"
                    />
                  </div>

                  <!-- Availability -->
                  <div class="flex items-center">
                    <label class="font-semibold w-[100px]">Available:</label>
                    <input
                        v-model.number="resource.availability"
                        type="number"
                        min="0"
                        class="w-[100px] p-1 border rounded font-normal ml-auto text-right"
                    />
                  </div>

                  <!-- Actions -->
                  <div class="pt-1 flex items-center justify-end">
                    <button
                        @click.stop="removeBaselineResource(resource.id)"
                        class="text-red-600 hover:text-red-800 text-xs"
                        v-tippy="'Removes in Polaris only. Past plans remain intact.'"
                        aria-label="Remove resource (Polaris only)"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </details>
            </div>

            <div v-if="filteredBaselineResources.length === 0" class="p-3 text-xs text-gray-500 italic">
              No resources yet. Click + to add one.
            </div>
          </div>
        </details>
      </section>

          </div>
        </div>

        <!-- Resize handle -->
        <div
            class="w-1.5 shrink-0 cursor-col-resize bg-gray-200 hover:bg-gray-300 transition-colors"
            title="Drag to resize palette"
            @mousedown="onResizeStart"
            @dblclick="resetSidebarWidth"
        />

        <!-- Right: capacity plans -->
        <div ref="rightScrollEl" class="flex-1 overflow-auto bg-gray-50 flex flex-col min-w-0" @scroll="onRightScroll">
          <div class="sticky top-0 z-10 px-4 py-2 flex items-center text-xs font-bold uppercase tracking-wide text-gray-600 border-b border-gray-200 bg-gray-100 shrink-0">
            <span>Capacity plans</span>
          </div>
          <div class="p-4 flex-1 min-h-0">
      <button @click="addNewPlan" class="text-brand hover:text-brand-hover mb-3">
        + Add Plan
      </button>

      <details
          v-for="(plan, index) in localResourcePlans"
          :key="plan.id"
          :open="isPlanExpanded(plan.id)"
          @toggle="togglePlanExpanded(plan.id, $event)"
          class="mb-2 bg-white border-2 rounded"
      >
        <summary
            class="cursor-pointer px-2 py-1 flex items-center justify-between"
            draggable="true"
            @dragstart="onDragStartPlan($event, index)"
        >
          <!-- Left side: Inputs and buttons -->
          <div class="flex items-center space-x-2 overflow-y-auto max-h-[200px] p-2">
            <button @click="removePlan(plan.id)" class="text-red-600 hover:text-red-800">
              <TrashIcon class="w-5 h-5" v-tippy="'Remove this plan'"/>
            </button>

            <input
                v-model="plan.name"
                type="text"
                class="font-semibold w-2/3 p-2 border rounded"
                placeholder="plan name"
            />
            <input
                v-model.number="plan.year"
                type="number"
                min="2025"
                class="w-24 p-2 border rounded"
                placeholder="Year"
                v-tippy="'Year of first sprint'"
            />
            <input
                v-model.number="plan.firstweek"
                type="number"
                min="1"
                max="54"
                class="w-24 p-2 border rounded"
                placeholder="First Week"
                v-tippy="'Week of first sprint'"
            />
            <input
                v-model.number="plan.weeks"
                type="number"
                min="1"
                class="w-24 p-2 border rounded"
                placeholder="Weeks"
                v-tippy="'Number of weeks'"
            />
          </div>
          <!--
          <div class="flex items-center space-x-2">
            <span>FE/BE: {{ totalPlanCapacity(plan) }} |</span>
            <span>Bugs: {{ calculatePlanBugReservation(plan) }} |</span>
            <span>Misc: {{ calculatePlanMiscReservation(plan) }}</span>
          </div>
          -->

          <!-- Spacer to push the right-side icons to the far right -->
          <div class="flex-1"></div>

          <!-- Right side: Buttons and arrow -->
          <div class="flex items-center space-x-2">
            <button @click.stop="openPlanCapacityModal(plan)" class="text-brand hover:text-brand-hover">
              <BarChartIcon class="w-5 h-5"/>
            </button>
            <button @click="duplicatePlan(plan.id)" class="text-brand hover:text-brand-hover">
              <CopyIcon class="w-5 h-5 text-brand" v-tippy="'Copy this plan'"/>
            </button>
            <svg
                class="w-5 h-5 transition-transform"
                :class="isPlanExpanded(plan.id) ? 'rotate-90' : ''"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
            >
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
            </svg>
          </div>
        </summary>

        <div class="pb-3">

          <!-- Teams -->
          <div v-for="team in plan.teams" :key="team.id" class="pl-4 pr-4 mb-1 text-sm">
            <details
                :open="isPlanTeamExpanded(plan.id, team.id)"
                @toggle="togglePlanTeamExpanded(plan.id, team.id, $event)"
                class="mb-1 rounded-md border overflow-hidden group"
                :style="teamPlanningRowStyle()"
            >
              <summary class="list-none p-0 cursor-pointer">
                <div class="flex items-center gap-1 px-2 py-2 min-w-0 flex-wrap">
                  <button
                      @click.stop="removePlanTeam(plan.id, team.id)"
                      class="text-red-600 hover:text-red-800 shrink-0"
                  >
                    <TrashIcon class="w-4 h-4"/>
                  </button>
                  <img src="/images/team.png" alt="" class="w-4 h-4 shrink-0 opacity-70"/>
                  <span
                      class="inline-flex shrink-0 justify-center items-center w-[5ch] text-[10px] font-semibold px-1 py-0.5 rounded border border-gray-300 bg-gray-50 text-gray-600 tabular-nums"
                  >{{ team.abb || '—' }}</span>
                  <span class="truncate text-sm font-semibold text-gray-900 min-w-[120px] max-w-[200px]">{{ team.label }}</span>
                  <div class="flex flex-wrap items-center text-[11px] text-gray-700 gap-x-3 gap-y-1 ml-auto">
                    <div class="flex items-center gap-1">
                      <label>Bugs%</label>
                      <input
                          v-model.number="team.p1"
                          type="number"
                          min="0"
                          max="100"
                          class="w-14 p-0.5 border rounded text-right bg-white"
                          @click.stop
                      />
                    </div>
                    <div class="flex items-center gap-1">
                      <label>Misc%</label>
                      <input
                          v-model.number="team.other"
                          type="number"
                          min="0"
                          max="100"
                          class="w-14 p-0.5 border rounded text-right bg-white"
                          @click.stop
                      />
                    </div>
                    <span class="whitespace-nowrap tabular-nums">Tot {{ calculateTeamTotal(plan, (team.abb || team.label), 'both') }}</span>
                    <span class="whitespace-nowrap tabular-nums">FE {{ teamNet(plan, team).fe }}</span>
                    <span class="whitespace-nowrap tabular-nums">BE {{ teamNet(plan, team).be }}</span>
                  </div>
                  <button
                      @click.stop="openTeamCapacityModal(team)"
                      class="text-brand hover:text-brand-hover shrink-0"
                  >
                    <BarChartIcon class="w-5 h-5"/>
                  </button>
                  <svg
                      class="w-5 h-5 shrink-0 transition-transform group-open:rotate-90"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                  >
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
                  </svg>
                </div>
              </summary>

              <!-- Weekly Capacity Grid -->
              <div class="overflow-x-auto mt-2 mr-2 ml-2 border-t border-gray-200/60 bg-white/40 pt-2">
                <!-- Week Headers -->
                <div class="flex">
                  <!-- Week column header -->
                  <div class="min-w-[110px] border bg-gray-100 font-semibold py-1 sticky p-2 left-0 z-10 bg-gray-100">
                    Weeks
                  </div>
                  <div class="flex">
                    <div
                        v-for="(weekObj, index) in getPlanWeekNumbers(plan)"
                        :key="'week-header-' + index"
                        :class="[
                            'border bg-gray-100 font-semibold text-center py-1',
                            teamHasFrontEnd(team) && teamHasBackEnd(team) ? 'w-20' : 'w-10'
                          ]"
                    >
                      <span>
                        W {{ weekObj.week }}
                      </span>
                      <template v-if="teamHasFrontEnd(team) && teamHasBackEnd(team)">
                        <sup class="text-xs text-gray-500 ml-1">
                          ({{ String(weekObj.year).slice(-2) }})
                        </sup>
                      </template>
                    </div>
                    <!-- Totals header space (empty for week row) -->
                    <div
                        :class="[
                      'flex',
                        teamHasFrontEnd(team) && teamHasBackEnd(team) ? 'w-20' : 'w-10'
                      ]"
                    >
                      <div class="w-20 border bg-gray-100 font-bold text-center py-1">
                        <span v-if="teamHasFrontEnd(team) && teamHasBackEnd(team)">
                        Totals
                        </span>
                        <span v-else>
                          Tot
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
                <!-- Week Headers -->
                <div class="flex">
                  <!-- Week column header -->
                  <div class="min-w-[110px] border bg-gray-100 font-semibold py-1 sticky p-2 left-0 z-10 bg-gray-100">
                    Res/Skill
                  </div>
                  <div class="flex">
                    <div
                        v-for="(weekObj, index) in getPlanWeekNumbers(plan)"
                        :key="'week-header-' + index"
                        :class="[
                            'flex',
                            teamHasFrontEnd(team) && teamHasBackEnd(team) ? 'w-20' : 'w-10'
                          ]"
                    >
                      <template v-if="teamHasFrontEnd(team)">
                        <div class="w-10 border bg-gray-100 text-center py-1">FE</div>
                      </template>
                      <template v-if="teamHasBackEnd(team)">
                        <div class="w-10 border bg-gray-100 text-center py-1">BE</div>
                      </template>
                    </div>
                    <!-- Totals Header -->
                    <div class="w-20 flex">
                      <template v-if="teamHasFrontEnd(team)">
                        <div class="w-10 border bg-gray-100 text-center py-1">FE</div>
                      </template>
                      <template v-if="teamHasBackEnd(team)">
                        <div class="w-10 border bg-gray-100 text-center py-1">BE</div>
                      </template>
                    </div>
                  </div>
                </div>

                <!-- Resource Rows -->
                <div
                    v-for="resource in team.resources"
                    :key="resource.id"
                    class="flex"
                >
                  <!-- Resource Name -->
                  <div
                      class="min-w-[110px] border text-left pl-1 py-1 sticky left-0 z-10"
                      :style="resourcePlanningRowStyle()"
                  >
                    <div class="flex flex-col">
                      <button
                          type="button"
                          class="ml-1 flex items-center gap-1 cursor-pointer text-left w-full min-w-0"
                          @click="togglePlanResourceExpanded(plan.id, team.id, resource.id)"
                      >
                        <span
                            class="inline-flex shrink-0 justify-center items-center w-[5ch] text-[10px] font-semibold px-1 py-0.5 rounded border border-gray-300 bg-gray-100 text-gray-700 tabular-nums"
                        >{{ resource.initials }}</span>
                        <span class="truncate text-xs font-semibold text-gray-900">{{ displayResourceName(resource) }}</span>
                      </button>
                      <div v-if="isPlanResourceExpanded(plan.id, team.id, resource.id)" class="mt-1 ml-2 space-y-1">
                        <button
                            @click="removePlanResource(plan.id, team.id, resource.id)"
                            class="text-red-600 hover:text-red-800 text-xs"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>

                  <!-- Weekly Data -->
                  <div class="flex">
                    <div
                        v-for="(weekObj, index) in getPlanWeekNumbers(plan)"
                        :key="'data-' + resource.id + '-' + weekObj.week"
                        :class="[
                            'flex',
                            teamHasFrontEnd(team) && teamHasBackEnd(team) ? 'w-20' : 'w-10'
                          ]"
                    >
                      <template v-if="teamHasFrontEnd(team)">
                        <div
                            :class="['w-10 border flex items-center justify-center', colorCycle[resource.weeklyCapacity[weekObj.week].frontEndColorIndex]]"
                        >

                          <input
                              v-model.number="resource.weeklyCapacity[weekObj.week].frontEnd"
                              class="user-select-none w-full p-1 text-center border-none outline-none bg-transparent"
                              @dblclick.capture.stop="cycleCellColor(resource.weeklyCapacity[weekObj.week], 'frontEnd')"
                          />
                        </div>
                      </template>
                      <template v-if="teamHasBackEnd(team)">
                        <div
                            :class="['w-10 border flex items-center justify-center', colorCycle[resource.weeklyCapacity[weekObj.week].backEndColorIndex]]"
                        >
                          <input
                              v-model.number="resource.weeklyCapacity[weekObj.week].backEnd"
                              class="user-select-none w-full p-1 text-center border-none outline-none bg-transparent"
                              @dblclick.capture.stop="cycleCellColor(resource.weeklyCapacity[weekObj.week], 'backEnd')"
                          />
                        </div>
                      </template>
                    </div>
                    <!-- Totals for Resource -->
                    <div
                        :class="[
                            'flex',
                            teamHasFrontEnd(team) && teamHasBackEnd(team) ? 'w-20' : 'w-10'
                          ]"
                    >
                      <template v-if="teamHasFrontEnd(team)">
                        <div class="w-10 border text-center flex items-center justify-center">
                          {{ calculateResourceTotal(resource, 'frontEnd') }}
                        </div>
                      </template>
                      <template v-if="teamHasBackEnd(team)">
                        <div class="w-10 border text-center flex items-center justify-center">
                          {{ calculateResourceTotal(resource, 'backEnd') }}
                        </div>
                      </template>
                    </div>
                  </div>
                </div>

                <!-- Gross Totals Row -->
                <div class="flex font-semibold">
                  <div class="min-w-[110px] border text-left pl-1 py-1 sticky left-0 bg-gray-100 z-10  pl-2">
                    Gross totals
                  </div>
                  <div class="flex">
                    <div
                        v-for="(weekObj, index) in getPlanWeekNumbers(plan)"
                        :key="'gross-total-' + weekObj.week"
                        :class="[
                            'flex bg-gray-100',
                            teamHasFrontEnd(team) && teamHasBackEnd(team) ? 'w-20' : 'w-10'
                          ]"
                    >
                      <template v-if="teamHasFrontEnd(team)">
                        <div class="w-10 border text-center flex items-center justify-center">
                          {{ calculateGrossTotal(team, weekObj, 'frontEnd') }}
                        </div>
                      </template>
                      <template v-if="teamHasBackEnd(team)">
                        <div class="w-10 border text-center flex items-center justify-center">
                          {{ calculateGrossTotal(team, weekObj, 'backEnd') }}
                        </div>
                      </template>
                    </div>
                    <div
                        :class="[
                            'flex bg-gray-100',
                            teamHasFrontEnd(team) && teamHasBackEnd(team) ? 'w-20' : 'w-10'
                          ]"
                    >
                      <template v-if="teamHasFrontEnd(team)">
                        <div class="w-10 border bg-gray-100 text-center flex items-center justify-center">
                          {{ calculateGrossTotal(team, 'all', 'frontEnd') }}
                        </div>
                      </template>
                      <template v-if="teamHasBackEnd(team)">
                        <div class="w-10 border bg-gray-100 text-center flex items-center justify-center">
                          {{ calculateGrossTotal(team, 'all', 'backEnd') }}
                        </div>
                      </template>
                    </div>
                  </div>
                </div>

                <!-- Bugs Reservation Row -->
                <div class="flex">
                  <div class="min-w-[110px] border text-left pl-1 py-1 sticky left-0 z-10 pl-2 bg-white">
                    Bugs {{ team.p1 }}%
                  </div>
                  <div class="flex">
                    <div
                        v-for="week in plan.weeks"
                        :key="'bugs-' + week"
                        :class="[
                            'flex',
                            teamHasFrontEnd(team) && teamHasBackEnd(team) ? 'w-20' : 'w-10'
                          ]"
                    >
                      <template v-if="teamHasFrontEnd(team)">
                        <div class="w-10 border text-center flex items-center justify-center">
                          {{ calculateReservation(team, week, 'frontEnd', 'p1') }}
                        </div>
                      </template>
                      <template v-if="teamHasBackEnd(team)">
                        <div class="w-10 border text-center flex items-center justify-center">
                          {{ calculateReservation(team, week, 'backEnd', 'p1') }}
                        </div>
                      </template>
                    </div>
                    <div class="w-20 flex">
                      <template v-if="teamHasFrontEnd(team)">
                        <div class="w-10 border text-center flex items-center justify-center">
                          {{ calculateTotalReservation(team, 'frontEnd', 'p1') }}
                        </div>
                      </template>
                      <template v-if="teamHasBackEnd(team)">
                        <div class="w-10 border text-center flex items-center justify-center">
                          {{ calculateTotalReservation(team, 'backEnd', 'p1') }}
                        </div>
                      </template>
                    </div>
                  </div>
                </div>

                <!-- Misc Reservation Row -->
                <div class="flex">
                  <div class="min-w-[110px] border text-left pl-1 py-1 sticky left-0 z-10 pl-2 bg-white">
                    Misc {{ team.other }}%
                  </div>
                  <div class="flex">
                    <div
                        v-for="week in plan.weeks"
                        :key="'misc-' + week"
                        :class="[
                            'flex',
                            teamHasFrontEnd(team) && teamHasBackEnd(team) ? 'w-20' : 'w-10'
                          ]"
                    >
                      <template v-if="teamHasFrontEnd(team)">
                        <div class="w-10 border text-center flex items-center justify-center">
                          {{ calculateReservation(team, week, 'frontEnd', 'other') }}
                        </div>
                      </template>
                      <template v-if="teamHasBackEnd(team)">
                        <div class="w-10 border text-center flex items-center justify-center">
                          {{ calculateReservation(team, week, 'backEnd', 'other') }}
                        </div>
                      </template>
                    </div>
                    <div
                        :class="[
                            'flex',
                            teamHasFrontEnd(team) && teamHasBackEnd(team) ? 'w-20' : 'w-10'
                          ]"
                    >
                      <template v-if="teamHasFrontEnd(team)">
                        <div class="w-10 border text-center flex items-center justify-center">
                          {{ calculateTotalReservation(team, 'frontEnd', 'other') }}
                        </div>
                      </template>
                      <template v-if="teamHasBackEnd(team)">
                        <div class="w-10 border text-center flex items-center justify-center">
                          {{ calculateTotalReservation(team, 'backEnd', 'other') }}
                        </div>
                      </template>
                    </div>
                  </div>
                </div>

                <!-- Net Totals Row -->
                <div class="flex  font-semibold">
                  <div class="min-w-[110px] border text-left pl-1 py-1 sticky left-0 bg-gray-100 z-10 pl-2">
                    Net totals
                  </div>
                  <div class="flex bg-gray-100">
                    <div
                        v-for="week in plan.weeks"
                        :key="'net-total-' + week"
                        :class="[
                            'flex',
                            teamHasFrontEnd(team) && teamHasBackEnd(team) ? 'w-20' : 'w-10'
                          ]"
                    >
                      <template v-if="teamHasFrontEnd(team)">
                        <div class="w-10 border text-center flex items-center justify-center">
                          {{ calculateTotal(team, week, 'frontEnd', 0) }}
                        </div>
                      </template>
                      <template v-if="teamHasBackEnd(team)">
                        <div class="w-10 border text-center flex items-center justify-center">
                          {{ calculateTotal(team, week, 'backEnd', 0) }}
                        </div>
                      </template>
                    </div>
                    <div
                        :class="[
                      'flex',
                      teamHasFrontEnd(team) && teamHasBackEnd(team) ? 'w-20' : 'w-10'
                      ]"
                    >
                      <template v-if="teamHasFrontEnd(team)">
                        <div class="w-10 border text-center flex items-center justify-center">
                          {{ calculateNetTotal(team, 'frontEnd') }}
                        </div>
                      </template>
                      <template v-if="teamHasBackEnd(team)">
                        <div class="w-10 border text-center flex items-center justify-center">
                          {{ calculateNetTotal(team, 'backEnd') }}
                        </div>
                      </template>
                    </div>
                  </div>
                </div>
              </div>
              <!-- Resource Drop Area -->
              <div
                  class="flex items-center justify-center h-[40px] border-2 border-dashed border-gray-400 rounded bg-gray-100 m-2 "
                  @dragover.prevent
                  @drop.prevent="onDropResource(plan.id, team.id, $event)"
              >
                <span class="text-gray-600">Drag a resource here</span>
              </div>
            </details>
          </div>
          <!-- Team Drop Area -->
          <div
              class="flex items-center justify-center h-[40px] border-2 border-dashed border-gray-400 rounded bg-gray-100 ml-2 mr-2"
              @dragover.prevent
              @drop.prevent="onDropTeam(plan.id, $event)"
          >
            <span class="text-gray-600">Drag a team here</span>
          </div>
        </div>
      </details>
          </div>
        </div>
      </div>
    </div>
  </div>
  <TeamPickerModal
      :visible="showTeamPicker"
      :existing-teams="localTeams"
      @cancel="showTeamPicker = false"
      @close="showTeamPicker = false"
      @add="onTeamPickerAdd"
  />
  <TeamPlanCapacityPieChart
      v-if="showTeamCapacityModal && (selectedTeam || selectedPlan)"
      :frontendSum="selectedTeam ? sumFrontendNet(selectedTeam) : selectedPlan ? sumPlanFrontendNet(selectedPlan) : 0"
      :backendSum="selectedTeam ? sumBackendNet(selectedTeam) : selectedPlan ? sumPlanBackendNet(selectedPlan) : 0"
      :bugReservation="selectedTeam ? calculateBugReservation(selectedTeam) : selectedPlan ? calculatePlanBugReservation(selectedPlan) : 0"
      :miscReservation="selectedTeam ? calculateMiscReservation(selectedTeam) : selectedPlan ? calculatePlanMiscReservation(selectedPlan) : 0"
      :totalCapacity="selectedTeam ? totalCapacity(selectedTeam) : selectedPlan ? totalPlanCapacity(selectedPlan) : 0"
      chartTitle="Capacity"
      :chartSubtitle="selectedTeam ? selectedTeam.label : selectedPlan ? selectedPlan.name : ''"
      :visible="showTeamCapacityModal"
      @close="showTeamCapacityModal = false; selectedTeam = null; selectedPlan = null"
  />
</template>
<style scoped>
details > summary {
  list-style: none;
}
details > summary::-webkit-details-marker {
  display: none;
}
.user-select-none {
  user-select: none;
}
</style>