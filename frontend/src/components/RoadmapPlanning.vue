<script setup lang="ts">
/**
 * Roadmap board (script) — organized for handoff
 * -----------------------------------------------------------------------------
 * Sections:
 *  1) Imports
 *  2) Constants & Types
 *  3) Props, Emits & External Services
 *  4) Reactive State (UI + data)
 *  5) Computed / Lookups
 *  6) Business Objectives (BO) selection model (single source of truth)
 *  7) BO UI helpers (visible lists, grouping, sort freezing)
 *  8) BO update/drag/drop handlers
 *  9) Release column resizing (per-column widths)
 * 10) Initiatives drag/drop + effort bookkeeping
 * 11) Capacity helpers (read-only views into plans)
 * 12) Epics/Items helpers for BO details panel
 * 13) View mode (global vs grouped by PI) for IN/OUT sections
 * 14) Watchers (deps redraw, BO normalization, prefs persistence)
 * 15) Lifecycle hooks
 * 16) Capacity and Effort
 */

/* ────────────────────────────────────────────────────────────────────────────
 * 1) Imports
 * ──────────────────────────────────────────────────────────────────────────── */
import type { Initiative, Release } from "@/classes/businessObjects";
import {computed, nextTick, onActivated, onBeforeUnmount, onMounted, reactive, ref, toRef, watch} from "vue";
import BoSectionHeader from "@/components/BoSectionHeader.vue";
import BoRow from "@/components/BoRow.vue";
import PlanningBacklogEpicGroup from "@/components/planning/PlanningBacklogEpicGroup.vue";
import CapacityEffortPanel from "@/components/CapacityEffortPanel.vue";
import DragHandle from "@/components/DragHandle.vue";
import NewInitiative from "@/components/NewInitiative.vue";
import EpicRow from "@/components/EpicRow.vue";
import PIPill from "@/components/PIPill.vue"
import {type FilterState, useMultiFilter} from "@/composables/useMultiFilter";
import {
  getEffortAndCapacityForTeamInRelease,
  getTotalEffortAndCapacityForRelease
} from "@/composables/useCapacity.ts";
import {
  type DependencyLineOptions,
  repositionAllDependencyLines,
  scheduleDependencyRedraw,
  visibleDependencies,
} from "@/composables/useDependencyLines";
import debounce from "lodash.debounce";
import TeamCapacityChartModal from "@/components/TeamCapacityChartModal.vue";
import {processData} from "@/composables/processData";
import {
  createDebouncedSectionSaver,
  filterPlanningLayout,
  frLayoutKey,
  loadUiLayoutSection,
  type PlanningUiLayout,
} from "@/composables/useUiLayoutPrefs";
import {getUniqueBOsForRelease} from "@/composables/useBusinessObjectives";
import { usePlanningEpicExpansion } from "@/composables/usePlanningEpicExpansion";
import {themes} from "@/constants/themes";
import {
  hasStrategicPinTotal,
  strategicPinDisplayScore,
} from "@/constants/marketValue";
import { normalizeStoryPoints } from "@/constants/storyPoints";
import {drivers} from "@/constants/drivers";
import {nanoid} from "nanoid";
import {useKeyModifier} from "@vueuse/core";
import draggable from 'vuedraggable'
import { keyOf } from "@/composables/useBudget";
import {
  IMMUTABLE_KEYS_FOR_MIRROR,
  SHARED_KEYS,
  pickSharedPatch
} from "@/constants/PIFieldPolicies";
import PiOverviewModal from "@/components/PiOverviewModal.vue";
import { useBoDnDState } from "@/composables/useBoDnDState";
import type { PlanningItemType } from "@/types/tracker";
import { useTrackerProvider } from "@/composables/useTrackerProvider";
import { updateFeatureRequestMilestone } from "@/composables/useTracker";
import { fetchGanttReleaseBands, type GanttReleaseBandDto } from "@/composables/useGanttApi";
import { isoWeekToDate } from "@/utils/isoWeek";
import {
  applyGanttWeeksOnReleaseMove,
  findFrInReleases,
  type ReleaseBand,
} from "@/composables/useGanttWeeks";
import {
  planningSelectionId,
  parsePlanningSelectionKey,
  syncPlanningItemsToReleases,
  collectEpicLinksFromReleases,
  collectEpicLinksInRelease,
  connectedWorkItemsForPlanningRow,
} from "@/composables/usePlanningItems";
import { applyFrMilestonesFromTracker } from "@/composables/frMilestoneSync";

/* ────────────────────────────────────────────────────────────────────────────
 * 2) Constants & Types
 * ──────────────────────────────────────────────────────────────────────────── */
const DEFAULT_RELEASE_WIDTH = 480;
const MIN_RELEASE_WIDTH = 360;
const MAX_RELEASE_WIDTH = 960;

type WidthMap = Record<string, number>;
type Section = "in" | "out";
type ViewMode = "global" | "byPi";
type ViewModeMap = Record<string, ViewMode>;
const showPiModal = ref(false)
const modalPi = ref<{ link:string; title?:string } | null>(null)

/* ────────────────────────────────────────────────────────────────────────────
 * 3) Props, Emits & External Services
 * ──────────────────────────────────────────────────────────────────────────── */
interface Props {
  filters: FilterState;
  releases: any[];
  allInitiatives: any[];
  store: string;
  developers: any[];
  resourcePlans: any[];
  productManagers: any[];
  teams: any[];
  resources: any[];
  tabActive?: boolean;
  /** Set while portfolio epic import runs — suppresses stale planning-pool refresh. */
  importingEpicId?: number | null;
}

const props = defineProps<Props>();
const emit = defineEmits(["update-releases", "interface-ready"]);

const {updateBOMarketValue, updateBOStoryPoints, saveData, isDirty, getUserPref, setUserPref, bumpMetric, getHistoric, getHistoricBreakdown: effortCacheBreakdown, syncEpicFromRedmine} = processData();

/** Persist FR scores to roadmaps.json (Redmine write is often read-only). */
const debouncedPersistRoadmap = debounce(() => {
  void saveData();
}, 600);
const { provider: trackerProvider, loadTrackerProvider } = useTrackerProvider();
const filters = toRef(props, "filters");
const alt = useKeyModifier("Alt");

/* ────────────────────────────────────────────────────────────────────────────
 * 4) Reactive State (UI + data)
 * ──────────────────────────────────────────────────────────────────────────── */
// Releases (local copy for DnD & edits)
const releases = ref<Release[]>(
    Array.isArray(props.releases) ? (props.releases as Release[]) : []
);

// Team capacity modal
const showModal = ref(false);
const selectedTeam = ref<string | null>(null);
const selectedTeamTitle = ref<string | null>(null);
const selectedRelease = ref<Release | null>(null);
const selectedPlan = ref<any>(null);
const isTotalModal = ref(false);

// “Objectives in” section open state (autocloses briefly during drag-leave)


// Per-release column widths (persisted)
const initialWidthMap = (getUserPref<WidthMap>("prefs.releaseWidths", {}) ||
    {}) as WidthMap;
const releaseWidths = ref<WidthMap>(initialWidthMap);

// BO row click/drag guard (prevents accidental panel open on drag)
const dragGuard = reactive({down: false, moved: false});

// Filter predicate for initiatives (used by Product Initiatives section)
const shouldShowInitiative = useMultiFilter(filters, props.allInitiatives);

function planningDependencyOptions(): DependencyLineOptions {
  return {
    view: 'planning',
    releases: releases.value,
    shouldShowInitiative,
  };
}

function redrawPlanningDependencyLines() {
  nextTick(() => {
    requestAnimationFrame(() => {
      scheduleDependencyRedraw(props.allInitiatives as any, planningDependencyOptions());
    });
  });
}

// Scratch used by initiative DnD to know the source release
const dragSource = ref<{ initiativeId: string; releaseId: string } | null>(null);

/* ────────────────────────────────────────────────────────────────────────────
 * 5) Computed / Lookups
 * ──────────────────────────────────────────────────────────────────────────── */
// Build & keep a canonical index of PIs by link
const canonicalByLink = computed(() => {
  const idx = new Map<string, any>();
  for (const it of props.allInitiatives || []) {
    if (it?.link) idx.set(it.link, it);
  }
  return idx;
});

function getCanonicalPI(link?: string | null) {
  if (!link) return null;
  return canonicalByLink.value.get(link) || null;
}

// Resource plan lookup by id
const plansMap = computed(() =>
    Object.fromEntries(props.resourcePlans.map((p) => [p.id, p]))
);

/* ────────────────────────────────────────────────────────────────────────────
 * 6) Planning items (FR / Issue) — centralized mutual exclusivity
 *    selection key: `${epicLink}::${type}::${id}` → releaseId (legacy `epic::id` still read)
 * ──────────────────────────────────────────────────────────────────────────── */
const boSelections = ref<Record<string, string>>({});
const planningPoolLoading = ref(false);

function resolvePlanningItemType(piLink: string, boKey: string): PlanningItemType {
  const pi = findCanonicalPI(piLink) || getCanonicalPI(piLink);
  const bo = pi?.businessObjectives?.find(
      (b: any) => String(b?.issueKey) === String(boKey)
  );
  return bo?.planningItemType || "featureRequest";
}

function itemSelectionId(
    piLink: string,
    bo: { issueKey: string; planningItemType?: PlanningItemType }
) {
  const type = bo.planningItemType || "featureRequest";
  return planningSelectionId(piLink, type, bo.issueKey);
}

/** @deprecated use itemSelectionId — kept for call sites that only have boKey */
function selectionId(piLink?: string, boKey?: string, planningItemType?: PlanningItemType) {
  if (!piLink || !boKey) return "";
  return planningSelectionId(
      piLink,
      planningItemType || resolvePlanningItemType(piLink, boKey),
      boKey
  );
}

function getSelectionForItem(
    piLink: string,
    boKey: string,
    planningItemType?: PlanningItemType
): string | undefined {
  const type = planningItemType || resolvePlanningItemType(piLink, boKey);
  const key3 = planningSelectionId(piLink, type, boKey);
  if (boSelections.value[key3] !== undefined) return boSelections.value[key3];
  return boSelections.value[`${piLink}::${boKey}`];
}

function setSelectionForItem(
    piLink: string,
    bo: { issueKey: string; planningItemType?: PlanningItemType },
    targetReleaseId: string
) {
  boSelections.value[itemSelectionId(piLink, bo)] = targetReleaseId;
  delete boSelections.value[`${piLink}::${bo.issueKey}`];
}

function clearSelectionForItem(
    piLink: string,
    boKey: string,
    planningItemType?: PlanningItemType
) {
  const type = planningItemType || resolvePlanningItemType(piLink, boKey);
  delete boSelections.value[planningSelectionId(piLink, type, boKey)];
  delete boSelections.value[`${piLink}::${boKey}`];
}

// Utility: find an initiative with given link inside a release
function getPIInRelease(release: any, piLink: string) {
  const key = String(piLink);
  return (release?.initiatives || []).find((i: any) => String(i?.link) === key) || null;
}

// Utility: does a PI have any selected BOs in this release?
function anySelectedBO(pi: any) {
  return (
      Array.isArray(pi?.businessObjectives) &&
      pi.businessObjectives.some((bo: any) => bo?.deliveredInRelease)
  );
}

// Create a light-weight shell PI in a target release so BOs can live there
// Replace your existing ensurePIShell() with this version

function ensurePIShell(targetRelease: any, sourcePI: any) {
  if (!targetRelease || !sourcePI || !sourcePI.link) return null;

  // ── 1) Resolve a canonical source (prefer a non-mirror instance) ──────────
  const canonical = findCanonicalPI
      ? (findCanonicalPI(sourcePI.link) || sourcePI)
      : sourcePI;

  // 2) Find or create shell in target
  let pi = getPIInRelease(targetRelease, canonical.link);
  if (!pi) {
    pi = {
      createdAt: new Date(),
      id: nanoid(),
      type: "initiative",
      title: canonical.jiraTitle || canonical.title || "",
      jiraTitle: canonical.jiraTitle || canonical.title || "",
      jiraStatus: canonical.jiraStatus || "",
      jiraType: canonical.jiraType || "Product Initiative",
      candidate: !!canonical.candidate,
      description: canonical.description || "",

      // per-release mutables: start as snapshots (or zeros if you prefer)
      resources: [],
      budget: Number(canonical.budget || 0),
      spent: Number(canonical.spent || 0),
      remaining: Number(canonical.remaining || 0),
      effort: Number(canonical.effort || 0),
      bFrontEnd: Number(canonical.bFrontEnd || 0),
      bBackEnd: Number(canonical.bBackEnd || 0),
      teams: Array.isArray(canonical.teams) ? [...canonical.teams] : [],

      link: canonical.link,
      businessObjectives: [],
      businessObjectivesFetched: !!canonical.businessObjectivesFetched,
      tickets: Array.isArray(canonical.tickets) ? [...canonical.tickets] : [],
      ticketsFetched: !!canonical.ticketsFetched,
      linkedBOs: Array.isArray(canonical.linkedBOs) ? [...canonical.linkedBOs] : [],
      dependencies: [],
      dependency_visible: false,
      deliveredInRelease: false,
      _mirrorShell: true,
    };
    (targetRelease.initiatives ||= []).push(pi);
  }

  // 3) Copy immutable/canonical PI fields from canonical → mirror
// 3) Copy Jira + shared PI fields from canonical → mirror
  for (const k of IMMUTABLE_KEYS_FOR_MIRROR) {
    const v = (canonical as any)[k];
    (pi as any)[k] =
        (k === "marketValue" && v && typeof v === "object")
            ? JSON.parse(JSON.stringify(v))
            : Array.isArray(v) ? [...v]
                : (v && typeof v === "object" ? { ...v } : v);
  }

  // 4) Sync BO read-only fields (do NOT touch deliveredInRelease/showOnRoadmap)
  const getBoNumeric = (bo: any) =>
      typeof bo?.marketValue === "number"
          ? bo.marketValue
          : Number(bo?.marketValue?.total ?? 0);

  if (!Array.isArray(pi.businessObjectives)) pi.businessObjectives = [];
  const byKey = new Map<string, any>(pi.businessObjectives.map((b: any) => [b?.issueKey, b]));

  for (const src of canonical.businessObjectives || []) {
    if (!src?.issueKey) continue;
    let dst = byKey.get(src.issueKey);
    if (!dst) {
      dst = {
        issueKey: src.issueKey,
        summary: src.summary || src.issueKey,
        description: src.description ?? src.summary ?? src.issueKey,
        marketValue: getBoNumeric(src),
        storyPoints: normalizeStoryPoints(src?.storyPoints),
        planningItemType: src.planningItemType,
        status: src.status ?? '',
        updatedOn: src.updatedOn ?? '',
        deliveredInRelease: false, // keep release-local
        showOnRoadmap: false,      // keep release-local
        themes: Array.isArray(src.themes) ? [...src.themes] : [],
        drivers: Array.isArray(src.drivers) ? [...src.drivers] : [],
        initiativeLink: canonical.link,
        initiativeTitle: canonical.jiraTitle || canonical.title || "",
        bFrontEnd: Number(src?.bFrontEnd ?? 0),
        bBackEnd:  Number(src?.bBackEnd  ?? 0)
      };
      pi.businessObjectives.push(dst);
      byKey.set(src.issueKey, dst);
    } else {
      dst.summary = src.summary || dst.summary || src.issueKey;
      dst.description = src.description ?? dst.description ?? dst.summary;
      dst.marketValue = getBoNumeric(src);
      dst.storyPoints = normalizeStoryPoints(src?.storyPoints);
      dst.planningItemType = src.planningItemType ?? dst.planningItemType;
      dst.status = src.status ?? dst.status ?? '';
      dst.updatedOn = src.updatedOn ?? dst.updatedOn ?? '';
      dst.themes = Array.isArray(src.themes) ? [...src.themes] : dst.themes || [];
      dst.drivers = Array.isArray(src.drivers) ? [...src.drivers] : dst.drivers || [];
      dst.initiativeLink = canonical.link;
      dst.initiativeTitle = canonical.jiraTitle || canonical.title || dst.initiativeTitle || "";
      dst.bFrontEnd = Number(src?.bFrontEnd ?? 0);
      dst.bBackEnd  = Number(src?.bBackEnd  ?? 0);
      // don’t touch dst.deliveredInRelease / dst.showOnRoadmap
    }
  }

  return pi;
}

// Construct a shell PI by copying baseline fields (no selections)
function createPIShellFrom(sourcePI: any) {
  if (!sourcePI) return null;
  const {
    link,
    jiraTitle,
    jiraStatus,
    jiraType,
    productManagers,
    teams,
    themes,
    drivers,
    domains,
    commercial,
    pitch,
    bc,
    marketValue
  } = sourcePI;

  return {
    createdAt: new Date(),
    id: crypto.randomUUID?.() || nanoid?.() || String(Date.now()),
    type: "initiative",
    title: jiraTitle || sourcePI.title || "",
    jiraTitle: jiraTitle || sourcePI.title || "",
    jiraStatus: jiraStatus || "",
    jiraType: jiraType || "Product Initiative",
    candidate: false,
    description: sourcePI.description || "",
    marketValue: marketValue || {total: 0, breakdown: {}},
    domains: domains || [],
    status: sourcePI.status ?? 0,
    statusIndex: sourcePI.statusIndex ?? 0,
    link,
    kanban: sourcePI.kanban || "",
    plan: sourcePI.plan || "",
    assignee: sourcePI.assignee || "",
    resources: [],
    drivers: drivers || [],
    productManagers: productManagers || [],
    budget: sourcePI.budget || 0,
    budgetId: sourcePI.budgetId || "",
    budgetIndex: sourcePI.budgetIndex || 0,
    spent: sourcePI.spent || 0,
    remaining: sourcePI.remaining || 0,
    effort: sourcePI.effort || 0,
    bFrontEnd: sourcePI.bFrontEnd || 0,
    bBackEnd: sourcePI.bBackEnd || 0,
    teams: teams || [],
    themes: themes || [],
    revenue: sourcePI.revenue || 0,
    commercial: !!commercial,
    pitch: pitch || "",
    bc: bc || "",
    dependency_visible: false,
    dependencies: [],
    businessObjectives: [],
    businessObjectivesFetched: true,
    tickets: [],
    ticketsFetched: false,
    linkedBOs: [],
    deliveredInRelease: false
  };
}

// Back-compat: rebuild selection map from existing flags
function rehydrateSelectionsFromFlags() {
  const map: Record<string, string> = {};
  for (const r of releases.value) {
    for (const pi of r?.initiatives || []) {
      if (!pi?.link) continue;
      for (const bo of pi?.businessObjectives || []) {
        if (bo?.issueKey && bo?.deliveredInRelease) {
          map[itemSelectionId(pi.link, bo)] = r.id;
        }
      }
    }
  }
  boSelections.value = map;
}

/** Epic explicitly placed in a release column (independent of FR selection). */
function snapshotEpicPlacements(): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const r of releases.value) {
    for (const pi of r?.initiatives || []) {
      if (!pi?.link || pi.deliveredInRelease !== true) continue;
      if (!map.has(pi.link)) map.set(pi.link, new Set());
      map.get(pi.link)!.add(r.id);
    }
  }
  return map;
}

function restoreEpicPlacements(placements: Map<string, Set<string>>) {
  for (const [piLink, releaseIds] of placements) {
    for (const rid of releaseIds) {
      const rel = releases.value.find((r) => r.id === rid);
      if (!rel) continue;
      let pi = getPIInRelease(rel, piLink);
      if (!pi) {
        const canonical = findCanonicalPI(piLink) || getCanonicalPI(piLink);
        if (!canonical) continue;
        pi = ensurePIShell(rel, canonical);
      }
      if (pi) pi.deliveredInRelease = true;
    }
  }
}

function hasExplicitEpicPlacement(piLink: string): boolean {
  for (const r of releases.value) {
    const pi = getPIInRelease(r, piLink);
    if (pi?.deliveredInRelease === true) return true;
  }
  return false;
}

/** Persisted / manually added epics: mark as placed so mirror sync does not drop them. */
function rehydrateEpicPlacementsFromBoard() {
  for (const r of releases.value) {
    for (const pi of r?.initiatives || []) {
      if (!pi?.link || pi.candidate) continue;
      if (!pi._mirrorShell) pi.deliveredInRelease = true;
    }
  }
}

function handleAddInitiative(release: any, initiative: any) {
  initiative.deliveredInRelease = true;
  (release.initiatives ||= []).push(initiative);
  sortReleaseInitiatives(release);
  releases.value = [...releases.value];
  emit("update-releases", releases.value);
}

/** Clear all Prioritized selections for an epic in one release column. */
function clearEpicSelectionsForRelease(piLink: string, releaseId: string) {
  const next = { ...boSelections.value };
  for (const key of Object.keys(next)) {
    if (next[key] !== releaseId) continue;
    const parsed = parsePlanningSelectionKey(key);
    if (parsed.epicLink === piLink) {
      delete next[key];
    }
  }
  boSelections.value = next;
}

/** Clear Prioritized selections for an epic across every release column. */
function clearEpicSelectionsAllColumns(piLink: string) {
  const key = String(piLink);
  const next = { ...boSelections.value };
  for (const selKey of Object.keys(next)) {
    const parsed = parsePlanningSelectionKey(selKey);
    if (parsed.epicLink === key) {
      delete next[selKey];
    }
  }
  boSelections.value = next;
}

/**
 * Remove epic from a release column and drop every Priority In (FR/issue) for that epic
 * in this release — otherwise mirrorSelectionsIntoReleases() recreates the epic card.
 */
function removeEpicFromRelease(initiative: any, release: any) {
  const piLink = initiative?.link;
  const releaseId = release?.id;

  if (piLink && releaseId) {
    clearEpicSelectionsForRelease(piLink, releaseId);
    const pi = getPIInRelease(release, piLink);
    if (pi) pi.deliveredInRelease = false;
  }

  release.initiatives = (release.initiatives || []).filter(
      (t: any) => t.id !== initiative.id
  );

  mirrorSelectionsIntoReleases();
  releases.value = [...releases.value];
  emit("update-releases", releases.value);
}

// Push the selection map → flags on releases + clean up empty shells
function mirrorSelectionsIntoReleases() {
  const epicPlacements = snapshotEpicPlacements();

  // 1) Snapshot per-(release,pi,bo) local fields + where each BO was previously selected
  const keepLocal = new Map<string, { show: boolean; rTitle?: any; rSummary?: any }>();
  const prevSelected = new Map<string, string>(); // selKey = `${piLink}::${boKey}` -> releaseId

  for (const r of releases.value) {
    for (const pi of r?.initiatives || []) {
      const piLink = pi?.link;
      if (!piLink) continue;
      for (const bo of pi?.businessObjectives || []) {
        const boKey = bo?.issueKey;
        if (!boKey) continue;
        keepLocal.set(`${r.id}::${piLink}::${boKey}`, {
          show: !!bo.showOnRoadmap,
          rTitle: bo.rTitle,
          rSummary: bo.rSummary
        });
        if (bo.deliveredInRelease) {
          prevSelected.set(itemSelectionId(piLink, bo), r.id);
        }
      }
    }
  }

  // 2) Clear delivered flags only (do not touch show/title/summary here)
  for (const r of releases.value) {
    for (const pi of r?.initiatives || []) {
      for (const bo of pi?.businessObjectives || []) {
        bo.deliveredInRelease = false;
      }
    }
  }

  // 3) Apply selection map and carry release-local fields
  for (const selKey of Object.keys(boSelections.value)) {
    const parsed = parsePlanningSelectionKey(selKey);
    const piLink = parsed.epicLink;
    const boKey = parsed.id || parsed.issueKey;
    const targetRid = boSelections.value[selKey];
    if (!piLink || !boKey || !targetRid) continue;

    const targetRel = releases.value.find(r => r.id === targetRid);
    if (!targetRel) continue;

    // ensure a shell PI exists
    const canonical = findCanonicalPI(piLink) || getCanonicalPI(piLink);
    const targetPI = getPIInRelease(targetRel, piLink) || (canonical ? ensurePIShell(targetRel, canonical) : null);
    if (!targetPI) continue;

    // upsert BO stub
    if (!Array.isArray(targetPI.businessObjectives)) targetPI.businessObjectives = [];
    let bo = targetPI.businessObjectives.find((b:any) => b?.issueKey === boKey);
    const srcBo = (canonical?.businessObjectives || []).find((b: any) => b?.issueKey === boKey);
    if (!bo) {
      bo = {
        issueKey: boKey,
        summary: srcBo?.summary || boKey,
        description: srcBo?.description ?? srcBo?.summary ?? boKey,
        marketValue: Number(srcBo?.marketValue) || 0,
        storyPoints: normalizeStoryPoints(srcBo?.storyPoints),
        planningItemType: srcBo?.planningItemType,
        status: srcBo?.status ?? '',
        updatedOn: srcBo?.updatedOn ?? '',
        deliveredInRelease: false,
        showOnRoadmap: false,
        initiativeLink: piLink,
        initiativeTitle: targetPI.jiraTitle || targetPI.title || piLink,
        bFrontEnd: Number(srcBo?.bFrontEnd ?? 0),
        bBackEnd: Number(srcBo?.bBackEnd ?? 0),
      };
      targetPI.businessObjectives.push(bo);
    }
    bo.deliveredInRelease = true;

    // Carry release-local fields from previous selected release (if any)
    const prevRid = prevSelected.get(selKey);
    const carried = prevRid ? keepLocal.get(`${prevRid}::${piLink}::${boKey}`) : null;

    if (carried) {
      bo.showOnRoadmap = !!carried.show;
      if (carried.rTitle !== undefined)   bo.rTitle = carried.rTitle;
      if (carried.rSummary !== undefined) bo.rSummary = carried.rSummary;
    } else {
      // If there was no previous selection, preserve any locals already on the target (if existed)
      const same = keepLocal.get(`${targetRid}::${piLink}::${boKey}`);
      if (same) {
        bo.showOnRoadmap = !!same.show;
        if (same.rTitle !== undefined)   bo.rTitle = same.rTitle;
        if (same.rSummary !== undefined) bo.rSummary = same.rSummary;
      }
    }
  }

  // 4) (unchanged) restore showOnRoadmap for any non-selected instances if you want,
  // but typically non-selected instances' flags don't matter for rendering.
  // 5) Prune mirror shells with no visible FRs — keep epics explicitly placed in this release.
  for (const r of releases.value) {
    r.initiatives = (r.initiatives || []).filter((pi:any) => hasAnyVisibleBOInRelease(pi, r));
  }
  recoverOrphanPisToFirstRelease();
  restoreEpicPlacements(epicPlacements);
  for (const r of releases.value) sortReleaseInitiatives(r);
}

// Canonical reducers for selection map
function syncBoFixedVersionName(
    piLink: string,
    boKey: string,
    targetReleaseId: string,
) {
  const title = releases.value.find((r) => r.id === targetReleaseId)?.title;
  if (title) {
    applyBOPatchAcrossPIs(piLink, boKey, { fixedVersionName: String(title) });
  }
}

function persistReleaseSelection() {
  releases.value = [...releases.value];
  emit("update-releases", releases.value);
}

function selectBO(
    piLink: string,
    boKey: string,
    targetReleaseId: string,
    planningItemType?: PlanningItemType
) {
  const itemType = planningItemType || resolvePlanningItemType(piLink, boKey);
  const prevReleaseId = getSelectionForItem(piLink, boKey, itemType);
  setSelectionForItem(
      piLink,
      { issueKey: boKey, planningItemType: itemType },
      targetReleaseId
  );
  mirrorSelectionsIntoReleases();
  syncBoFixedVersionName(piLink, boKey, targetReleaseId);
  persistReleaseSelection();
  syncFrMilestoneToRedmine(boKey, targetReleaseId, itemType);
  void syncGanttWeeksOnFrMove(boKey, prevReleaseId, targetReleaseId, itemType);
}

function unselectBO(piLink: string, boKey: string, planningItemType?: PlanningItemType) {
  clearSelectionForItem(piLink, boKey, planningItemType);

  // NEW: if this was the last selected BO for this PI anywhere,
  // ensure a shell exists in Release 1 so its BOs show in OUT.
  const first = releases.value[0];
  if (first && !hasAnySelectionForPiLink(piLink)) {
    const src = findCanonicalPI(piLink) || getCanonicalPI(piLink);
    if (src) ensurePIShell(first, src);  // copies BO stubs w/ delivered=false
  }

  mirrorSelectionsIntoReleases();
  persistReleaseSelection();
}

function findCanonicalPI(link: string) {
  let first: any = null;
  for (const r of releases.value) {
    for (const pi of r?.initiatives || []) {
      if (pi?.link !== link) continue;
      first = first || pi;           // fallback if only mirrors exist
      if (!pi._mirrorShell) return pi;
    }
  }
  return first;
}

/** Read any immutable field from the canonical PI in a type-safe way. */
function canonicalPiProp<T>(link: string, pick: (pi: any) => T, fallback: T): T {
  const pi = findCanonicalPI(link);
  return pi ? pick(pi) : fallback;
}

// Derive “deliveredInRelease” flag for a BO in a given release from map
function canonicalPiLinkForBO(boKey: string): string | undefined {
  for (const key of Object.keys(boSelections.value)) {
    const parsed = parsePlanningSelectionKey(key);
    if (parsed.id === boKey || parsed.issueKey === boKey) return parsed.epicLink;
  }
  // Fallback: scan instances
  let anyPi: any | undefined;
  for (const r of releases.value) {
    for (const pi of r?.initiatives || []) {
      const bo = pi?.businessObjectives?.find((b: any) => b?.issueKey === boKey);
      if (bo) {
        anyPi = anyPi || pi;
        if (bo.deliveredInRelease) return pi.link;
      }
    }
  }
  return anyPi?.link;
}

function getBOFlagsFromRelease(release: any, boKey: string, hintedPiLink?: string) {
  // 1) Pending override (reactive because we replace the Map)
  const pend = pendingMoves.value.get(boKey);
  if (pend) {
    return {
      deliveredInRelease: pend.releaseId === release.id ? pend.value : false,
      showOnRoadmap: false,
      initiativeLink: hintedPiLink || canonicalPiLinkForBO(boKey)
    };
  }

  // 2) Normal path — selection map
  const piLink = hintedPiLink || canonicalPiLinkForBO(boKey);
  if (!piLink)
    return { deliveredInRelease: false, showOnRoadmap: false, initiativeLink: undefined };

  const selectedIn = getSelectionForItem(piLink, boKey);

  return {
    deliveredInRelease: selectedIn === release.id,
    showOnRoadmap: false,
    initiativeLink: piLink
  };
}

function isBOSelectedElsewhere(
    boKey: string,
    hintedPiLink: string | undefined,
    currentReleaseId: string
) {
  const piLink = hintedPiLink || canonicalPiLinkForBO(boKey);
  if (!piLink) return false;
  const selectedIn = getSelectionForItem(piLink, boKey);
  return !!selectedIn && selectedIn !== currentReleaseId;
}

/** @param epicLinks When set, only refresh planning data for these epics (e.g. one release). */
async function refreshPlanningPool(
    epicLinks?: string[],
    opts?: { lastUpdateWins?: boolean }
): Promise<boolean> {
  const links = epicLinks?.length
      ? [...new Set(epicLinks.filter(Boolean))]
      : collectEpicLinksFromReleases(releases.value);
  if (!links.length) return true;
  planningPoolLoading.value = true;
  try {
    const ok = await syncPlanningItemsToReleases(releases.value, links, {
      lastUpdateWins: !!opts?.lastUpdateWins,
      dropMissingFromTracker: !!opts?.lastUpdateWins,
      refresh: !!opts?.lastUpdateWins,
    });
    for (const link of links) {
      applyFrMilestonesFromTracker(releases.value, link);
    }
    rehydrateSelectionsFromFlags();
    mirrorSelectionsIntoReleases();
    releases.value = [...releases.value];
    emit("update-releases", releases.value);
    return ok;
  } catch (e) {
    console.warn("[planning] refreshPlanningPool failed", e);
    return false;
  } finally {
    planningPoolLoading.value = false;
  }
}

/* ────────────────────────────────────────────────────────────────────────────
 * 7) BO UI helpers (visible lists, grouping, sort freezing while editing)
 * ──────────────────────────────────────────────────────────────────────────── */
const activeBO = ref<{ releaseId: string; boKey: string; section: Section } | null>(null);
const boOrderCache = ref<Record<string, { in?: string[]; out?: string[] }>>({});

function setActiveBO(
    releaseId: string,
    boKey: string,
    section: Section,
    visibleNow: any[]
) {
  activeBO.value = {releaseId, boKey, section};
  const current = boOrderCache.value[releaseId] || {};
  boOrderCache.value = {
    ...boOrderCache.value,
    [releaseId]: {...current, [section]: visibleNow.map((b) => b.issueKey)}
  };
}

function clearActiveBOIf(releaseId: string, boKey: string, section: Section) {
  if (
      activeBO.value &&
      activeBO.value.releaseId === releaseId &&
      activeBO.value.boKey === boKey &&
      activeBO.value.section === section
  ) {
    activeBO.value = null;
    const entry = boOrderCache.value[releaseId];
    if (entry) {
      const {[section]: _drop, ...rest} = entry;
      boOrderCache.value = {...boOrderCache.value, [releaseId]: rest};
    }
  }
}

// “Objectives in” list (value-sort desc, but frozen while a row is expanded)
function getVisibleBOs(release: any) {
  const wantsThemeFilter = Array.isArray(filters?.value?.themes) && filters!.value!.themes.length > 0;
  const bos = (getUniqueBOsForRelease(release, "planning", props.filters) || [])
      // keep only BOs whose parent PI passes the initiative filter
      // EXCEPT when the user is filtering by theme: then we already did
      // BO-level theme gating (with inheritance) above, so let them through.
      .filter((bo: any) => {
        const link =
            bo?.initiativeLink ||
            bo?.parentLink ||
            canonicalPiLinkForBO(bo?.issueKey) ||
            "";
        if (!link) return false;
        return wantsThemeFilter ? true : visiblePiLinks.value.has(link);
      });

  let enriched = bos
      .filter(Boolean)
      .map((bo: any) => {
        const boKey = bo?.issueKey;
        const flags = getBOFlagsFromRelease(release, boKey, bo?.initiativeLink);
        return {
          ...bo,
          drivers: Array.isArray(bo?.drivers) ? [...bo.drivers] : [],
          themes: Array.isArray(bo?.themes) ? [...bo.themes] : [],
          deliveredInRelease: flags.deliveredInRelease,
          showOnRoadmap: bo?.showOnRoadmap,
          initiativeLink: flags.initiativeLink || bo?.initiativeLink,
          _lockedElsewhere: isBOSelectedElsewhere(boKey, flags.initiativeLink, release.id)
        };
      })
      // Only show items selected here OR available here (not locked elsewhere)
      .filter((bo: any) => bo.deliveredInRelease || !bo._lockedElsewhere);

  // Freeze order while a row is being edited
  const cached = boOrderCache.value[release.id]?.in;
  if (cached && activeBO.value?.releaseId === release.id && activeBO.value.section === "in") {
    const indexOf = (k: string) => {
      const ix = cached.indexOf(k);
      return ix === -1 ? Number.MAX_SAFE_INTEGER : ix;
    };
    enriched = [...enriched].sort((a, b) => indexOf(a.issueKey) - indexOf(b.issueKey));
  } else {
    enriched = [...enriched].sort((a: any, b: any) => {
      const d = (b.marketValue || 0) - (a.marketValue || 0);
      if (d !== 0) return d;
      return String(a.issueKey).localeCompare(String(b.issueKey));
    });
  }
  return enriched;
}

// “Objectives in” — grouped by Product Initiative (PI), each group internally sorted by value
function getBOGroupsByPi(release: any) {
  const items = getVisibleBOs(release) || [];
  const map = new Map<string, { link: string; title: string; items: any[] }>();

  // group BOs by PI
  for (const it of items) {
    const link = it.initiativeLink || "__no_pi__";
    if (!map.has(link)) map.set(link, { link, title: it.initiativeTitle || link, items: [] });
    map.get(link)!.items.push(it);
  }

  // inside each group: keep BOs ordered by BO market value desc, then key
  for (const g of map.values()) {
    g.items.sort((a, b) => {
      const d = (b.marketValue || 0) - (a.marketValue || 0);
      return d !== 0 ? d : String(a.issueKey).localeCompare(String(b.issueKey));
    });
  }

  // order groups by **PI market value** (desc), then by title
  return Array.from(map.values()).sort((a, b) => {
    const mvA = Number(marketValueByPiLink(a.link) ?? 0);
    const mvB = Number(marketValueByPiLink(b.link) ?? 0);
    if (mvB !== mvA) return mvB - mvA;
    return String(a.title).localeCompare(String(b.title));
  });
}

// “Objectives in” — global vs grouped view helper
function getVisibleBOsByPiSorted(release: any) {
  const items = getVisibleBOs(release) || [];
  const map = new Map<string, any[]>();
  for (const it of items) {
    const key = it.initiativeLink || "__no_pi__";
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(it);
  }
  for (const [, arr] of map) {
    arr.sort((a, b) => {
      const d = (b.marketValue || 0) - (a.marketValue || 0);
      return d !== 0 ? d : String(a.issueKey).localeCompare(String(b.issueKey));
    });
  }
  const groups = Array.from(map.entries());
  groups.sort(([ka, a], [kb, b]) => {
    const topA = a[0]?.marketValue ?? 0;
    const topB = b[0]?.marketValue ?? 0;
    if (topB !== topA) return topB - topA;
    const ta = a[0]?.initiativeTitle || ka || "";
    const tb = b[0]?.initiativeTitle || kb || "";
    return String(ta).localeCompare(String(tb));
  });
  const flat: any[] = [];
  for (const [, arr] of groups) flat.push(...arr);
  return flat;
}

// “Objectives out” — everything not selected anywhere (free)
// in RoadmapPlanning.vue

function getOutBOs(release: any) {
  // Build pool from all PIs that appear on the board (any release),
  // so their BOs can appear in OUT for every release.
  const pool: any[] = [];
  for (const link of Array.from(collectAllPiLinksOnBoard())) {
    const it = findCanonicalPI(link) || getCanonicalPI(link);
    if (!it?.link || !Array.isArray(it.businessObjectives)) continue;
    for (const bo of it.businessObjectives) {
      if (!bo?.issueKey) continue;
      pool.push({
        ...bo,
        initiativeLink: bo.initiativeLink || it.link,
        initiativeTitle: bo.initiativeTitle || it.jiraTitle || it.title || it.link
      });
    }
  }

  // De-dupe by PI+BO
  const seen = new Set<string>();
  const unique = pool.filter((b) => {
    const k = `${b.initiativeLink}::${b.issueKey}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  // Keep only BOs not selected in ANY release
  const free = unique.filter(
      (b) =>
          getSelectionForItem(
              b.initiativeLink,
              b.issueKey,
              b.planningItemType
          ) == null
  );

  // BO-level filters (unchanged)
  const requireShown = !!props.filters?.bo_shown_on_roadmap;
  const minVal = Number(props.filters?.bo_min_value ?? 0);
  const getBoNumeric = (bo: any) =>
      Number(
          bo?.value ??
          bo?.businessValue ??
          bo?.marketValue ??
          bo?.score ??
          bo?.priority ??
          0
      );

  const gated = free.filter((bo) => {
    if (requireShown && bo?.showOnRoadmap !== true) return false;
    if (minVal > 0 && getBoNumeric(bo) < minVal) return false;
    return true;
  });

  // Enrich with flags for this release
  let enriched = gated.map((bo: any) => {
    const flags = getBOFlagsFromRelease(release, bo.issueKey, bo.initiativeLink);
    return {
      ...bo,
      drivers: Array.isArray(bo?.drivers) ? [...bo.drivers] : [],
      themes: Array.isArray(bo?.themes) ? [...bo.themes] : [],
      deliveredInRelease: !!flags.deliveredInRelease,
      _lockedElsewhere:
          isBOSelectedElsewhere(bo.issueKey, flags.initiativeLink, release.id) &&
          !flags.deliveredInRelease,
      initiativeLink: flags.initiativeLink || bo.initiativeLink
    };
  });

  // Sorting / freeze behavior (unchanged)
  const cachedOut = boOrderCache.value[release.id]?.out;
  if (
      cachedOut &&
      activeBO.value?.releaseId === release.id &&
      activeBO.value.section === "out"
  ) {
    const indexOf = (k: string) => {
      const ix = cachedOut.indexOf(k);
      return ix === -1 ? Number.MAX_SAFE_INTEGER : ix;
    };
    enriched = [...enriched].sort(
        (a, b) => indexOf(a.issueKey) - indexOf(b.issueKey)
    );
  } else {
    enriched = [...enriched].sort((a: any, b: any) => {
      const d = (b.marketValue || 0) - (a.marketValue || 0);
      return d !== 0 ? d : String(a.issueKey).localeCompare(String(b.issueKey));
    });
  }

  return enriched;
}

// Grouped “Objectives out”
function getOutBOGroupsByPi(release: any) {
  const items = getOutBOs(release) || [];
  const map = new Map<string, { link: string; title: string; items: any[] }>();

  // group BOs by PI
  for (const it of items) {
    const link = it.initiativeLink || "__no_pi__";
    if (!map.has(link)) map.set(link, { link, title: it.initiativeTitle || link, items: [] });
    map.get(link)!.items.push(it);
  }

  // within each group: BOs by BO market value desc, then key
  for (const g of map.values()) {
    g.items.sort((a, b) => {
      const d = (b.marketValue || 0) - (a.marketValue || 0);
      return d !== 0 ? d : String(a.issueKey).localeCompare(String(b.issueKey));
    });
  }

  // order groups by **PI market value** desc, then title
  return Array.from(map.values()).sort((a, b) => {
    const mvA = Number(marketValueByPiLink(a.link) ?? 0);
    const mvB = Number(marketValueByPiLink(b.link) ?? 0);
    if (mvB !== mvA) return mvB - mvA;
    return String(a.title).localeCompare(String(b.title));
  });
}

function mvOfPiInRelease(release: any, piLink: string) {
  const pi = (release?.initiatives || []).find((i: any) => i?.link === piLink);
  if (!pi) return 0;
  const mv = pi.marketValue;
  return typeof mv === "object" ? Number(mv?.total ?? 0) : Number(mv ?? 0);
}

function findPIByLink(link: string) {
  let mirror: any = null;
  for (const r of releases.value) {
    for (const pi of r?.initiatives || []) {
      if (pi?.link !== link) continue;
      if (!pi?._mirrorShell) return pi; // prefer “real”
      mirror = mirror || pi;
    }
  }
  return mirror;
}

function marketValueByPiLink(link: string): number {
  if (!link || link === "__no_pi__") return 0;

  // Prefer in-board canonical instance (non-mirror if available), then fallback to props
  const canon = findCanonicalPI(link) || getCanonicalPI(link);
  const mv = canon?.marketValue;
  return typeof mv === "object" ? Number(mv?.total ?? 0) : Number(mv ?? 0);
}

// Titles anywhere you render a PI name:
function titleByPiLink(link: string): string {
  return canonicalPiProp(link, pi => pi.jiraTitle || pi.title || link, link);
}

const IMMUTABLE_KEYS = [
  "type","title","jiraTitle","jiraStatus","jiraType","candidate","description",
  "marketValue","domains","status","statusIndex","link","kanban","plan","assignee",
  "themes","drivers","productManagers","budgetId","budgetIndex","teams",
  "pitch","bc","labels","labelsFetched","tickets","ticketsFetched","linkedBOs"
];

function syncImmutableIntoMirror(target: any, source: any) {
  for (const k of IMMUTABLE_KEYS) {
    if (k in source) target[k] = Array.isArray(source[k]) ? [...source[k]] : source[k];
  }
}

function formatPiMarketValue(n: number): string {
  const v = Number(n) || 0;
  if (!hasStrategicPinTotal(v)) return String(v);
  return `${strategicPinDisplayScore(v)}★`;
}

function titlePiMarketValue(n: number): string {
  const v = Number(n) || 0;
  if (hasStrategicPinTotal(v)) return `${v} (pin)`;
  return '';
}

const visiblePiLinks = computed(() => new Set(
    (props.allInitiatives || [])
        .filter(shouldShowInitiative)
        .map((i:any) => i?.link)
        .filter(Boolean)
));

function collectAllPiLinksOnBoard(): Set<string> {
  const links = new Set<string>();
  for (const r of releases.value) {
    for (const pi of r?.initiatives || []) {
      if (pi?.link) links.add(pi.link);
    }
  }
  return links;
}

function hasAnySelectionForPiLink(piLink: string): boolean {
  const prefix = `${piLink}::`;
  for (const k of Object.keys(boSelections.value)) {
    if (k.startsWith(prefix)) return true;
  }
  return false;
}

function recoverOrphanPisToFirstRelease() {
  const first = releases.value[0];
  if (!first) return;

  const piLinks = collectAllPiLinksOnBoard();

  for (const link of piLinks) {
    if (hasAnySelectionForPiLink(link) || hasExplicitEpicPlacement(link)) continue;

    // Remove all instances of this PI across all releases
    for (const r of releases.value) {
      r.initiatives = (r.initiatives || []).filter((i: any) => i?.link !== link);
    }

    // Build/ensure a shell in the first release, with BOs unselected (OUT)
    // Try to source canonical from the board; else fallback to props
    const src =
        findCanonicalPI(link) ||
        getCanonicalPI(link) ||
        null;

    if (src) {
      // ensurePIShell will copy immutable fields + BO stubs (all unselected)
      ensurePIShell(first, src);
    } else {
      // absolute fallback: create a very light shell so PI doesn't disappear
      (first.initiatives ||= []).push({
        createdAt: new Date(),
        id: nanoid(),
        type: "initiative",
        title: link,
        jiraTitle: link,
        link,
        businessObjectives: [],
        businessObjectivesFetched: true,
        tickets: [],
        ticketsFetched: false,
        linkedBOs: [],
        dependency_visible: false,
        dependencies: [],
        deliveredInRelease: false,
        _mirrorShell: true
      });
    }
  }
}


// parent scope: getHistoricBreakdown from processData()
function getHistoricBreakdown(link: string) {
  // 1) Canonical PI on the board or from the props index
  const pi = findCanonicalPI(link) || getCanonicalPI(link);
  const ts = (pi as any)?.timeSpent;

  // 2) Cache-backed sources from processData (the singleton Map you seeded in Effort.vue)
  const fromCache = effortCacheBreakdown?.(link) || null; // ✅ has spendSeconds
  const onlyTotal = getHistoric?.(link) || null;          // ❗ totalSeconds only (no buckets)

  // Helper to normalize various shapes into { spendSeconds, included, meta }
  const pick = (obj: any) => {
    if (!obj) return null;
    const buckets =
        obj.spendSeconds ||
        obj.buckets ||
        obj.breakdown ||
        obj.categories ||
        obj.byType ||
        obj.types ||
        obj?.included?.spendSeconds ||
        null;
    const included = obj.included || obj.includedIssues || obj.items || undefined;
    const meta = obj.meta || obj.summary || undefined;
    if (!buckets || typeof buckets !== 'object') return null;
    return { spendSeconds: buckets as Record<string, number>, included, meta };
  };

  const fromPi = pick(ts);
  const fromHist = pick(onlyTotal); // usually null (no buckets)
  const fromCachePicked = pick(fromCache); // ✅ the one we actually want

  // Choose the richest source: cache > PI.timeSpent > historic-total-without-buckets
  const out = fromCachePicked || fromPi || fromHist || null;

  // Debug
  console.log('[PiModal] getHistoricBreakdown(', link, '):', {
    hasPi: !!pi,
    pickedIsMirror: !!pi?._mirrorShell,
    hasTimeSpentOnPi: !!ts,
    hasCache: !!fromCache,
    fromPiKeys: fromPi ? Object.keys(fromPi.spendSeconds) : [],
    fromCacheKeys: fromCachePicked ? Object.keys(fromCachePicked.spendSeconds) : [],
    resultKeys: out ? Object.keys(out.spendSeconds) : []
  });

  return out;
}

/** Shared budget (one value per PI across the board) */
function getSharedBudget(link: string) {
  const pi = findCanonicalPI(link) || getCanonicalPI(link);
  return Number((pi as any)?.budget || 0);
}

/* ────────────────────────────────────────────────────────────────────────────
 * 8) BO update / drag & drop handlers
 * ──────────────────────────────────────────────────────────────────────────── */
// Market value saver — debounce Jira writes while scrubbing
const boValueSavers = new Map<string, (v: number) => void>();
const boStoryPointsSavers = new Map<string, (v: number) => void>();
const boMilestoneSavers = new Map<string, (releaseTitle: string) => void>();

function releaseTitleForId(releaseId: string): string {
  const release = releases.value.find((r) => r.id === releaseId);
  return String(release?.title || "").trim();
}

function getDebouncedMilestoneSaver(issueKey: string) {
  if (!boMilestoneSavers.has(issueKey)) {
    boMilestoneSavers.set(
        issueKey,
        debounce((releaseTitle: string) => {
          void updateFeatureRequestMilestone(issueKey, releaseTitle);
        }, 400)
    );
  }
  return boMilestoneSavers.get(issueKey)!;
}

function ganttBandFromDto(dto: {
  title: string;
  startYear: number;
  startWeek: number;
  endYear: number;
  endWeek: number;
  weeks: { year: number; week: number }[];
}): ReleaseBand {
  return {
    title: dto.title,
    start: { year: dto.startYear, week: dto.startWeek },
    end: { year: dto.endYear, week: dto.endWeek },
    weeks: dto.weeks,
  };
}

/** Preserve FR Gantt week span when moving between release columns. */
async function syncGanttWeeksOnFrMove(
    boKey: string,
    prevReleaseId: string | undefined,
    targetReleaseId: string,
    planningItemType?: PlanningItemType
) {
  const type = planningItemType || "featureRequest";
  if (type !== "featureRequest") return;
  if (prevReleaseId === targetReleaseId) return;

  const found = findFrInReleases(boKey, releases.value);
  if (!found) return;

  const titles = releases.value.map((r) => String(r.title || "").trim()).filter(Boolean);
  if (!titles.length) return;

  try {
    const schedule = await fetchGanttReleaseBands(titles);
    const newIdx = releases.value.findIndex((r) => r.id === targetReleaseId);
    if (newIdx < 0 || !schedule.releases[newIdx]) return;
    const oldIdx = prevReleaseId
        ? releases.value.findIndex((r) => r.id === prevReleaseId)
        : -1;
    const oldBand =
        oldIdx >= 0 && schedule.releases[oldIdx]
            ? ganttBandFromDto(schedule.releases[oldIdx])
            : null;
    const newBand = ganttBandFromDto(schedule.releases[newIdx]);
    applyGanttWeeksOnReleaseMove(found.fr, oldBand, newBand);
    emit("update-releases", releases.value);
    debouncedPersistRoadmap();
  } catch (err) {
    console.warn("[gantt] week sync on FR move failed:", err);
  }
}

/** roadmap release column → Redmine target version (FR only, easyredmine). */
function syncFrMilestoneToRedmine(
    boKey: string,
    targetReleaseId: string,
    planningItemType?: PlanningItemType
) {
  if (trackerProvider.value !== "easyredmine") return;
  const type = planningItemType || "featureRequest";
  if (type !== "featureRequest") return;
  const releaseTitle = releaseTitleForId(targetReleaseId);
  if (!releaseTitle) {
    console.warn("[planning] No release title for milestone sync:", targetReleaseId);
    return;
  }
  getDebouncedMilestoneSaver(boKey)(releaseTitle);
}

function getDebouncedBOSaver(issueKey: string) {
  if (!boValueSavers.has(issueKey)) {
    boValueSavers.set(
        issueKey,
        debounce((v: number) => updateBOMarketValue(issueKey, v), 250)
    );
  }
  return boValueSavers.get(issueKey)!;
}

function getDebouncedStoryPointsSaver(issueKey: string) {
  if (!boStoryPointsSavers.has(issueKey)) {
    boStoryPointsSavers.set(
        issueKey,
        debounce((v: number) => updateBOStoryPoints(issueKey, v), 250)
    );
  }
  return boStoryPointsSavers.get(issueKey)!;
}

// Apply a patch to a BO across ALL PIs sharing the same piLink
function applyBOPatchAcrossPIs(piLink: string, boKey: string, patch: Record<string, any>) {
  // strip release-local flags defensively
  const { deliveredInRelease, showOnRoadmap, inReleaseId, ...safePatch } = patch || {};

  for (const r of releases.value) {
    for (const pi of r.initiatives || []) {
      if (pi?.link !== piLink) continue;
      if (!Array.isArray(pi.businessObjectives)) pi.businessObjectives = [];
      let stub = pi.businessObjectives.find((b: any) => b?.issueKey === boKey);
      if (!stub) {
        stub = {
          issueKey: boKey,
          summary: boKey,
          description: safePatch.description || boKey,
          marketValue: typeof safePatch.marketValue === "number" ? safePatch.marketValue : 0,
          storyPoints: typeof safePatch.storyPoints === "number" ? safePatch.storyPoints : 0,
          deliveredInRelease: false,
          showOnRoadmap: false,
          initiativeLink: piLink,
          initiativeTitle: pi.jiraTitle || pi.title || "",
          bFrontEnd: 0,
          bBackEnd:  0,
        };
        pi.businessObjectives.push(stub);
      }
      Object.assign(stub, safePatch);
    }
  }
}

// Handle edits from BoRow
function handleUpdateBO(bo: any, release: any, field: string, value: any) {
  if (field === 'deliveredInRelease') {
    // locate hosting PI for this BO in this release (your existing logic)
    const hostPI = (release.initiatives || []).find(
        (pi: any) =>
            Array.isArray(pi.businessObjectives) &&
            pi.businessObjectives.some((b: any) => b.issueKey === bo.issueKey)
    );
    const piLink = hostPI?.link || bo.initiativeLink;
    if (!piLink) return;

    const key = bo.issueKey;

    // cancel existing
    const existing = pendingMoves.value.get(key);
    if (existing) window.clearTimeout(existing.timer);

    // create new timer
    const timer = window.setTimeout(() => {
      replacePendingMap(m => m.delete(key));  // clear pending (reactive)

      if (value === true) {
        enforceBOExclusivityAcrossReleases({
          boKey: key, piLink, targetReleaseId: release.id, releases: releases.value
        });
      } else {
        unselectBO(piLink, key);
        const pi = getPIInRelease(release, piLink);
        // AFTER — remove only if the PI has **no visible BOs** in this release
        if (pi && !hasAnyVisibleBOInRelease(pi, release) && pi.deliveredInRelease !== true) {
          release.initiatives = (release.initiatives || []).filter((i: any) => i.link !== pi.link);
        }
        mirrorSelectionsIntoReleases();
      }

      releases.value = [...releases.value];
      emit('update-releases', releases.value);
    }, PENDING_MS);

    replacePendingMap(m => m.set(key, { to: value ? 'in' : 'out', value, releaseId: release.id, timer }));

    showToast(
        `Moved to “${value ? 'Prioritized' : 'Inbox'}”.`,
        () => {
          const p = pendingMoves.value.get(key);
          if (p) window.clearTimeout(p.timer);
          replacePendingMap(m => m.delete(key));  // <-- this is enough; no manual bo flip
        }
    );
    // Do NOT commit immediately; the timer above will do it
    return;
  }

  // ---------- all other fields: keep your current behavior ----------
  const piLink = bo.initiativeLink;
  if (!piLink) {
    bo[field] = value; // local fallback
    return;
  }

  // 1) LOCAL fields (per release)
  if (field === 'showOnRoadmap' || field === 'rTitle' || field === 'rSummary') {
    updateBOInReleaseOnly(release, piLink, bo.issueKey, { [field]: value });
    releases.value = [...releases.value];
    emit('update-releases', releases.value);
    return;
  }

  // 2) GLOBAL/immutable-ish BO fields (propagate across all PI mirrors)
  const marketNum =
      field === 'marketValue'
          ? Math.min(10, Math.max(0, Number(value) || 0))
          : null;
  const storyPointsNum =
      field === 'storyPoints'
          ? normalizeStoryPoints(value)
          : null;
  if (field === 'marketValue') {
    applyBOPatchAcrossPIs(piLink, bo.issueKey, { marketValue: marketNum! });
  } else if (field === 'storyPoints') {
    applyBOPatchAcrossPIs(piLink, bo.issueKey, { storyPoints: storyPointsNum! });
  } else {
    applyBOPatchAcrossPIs(piLink, bo.issueKey, { [field]: value });
  }

  releases.value = [...releases.value];
  emit('update-releases', releases.value);

  if (field === 'marketValue') {
    getDebouncedBOSaver(bo.issueKey)(marketNum!);
    debouncedPersistRoadmap();
    void saveData();
  }
  if (field === 'storyPoints' && bo.planningItemType !== 'issue') {
    getDebouncedStoryPointsSaver(bo.issueKey)(storyPointsNum!);
  }
}

// DnD payload start for a BO
function handleBODragStart(bo: any, sourceRelease: any, evt: DragEvent) {
  const piLink = bo?.initiativeLink || canonicalPiLinkForBO(bo.issueKey) || null;
  if (!piLink) return;
  const payload = {
    type: "bo",
    boKey: bo.issueKey,
    piLink,
    planningItemType: bo.planningItemType,
    sourceReleaseId: sourceRelease.id,
  };
  // begin BO drag UI state
  if (!isDraggingBO.value) {
    isDraggingBO.value = true;
    snapshotPanels();
  }
  const dt = evt.dataTransfer;
  if (!dt) return;
  const json = JSON.stringify(payload);
  dt.setData("application/json", json);
  dt.setData("text/plain", json);
  dt.effectAllowed = "move";
  dragGuard.down = true;
  dragGuard.moved = false;
  dragSnapByRelease.set(sourceRelease.id, dnd.startDrag(sourceRelease.id));
}

// Drop a BO onto a release column (enforces exclusivity)
function handleBODrop(targetRelease: any, evt: DragEvent) {
  evt.preventDefault();
  const dt = evt.dataTransfer;
  if (!dt) return;
  let raw = dt.getData("application/json") || dt.getData("text/plain");
  if (!raw) return;
  try {
    const payload = JSON.parse(raw);
    if (payload?.type !== "bo") return;
    const {boKey, sourceReleaseId, piLink, planningItemType} = payload;
    if (!boKey || !piLink) return;

    if (sourceReleaseId === targetRelease.id) {
      // Ensure a shell exists if needed
      let sourcePI = getPIInRelease(targetRelease, piLink);
      if (!sourcePI) {
        for (const r of releases.value) {
          const found = getPIInRelease(r, piLink);
          if (found) {
            sourcePI = found;
            break;
          }
        }
        if (sourcePI) ensurePIShell(targetRelease, sourcePI);
      }
      selectBO(piLink, boKey, targetRelease.id, planningItemType);
      return;
    }

    // Clone baseline fields from a source PI if available, then select
    const sourceRelease = releases.value.find((r) => r.id === sourceReleaseId);
    const sourcePI = sourceRelease ? getPIInRelease(sourceRelease, piLink) : null;
    if (sourcePI) ensurePIShell(targetRelease, sourcePI);

    selectBO(piLink, boKey, targetRelease.id, planningItemType);
  } catch {
    // swallow parse errors
  }
  try {
    onDragEndCleanup(targetRelease.id);
    // also cleanup the source side if we have it
    const payload = JSON.parse(evt.dataTransfer!.getData("application/json") || "{}");
    if (payload?.sourceReleaseId && payload.sourceReleaseId !== targetRelease.id) {
      onDragEndCleanup(payload.sourceReleaseId);
    }
  } catch {}
}

// Toggle open/close of a BO’s details panel (and freeze order while open)
function onBOToggle(e: Event, release: any, bo: any) {
  const el = e.target as HTMLDetailsElement | null;
  if (el) setFrExpanded(release.id, 'in', bo.issueKey, el.open);
  if (el && el.open) setActiveBO(release.id, bo.issueKey, "in", getVisibleBOs(release));
  else clearActiveBOIf(release.id, bo.issueKey, "in");
}

function onBOToggleOut(e: Event, release: any, bo: any) {
  const el = e.target as HTMLDetailsElement | null;
  if (el) setFrExpanded(release.id, 'out', bo.issueKey, el.open);
  if (el && el.open) setActiveBO(release.id, bo.issueKey, "out", getOutBOs(release));
  else clearActiveBOIf(release.id, bo.issueKey, "out");
}

// Summary click guard (ignore if row was dragged)
function onBoSummaryClick(e: MouseEvent) {
  if (dragGuard.moved) {
    e.preventDefault();
    e.stopPropagation();
  }
}


// Allow clicking the row (outside of summary) to toggle details open/close
function toggleBoDetails(
    evt: MouseEvent,
    release: any,
    bo: any,
    section: Section = "in"
) {
  const details = (evt.currentTarget as HTMLElement)?.closest("details") as
      | HTMLDetailsElement
      | null;
  if (!details) return;
  const wasOpen = details.open;
  details.open = !wasOpen;

  setFrExpanded(release.id, section, bo.issueKey, !wasOpen);

  if (!wasOpen) {
    const visibleNow = section === "in" ? getVisibleBOs(release) : getOutBOs(release);
    setActiveBO(release.id, bo.issueKey, section, visibleNow);
  } else {
    clearActiveBOIf(release.id, bo.issueKey, section);
  }
}

// Exclusivity helper used by checkbox and DnD
function enforceBOExclusivityAcrossReleases(opts: {
  boKey: string;
  piLink: string;
  targetReleaseId: string;
  releases: Release[];
}) {
  const {boKey, piLink, targetReleaseId} = opts;

  // Ensure target shell PI exists
  let sourcePI: any = null;
  for (const r of releases.value) {
    const found = getPIInRelease(r, piLink);
    if (found) {
      sourcePI = found;
      break;
    }
  }
  if (sourcePI) {
    const targetRelease = releases.value.find((r) => r.id === targetReleaseId);
    if (targetRelease) ensurePIShell(targetRelease, sourcePI);
  }

  const itemType = resolvePlanningItemType(piLink, boKey);
  const prevReleaseId = getSelectionForItem(piLink, boKey, itemType);
  setSelectionForItem(
      piLink,
      { issueKey: boKey, planningItemType: itemType },
      targetReleaseId
  );
  mirrorSelectionsIntoReleases();
  syncBoFixedVersionName(piLink, boKey, targetReleaseId);
  syncFrMilestoneToRedmine(boKey, targetReleaseId, itemType);
  void syncGanttWeeksOnFrMove(boKey, prevReleaseId, targetReleaseId, itemType);
}

/** key -> pending info */
type Pending = { to: Section; timer: number; releaseId: string; value: boolean };
const pendingMoves = ref(new Map<string, Pending>());

const toast = ref<{ msg: string; undo: null | (() => void) } | null>(null)
const PENDING_MS = 2000; // grace window before we commit the move
const TOAST_MS = 2500;   // how long the toast stays visible

function replacePendingMap(mutator: (m: Map<string, Pending>) => void) {
  const copy = new Map(pendingMoves.value);
  mutator(copy);
  pendingMoves.value = copy; // <-- force reactivity
}

function showToast(msg: string, onUndo?: () => void) {
  toast.value = { msg, undo: onUndo || null }
  window.setTimeout(() => {
    if (toast.value) toast.value = null
  }, TOAST_MS)
}

function updateBOInReleaseOnly(release: any, piLink: string, boKey: string, patch: Record<string, any>) {
  if (!release || !piLink || !boKey) return;
  const pi = (release.initiatives || []).find((i: any) => i?.link === piLink);
  if (!pi) return;

  if (!Array.isArray(pi.businessObjectives)) pi.businessObjectives = [];
  let bo = pi.businessObjectives.find((b: any) => b?.issueKey === boKey);
  if (!bo) {
    bo = {
      issueKey: boKey,
      summary: boKey,
      description: patch.description || boKey,
      marketValue: typeof patch.marketValue === "number" ? patch.marketValue : 0,
      deliveredInRelease: false,
      showOnRoadmap: false,
      initiativeLink: piLink,
      initiativeTitle: pi.jiraTitle || pi.title || ""
    };
    pi.businessObjectives.push(bo);
  }
  Object.assign(bo, patch);
}

function hasAnyVisibleBOInRelease(pi: any, r: any) {
  // Keep candidates even if they have zero BOs in this release.
  if (pi?.candidate === true) return true;

  // Epic manually added or persisted in this release column.
  if (pi?.deliveredInRelease === true) return true;

  if (!pi?.link || !Array.isArray(pi?.businessObjectives)) return false;

  const firstReleaseId = releases.value[0]?.id;
  const isFirst = r?.id === firstReleaseId;

  for (const bo of pi.businessObjectives) {
    const boKey = bo?.issueKey;
    if (!boKey) continue;

    const sel = getSelectionForItem(pi.link, boKey, bo.planningItemType);

    // Visible in IN when selected here
    if (sel === r.id) return true;

    // Visible in OUT only in the first release when unselected
    if (sel == null && isFirst) return true;
  }
  return false;
}

/* ────────────────────────────────────────────────────────────────────────────
 * 9) Release column resizing (per-column)
 * ──────────────────────────────────────────────────────────────────────────── */
const isResizingRelease = ref(false);
let resizeStartX = 0;
let resizeStartW = 0;
let resizingReleaseId: string | null = null;

function clampWidth(w: number) {
  return Math.min(MAX_RELEASE_WIDTH, Math.max(MIN_RELEASE_WIDTH, Math.round(w)));
}

function getReleaseWidth(id: string) {
  return clampWidth(releaseWidths.value[id] ?? DEFAULT_RELEASE_WIDTH);
}

function setReleaseWidth(id: string, w: number) {
  releaseWidths.value = {...releaseWidths.value, [id]: clampWidth(w)};
}

function onReleaseResizeStart(id: string, e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
  isResizingRelease.value = true;
  resizingReleaseId = id;
  resizeStartX = e.clientX;
  resizeStartW = getReleaseWidth(id);

  document.body.style.cursor = "col-resize";
  document.body.style.userSelect = "none";

  window.addEventListener("mousemove", onReleaseResizeMove);
  window.addEventListener("mouseup", onReleaseResizeEnd);
}

function onReleaseResizeMove(e: MouseEvent) {
  if (!isResizingRelease.value || !resizingReleaseId) return;
  const dx = e.clientX - resizeStartX;
  setReleaseWidth(resizingReleaseId, resizeStartW + dx);
}

function onReleaseResizeEnd() {
  isResizingRelease.value = false;
  resizingReleaseId = null;
  window.removeEventListener("mousemove", onReleaseResizeMove);
  window.removeEventListener("mouseup", onReleaseResizeEnd);
  document.body.style.cursor = "";
  document.body.style.userSelect = "";
}

function onKeydown(e: KeyboardEvent) {
  if (isResizingRelease.value && e.key === "Escape") onReleaseResizeEnd();
  if (e.key === "Escape") {
    const lastRid = Array.from(dragSnapByRelease.keys()).pop();
    if (lastRid) cancelDrag(lastRid);
  }
}

/* ────────────────────────────────────────────────────────────────────────────
 * 10) Initiatives drag/drop + effort bookkeeping
 * ──────────────────────────────────────────────────────────────────────────── */
// Product Initiatives list visibility per release (obeys filters)
function getVisibleInitiatives(release: any) {
  return computed(() => release.initiatives.filter(shouldShowInitiative));
}

// Keep aggregate effort numbers on each release up to date
const updateEffort = (release: any) => {
  if (!release) return;
  release.effort = release.initiatives.reduce(
      (sum: number, i: any) => sum + Number(i.effort || 0),
      0
  );
  release.fEffort = release.initiatives.reduce(
      (sum: number, i: any) => sum + Number(i.bFrontEnd || 0),
      0
  );
  release.bEffort = release.initiatives.reduce(
      (sum: number, i: any) => sum + Number(i.bBackEnd || 0),
      0
  );
};

// Called when an initiative itself updates in the child component
function updateInitiative(updatedInitiative: Initiative) {
  for (let c = 0; c < releases.value.length; c++) {
    const rel = releases.value[c];
    if (rel.initiatives) {
      rel.effort = 0;
      rel.fEffort = 0;
      rel.bEffort = 0;
      for (let t = 0; t < rel.initiatives.length; t++) {
        const it = rel.initiatives[t];
        if (it.id === updatedInitiative.id)
          Object.assign(rel.initiatives[t], updatedInitiative);
        rel.effort += Number(it.effort);
        rel.fEffort += Number(it.bFrontEnd);
        rel.bEffort += Number(it.bBackEnd);
      }
    } else {
      rel.initiatives.push(updatedInitiative);
    }
  }

  // NEW: propagate shared fields (marketValue, candidate, themes, drivers, budgetId, budgetIndex)
  if ((updatedInitiative as any)?.link) {
    const patch: Record<string, any> = {};
    for (const k of SHARED_KEYS as readonly string[]) {
      if ((updatedInitiative as any)[k] !== undefined) {
        patch[k] = (updatedInitiative as any)[k];
      }
    }
    applyPIPatchAcrossReleases((updatedInitiative as any).link, patch);
  }

  emit("update-releases", releases.value);
}

// DnD start for initiative (record source)
function onInitiativeDragStart(evt: any, release: any) {
  const moved = evt?.clone || evt?.item?._underlying_vm_ || null;
  const initiativeId = moved?.id || (evt?.item && evt.item.id) || null;
  dragSource.value = initiativeId ? {initiativeId, releaseId: release.id} : null;
}

// Handle initiative moved between releases
const onInitiativeMoved = (event: any, newRelease: any) => {
  if (!event?.added) return;

  const movedInitiative = event.added.element;
  const isClone = event.pullMode === "clone";
  movedInitiative.deliveredInRelease = true;

  // --- 1) Update initiatives lists & recompute aggregate efforts ----------
  let oldRelease: any = null;
  releases.value.forEach((rel) => {
    if (rel !== newRelease) {
      const idx = rel.initiatives.findIndex((i: any) => i.id === movedInitiative.id);
      if (idx !== -1) oldRelease = rel;
    }
  });

  if (oldRelease) {
    oldRelease.initiatives = oldRelease.initiatives.filter((i: any) => i.id !== movedInitiative.id);
    updateEffort(oldRelease);
  }
  updateEffort(newRelease);

  // --- 2) Move BO selections only for the ones selected in the SOURCE release
  if (!isClone) {
    const piLink = movedInitiative?.link;
    if (piLink && newRelease?.id) {
      let touched = false;

      // best-effort source release id (from dragSource or DOM dataset)
      const sourceReleaseId =
          dragSource.value?.releaseId || event?.from?.dataset?.releaseId || null;

      const selectedFromSource = new Set<string>();

      // (2a) From selection map
      if (sourceReleaseId) {
        for (const key of Object.keys(boSelections.value)) {
          const parsed = parsePlanningSelectionKey(key);
          const boKey = parsed.id || parsed.issueKey;
          if (parsed.epicLink === piLink && boSelections.value[key] === sourceReleaseId) {
            selectedFromSource.add(boKey);
          }
        }
      }

      // (2b) From flags on PI instance in the source release (defensive)
      if (sourceReleaseId) {
        for (const r of releases.value) {
          if (r.id !== sourceReleaseId) continue;
          for (const pi of r?.initiatives || []) {
            if (pi?.link !== piLink) continue;
            for (const bo of pi?.businessObjectives || []) {
              if (bo?.issueKey && bo.deliveredInRelease) selectedFromSource.add(bo.issueKey);
            }
          }
        }
      }

      if (selectedFromSource.size > 0) {
        // Ensure a shell exists in the target release if needed
        const sourcePI =
            oldRelease?.initiatives?.find((i: any) => i?.link === piLink) ||
            newRelease?.initiatives?.find((i: any) => i?.link === piLink) ||
            null;
        if (sourcePI) ensurePIShell(newRelease, sourcePI);

        // (2c) Reassign those BOs in the selection map to the target release
        for (const boKey of selectedFromSource) {
          const type = resolvePlanningItemType(piLink, boKey);
          const selKey = planningSelectionId(piLink, type, boKey);
          if (boSelections.value[selKey] !== newRelease.id) {
            boSelections.value[selKey] = newRelease.id;
            delete boSelections.value[`${piLink}::${boKey}`];
            touched = true;
          }
        }

        // (2d) Upsert stubs on the PI instance now in the target
        const targetPI =
            newRelease.initiatives.find((i: any) => i?.link === piLink) || movedInitiative;

        if (targetPI) {
          if (!Array.isArray(targetPI.businessObjectives)) targetPI.businessObjectives = [];
          const byKey = new Map<string, any>(
              targetPI.businessObjectives.map((b: any) => [b?.issueKey, b])
          );
          for (const boKey of selectedFromSource) {
            let stub = byKey.get(boKey);
            if (!stub) {
              stub = {
                issueKey: boKey,
                summary: boKey,
                description: boKey,
                marketValue: 0,
                deliveredInRelease: true,
                showOnRoadmap: false,
                initiativeLink: piLink,
                initiativeTitle: targetPI.jiraTitle || targetPI.title || ""
              };
              targetPI.businessObjectives.push(stub);
              byKey.set(boKey, stub);
              touched = true;
            } else if (!stub.deliveredInRelease) {
              stub.deliveredInRelease = true;
              touched = true;
            }
          }
        }

        // (2e) Merge any siblings with same link in target (safety)
        const siblings = newRelease.initiatives.filter((i: any) => i?.link === piLink);
        if (siblings.length > 1) {
          const keep = siblings[0];
          if (!Array.isArray(keep.businessObjectives)) keep.businessObjectives = [];
          const seen = new Map<string, any>(
              keep.businessObjectives.map((b: any) => [b?.issueKey, b])
          );

          for (let s = 1; s < siblings.length; s++) {
            const sib = siblings[s];
            if (!Array.isArray(sib.businessObjectives)) continue;
            for (const bo of sib.businessObjectives) {
              if (!bo?.issueKey) continue;
              const existing = seen.get(bo.issueKey);
              if (!existing) {
                keep.businessObjectives.push(bo);
                seen.set(bo.issueKey, bo);
                touched = true;
              } else if (bo.deliveredInRelease && !existing.deliveredInRelease) {
                existing.deliveredInRelease = true;
                touched = true;
              }
            }
          }
          const keepIdx = newRelease.initiatives.indexOf(keep);
          newRelease.initiatives = newRelease.initiatives.filter(
              (i: any, idx: number) => i?.link !== piLink || idx === keepIdx
          );
        }

        if (touched) {
          // reflect single source of truth back into flags
          boSelections.value = { ...boSelections.value };
          mirrorSelectionsIntoReleases();
        }
      }
    }
  }

  // --- 3) Recompute aggregate across all releases (defensive) --------------
  sortReleaseInitiatives(newRelease);
  for (const rel of releases.value) updateEffort(rel);

  // --- 4) Propagate shared PI-level fields (e.g., marketValue) -------------
  if ((movedInitiative as any)?.link) {
    const patch: Record<string, any> = {};
    for (const k of SHARED_KEYS as readonly string[]) {
      if ((movedInitiative as any)[k] !== undefined) {
        patch[k] = (movedInitiative as any)[k];
      }
    }
    applyPIPatchAcrossReleases((movedInitiative as any).link, patch);
  }

  emit("update-releases", releases.value);
};

function mvOfInitiative(pi: any) {
  const mv = pi?.marketValue;
  return typeof mv === "object" ? Number(mv?.total ?? 0) : Number(mv ?? 0);
}

/** Sort in place — call after data changes, not during render (in-render sort broke draggable + details). */
function sortReleaseInitiatives(release: any) {
  const list = release?.initiatives;
  if (!Array.isArray(list) || list.length < 2) return;
  list.sort((a: any, b: any) => {
    const d = mvOfInitiative(b) - mvOfInitiative(a);
    if (d !== 0) return d;
    const ta = String(a.jiraTitle || a.title || a.link || "");
    const tb = String(b.jiraTitle || b.title || b.link || "");
    return ta.localeCompare(tb);
  });
}

function getPIsSortedByMarketValue(release: any) {
  return release?.initiatives || [];
}

function initiativeDraggableKey(initiative: any) {
  return initiative?.link || initiative?.id;
}

// Releases list reordered
const handleReleasesReordered = () => {
  emit("update-releases", releases.value);
};

/** Propagate shared PI-level fields (e.g., marketValue) to all releases by link. */
function applyPIPatchAcrossReleases(piLink: string, patch: Record<string, any>) {
  if (!piLink) return;
  const shared = pickSharedPatch(patch);
  if (Object.keys(shared).length === 0) return;

  for (const r of releases.value) {
    for (const pi of r.initiatives || []) {
      if (pi?.link !== piLink) continue;
      for (const [k, v] of Object.entries(shared)) {
        (pi as any)[k] =
            v && typeof v === "object"
                ? JSON.parse(JSON.stringify(v))
                : Array.isArray(v) ? [...v] : v;
      }
    }
  }
}

const releaseEffortRefreshing = ref<Record<string, boolean>>({});

type ReleaseEndInfo = { label: string; title: string };
const releaseEndById = ref<Record<string, ReleaseEndInfo>>({});

function formatReleaseEndInfo(dto: GanttReleaseBandDto): ReleaseEndInfo | null {
  if (dto.dueDate) {
    const d = new Date(`${dto.dueDate}T12:00:00`);
    if (Number.isNaN(d.getTime())) return null;
    return {
      label: d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }),
      title: `Release milestone due ${dto.dueDate}`,
    };
  }
  const endMonday = isoWeekToDate({ year: dto.endYear, week: dto.endWeek });
  const endSunday = new Date(endMonday);
  endSunday.setUTCDate(endSunday.getUTCDate() + 6);
  return {
    label: endSunday.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }),
    title: `Estimated end (week ${dto.endWeek}, ${dto.endYear}); no milestone due date in Easy 8`,
  };
}

async function refreshReleaseEndDates() {
  const titles = releases.value.map((r) => String(r.title || "").trim()).filter(Boolean);
  if (!titles.length) {
    releaseEndById.value = {};
    return;
  }
  try {
    const schedule = await fetchGanttReleaseBands(titles);
    const map: Record<string, ReleaseEndInfo> = {};
    releases.value.forEach((r, i) => {
      const dto = schedule.releases[i];
      if (!dto) return;
      const info = formatReleaseEndInfo(dto);
      if (info) map[r.id] = info;
    });
    releaseEndById.value = map;
  } catch (err) {
    console.warn("[planning] release end dates failed:", err);
  }
}

const releaseEffortRefreshTitle = computed(() =>
    trackerProvider.value === 'easyredmine'
        ? 'Sync epics and features from Easy 8 for all epics in this release (all release columns)'
        : 'Sync epics and features from tracker for all epics in this release (all release columns)'
);

function isReleaseEffortRefreshing(releaseId: string): boolean {
  return !!releaseEffortRefreshing.value[releaseId];
}

async function refreshReleaseEffortFromTracker(release: Release) {
  const links = collectEpicLinksInRelease(release);
  if (!links.length) {
    showToast('No epics in this release to refresh.');
    return;
  }

  releaseEffortRefreshing.value = { ...releaseEffortRefreshing.value, [release.id]: true };
  let ok = 0;
  let failed = 0;
  let removed = 0;
  let unlinkedFrs = 0;

  try {
    let planningFailed = 0;
    for (const link of links) {
      const result = await syncEpicFromRedmine(link, releases.value);
      if (result.removed) {
        clearEpicSelectionsAllColumns(link);
        removed += 1;
        unlinkedFrs += result.unlinkedFrCount ?? 0;
      } else if (result.effortOk && result.metadataOk && result.planningOk) {
        ok += 1;
      } else {
        failed += 1;
        if (!result.planningOk) planningFailed += 1;
        console.warn('[release-effort] partial sync for', link, result);
      }
    }

    rehydrateSelectionsFromFlags();
    releases.value = [...releases.value];
    emit('update-releases', releases.value);
    redrawPlanningDependencyLines();

    const unlinkedNote =
        unlinkedFrs > 0
            ? ` Cleared Epic link on ${unlinkedFrs} feature request(s) in Easy 8.`
            : '';

    if (removed > 0 && ok === 0 && failed === 0) {
      showToast(
          `Removed ${removed} epic(s) from Polaris — no longer in Easy 8 (all release columns).${unlinkedNote}`
      );
    } else if (removed > 0) {
      showToast(
          `Synced ${ok} epic(s); removed ${removed} deleted from Easy 8; ${failed} partial/failed.${unlinkedNote}`
      );
    } else if (failed > 0 && planningFailed > 0) {
      showToast(`Synced ${ok} epic(s) from Easy 8; ${failed} partial/failed (incl. ${planningFailed} feature sync).`);
    } else if (failed > 0) {
      showToast(`Synced ${ok} epic(s) from Easy 8; ${failed} partial/failed.`);
    } else {
      showToast(`Synced ${ok} epic(s) from Easy 8 across all release columns.`);
    }
  } finally {
    const next = { ...releaseEffortRefreshing.value };
    delete next[release.id];
    releaseEffortRefreshing.value = next;
  }
}


/* ────────────────────────────────────────────────────────────────────────────
 * 11) Capacity helpers (open modal, label lookup, caps)
 * ──────────────────────────────────────────────────────────────────────────── */
function getTeamLabel(teamAbb: string) {
  const team = props.teams?.find((t: any) => t.abb === teamAbb);
  return team?.label || team?.jira?.name || teamAbb;
}

function getEffortCapForTeam(release: any, teamKey: string) {
  const plan = plansMap.value[release.resourcePlanId];
  if (!plan) return null;

  const key = String(teamKey ?? "").toLowerCase();

  // try to find the matching team in the *plan*
  const planTeam = (plan.teams || []).find((t: any) =>
      t?.id === teamKey ||
      String(t?.abb ?? "").toLowerCase() === key ||
      String(t?.label ?? "").toLowerCase() === key ||
      String(t?.jira?.name ?? "").toLowerCase() === key ||
      t?.baselineId === teamKey
  );

// Always pass ABB to the capacity helper (never the plan-scoped id)
  const abb = planTeam?.abb ?? teamKey;
  return getEffortAndCapacityForTeamInRelease(release, plan, abb);
}

function getTotalEffortCap(release: any) {
  const plan = plansMap.value[release.resourcePlanId];
  if (!plan) return null;
  return getTotalEffortAndCapacityForRelease(release, plan);
}

// Map any incoming team key (label/jira.name/abb) -> canonical abb
function resolveTeamAbb(key: string | undefined | null) {
  const k = String(key ?? "").trim().toLowerCase();
  if (!k) return "";

  // 1) direct abb match
  let hit = props.teams?.find(t => String(t?.abb || "").toLowerCase() === k);
  if (hit?.abb) return hit.abb;

  // 2) label match
  hit = props.teams?.find(t => String(t?.label || "").toLowerCase() === k);
  if (hit?.abb) return hit.abb;

  // 3) Jira team name match
  hit = props.teams?.find(t => String(t?.jira?.name || "").toLowerCase() === k);
  if (hit?.abb) return hit.abb;

  // fallback: return the original (lets “unassigned” etc. pass through)
  return key as string;
}

const getSortedTeamEfforts = (release: Release) => {
  if (!release || !Array.isArray(release.initiatives))
    return {} as Record<string, { total: number; frontend: number; backend: number }>;

  const teamEfforts: Record<string, { total: number; frontend: number; backend: number }> = {};

  release.initiatives.forEach((initiative: any) => {
    const rawTeams = initiative.teams || [];
    const teams = rawTeams
        .filter((t: any) => !!t?.value || typeof t === "string")
        .map((t: any) => resolveTeamAbb(typeof t === "string" ? t : t.value))
        .filter(Boolean); // drop empty strings

    const isUnassigned = teams.length === 0;
    const split = isUnassigned ? 1 : teams.length;

    const fe = Number(initiative.bFrontEnd || 0) / split;
    const be = Number(initiative.bBackEnd || 0) / split;
    const total = fe + be;

    if (isUnassigned) {
      (teamEfforts["unassigned"] ||= { total: 0, frontend: 0, backend: 0 });
      teamEfforts["unassigned"].frontend += fe;
      teamEfforts["unassigned"].backend += be;
      teamEfforts["unassigned"].total += total;
    } else {
      teams.forEach((abb: string) => {
        (teamEfforts[abb] ||= { total: 0, frontend: 0, backend: 0 });
        teamEfforts[abb].frontend += fe;
        teamEfforts[abb].backend += be;
        teamEfforts[abb].total += total;
      });
    }
  });

  // Ensure every team in plan has a row (even if zero)
  const plan = plansMap.value[release.resourcePlanId];
  if (plan?.teams) {
    for (const team of plan.teams) {
      const abb = team.abb;
      if (abb && !teamEfforts[abb]) {
        teamEfforts[abb] = { total: 0, frontend: 0, backend: 0 };
      }
    }
  }

  // keep deterministic order
  return Object.keys(teamEfforts)
      .sort()
      .reduce((acc: any, key: string) => {
        acc[key] = teamEfforts[key];
        return acc;
      }, {});
};

// Open modals
function openModal(release: any, teamAbb: string, plan: any) {
  console.log('[openModal]', { release: release?.title, teamAbb });
  selectedTeam.value = teamAbb;
  selectedTeamTitle.value = getTeamLabel(teamAbb);
  selectedRelease.value = release as any;
  selectedPlan.value = plan;
  showModal.value = true;
  isTotalModal.value = false;
}

function openTotalModal(release: any, plan: any) {
  selectedRelease.value = release as any;
  selectedTeam.value = "total";
  selectedPlan.value = plan;
  selectedTeamTitle.value = "Total";
  isTotalModal.value = true;
  showModal.value = true;
}

/** Normalize a team capacity object into { fe, be } numbers */
function normalizeTeamCap(raw: any) {
  if (!raw) return {fe: 0, be: 0}

  // Helper
  const pick = (o: any, ...keys: string[]) => {
    for (const k of keys) if (o?.[k] != null) return Number(o[k]) || 0
    return 0
  }

  // handle {capacity:{...}} or {cap:{...}} or flat
  const obj = raw.capacity ?? raw.cap ?? raw

  // include netFE/netBE from getEffortCapForTeam()
  let fe = pick(
      obj,
      'netFE', 'capacityFrontend', 'frontend', 'frontEnd', 'front_end', 'fe', 'capacityFE', 'FE', 'frontendCapacity'
  )
  let be = pick(
      obj,
      'netBE', 'capacityBackend', 'backend', 'backEnd', 'back_end', 'be', 'capacityBE', 'BE', 'backendCapacity'
  )

  // fallback if only total provided
  if (fe === 0 && be === 0 && typeof obj.total === 'number') {
    const half = Number(obj.total) / 2
    fe = half;
    be = half
  }
  if (fe === 0 && be === 0 && typeof raw === 'number') {
    const half = Number(raw) / 2
    fe = half;
    be = half
  }

  return {fe, be}
}

/** Sum FE/BE effort of all initiatives with this PI link in a release */
function sumPiEffort(release: any, piLink: string) {
  let fe = 0, be = 0
  const teams = new Set<string>()

  for (const it of release.initiatives || []) {
    if (it?.link !== piLink) continue

    // Prefer BO-level effort for BOs selected IN THIS release
    let feBO = 0, beBO = 0
    let haveAnyBOEff = false
    for (const bo of (it?.businessObjectives ?? [])) {
      if (!bo?.issueKey || !bo?.deliveredInRelease) continue
      const feB = Number(bo?.bFrontEnd ?? 0)
      const beB = Number(bo?.bBackEnd  ?? 0)
      feBO += feB; beBO += beB
      if (feB > 0 || beB > 0) haveAnyBOEff = true
    }

    const feEff = haveAnyBOEff ? feBO : Number(it?.bFrontEnd || 0)
    const beEff = haveAnyBOEff ? beBO : Number(it?.bBackEnd  || 0)
    fe += feEff
    be += beEff

    for (const t of (it.teams || [])) teams.add(typeof t === 'string' ? t : t?.value)
  }
  return { fe, be, teams }
}

/** Sum FE/BE capacity across the PI’s teams for this release */
function sumPiCapacity(release: any, teams: Set<string>) {
  let capFe = 0, capBe = 0
  for (const team of teams) {
    if (!team) continue
    const raw = getEffortCapForTeam(release, team)
    const {fe, be} = normalizeTeamCap(raw)
    capFe += fe
    capBe += be
  }
  return {capFe, capBe}
}

/** True if FE>capFE OR BE>capBE (treat each discipline as a bottleneck) */
function overCapacityPI(release: any, piLink: string) {
  const { fe, be, teams } = sumPiEffort(release, piLink);
  const { capFe, capBe } = sumPiCapacity(release, teams);

  // Treat zero (or missing) capacity as a hard limit: any positive effort is "over".
  const feOver = fe > (capFe ?? 0);
  const beOver = be > (capBe ?? 0);

  return feOver || beOver;
}

/** Budget = sum(budget); Forecast = sum(spent + bFrontEnd + bBackEnd) */
function overBudgetForPI(release: any, piLink: string) {
  let budget = 0, spent = 0, fe = 0, be = 0
  for (const it of release.initiatives || []) {
    if (it?.link !== piLink) continue
    budget += Number(it.budget || 0)
    spent += Number(it.spent || 0)
    fe += Number(it.bFrontEnd || 0)
    be += Number(it.bBackEnd || 0)
  }
  const forecast = spent + fe + be
  return budget > 0 && forecast > budget
}

function fmt(n: number) {
  return Number.isFinite(n) ? Math.round(n) : 0
}

function budgetForecastForPI(release: any, piLink: string) {
  let B = 0, S = 0, fe = 0, be = 0
  for (const it of release.initiatives || []) {
    if (it?.link !== piLink) continue
    B += Number(it.budget || 0)
    S += Number(it.spent || 0)
    fe += Number(it.bFrontEnd || 0)
    be += Number(it.bBackEnd || 0)
  }
  const F = S + fe + be    // “forecast” = spent + remaining effort
  return {B, S, F}
}

function buildPiTooltip(release: any, link: string, title?: string) {
  const {fe, be, teams} = sumPiEffort(release, link)
  const {capFe, capBe} = sumPiCapacity(release, teams)
  const C = capFe + capBe
  const E = fe + be
  const dC = C - E
  const dFe = capFe - fe
  const dBe = capBe - be

  const {B, F} = budgetForecastForPI(release, link)
  const dB = B - F

  const header = (title || link)
  const top = `top-border: over capacity  ${fmt(C)} - ${fmt(E)} = ${fmt(dC)}  (FE: ${fmt(capFe)} - ${fmt(fe)} = ${fmt(dFe)}, BE: ${fmt(capBe)} - ${fmt(be)} = ${fmt(dBe)})`
  const bottom = `bottom-bar: over budget   ${fmt(B)} - ${fmt(F)} = ${fmt(dB)}`
  return [header, top, bottom].join('\n')
}

function makePiPill(release: any, link: string, title?: string) {
  return link === '__no_pi__'
      ? {label: link, titleHint: title || link}
      : {
        label: link,
        overCapacity: overCapacityPI(release, link),
        overBudget: overBudgetForPI(release, link),
        titleHint: buildPiTooltip(release, link, title)
      }
}

// helper: build numbers for the tooltip

function buildPiTipData(release: any, piLink: string) {
  const {fe, be, teams} = sumPiEffort(release, piLink)
  const {capFe, capBe} = sumPiCapacity(release, teams)
  const capTotal = Math.round(capFe + capBe)
  const effortTotal = Math.round(fe + be)
  const capDelta = capTotal - effortTotal

  let budget = 0, spent = 0
  for (const it of release.initiatives || []) {
    if (it?.link !== piLink) continue
    budget += Number(it.budget || 0)
    spent += Number(it.spent || 0)
  }
  const spendForecast = Math.round(spent + fe + be)
  const budgetTotal = Math.round(budget)
  const budgetDelta = budgetTotal - spendForecast

  return {capTotal, effortTotal, capDelta, budgetTotal, spendForecast, budgetDelta}
}


async function openPiModal(p: string | { link?: string; piLink?: string; piKey?: string; title?: string }) {
  const link =
      typeof p === 'string'
          ? p
          : (p?.link || p?.piLink || p?.piKey); // ← add p?.piLink here

  console.log('[PiModal] openPiModal called with:', p, '→ link:', link);

  if (!link) {
    console.warn('[PiModal] No link provided, aborting');
    return;
  }

  modalPi.value = typeof p === 'string' ? { link } : { link, title: p?.title };
  console.log('[PiModal] modalPi set to:', modalPi.value);

  if (!getHistoric(link)) {
    try {
      console.log('[PiModal] historic missing → fetchEffort start');
      await fetchEffort(link);
      console.log('[PiModal] fetchEffort done');
    } catch (e) {
      console.warn('[PiModal] fetchEffort failed:', e);
    }
  }

  showPiModal.value = true;
  console.log('[PiModal] showPiModal →', showPiModal.value);
}

/* ────────────────────────────────────────────────────────────────────────────
 * 12) Epics/Items helpers for BO details panel
 * ──────────────────────────────────────────────────────────────────────────── */
function flatItems() {
  const src = Array.isArray(props.allInitiatives) ? props.allInitiatives : [];
  const out: any[] = [];
  for (const it of src) {
    if (!it) continue;
    out.push(it);
    if (Array.isArray(it.tickets)) {
      for (const t of it.tickets) if (t) out.push(t);
    }
  }
  return out;
}

function connectedEpicsForBO(bo: any) {
  return connectedWorkItemsForPlanningRow(
      bo,
      (props.allInitiatives || []) as Initiative[]
  ).map((w) => ({ key: w.key, summary: w.summary, kind: w.kind }));
}

/* ────────────────────────────────────────────────────────────────────────────
 * 13) View mode (global vs grouped by PI) for IN/OUT sections
 * ──────────────────────────────────────────────────────────────────────────── */
const VIEWMODE_PREF_KEY_IN = "prefs.viewMode.objectivesInByRelease";
const VIEWMODE_PREF_KEY_OUT = "prefs.viewMode.objectivesOutByRelease";

const initialViewModeIn: ViewModeMap =
    (getUserPref<ViewModeMap>(VIEWMODE_PREF_KEY_IN, {}) as ViewModeMap) || {};
const viewModeByRelease = ref<ViewModeMap>(initialViewModeIn);

const initialViewModeOut: ViewModeMap =
    (getUserPref<ViewModeMap>(VIEWMODE_PREF_KEY_OUT, {}) as ViewModeMap) || {};
const viewModeOutByRelease = ref<ViewModeMap>(initialViewModeOut);

// IN
function getViewMode(releaseId: string): ViewMode {
  return (viewModeByRelease.value[releaseId] as ViewMode) ?? "global";
}

function setViewMode(releaseId: string, mode: ViewMode) {
  viewModeByRelease.value = {...viewModeByRelease.value, [releaseId]: mode};
}

function toggleObjectivesViewModeFor(releaseId: string) {
  const next = getViewMode(releaseId) === "global" ? "byPi" : "global";
  setViewMode(releaseId, next);
  bumpMetric(`metrics.viewMode.objectivesIn.${next}Count`);
}

function getDisplayBOs(release: any) {
  return getViewMode(release.id) === "global"
      ? getVisibleBOs(release)
      : getVisibleBOsByPiSorted(release);
}

function getDisplayCount(release: any) {
  return getDisplayBOs(release).length;
}

// OUT
function getViewModeOut(releaseId: string): ViewMode {
  return (viewModeOutByRelease.value[releaseId] as ViewMode) ?? "global";
}

function setViewModeOut(releaseId: string, mode: ViewMode) {
  viewModeOutByRelease.value = {...viewModeOutByRelease.value, [releaseId]: mode};
}

function toggleObjectivesOutViewModeFor(releaseId: string) {
  const next = getViewModeOut(releaseId) === "global" ? "byPi" : "global";
  setViewModeOut(releaseId, next);
  bumpMetric(`metrics.viewMode.objectivesOut.${next}Count`);
}

function getOutDisplayBOs(release: any) {
  // Groups handled in template; both paths return a flat list here
  return getOutBOs(release);
}

function getOutDisplayCount(release: any) {
  return getOutDisplayBOs(release).length;
}

/* ────────────────────────────────────────────────────────────────────────────
 * 14) Watchers (deps redraw, BO normalization, prefs)
 * ──────────────────────────────────────────────────────────────────────────── */
// Redraw dependency lines for initiatives
watch(
    () => [
      ...visibleDependencies.entries(),
      ...props.allInitiatives.map((i: any) => ({id: i.id, deps: i.dependencies}))
    ],
    () => {
      nextTick(() => {
        requestAnimationFrame(() => redrawPlanningDependencyLines());
      });
    },
    {deep: true}
);

// Make sure BO stubs exist across sibling PIs (normalize schema)
function normalizeBOStubs(): void {
  const byPiLink = new Map<string, Set<string>>();
  for (const r of releases.value) {
    for (const pi of r?.initiatives || []) {
      const link = pi?.link;
      if (!link) continue;
      if (!byPiLink.has(link)) byPiLink.set(link, new Set());
      const set = byPiLink.get(link)!;
      for (const b of pi?.businessObjectives || []) {
        if (b?.issueKey) set.add(b.issueKey);
      }
    }
  }
  for (const r of releases.value) {
    for (const pi of r?.initiatives || []) {
      const link = pi?.link;
      if (!link) continue;
      if (!Array.isArray(pi.businessObjectives)) pi.businessObjectives = [];
      const have = new Set(pi.businessObjectives.map((b: any) => b?.issueKey));
      for (const boKey of byPiLink.get(link) || []) {
        if (!have.has(boKey)) {
          pi.businessObjectives.push({
            issueKey: boKey,
            summary: boKey,
            description: boKey,
            marketValue: 0,
            deliveredInRelease: false,
            showOnRoadmap: false,
            initiativeLink: pi.link,
            initiativeTitle: pi.jiraTitle || pi.title || pi.link,
            bFrontEnd: 0,
            bBackEnd:  0,
          });
        }
      }
    }
  }
}

watch(
    () => releases.value,
    () => normalizeBOStubs(),
    {deep: true}
);

const refreshPlanningDebounced = debounce(() => {
  if (isDirty.value) return;
  if (props.importingEpicId != null) return;
  void refreshPlanningPool();
}, 400);

watch(
    () => collectEpicLinksFromReleases(releases.value).join(","),
    (links, prev) => {
      if (props.importingEpicId != null) return;
      if (links && links !== prev) refreshPlanningDebounced();
    }
);

watch(
    () => releases.value.map((r) => `${r.id}:${r.title}`).join("|"),
    () => {
      void refreshReleaseEndDates();
    }
);

watch(
    () => props.releases,
    (incoming) => {
      if (!Array.isArray(incoming)) return;
      if (incoming === releases.value) return;
      syncReleasesFromParentProps();
    }
);

// Persist per-release widths + view modes
watch(releaseWidths, (m) => setUserPref("prefs.releaseWidths", m), {deep: true});
watch(viewModeByRelease, (m) => setUserPref(VIEWMODE_PREF_KEY_IN, m), {deep: true});
watch(viewModeOutByRelease, (m) => setUserPref(VIEWMODE_PREF_KEY_OUT, m), {deep: true});

/* ────────────────────────────────────────────────────────────────────────────
 * 15) Lifecycle hooks
 * ──────────────────────────────────────────────────────────────────────────── */
function handleScroll() {
  const scrollContainer = document.querySelector("#releases");
  if (scrollContainer) releasesScrollLeft.value = scrollContainer.scrollLeft;
  repositionAllDependencyLines();
}

const handleResize = debounce(() => {
  if (props.tabActive !== false) {
    scheduleDependencyRedraw(props.allInitiatives as any, planningDependencyOptions());
  } else {
    repositionAllDependencyLines();
  }
}, 200);

onMounted(async () => {
  releases.value.forEach((r) => {
    if (!Array.isArray(r.initiatives)) r.initiatives = [];
  });

  rehydrateSelectionsFromFlags();
  rehydrateEpicPlacementsFromBoard();
  await refreshPlanningPool();
  void refreshReleaseEndDates();
  mirrorSelectionsIntoReleases();
  releases.value.forEach((r) => {
    sortReleaseInitiatives(r);
    updateEffort(r);
  });

  // Seed default view modes for existing releases
  for (const r of releases.value) {
    if (!viewModeByRelease.value[r.id]) setViewMode(r.id, "byPi");
    if (!viewModeOutByRelease.value[r.id]) setViewModeOut(r.id, "global");
  }

  const releaseIds = releases.value.map((r) => r.id);
  const filteredLayout = filterPlanningLayout(savedPlanningLayout.value, releaseIds);
  panelOpenIn.value = {...filteredLayout.panelOpenIn};
  panelOpenOut.value = {...filteredLayout.panelOpenOut};
  epicsOpen.value = {...filteredLayout.epicsOpen};
  setExpandedEpicKeys(filteredLayout.expandedEpics);
  expandedFrKeys.value = new Set(filteredLayout.expandedFrs);
  releasesScrollLeft.value = filteredLayout.scrollLeft;

  for (const r of releases.value) {
    if (panelOpenIn.value[r.id] === undefined) setInOpen(r.id, true);
    if (panelOpenOut.value[r.id] === undefined) setOutOpen(r.id, false);
  }

  // Scroll/resize listeners + ESC for resizing cancel
  const scrollContainer = document.querySelector("#releases");
  if (scrollContainer) {
    scrollContainer.scrollLeft = releasesScrollLeft.value;
    scrollContainer.addEventListener("scroll", handleScroll);
  }
  window.addEventListener("resize", handleResize);
  window.addEventListener("keydown", onKeydown);

  emit("update-releases", releases.value);
  emit("interface-ready");
});

onBeforeUnmount(() => {
  boValueSavers.clear();
  boMilestoneSavers.clear();
  // Clean listeners
  const scrollContainer = document.querySelector("#releases");
  if (scrollContainer) scrollContainer.removeEventListener("scroll", handleScroll);
  window.removeEventListener("resize", handleResize);
  window.removeEventListener("keydown", onKeydown);
});

/* ────────────────────────────────────────────────────────────────────────────
 * 16) Capacity and Effort
 * ──────────────────────────────────────────────────────────────────────────── */
// convenience in template: turn object into an array the component can iterate deterministically
const toEntries = (obj: Record<string, any>) =>
    Object.entries(obj) as Array<[string, { total: number; frontend: number; backend: number }]>;


/** Effort split per team for THIS PI only (even split across assigned teams) */
function teamEffortForPI(release: any, piLink: string) {
  const map: Record<string, { fe: number; be: number }> = {};

  for (const it of release.initiatives || []) {
    if (it?.link !== piLink) continue;

    // Effective effort for this PI instance in this release
    let feBO = 0, beBO = 0, haveAnyBOEff = false
    for (const bo of (it?.businessObjectives ?? [])) {
      if (!bo?.issueKey || !bo?.deliveredInRelease) continue
      const feB = Number(bo?.bFrontEnd ?? 0)
      const beB = Number(bo?.bBackEnd  ?? 0)
      feBO += feB; beBO += beB
      if (feB > 0 || beB > 0) haveAnyBOEff = true
    }
    const fe = haveAnyBOEff ? feBO : Number(it?.bFrontEnd || 0)
    const be = haveAnyBOEff ? beBO : Number(it?.bBackEnd  || 0)

    const rawTeams = it.teams || [];
    const teams = rawTeams
        .filter((t: any) => !!t?.value || typeof t === 'string')
        .map((t: any) => (typeof t === 'string' ? t : t.value));

    if (teams.length === 0) {
      (map['unassigned'] ||= { fe: 0, be: 0 });
      map['unassigned'].fe += fe;
      map['unassigned'].be += be;
      continue;
    }

    const split = teams.length;
    const feSplit = fe / split;
    const beSplit = be / split;

    for (const team of teams) {
      (map[team] ||= { fe: 0, be: 0 });
      map[team].fe += feSplit;
      map[team].be += beSplit;
    }
  }

  return map;
}

/** Build the rows to render in the pill tooltip (CapacityEffortPanel-like) */
function buildPiCapTable(release: any, piLink: string) {
  const perTeamEff = teamEffortForPI(release, piLink);
  const rows: Array<{
    team: string; feCap: number; feEff: number; beCap: number; beEff: number; isUnassigned?: boolean
  }> = [];

  for (const teamAbb of Object.keys(perTeamEff)) {
    const isUnassigned = teamAbb === 'unassigned';

    let feCap = 0, beCap = 0;
    if (!isUnassigned) {
      const caps = getEffortCapForTeam(release, teamAbb);
      feCap = Math.round(caps?.cap?.netFE ?? 0);
      beCap = Math.round(caps?.cap?.netBE ?? 0);
    }

    const feEff = Math.round(perTeamEff[teamAbb].fe);
    const beEff = Math.round(perTeamEff[teamAbb].be);

    rows.push({
      team: isUnassigned ? 'Unassigned' : (getTeamLabel(teamAbb) || teamAbb),
      feCap, feEff, beCap, beEff, isUnassigned
    });
  }

  rows.sort((a, b) => a.team.localeCompare(b.team));
  return rows;
}

function buildPiCapBars(release: any, piLink: string) {
  const { fe, be, teams } = sumPiEffort(release, piLink)
  const { capFe, capBe } = sumPiCapacity(release, teams)
  // return raw values; consumers (like PIPill) decide how to render/round
  return {
    feEff: fe,
    feCap: capFe,
    beEff: be,
    beCap: capBe
  }
}

function resolvePiKeyAndLane(piLink: string) {
  for (const r of releases.value) {
    for (const pi of r?.initiatives || []) {
      if (pi?.link === piLink) {
        return {
          piKey: keyOf(pi),
          laneId: String(pi?.budgetId ?? '0')
        };
      }
    }
  }
  return { piKey: piLink, laneId: '0' };
}

function piPillFor(release: any, link: string, title?: string) {
  if (link === '__no_pi__') return { label: link };

  const { piKey, laneId } = resolvePiKeyAndLane(link);

  return {
    label: link,
    overCapacity: overCapacityPI(release, link),
    overBudget: overBudgetForPI(release, link),
    titleHint: title || link,
    tipData: buildPiTipData(release, link),
    capBars: buildPiCapBars(release, link),
    capTable: buildPiCapTable(release, link),
    releases: releases.value,
    currentReleaseId: release.id,
    piKey,
    laneIdOverride: laneId
  };
}
/* ────────────────────────────────────────────────────────────────────────────
 * Convenience: create/delete releases (used by template)
 * ──────────────────────────────────────────────────────────────────────────── */
function handleCreateRelease() {
  const release: Release = {
    id: nanoid(),
    title: "",
    initiatives: [],
    milestones: [{id: nanoid(), title: "", createdAt: new Date()}]
  };
  releases.value.push(release);
  setReleaseWidth(release.id, DEFAULT_RELEASE_WIDTH);
  if (!viewModeByRelease.value[release.id]) setViewMode(release.id, "global");
  if (!viewModeOutByRelease.value[release.id]) setViewModeOut(release.id, "global");
  emit("update-releases", releases.value);
  nextTick(() => {
    (document.querySelector(".release:last-of-type .title-input") as HTMLInputElement)?.focus();
  });
}

function handleDeleteRelease(releaseId: string) {
  releases.value = releases.value.filter((r) => r.id !== releaseId);

  // Remove persisted width + view mode entries
  const {[releaseId]: _, ...rest} = releaseWidths.value;
  releaseWidths.value = rest;
  const {[releaseId]: __, ...vmInRest} = viewModeByRelease.value;
  viewModeByRelease.value = vmInRest;
  const {[releaseId]: ___, ...vmOutRest} = viewModeOutByRelease.value;
  viewModeOutByRelease.value = vmOutRest;

  // Clear any BO selections targeting the deleted release
  for (const key of Object.keys(boSelections.value)) {
    if (boSelections.value[key] === releaseId) delete boSelections.value[key];
  }
  mirrorSelectionsIntoReleases();
  emit("update-releases", releases.value);
}




const inPanelRefs = new Map<string, HTMLDetailsElement>();
const outPanelRefs = new Map<string, HTMLDetailsElement>();
const inScrollRefs = new Map<string, HTMLElement>();
const outScrollRefs = new Map<string, HTMLElement>();

function getDetailsEls(rid: string) { return { inEl: inPanelRefs.get(rid) || null, outEl: outPanelRefs.get(rid) || null }; }
function getScrollEls(rid: string) { return { inEl: inScrollRefs.get(rid) || null, outEl: outScrollRefs.get(rid) || null }; }

// freeze/thaw using your existing boOrderCache & activeBO
function getCurrentOrder(rid: string, section: "in"|"out") {
  return (section === "in" ? getVisibleBOs : getOutBOs)(releases.value.find(r => r.id === rid)!).map(b => b.issueKey);
}
function freezeOrder(rid: string, section: "in"|"out", keys: string[]) {
  const current = boOrderCache.value[rid] || {};
  boOrderCache.value = { ...boOrderCache.value, [rid]: { ...current, [section]: keys } };
  activeBO.value = { releaseId: rid, boKey: keys[0] ?? "", section } as any; // mark “frozen”
}
function clearFreeze(rid: string, section: "in"|"out") {
  const entry = boOrderCache.value[rid];
  if (!entry) return;
  const { [section]: _drop, ...rest } = entry;
  boOrderCache.value = { ...boOrderCache.value, [rid]: rest };
  if (activeBO.value?.releaseId === rid && activeBO.value.section === section) activeBO.value = null;
}

const dnd = useBoDnDState({
  getViewModeIn: getViewMode,
  getViewModeOut: getViewModeOut,
  setViewModeIn: setViewMode,
  setViewModeOut: setViewModeOut,
  getDetailsEls,
  getScrollEls,
  selectBO,
  unselectBO,
  mirrorSelections: mirrorSelectionsIntoReleases,
  getCurrentOrder,
  freezeOrder,
  clearFreeze,
  showToast
});

// keep a per-drag snapshot
const dragSnapByRelease = new Map<string, ReturnType<typeof dnd.startDrag>>();
function onDragEndCleanup(releaseId: string) {
  dnd.finalize(releaseId);
  dragSnapByRelease.delete(releaseId);
  // restore UI state after drop
  if (isDraggingBO.value) {
    restorePanels();
    isDraggingBO.value = false;
    hoverDepthIn.value = {};
    hoverDepthOut.value = {};
  }
  hoverDepthIn.value  = {};
  hoverDepthOut.value = {};
  for (const t of closeTimersIn.values())  window.clearTimeout(t);
  for (const t of closeTimersOut.values()) window.clearTimeout(t);
  closeTimersIn.clear();
  closeTimersOut.clear();
  isDraggingBO.value = false;
}

// If user cancels (Esc or dragleave to nowhere):
function cancelDrag(releaseId: string) {
  const snap = dragSnapByRelease.get(releaseId);
  if (snap) dnd.cancelDrag(releaseId, snap);
  dragSnapByRelease.delete(releaseId);
  // restore UI state after cancel
  if (isDraggingBO.value) {
    restorePanels();
    isDraggingBO.value = false;
    hoverDepthIn.value = {};
    hoverDepthOut.value = {};
  }
}

// Per-release open state + UI layout persistence (global prefs.uiLayout.planning)
const savedPlanningLayout = ref<PlanningUiLayout>(loadUiLayoutSection('planning'));
const panelOpenIn = ref<Record<string, boolean>>({...savedPlanningLayout.value.panelOpenIn});
const panelOpenOut = ref<Record<string, boolean>>({...savedPlanningLayout.value.panelOpenOut});
const epicsOpen = ref<Record<string, boolean>>({...savedPlanningLayout.value.epicsOpen});
const {
  expandedEpics,
  isEpicExpanded,
  setEpicExpanded,
  toggleEpicExpanded,
  setExpandedEpicKeys,
  snapshotExpandedEpics,
} = usePlanningEpicExpansion();
const expandedFrKeys = ref(new Set(savedPlanningLayout.value.expandedFrs));
const releasesScrollLeft = ref(savedPlanningLayout.value.scrollLeft);
const savePlanningLayout = createDebouncedSectionSaver('planning');

// Hover depth counters + delayed closers (per release)
const hoverDepthIn  = ref<Record<string, number>>({});
const hoverDepthOut = ref<Record<string, number>>({});
const closeTimersIn  = new Map<string, number>();
const closeTimersOut = new Map<string, number>();

// Drag flag + snapshot store
const isDraggingBO = ref(false);
let snapshotIn: Record<string, boolean> = {};
let snapshotOut: Record<string, boolean> = {};

// Helpers
const isInOpen  = (rid: string) => panelOpenIn.value[rid]  ?? false;
const isOutOpen = (rid: string) => panelOpenOut.value[rid] ?? false;
const setInOpen  = (rid: string, v: boolean) => panelOpenIn.value  = { ...panelOpenIn.value,  [rid]: v };
const setOutOpen = (rid: string, v: boolean) => panelOpenOut.value = { ...panelOpenOut.value, [rid]: v };
const isEpicsOpen = (rid: string) => epicsOpen.value[rid] ?? false;
const setEpicsOpen = (rid: string, v: boolean) => { epicsOpen.value = { ...epicsOpen.value, [rid]: v }; };
const onEpicsSectionToggle = (rid: string, e: Event) => setEpicsOpen(rid, (e.target as HTMLDetailsElement).open);

const isFrExpanded = (releaseId: string, section: 'in' | 'out', issueKey: string) =>
    expandedFrKeys.value.has(frLayoutKey(releaseId, section, issueKey));
const setFrExpanded = (releaseId: string, section: 'in' | 'out', issueKey: string, open: boolean) => {
  const key = frLayoutKey(releaseId, section, issueKey);
  const next = new Set(expandedFrKeys.value);
  if (open) next.add(key);
  else next.delete(key);
  expandedFrKeys.value = next;
};

function snapshotPlanningLayout(): PlanningUiLayout {
  return {
    scrollLeft: releasesScrollLeft.value,
    panelOpenIn: {...panelOpenIn.value},
    panelOpenOut: {...panelOpenOut.value},
    epicsOpen: {...epicsOpen.value},
    expandedEpics: snapshotExpandedEpics(),
    expandedFrs: [...expandedFrKeys.value],
  };
}

function persistPlanningLayout() {
  savePlanningLayout(snapshotPlanningLayout());
}

watch([panelOpenIn, panelOpenOut, epicsOpen, expandedEpics, expandedFrKeys, releasesScrollLeft], persistPlanningLayout, {deep: true});

watch([epicsOpen, expandedEpics], () => {
  redrawPlanningDependencyLines();
}, {deep: true});

function snapshotPanels() {
  snapshotIn = { ...panelOpenIn.value };
  snapshotOut = { ...panelOpenOut.value };
}
function restorePanels() {
  panelOpenIn.value  = { ...snapshotIn };
  panelOpenOut.value = { ...snapshotOut };
}

// Enter/leave handlers with depth + debounce
function onInDragEnter(rid: string) {
  window.clearTimeout(closeTimersIn.get(rid));
  hoverDepthIn.value[rid] = (hoverDepthIn.value[rid] ?? 0) + 1;
  // open only this release's IN
  setInOpen(rid, true);
}
function onInDragLeave(rid: string) {
  const next = Math.max(0, (hoverDepthIn.value[rid] ?? 0) - 1);
  hoverDepthIn.value[rid] = next;
  if (next === 0) {
    const t = window.setTimeout(() => setInOpen(rid, false), 180);
    closeTimersIn.set(rid, t);
  }
}
function onOutDragEnter(rid: string) {
  window.clearTimeout(closeTimersOut.get(rid));
  hoverDepthOut.value[rid] = (hoverDepthOut.value[rid] ?? 0) + 1;
  setOutOpen(rid, true);
}
function onOutDragLeave(rid: string) {
  const next = Math.max(0, (hoverDepthOut.value[rid] ?? 0) - 1);
  hoverDepthOut.value[rid] = next;
  if (next === 0) {
    const t = window.setTimeout(() => setOutOpen(rid, false), 180);
    closeTimersOut.set(rid, t);
  }
}

function onGlobalDragEnd() {
  if (!isDraggingBO.value) return;
  // best-effort cleanup for any releases we snapped
  for (const rid of Array.from(dragSnapByRelease.keys())) {
    onDragEndCleanup(rid);
  }
}

onMounted(() => {
  window.addEventListener('dragend', onGlobalDragEnd);
  void loadTrackerProvider();
});

onActivated(() => {
  redrawPlanningDependencyLines();
});

watch(
    () => props.tabActive,
    (active) => {
      if (active) redrawPlanningDependencyLines();
    },
);

onBeforeUnmount(() => {
  window.removeEventListener('dragend', onGlobalDragEnd);
});

/** Sync planning board after EasyRedmine (or other) external epic import. */
function afterExternalEpicImport(
    piLink: string,
    releaseId: string,
    importedInitiative?: Record<string, unknown>
) {
  const key = String(piLink);
  syncReleasesFromParentProps();
  const rel = releases.value.find((r) => r.id === releaseId);
  if (!rel) return;

  for (const r of releases.value) {
    r.initiatives = (r.initiatives || []).filter(
        (pi: any) => String(pi?.link) !== key || !pi?._mirrorShell
    );
  }

  if (importedInitiative) {
    const merged = {
      ...importedInitiative,
      deliveredInRelease: true,
    };
    delete (merged as { _mirrorShell?: boolean })._mirrorShell;
    const dupIdx = rel.initiatives.findIndex((i: any) => String(i?.link) === key);
    if (dupIdx >= 0) {
      rel.initiatives[dupIdx] = { ...rel.initiatives[dupIdx], ...merged };
    } else {
      rel.initiatives.push(merged);
    }
  }

  const pi = getPIInRelease(rel, key);
  if (pi) {
    pi.deliveredInRelease = true;
    delete pi._mirrorShell;
  }

  rehydrateSelectionsFromFlags();
  rehydrateEpicPlacementsFromBoard();
  setEpicsOpen(releaseId, true);
  if (key) setEpicExpanded(releaseId, key, true);

  mirrorSelectionsIntoReleases();
  sortReleaseInitiatives(rel);
  releases.value = [...releases.value];
  emit("update-releases", releases.value);
}

/** Rebuild selection map from release flags after external collab sync. */
function rehydratePlanningSelections() {
  syncReleasesFromParentProps();
  rehydrateSelectionsFromFlags();
  rehydrateEpicPlacementsFromBoard();
  mirrorSelectionsIntoReleases();
  releases.value = [...releases.value];
}

/** Pull parent release list into the local board (create/import runs in BoardTabs first). */
function syncReleasesFromParentProps() {
  const incoming = props.releases;
  if (!Array.isArray(incoming)) return;
  releases.value = incoming.map((r) => ({
    ...r,
    initiatives: [...(r.initiatives || [])],
  }));
  rehydrateSelectionsFromFlags();
  rehydrateEpicPlacementsFromBoard();
}

defineExpose({ refreshPlanningPool, afterExternalEpicImport, rehydratePlanningSelections });

</script>
<template>
  <div class="flex items-start overflow-x-auto gap-4" id="releases">
    <draggable
        v-if="Array.isArray(releases) && releases.length >= 0"
        v-model="releases"
        group="releases"
        :animation="150"
        handle=".drag-handle"
        item-key="id"
        class="flex gap-4 items-start"
        @end="handleReleasesReordered"
    >
      <template #item="{ element: release, index }">
        <div
            class="release bg-gray-200 p-4 rounded relative group/release"
            v-if="release"
            :data-release-id="release.id"
            :style="{
    width: getReleaseWidth(release.id) + 'px',
    minWidth: MIN_RELEASE_WIDTH + 'px',
    maxWidth: MAX_RELEASE_WIDTH + 'px'
  }"
        >
          <!-- Right-edge resize handle -->
          <div
              class="absolute inset-y-0 -right-1 w-2 flex items-center justify-center
         opacity-0 group-hover/release:opacity-100 transition-opacity
         cursor-col-resize z-20 select-none"
              @mousedown="(e) => onReleaseResizeStart(release.id, e)"
              @dblclick="setReleaseWidth(release.id, DEFAULT_RELEASE_WIDTH)"
              v-tippy="'Drag to resize. Double-click to reset.'"
              aria-label="Resize release column"
          >
            <div class="h-8 w-[6px] rounded bg-gray-400/60"></div>
          </div>
          <header class="font-bold mb-4">
            <div class="flex items-center justify-between gap-2">
              <DragHandle/>

              <input
                  class="title-input bg-transparent focus:bg-white rounded px-1 flex-1 min-w-0"
                  @keyup.enter="($event.target as HTMLInputElement).blur()"
                  @keydown.backspace="release.title === '' ? handleDeleteRelease(release.id) : null"
                  type="text"
                  v-model="release.title"
              />

              <span
                  v-if="releaseEndById[release.id]"
                  class="shrink-0 text-xs text-gray-700 tabular-nums whitespace-nowrap"
                  :title="releaseEndById[release.id].title"
                  v-tippy="releaseEndById[release.id].title"
              >{{ releaseEndById[release.id].label }}</span>

              <button
                  type="button"
                  class="shrink-0 p-1.5 rounded border border-transparent bg-gray-200 hover:bg-gray-300/70 disabled:opacity-50 disabled:cursor-not-allowed"
                  :disabled="isReleaseEffortRefreshing(release.id)"
                  :title="releaseEffortRefreshTitle"
                  v-tippy="releaseEffortRefreshTitle"
                  aria-label="Refresh spent from tracker for epics in this release"
                  @click="refreshReleaseEffortFromTracker(release)"
              >
                <svg
                    class="w-4 h-4 text-gray-700"
                    :class="{ 'animate-spin': isReleaseEffortRefreshing(release.id) }"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    aria-hidden="true"
                >
                  <path stroke-linecap="round" stroke-linejoin="round"
                        d="M4 4v5h5M20 20v-5h-5M20 8a8 8 0 00-14.9-3M4 16a8 8 0 0014.9 3"/>
                </svg>
              </button>
            </div>
          </header>


          <!-- Objectives in -->
          <details
              :ref="el => { if (el) inPanelRefs.set(release.id, el as HTMLDetailsElement) }"
              class="group w-full max-w-full overflow-hidden border border-gray-300 mb-4"
              :open="isInOpen(release.id)"
              @toggle="(e) => setInOpen(release.id, (e.target as HTMLDetailsElement).open)"
              @dragover.prevent="(e) => { e.dataTransfer && (e.dataTransfer.dropEffect = 'move') }"
              @dragenter="onInDragEnter(release.id)"
              @dragleave="onInDragLeave(release.id)"
              @drop="handleBODrop(release, $event)"
          >

            <BoSectionHeader
                title="Prioritized"
                :count="getDisplayCount(release)"
                :isGlobal="getViewMode(release.id) === 'global'"
                :onToggle="() => toggleObjectivesViewModeFor(release.id)"
            />

            <div :ref="el => { if (el) inScrollRefs.set(release.id, el as HTMLElement) }"
                  class="w-full overflow-hidden px-2 max-w-none" >
              <template v-if="getViewMode(release.id) === 'global'">
                <!-- GLOBAL LIST -->
                <BoRow
                    v-for="bo in getDisplayBOs(release)"
                    :key="bo.issueKey"
                    :bo="bo"
                    :release="release"
                    mode="in"
                    :details-open="isFrExpanded(release.id, 'in', bo.issueKey)"
                    @details-open-change="(open) => setFrExpanded(release.id, 'in', bo.issueKey, open)"
                    :showPiPill="true"
                    :piPill="piPillFor(
  release,
  (bo.initiativeLink || canonicalPiLinkForBO(bo.issueKey) || '__no_pi__'),
  (bo.initiativeTitle || bo.initiativeLink || canonicalPiLinkForBO(bo.issueKey) || '__no_pi__')
)"
                    :onToggleIn="onBOToggle"
                    :onDragStart="handleBODragStart"
                    :onDragEnd="() => { dragGuard.down = false; dragGuard.moved = false }"
                    :onRowMouseMove="(e:any) => { dragGuard.moved = dragGuard.down ? true : dragGuard.moved }"
                    :onRowClick="onBoSummaryClick"
                    :toggleBoDetails="toggleBoDetails"
                    :handleUpdateBO="handleUpdateBO"
                    :connectedEpicsForBO="connectedEpicsForBO"
                    :themes="themes"
                    :drivers="drivers"
                    @open-pi="openPiModal"
                />
              </template>
              <template v-else>
                <PlanningBacklogEpicGroup
                    v-for="grp in getBOGroupsByPi(release)"
                    :key="grp.link"
                    :release="release"
                    :releases="releases"
                    :epic-link="grp.link"
                    :epic-title="grp.title"
                    :initiative="getPIInRelease(release, grp.link)"
                    :details-open="isEpicExpanded(release.id, grp.link)"
                    :fr-count="grp.items.length"
                    :teams="props.teams"
                    :resources="props.resources"
                    :product-managers="props.productManagers"
                    :all-initiatives="props.allInitiatives ?? []"
                    :pi-pill="piPillFor(release, grp.link, grp.title)"
                    @details-open-change="(open) => setEpicExpanded(release.id, grp.link, open)"
                    @update-initiative="updateInitiative"
                >
                  <BoRow
                      v-for="bo in grp.items"
                      :key="bo.issueKey"
                      :bo="bo"
                      :release="release"
                      mode="in"
                      :details-open="isFrExpanded(release.id, 'in', bo.issueKey)"
                      @details-open-change="(open) => setFrExpanded(release.id, 'in', bo.issueKey, open)"
                      :showPiPill="false"
                      :piPill="(() => {
  const link = bo.initiativeLink || canonicalPiLinkForBO(bo.issueKey) || '__no_pi__'
  if (link === '__no_pi__') return { label: link }

  const { piKey, laneId } = resolvePiKeyAndLane(link)

  return {
    label: link,
    overCapacity: overCapacityPI(release, link),
    overBudget: overBudgetForPI(release, link),
    titleHint: bo.initiativeTitle || link,
    tipData: buildPiTipData(release, link),
    capBars: buildPiCapBars(release, link),
    capTable: buildPiCapTable(release, link),
    releases: releases,
    currentReleaseId: release.id,
    piKey,
    laneIdOverride: laneId
  }
})()"
                      :onToggleIn="onBOToggle"
                      :onDragStart="handleBODragStart"
                      :onDragEnd="() => { dragGuard.down = false; dragGuard.moved = false }"
                      :onRowMouseMove="(e:any) => { dragGuard.moved = dragGuard.down ? true : dragGuard.moved }"
                      :onRowClick="onBoSummaryClick"
                      :toggleBoDetails="toggleBoDetails"
                      :handleUpdateBO="handleUpdateBO"
                      :connectedEpicsForBO="connectedEpicsForBO"
                      :themes="themes"
                      :drivers="drivers"
                  />
                </PlanningBacklogEpicGroup>
              </template>
            </div>
          </details>

          <!-- Objectives out -->
          <details
              :ref="el => { if (el) outPanelRefs.set(release.id, el as HTMLDetailsElement) }"
              class="group w-full max-w-full overflow-hidden border border-gray-300 mb-4"
              :open="isOutOpen(release.id)"
              @toggle="(e) => setOutOpen(release.id, (e.target as HTMLDetailsElement).open)"
              @dragover.prevent
              @dragenter="onOutDragEnter(release.id)"
              @dragleave="onOutDragLeave(release.id)"
          >

            <BoSectionHeader
                title="Inbox"
                :count="getOutDisplayCount(release)"
                :isGlobal="getViewModeOut(release.id) === 'global'"
                :onToggle="() => toggleObjectivesOutViewModeFor(release.id)"
            />

            <div :ref="el => { if (el) outScrollRefs.set(release.id, el as HTMLElement) }" class="w-full overflow-hidden px-2 max-w-none">
              <template v-if="getViewModeOut(release.id) === 'global'">
                <BoRow
                    v-for="bo in getOutDisplayBOs(release)"
                    :key="bo.issueKey"
                    :bo="bo"
                    :release="release"
                    mode="out"
                    :details-open="isFrExpanded(release.id, 'out', bo.issueKey)"
                    @details-open-change="(open) => setFrExpanded(release.id, 'out', bo.issueKey, open)"
                    :showPiPill="true"
                    :piPill="piPillFor(
  release,
  (bo.initiativeLink || canonicalPiLinkForBO(bo.issueKey) || '__no_pi__'),
  (bo.initiativeTitle || bo.initiativeLink || canonicalPiLinkForBO(bo.issueKey) || '__no_pi__')
)"
                    :onToggleOut="onBOToggleOut"
                    :onDragStart="handleBODragStart"
                    :onDragEnd="() => { dragGuard.down = false; dragGuard.moved = false }"
                    :onRowMouseMove="(e:any) => { dragGuard.moved = dragGuard.down ? true : dragGuard.moved }"
                    :onRowClick="onBoSummaryClick"
                    :toggleBoDetails="toggleBoDetails"
                    :handleUpdateBO="handleUpdateBO"
                    :connectedEpicsForBO="connectedEpicsForBO"
                    :themes="themes"
                    :drivers="drivers"
                    @open-pi="openPiModal"
                />
              </template>

              <template v-else>
                <PlanningBacklogEpicGroup
                    v-for="grp in getOutBOGroupsByPi(release)"
                    :key="grp.link"
                    :release="release"
                    :releases="releases"
                    :epic-link="grp.link"
                    :epic-title="grp.title"
                    :initiative="getPIInRelease(release, grp.link)"
                    :details-open="isEpicExpanded(release.id, grp.link)"
                    :fr-count="grp.items.length"
                    :teams="props.teams"
                    :resources="props.resources"
                    :product-managers="props.productManagers"
                    :all-initiatives="props.allInitiatives ?? []"
                    :pi-pill="piPillFor(release, grp.link, grp.title)"
                    @details-open-change="(open) => setEpicExpanded(release.id, grp.link, open)"
                    @update-initiative="updateInitiative"
                >
                  <BoRow
                      v-for="bo in grp.items"
                      :key="bo.issueKey"
                      :bo="bo"
                      :release="release"
                      mode="out"
                      :details-open="isFrExpanded(release.id, 'out', bo.issueKey)"
                      @details-open-change="(open) => setFrExpanded(release.id, 'out', bo.issueKey, open)"
                      :showPiPill="false"
                      :onToggleOut="onBOToggleOut"
                      :onDragStart="handleBODragStart"
                      :onDragEnd="() => { dragGuard.down = false; dragGuard.moved = false }"
                      :onRowMouseMove="(e:any) => { dragGuard.moved = dragGuard.down ? true : dragGuard.moved }"
                      :onRowClick="onBoSummaryClick"
                      :toggleBoDetails="toggleBoDetails"
                      :handleUpdateBO="handleUpdateBO"
                      :connectedEpicsForBO="connectedEpicsForBO"
                      :themes="themes"
                      :drivers="drivers"
                      :piPill="piPillFor(
  release,
  (bo.initiativeLink || canonicalPiLinkForBO(bo.issueKey) || '__no_pi__'),
  (bo.initiativeTitle || bo.initiativeLink || canonicalPiLinkForBO(bo.issueKey) || '__no_pi__')
)"
                  />
                </PlanningBacklogEpicGroup>
              </template>
            </div>
          </details>

          <!-- Capacity and Effort -->
          <CapacityEffortPanel
              :release="release"
              :plan="plansMap[release.resourcePlanId]"
              :sortedTeamEfforts="toEntries(getSortedTeamEfforts(release))"
              :getEffortCapForTeam="getEffortCapForTeam"
              :getTotalEffortCap="getTotalEffortCap"
              :getTeamLabel="getTeamLabel"
              @open-team="(teamAbb) => openModal(release, teamAbb, plansMap[release.resourcePlanId])"
              @open-total="() => openTotalModal(release, plansMap[release.resourcePlanId])"
          />

          <!-- Epics (closed by default) -->
          <details
              class="group w-full max-w-full overflow-hidden border border-gray-300 mb-1"
              :open="isEpicsOpen(release.id)"
              @toggle="onEpicsSectionToggle(release.id, $event)"
          >
            <BoSectionHeader
                title="Epics"
                :count="getVisibleInitiatives(release).value.length"
                :is-global="true"
                :show-view-toggle="false"
                :on-toggle="() => {}"
            />

            <div class="px-2 pb-2">
            <draggable
                :list="getPIsSortedByMarketValue(release)"
                :group="{ name: 'initiatives', pull: alt ? 'clone' : true }"
                handle=".drag-handle"
                :animation="150"
                :item-key="initiativeDraggableKey"
                :component-data="{ attrs: { 'data-release-id': release.id } }"
                @start="onInitiativeDragStart($event, release)"
                @change="onInitiativeMoved($event, release)"
            >
              <template #item="{ element: initiative }: { element: Initiative }">
                <div v-if="getVisibleInitiatives(release).value.includes(initiative)"
                     class="w-full">
                  <EpicRow
                      :key="initiativeDraggableKey(initiative)"
                      :initiative="initiative"
                      :all-teams="props.teams"
                      :all-resources="props.resources"
                      :all-productManagers="props.productManagers"
                      :all-initiatives="props.allInitiatives ?? []"
                      :details-open="isEpicExpanded(release.id, String(initiative.link || ''))"
                      @details-open-change="(open) => setEpicExpanded(release.id, String(initiative.link || ''), open)"
                      :pi-pill="piPillFor(release, String(initiative.link || ''), initiative.title)"
                      @update-initiative="updateInitiative"
                      @dragend="() => { releases.forEach(r => updateEffort(r)); redrawPlanningDependencyLines(); }"
                      @delete="(id) => { const init = release.initiatives.find((t: any) => t.id === id); if (init) removeEpicFromRelease(init, release); }"
                      :releases="releases"
                      :current-release-id="release.id"
                  />
                </div>
              </template>
            </draggable>
            </div>

            <footer class="-mt-2 px-2 pb-2">
              <NewInitiative :isCandidate="false" :all-teams="props.teams"
                             @add="(initiative: any) => handleAddInitiative(release, initiative)"/>
              <div v-if="index >= 2">
                <NewInitiative :isCandidate="true" :all-teams="props.teams"
                               @add="(initiative: any) => handleAddInitiative(release, initiative)"/>
              </div>
            </footer>
          </details>

        </div>
        <div v-else class="text-red-500">⚠️ Invalid release</div>
      </template>
    </draggable>

    <button @click="handleCreateRelease" class="bg-gray-200 whitespace-nowrap p-2 rounded opacity-50">+ Add release
    </button>
  </div>
  <!-- Toast (bottom-center) -->
  <transition name="fade">
    <div
        v-if="toast"
        class="fixed bottom-4 left-1/2 -translate-x-1/2 z-[9999] px-3 py-2 rounded-md shadow-lg
           bg-gray-900 text-white text-sm flex items-center gap-3"
        role="status"
        aria-live="polite"
    >
      <span class="whitespace-pre-wrap">{{ toast.msg }}</span>
      <button
          v-if="toast.undo"
          class="ml-2 px-2 py-1 rounded bg-white/10 hover:bg-white/20"
          @click="toast.undo?.(); toast=null"
      >
        Undo
      </button>
    </div>
  </transition>
  <Teleport to="body">
    <TeamCapacityChartModal
        v-if="showModal"
        :visible="showModal"
        :release="selectedRelease"
        :team="selectedTeam"
        :teamTitle="selectedTeamTitle"
        :plan="selectedPlan"
        :isTotal="isTotalModal"
        @close="showModal = false"
    />
  </Teleport>
  <Teleport to="body">
    <PiOverviewModal
        v-if="showPiModal && modalPi"
        :open="showPiModal"
        :pi-link="modalPi.link"
        :title="modalPi.title"
        :releases="releases"
        :get-effort="(r, link) => sumPiEffort(r, link)"
        :get-capacity="(r, teams) => sumPiCapacity(r, teams)"
        :get-shared-budget="(link) => getSharedBudget(link)"
        :get-historic="(link) => getHistoric(link)"
        :get-historic-breakdown="(link) => getHistoricBreakdown(link)"
        @close="showPiModal = false"
        @update:open="showPiModal = $event"
    />
  </Teleport>
</template>
<style>

.fade-enter-active, .fade-leave-active { transition: opacity .2s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
.bo-summary,
.epic-summary {
  cursor: grab;
}

.bo-summary:active,
.epic-summary:active {
  cursor: grabbing;
}
</style>



