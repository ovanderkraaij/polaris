<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRef, watch } from 'vue';
import type { Initiative, Release, ResourcePlan, Team } from '@/classes/businessObjects';
import { appColor } from '@/config/env';
import PiPlanningBacklog from '@/components/pi-planning/PiPlanningBacklog.vue';
import PiPlanningTeamRow from '@/components/pi-planning/PiPlanningTeamRow.vue';
import PiPlanningRoamBoard from '@/components/pi-planning/PiPlanningRoamBoard.vue';
import PiPlanningDependencyTimeline from '@/components/pi-planning/PiPlanningDependencyTimeline.vue';
import PiPlanningRemoteCursors from '@/components/pi-planning/PiPlanningRemoteCursors.vue';
import {
  PI_PLANNING_COLUMNS,
  DEFAULT_PI_COLUMN_WIDTH,
  MIN_PI_COLUMN_WIDTH,
  maxPiColumnWidth,
  DEFAULT_PI_BOARD_HEIGHT,
  MIN_PI_BOARD_HEIGHT,
  MAX_PI_BOARD_HEIGHT,
  DEFAULT_ROAM_INBOX_WIDTH,
  MIN_ROAM_INBOX_WIDTH,
  MAX_ROAM_INBOX_WIDTH,
  DEFAULT_ROAM_BOARD_HEIGHT,
  MIN_ROAM_BOARD_HEIGHT,
  MAX_ROAM_BOARD_HEIGHT,
  DEFAULT_PI_DEPS_TIMELINE_HEIGHT,
  MIN_PI_DEPS_TIMELINE_HEIGHT,
  MAX_PI_DEPS_TIMELINE_HEIGHT,
  DEFAULT_PI_DEPS_LABEL_WIDTH,
  MIN_PI_DEPS_LABEL_WIDTH,
  MAX_PI_DEPS_LABEL_WIDTH,
  DEFAULT_PI_DEPS_CHART_WIDTH,
  MIN_PI_DEPS_CHART_WIDTH,
  MAX_PI_DEPS_CHART_WIDTH,
  ensurePiPlanningState,
  usePiPlanningBoard,
  addTeamRisk,
  updateRiskText,
  removeRisk,
  setRiskRoam,
  addTeamObjective,
  updateObjectiveText,
  removeObjective,
  setResourceConfidence,
  teamDisplayLabel,
} from '@/composables/usePiPlanningBoard';
import type { PiPlanningObjectiveKind, PiPlanningRoamStatus } from '@/classes/businessObjects';
import {
  assignFrToTeamWeek,
  removeFrFromTeamSprint,
  setFrTeamWeekRange,
  setWeekEffortForTeam,
  getFrAssignmentsForTeam,
} from '@/composables/usePiPlanningSprintAssignments';
import {
  buildPiDependencyTimeline,
  collectPiFrCatalog,
  findFrBoInRelease,
} from '@/composables/usePiPlanningDependencies';
import { initialWeekEffortForModal } from '@/composables/usePiPlanningWeekEffort';
import {
  clearAllPiFrDependencyLines,
  clearPiDepTimelineLines,
  isPiFrDependencyLinesOn,
  isShowAllPiFrDependencies,
  repositionPiFrDependencyLines,
  schedulePiFrDependencyRedraw,
  setPiFrDependencyVisibility,
  setShowAllPiFrDependencies,
} from '@/composables/usePiPlanningDependencyLines';
import { parsePlanningSelectionKey } from '@/composables/usePlanningItems';
import {
  createDebouncedSectionSaver,
  DEFAULT_UI_LAYOUT,
  loadUiLayoutSection,
  type PiPlanningColumnId,
  type PiPlanningUiLayout,
  type PiPlanningSprintColumn1Mode,
} from '@/composables/useUiLayoutPrefs';
import type { FilterState } from '@/composables/useMultiFilter';
import debounce from 'lodash.debounce';
import throttle from 'lodash/throttle';
import { useStore } from '@/composables/useStore';
import {
  collabPresence,
  sendCollabPresence,
} from '@/composables/collab/useCollab';
import { usePiCollabDispatch } from '@/composables/collab/usePiCollabOps';
import type { CollabPresence } from '@/composables/collab/types';
import CollabPresenceAvatars from '@/components/CollabPresenceAvatars.vue';
import { samplePiCursorFromEvent, type PiCursorNorm } from '@/composables/collab/piCollabCursor';

const store = useStore();

const props = defineProps<{
  releases: Release[];
  resourcePlans: ResourcePlan[];
  filters: FilterState;
  tabActive?: boolean;
  teams: unknown[];
  resources: unknown[];
  productManagers: unknown[];
  allInitiatives: unknown[];
}>();

const emit = defineEmits<{
  'update-releases': [releases: Release[]];
  'update-bo': [payload: { issueKey: string; [key: string]: unknown }];
  'update-initiative': [initiative: Initiative];
}>();

const {
  focusRelease,
  resourcePlan,
  sprintColumns,
  planWeekColumns,
  planTeams,
} = usePiPlanningBoard(toRef(props, 'releases'), toRef(props, 'resourcePlans'));

const filteredPlanTeams = computed(() =>
  planTeams.value.filter((t) => layout.value.teamVisible?.[t.id] !== false),
);

function teamFilterLabel(team: Team): string {
  return String(team.abb || teamDisplayLabel(team) || team.id);
}

function isTeamFilterOn(teamId: string): boolean {
  return layout.value.teamVisible?.[teamId] !== false;
}

function toggleTeamFilter(teamId: string) {
  const visible = isTeamFilterOn(teamId);
  layout.value = {
    ...layout.value,
    teamVisible: { ...layout.value.teamVisible, [teamId]: !visible },
  };
}

const layout = ref<PiPlanningUiLayout>(
  loadUiLayoutSection('piPlanning') ?? { ...DEFAULT_UI_LAYOUT.piPlanning },
);
const saveLayout = createDebouncedSectionSaver('piPlanning');
const boardRef = ref<HTMLElement | null>(null);
const teamsPaneRef = ref<HTMLElement | null>(null);
const backlogScrollRef = ref<HTMLElement | null>(null);
let piPresenceTimer: ReturnType<typeof setInterval> | null = null;
let cursorSurfaceObserver: ResizeObserver | null = null;
const lastPiCursor = ref<PiCursorNorm | null>(null);
const lastPiPresenceExtra = ref<{ teamId?: string; focusFrKey?: string }>({});
const teamsScroll = ref({ left: 0, top: 0 });
const backlogScrollTop = ref(0);
const teamsContentSize = ref({ w: 1, h: 1 });
const backlogContentSize = ref({ w: 1, h: 1 });

const resizing = ref<{ columnId: PiPlanningColumnId; startX: number; startW: number } | null>(null);
const resizingBoardHeight = ref<{ startY: number; startH: number } | null>(null);
const resizingRoamInbox = ref<{ startX: number; startW: number } | null>(null);
const resizingRoamBoardHeight = ref<{ startY: number; startH: number } | null>(null);
const resizingDepsTimelineHeight = ref<{ startY: number; startH: number } | null>(null);
const resizingDepsLabelWidth = ref<{ startX: number; startW: number } | null>(null);
const resizingDepsChartWidth = ref<{ startX: number; startW: number } | null>(null);
const depsTimelineRef = ref<{ getChartInnerWidth: () => number } | null>(null);
const weekDropHover = ref<{ teamId: string; weekIdx: number } | null>(null);

type DistributionModalState = {
  frKey: string;
  teamId: string;
  issueKey: string;
  title: string;
  teamLabel: string;
  startWeekIdx: number;
  endWeekIdx: number;
  feTotal: number;
  beTotal: number;
  initialWeekEffort: ReturnType<typeof initialWeekEffortForModal>;
};

const distributionModal = ref<DistributionModalState | null>(null);

const focusReleaseId = computed(() => focusRelease.value?.id);
const { collabPiActive, dispatchPi } = usePiCollabDispatch(focusReleaseId);

const debouncedRiskTextOps = new Map<string, ReturnType<typeof debounce>>();
const debouncedObjectiveTextOps = new Map<string, ReturnType<typeof debounce>>();

/** Other users currently on a team row (PI tab). */
const teamPresenceMap = computed(() => {
  const map = new Map<string, CollabPresence[]>();
  for (const p of collabPresence.value) {
    if (p.tab !== '15' || !p.teamId || !p.username) continue;
    const list = map.get(p.teamId) || [];
    list.push(p);
    map.set(p.teamId, list);
  }
  return map;
});

function presenceOnTeam(teamId: string): CollabPresence[] {
  return (teamPresenceMap.value.get(teamId) || []).filter(
    (p) => p.username !== store.username,
  );
}

const remotePiCursors = computed(() =>
  collabPresence.value.filter(
    (p) =>
      p.tab === '15' &&
      p.username !== store.username &&
      p.cursorSurface &&
      p.cursorX != null &&
      p.cursorY != null,
  ),
);

function measureCursorSurfaces() {
  const pane = teamsPaneRef.value;
  const inner = pane?.querySelector('.min-w-max') as HTMLElement | null;
  if (pane && inner) {
    teamsContentSize.value = {
      w: Math.max(1, inner.scrollWidth),
      h: Math.max(1, inner.scrollHeight),
    };
  }
  const backlog = backlogScrollRef.value;
  if (backlog) {
    backlogContentSize.value = {
      w: Math.max(1, backlog.clientWidth),
      h: Math.max(1, backlog.scrollHeight),
    };
  }
}

const piPresenceOthers = computed(() =>
  collabPresence.value.filter(
    (p) => p.tab === '15' && p.username && p.username !== store.username,
  ),
);

const piState = computed(() =>
  ensurePiPlanningState(focusRelease.value, {
    preferredTeamId: planTeams.value[0]?.id,
  }),
);

const frCatalog = computed(() =>
  collectPiFrCatalog(
    focusRelease.value,
    piState.value.sprintByFr,
    props.filters,
  ),
);

const dependencyTimeline = computed(() =>
  buildPiDependencyTimeline(
    frCatalog.value,
    piState.value.sprintByFr,
    planTeams.value,
    piState.value.sprintIdxUnit,
  ),
);

const showAllDependencyLines = computed(() => isShowAllPiFrDependencies());

function scheduleDependencyLineRedraw() {
  nextTick(() => {
    schedulePiFrDependencyRedraw(frCatalog.value, piState.value.sprintByFr);
  });
}

const focusTitle = computed(() => focusRelease.value?.title ?? '—');
const planLabel = computed(() => resourcePlan.value?.name ?? 'No resource plan linked');

const rightColumnsVisible = computed(() =>
  PI_PLANNING_COLUMNS.some(
    (col) => col.id !== 'backlog' && layout.value.columnVisible[col.id] !== false,
  ),
);

function columnWidth(id: PiPlanningColumnId): number {
  return layout.value.columnWidths[id] ?? DEFAULT_PI_COLUMN_WIDTH[id] ?? 280;
}

function setColumnWidth(id: PiPlanningColumnId, width: number) {
  const w = Math.min(
    maxPiColumnWidth(id),
    Math.max(MIN_PI_COLUMN_WIDTH, Math.round(width)),
  );
  layout.value = {
    ...layout.value,
    columnWidths: { ...layout.value.columnWidths, [id]: w },
  };
}

function maxBoardHeightPx(): number {
  if (typeof window === 'undefined') return MAX_PI_BOARD_HEIGHT;
  // Leave room for tabs, toolbar, PI header, and optional ROAM/deps below.
  return Math.max(MIN_PI_BOARD_HEIGHT, Math.min(MAX_PI_BOARD_HEIGHT, window.innerHeight - 220));
}

function boardHeightPx(): number {
  return layout.value.boardHeight ?? DEFAULT_PI_BOARD_HEIGHT;
}

function setBoardHeight(height: number) {
  const h = Math.min(
    maxBoardHeightPx(),
    Math.max(MIN_PI_BOARD_HEIGHT, Math.round(height)),
  );
  layout.value = { ...layout.value, boardHeight: h };
}

function roamInboxWidthPx(): number {
  return layout.value.roamInboxWidth ?? DEFAULT_ROAM_INBOX_WIDTH;
}

function setRoamInboxWidth(width: number) {
  const w = Math.min(
    MAX_ROAM_INBOX_WIDTH,
    Math.max(MIN_ROAM_INBOX_WIDTH, Math.round(width)),
  );
  layout.value = { ...layout.value, roamInboxWidth: w };
}

function roamBoardHeightPx(): number {
  return layout.value.roamBoardHeight ?? DEFAULT_ROAM_BOARD_HEIGHT;
}

function setRoamBoardHeight(height: number) {
  const h = Math.min(
    MAX_ROAM_BOARD_HEIGHT,
    Math.max(MIN_ROAM_BOARD_HEIGHT, Math.round(height)),
  );
  layout.value = { ...layout.value, roamBoardHeight: h };
}

function depsTimelineHeightPx(): number {
  return layout.value.depsTimelineHeight ?? DEFAULT_PI_DEPS_TIMELINE_HEIGHT;
}

function setDepsTimelineHeight(height: number) {
  const h = Math.min(
    MAX_PI_DEPS_TIMELINE_HEIGHT,
    Math.max(MIN_PI_DEPS_TIMELINE_HEIGHT, Math.round(height)),
  );
  layout.value = { ...layout.value, depsTimelineHeight: h };
}

function onDepsTimelineResizeStart(e: MouseEvent) {
  e.preventDefault();
  resizingDepsTimelineHeight.value = { startY: e.clientY, startH: depsTimelineHeightPx() };
}

function depsTimelineLabelWidthPx(): number {
  return layout.value.depsTimelineLabelWidth ?? DEFAULT_PI_DEPS_LABEL_WIDTH;
}

function setDepsTimelineLabelWidth(width: number) {
  const w = Math.min(
    MAX_PI_DEPS_LABEL_WIDTH,
    Math.max(MIN_PI_DEPS_LABEL_WIDTH, Math.round(width)),
  );
  layout.value = { ...layout.value, depsTimelineLabelWidth: w };
}

function depsTimelineChartWidthPx(): number {
  return layout.value.depsTimelineChartWidth ?? DEFAULT_PI_DEPS_CHART_WIDTH;
}

function setDepsTimelineChartWidth(width: number) {
  const w = Math.min(
    MAX_PI_DEPS_CHART_WIDTH,
    Math.max(MIN_PI_DEPS_CHART_WIDTH, Math.round(width)),
  );
  layout.value = { ...layout.value, depsTimelineChartWidth: w };
}

function onDepsLabelResizeStart(e: MouseEvent) {
  e.preventDefault();
  resizingDepsLabelWidth.value = {
    startX: e.clientX,
    startW: depsTimelineLabelWidthPx(),
  };
}

function onDepsChartWidthResizeStart(e: MouseEvent) {
  e.preventDefault();
  const startW =
    depsTimelineRef.value?.getChartInnerWidth() ||
    depsTimelineChartWidthPx() ||
    MIN_PI_DEPS_CHART_WIDTH;
  resizingDepsChartWidth.value = { startX: e.clientX, startW };
}

function toggleColumn(id: PiPlanningColumnId) {
  const current = layout.value.columnVisible[id] !== false;
  layout.value = {
    ...layout.value,
    columnVisible: { ...layout.value.columnVisible, [id]: !current },
  };
}

function toggleTeamRoster(teamId: string) {
  const set = new Set(layout.value.expandedTeams);
  if (set.has(teamId)) set.delete(teamId);
  else set.add(teamId);
  layout.value = { ...layout.value, expandedTeams: [...set] };
}

function isTeamRosterExpanded(teamId: string): boolean {
  return layout.value.expandedTeams.includes(teamId);
}

function isSprintTeamCollapsed(teamId: string): boolean {
  return (layout.value.collapsedSprintTeams || []).includes(teamId);
}

function toggleSprintTeam(teamId: string) {
  const collapsed = new Set(layout.value.collapsedSprintTeams || []);
  if (collapsed.has(teamId)) collapsed.delete(teamId);
  else collapsed.add(teamId);
  layout.value = { ...layout.value, collapsedSprintTeams: [...collapsed] };
}

const sprintColumn1Mode = computed<PiPlanningSprintColumn1Mode>(
  () => layout.value.sprintColumn1Mode ?? 'themes',
);

function toggleSprintColumn1() {
  layout.value = {
    ...layout.value,
    sprintColumn1Mode: sprintColumn1Mode.value === 'themes' ? 'programs' : 'themes',
  };
}

const teamRowGridStyle = computed(() => {
  const cols: string[] = [];
  if (layout.value.columnVisible.team !== false) {
    cols.push(`${columnWidth('team')}px`);
  }
  if (layout.value.columnVisible.sprints !== false) {
    cols.push(`${columnWidth('sprints')}px`);
  }
  if (layout.value.columnVisible.objectives !== false) {
    cols.push(`${columnWidth('objectives')}px`);
  }
  if (layout.value.columnVisible.risks !== false) {
    cols.push(`${columnWidth('risks')}px`);
  }
  if (layout.value.columnVisible.confidence !== false) {
    cols.push(`${columnWidth('confidence')}px`);
  }
  return { gridTemplateColumns: cols.join(' ') };
});

const teamBoardMinWidthPx = computed(() => {
  let total = 0;
  if (layout.value.columnVisible.team !== false) total += columnWidth('team');
  if (layout.value.columnVisible.sprints !== false) total += columnWidth('sprints');
  if (layout.value.columnVisible.objectives !== false) total += columnWidth('objectives');
  if (layout.value.columnVisible.risks !== false) total += columnWidth('risks');
  if (layout.value.columnVisible.confidence !== false) total += columnWidth('confidence');
  return total;
});

function parseFrDrag(evt: DragEvent): {
  frKey: string;
  sourceTeamId?: string;
  startWeekIdx?: number;
  endWeekIdx?: number;
} | null {
  try {
    const raw =
      evt.dataTransfer?.getData('application/json') ||
      evt.dataTransfer?.getData('text/plain');
    if (!raw) return null;
    const payload = JSON.parse(raw);
    if (payload?.type === 'pi-sprint-fr' && payload.frKey) return payload;
    return null;
  } catch {
    return null;
  }
}

const throttledRowPresence = debounce(
  (teamId: string, focusFrKey?: string) => pushPiPresence({ teamId, focusFrKey }),
  400,
);

function onWeekDragOver(teamId: string, weekIdx: number, e: DragEvent) {
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
  weekDropHover.value = { teamId, weekIdx };
  throttledRowPresence(teamId);
}

function onWeekDragLeave() {
  weekDropHover.value = null;
}

function onWeekDrop(teamId: string, weekIdx: number, e: DragEvent) {
  e.preventDefault();
  weekDropHover.value = null;
  const payload = parseFrDrag(e);
  if (!payload) return;
  const state = ensurePiPlanningState(focusRelease.value, {
    preferredTeamId: planTeams.value[0]?.id,
  });
  if (assignFrToTeamWeek(state.sprintByFr, payload.frKey, teamId, weekIdx, {
    sourceTeamId: payload.sourceTeamId,
  })) {
    syncPiToParent();
    dispatchPi({
      type: 'pi.assignFr',
      frKey: payload.frKey,
      teamId,
      weekIdx,
      sourceTeamId: payload.sourceTeamId,
    });
    pushPiPresence({ teamId, focusFrKey: payload.frKey });
    scheduleDependencyLineRedraw();
  }
}

function onFrWeekRangeResize(
  frKey: string,
  teamId: string,
  startWeekIdx: number,
  endWeekIdx: number,
) {
  const state = ensurePiPlanningState(focusRelease.value, {
    preferredTeamId: planTeams.value[0]?.id,
  });
  if (setFrTeamWeekRange(state.sprintByFr, frKey, teamId, startWeekIdx, endWeekIdx, {
    clearWeekEffort: true,
  })) {
    syncPiToParent();
    dispatchPi({
      type: 'pi.setFrWeekRange',
      frKey,
      teamId,
      startWeekIdx,
      endWeekIdx,
      clearWeekEffort: true,
    });
    pushPiPresence({ teamId, focusFrKey: frKey });
    scheduleDependencyLineRedraw();
  }
}

function onOpenResourceDistribution(frKey: string, teamId: string) {
  const state = piState.value;
  const assignment = getFrAssignmentsForTeam(
    state.sprintByFr,
    frKey,
    teamId,
    state.sprintIdxUnit,
  );
  if (!assignment) return;
  const bo = findFrBoInRelease(focusRelease.value, frKey);
  if (!bo) return;
  const team = planTeams.value.find((t) => t.id === teamId);
  distributionModal.value = {
    frKey,
    teamId,
    issueKey: String(bo.issueKey || ''),
    title: String(bo.summary || bo.rTitle || bo.rSummary || bo.issueKey || ''),
    teamLabel: team ? teamDisplayLabel(team) : teamId,
    startWeekIdx: assignment.startWeekIdx,
    endWeekIdx: assignment.endWeekIdx,
    feTotal: Number(bo.bFrontEnd) || 0,
    beTotal: Number(bo.bBackEnd) || 0,
    initialWeekEffort: initialWeekEffortForModal(
      assignment,
      Number(bo.bFrontEnd) || 0,
      Number(bo.bBackEnd) || 0,
    ),
  };
}

function onSaveResourceDistribution(
  weekEffort: DistributionModalState['initialWeekEffort'] | null,
) {
  const modal = distributionModal.value;
  if (!modal) return;
  const state = ensurePiPlanningState(focusRelease.value, {
    preferredTeamId: planTeams.value[0]?.id,
  });
  if (setWeekEffortForTeam(state.sprintByFr, modal.frKey, modal.teamId, weekEffort ?? undefined)) {
    syncPiToParent();
    dispatchPi({
      type: 'pi.setWeekEffort',
      frKey: modal.frKey,
      teamId: modal.teamId,
      weekEffort: weekEffort ?? null,
    });
  }
  distributionModal.value = null;
}

function onCancelResourceDistribution() {
  distributionModal.value = null;
}

function clearFrFromSprint(frKey: string, teamId: string) {
  const state = ensurePiPlanningState(focusRelease.value, {
    preferredTeamId: planTeams.value[0]?.id,
  });
  removeFrFromTeamSprint(state.sprintByFr, frKey, teamId);
  syncPiToParent();
  dispatchPi({ type: 'pi.clearFr', frKey, teamId });
  scheduleDependencyLineRedraw();
}

function onResizeStart(columnId: PiPlanningColumnId, e: MouseEvent) {
  e.preventDefault();
  resizing.value = { columnId, startX: e.clientX, startW: columnWidth(columnId) };
}

function onBoardHeightResizeStart(e: MouseEvent) {
  e.preventDefault();
  resizingBoardHeight.value = { startY: e.clientY, startH: boardHeightPx() };
}

function onRoamInboxResizeStart(e: MouseEvent) {
  e.preventDefault();
  resizingRoamInbox.value = { startX: e.clientX, startW: roamInboxWidthPx() };
}

function onRoamBoardHeightResizeStart(e: MouseEvent) {
  e.preventDefault();
  resizingRoamBoardHeight.value = { startY: e.clientY, startH: roamBoardHeightPx() };
}

function onResizeMove(e: MouseEvent) {
  if (resizing.value) {
    const delta = e.clientX - resizing.value.startX;
    setColumnWidth(resizing.value.columnId, resizing.value.startW + delta);
    return;
  }
  if (resizingBoardHeight.value) {
    const delta = e.clientY - resizingBoardHeight.value.startY;
    setBoardHeight(resizingBoardHeight.value.startH + delta);
    return;
  }
  if (resizingRoamInbox.value) {
    const delta = e.clientX - resizingRoamInbox.value.startX;
    setRoamInboxWidth(resizingRoamInbox.value.startW + delta);
    return;
  }
  if (resizingRoamBoardHeight.value) {
    const delta = e.clientY - resizingRoamBoardHeight.value.startY;
    setRoamBoardHeight(resizingRoamBoardHeight.value.startH + delta);
    return;
  }
  if (resizingDepsTimelineHeight.value) {
    const delta = e.clientY - resizingDepsTimelineHeight.value.startY;
    setDepsTimelineHeight(resizingDepsTimelineHeight.value.startH + delta);
    return;
  }
  if (resizingDepsLabelWidth.value) {
    const delta = e.clientX - resizingDepsLabelWidth.value.startX;
    setDepsTimelineLabelWidth(resizingDepsLabelWidth.value.startW + delta);
    return;
  }
  if (resizingDepsChartWidth.value) {
    const delta = e.clientX - resizingDepsChartWidth.value.startX;
    setDepsTimelineChartWidth(resizingDepsChartWidth.value.startW + delta);
  }
}

function onResizeEnd() {
  resizing.value = null;
  resizingBoardHeight.value = null;
  resizingRoamInbox.value = null;
  resizingRoamBoardHeight.value = null;
  resizingDepsTimelineHeight.value = null;
  resizingDepsLabelWidth.value = null;
  resizingDepsChartWidth.value = null;
}

function syncPiToParent() {
  if (collabPiActive.value) return;
  emit('update-releases', [...props.releases]);
}

function pushPiPresence(
  extra?: { teamId?: string; focusFrKey?: string },
  opts?: { clearCursor?: boolean },
) {
  if (!collabPiActive.value) return;
  if (extra) {
    lastPiPresenceExtra.value = { ...lastPiPresenceExtra.value, ...extra };
  }
  const ctx = lastPiPresenceExtra.value;
  const team = ctx.teamId
    ? planTeams.value.find((t) => t.id === ctx.teamId)
    : undefined;
  const payload: Parameters<typeof sendCollabPresence>[0] = {
    tab: '15',
    releaseId: focusRelease.value?.id ? String(focusRelease.value.id) : undefined,
  };
  if (ctx.teamId) payload.teamId = ctx.teamId;
  if (team) payload.teamLabel = teamDisplayLabel(team);
  if (ctx.focusFrKey) payload.focusFrKey = ctx.focusFrKey;
  if (lastPiCursor.value) {
    payload.cursorX = lastPiCursor.value.x;
    payload.cursorY = lastPiCursor.value.y;
    payload.cursorSurface = lastPiCursor.value.surface;
    payload.cursorAt = Date.now();
  } else if (opts?.clearCursor) {
    payload.clearCursor = true;
  }
  sendCollabPresence(payload);
}

function clearPiCursor() {
  lastPiCursor.value = null;
  pushPiPresence(undefined, { clearCursor: true });
}

function onBoardMouseMove(e: MouseEvent) {
  if (!collabPiActive.value || props.tabActive === false) return;
  const sample = samplePiCursorFromEvent(e, {
    teamsPane: teamsPaneRef.value,
    backlogScroll: backlogScrollRef.value,
    teamsEnabled: rightColumnsVisible.value,
    backlogEnabled: layout.value.columnVisible.backlog !== false,
  });
  if (!sample) return;
  lastPiCursor.value = sample;
  throttledCursorPresence();
}

function onBacklogScroll() {
  if (!backlogScrollRef.value) return;
  backlogScrollTop.value = backlogScrollRef.value.scrollTop;
}

function onDocumentVisibilityChange() {
  if (document.visibilityState === 'hidden') {
    clearPiCursor();
  }
}

const throttledCursorPresence = throttle(() => pushPiPresence(), 50, { leading: true, trailing: true });

function onBacklogFrDragStart(payload: { frKey: string; epicLink: string; issueKey: string }) {
  pushPiPresence({ focusFrKey: payload.frKey });
}

function scheduleRiskTextOp(id: string, text: string) {
  if (!debouncedRiskTextOps.has(id)) {
    debouncedRiskTextOps.set(
      id,
      debounce((t: string) => dispatchPi({ type: 'pi.updateRisk', id, text: t }), 350),
    );
  }
  debouncedRiskTextOps.get(id)!(text);
}

function scheduleObjectiveTextOp(id: string, text: string) {
  if (!debouncedObjectiveTextOps.has(id)) {
    debouncedObjectiveTextOps.set(
      id,
      debounce((t: string) => dispatchPi({ type: 'pi.updateObjective', id, text: t }), 350),
    );
  }
  debouncedObjectiveTextOps.get(id)!(text);
}

function handleAddRisk(teamId: string) {
  const risk = addTeamRisk(piState.value, teamId);
  syncPiToParent();
  dispatchPi({
    type: 'pi.addRisk',
    id: risk.id,
    teamId,
    text: risk.text,
    roam: risk.roam ?? null,
  });
  pushPiPresence({ teamId });
}

function toggleRoamBoard() {
  layout.value = { ...layout.value, roamOpen: layout.value.roamOpen === false };
}

const roamBoardOpen = computed(() => layout.value.roamOpen !== false);

const depsTimelineOpen = computed(() => layout.value.depsOpen !== false);

function toggleDepsTimeline() {
  layout.value = { ...layout.value, depsOpen: layout.value.depsOpen === false };
}

function toggleShowAllDependencyLines() {
  setShowAllPiFrDependencies(!isShowAllPiFrDependencies());
  scheduleDependencyLineRedraw();
}

function handleToggleFrDependencies(frKey: string) {
  const entry = frCatalog.value.get(frKey);
  const bo = findFrBoInRelease(focusRelease.value, frKey);
  const next = !isPiFrDependencyLinesOn(frKey, bo?.dependency_visible ?? entry?.dependency_visible);
  setPiFrDependencyVisibility(frKey, next);
  const parsed = parsePlanningSelectionKey(frKey);
  emit('update-bo', { issueKey: parsed.issueKey, dependency_visible: next });
  scheduleDependencyLineRedraw();
}

function handleUpdateBo(payload: { issueKey: string; [key: string]: unknown }) {
  emit('update-bo', payload);
  if ('dependencies' in payload || 'dependency_visible' in payload) {
    scheduleDependencyLineRedraw();
  }
}

function handleUpdateRisk(teamId: string, id: string, text: string) {
  updateRiskText(piState.value, id, text);
  syncPiToParent();
  scheduleRiskTextOp(id, text);
  pushPiPresence({ teamId });
}

function handleRemoveRisk(_teamId: string, id: string) {
  removeRisk(piState.value, id);
  syncPiToParent();
  dispatchPi({ type: 'pi.removeRisk', id });
}

function handleSetRoam(riskId: string, roam: PiPlanningRoamStatus | null) {
  setRiskRoam(piState.value, riskId, roam);
  syncPiToParent();
  dispatchPi({ type: 'pi.setRoam', id: riskId, roam });
}

function handleAddObjective(teamId: string, kind: PiPlanningObjectiveKind) {
  const obj = addTeamObjective(piState.value, teamId, kind);
  syncPiToParent();
  dispatchPi({
    type: 'pi.addObjective',
    id: obj.id,
    teamId,
    kind,
    text: obj.text,
  });
  pushPiPresence({ teamId });
}

function handleUpdateObjective(teamId: string, id: string, text: string) {
  updateObjectiveText(piState.value, id, text);
  syncPiToParent();
  scheduleObjectiveTextOp(id, text);
  pushPiPresence({ teamId });
}

function handleRemoveObjective(_teamId: string, id: string) {
  removeObjective(piState.value, id);
  syncPiToParent();
  dispatchPi({ type: 'pi.removeObjective', id });
}

function handleSetConfidence(resourceId: string, vote: number) {
  setResourceConfidence(piState.value, resourceId, vote);
  syncPiToParent();
  dispatchPi({ type: 'pi.setConfidence', resourceId, vote });
}

watch(layout, (v) => {
  saveLayout(v);
  nextTick(measureCursorSurfaces);
}, { deep: true });

watch([filteredPlanTeams, focusReleaseId, rightColumnsVisible], () => {
  nextTick(measureCursorSurfaces);
});

watch(
  [frCatalog, () => piState.value.sprintByFr, () => props.tabActive],
  () => {
    if (props.tabActive === false) {
      clearAllPiFrDependencyLines();
      clearPiDepTimelineLines();
      return;
    }
    scheduleDependencyLineRedraw();
  },
  { deep: true },
);

watch(
  planTeams,
  (teams) => {
    if (!teams.length || layout.value.expandedTeams.length) return;
    layout.value = { ...layout.value, expandedTeams: teams.map((t) => t.id) };
  },
  { immediate: true },
);

onMounted(() => {
  window.addEventListener('mousemove', onResizeMove);
  window.addEventListener('mouseup', onResizeEnd);
  window.addEventListener('resize', measureCursorSurfaces);
  document.addEventListener('visibilitychange', onDocumentVisibilityChange);
  if (teamsPaneRef.value) {
    teamsPaneRef.value.scrollLeft = layout.value.scrollLeft;
  }
  nextTick(() => {
    measureCursorSurfaces();
    cursorSurfaceObserver = new ResizeObserver(() => measureCursorSurfaces());
    if (teamsPaneRef.value) cursorSurfaceObserver.observe(teamsPaneRef.value);
    if (backlogScrollRef.value) cursorSurfaceObserver.observe(backlogScrollRef.value);
  });
  scheduleDependencyLineRedraw();
  if (props.tabActive !== false) {
    pushPiPresence();
    piPresenceTimer = setInterval(() => pushPiPresence(), 8000);
  }
});

watch(
  () => props.tabActive,
  (active) => {
    if (active) {
      pushPiPresence();
      if (!piPresenceTimer) {
        piPresenceTimer = setInterval(() => pushPiPresence(), 8000);
      }
    } else {
      clearPiCursor();
      if (piPresenceTimer) {
        clearInterval(piPresenceTimer);
        piPresenceTimer = null;
      }
    }
  },
);

onBeforeUnmount(() => {
  if (piPresenceTimer) {
    clearInterval(piPresenceTimer);
    piPresenceTimer = null;
  }
  throttledCursorPresence.cancel();
  document.removeEventListener('visibilitychange', onDocumentVisibilityChange);
  window.removeEventListener('resize', measureCursorSurfaces);
  cursorSurfaceObserver?.disconnect();
  cursorSurfaceObserver = null;
  clearPiCursor();
  window.removeEventListener('mousemove', onResizeMove);
  window.removeEventListener('mouseup', onResizeEnd);
  if (teamsPaneRef.value) {
    layout.value = { ...layout.value, scrollLeft: teamsPaneRef.value.scrollLeft };
  }
  clearAllPiFrDependencyLines();
  saveLayout(layout.value);
});

function onTeamsPaneScroll() {
  if (!teamsPaneRef.value) return;
  teamsScroll.value = {
    left: teamsPaneRef.value.scrollLeft,
    top: teamsPaneRef.value.scrollTop,
  };
  layout.value = { ...layout.value, scrollLeft: teamsPaneRef.value.scrollLeft };
  repositionPiFrDependencyLines();
}
</script>

<template>
  <div class="pi-planning space-y-3">
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex items-center gap-2 min-w-0">
        <h2 class="text-lg font-bold text-gray-900 shrink-0">
          PI Planning · {{ focusTitle }}
        </h2>
        <CollabPresenceAvatars
            v-if="piPresenceOthers.length"
            :users="piPresenceOthers"
            :max-visible="8"
            stacked
        />
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span class="text-xs font-semibold uppercase tracking-wide text-gray-500 mr-1">Columns</span>
        <button
            v-for="col in PI_PLANNING_COLUMNS"
            :key="col.id"
            type="button"
            class="px-2.5 py-1 rounded-md text-xs font-medium border transition-colors"
            :class="layout.columnVisible[col.id] !== false
              ? 'text-white border-transparent'
              : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'"
            :style="layout.columnVisible[col.id] !== false ? { backgroundColor: appColor } : {}"
            @click="toggleColumn(col.id)"
        >
          {{ col.shortLabel }}
        </button>
        <button
            type="button"
            class="px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ml-1"
            :class="roamBoardOpen
              ? 'text-white border-transparent'
              : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'"
            :style="roamBoardOpen ? { backgroundColor: appColor } : {}"
            @click="toggleRoamBoard"
        >
          ROAM
        </button>
        <button
            type="button"
            class="px-2.5 py-1 rounded-md text-xs font-medium border transition-colors"
            :class="depsTimelineOpen
              ? 'text-white border-transparent'
              : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'"
            :style="depsTimelineOpen ? { backgroundColor: appColor } : {}"
            @click="toggleDepsTimeline"
        >
          Dependencies
        </button>
        <button
            type="button"
            class="p-1.5 rounded-md border border-gray-300 bg-white hover:bg-gray-50"
            v-tippy="'Show all dependency lines on sprint board'"
            @click="toggleShowAllDependencyLines"
        >
          <img
              :src="showAllDependencyLines ? '/images/dependency_on.png' : '/images/dependency_off.png'"
              alt=""
              class="w-4 h-4"
          />
        </button>
      </div>
    </header>

    <div
        v-if="!focusRelease"
        class="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
    >
      No release column found. Add a release in Roadmap Planning first.
    </div>

    <div
        v-else
        class="pi-board-area flex flex-col min-w-0"
    >
      <div
          ref="boardRef"
          class="pi-board group/board flex items-stretch gap-3 min-w-0 min-h-0 relative"
          :style="{ height: boardHeightPx() + 'px' }"
          @mousemove="onBoardMouseMove"
      >
      <!-- Left: universal backlog -->
      <section
          v-if="layout.columnVisible.backlog !== false"
          class="pi-column shrink-0 flex flex-col rounded-lg bg-gray-100 p-4 relative group/col h-full min-h-0"
          :style="{ width: columnWidth('backlog') + 'px', minWidth: MIN_PI_COLUMN_WIDTH + 'px' }"
      >
        <div
            class="absolute inset-y-0 -right-1 w-2 flex items-center justify-center opacity-0 group-hover/col:opacity-100 transition-opacity cursor-col-resize z-20 select-none"
            @mousedown.prevent="onResizeStart('backlog', $event)"
            aria-label="Resize backlog column"
        >
          <div class="h-8 w-[6px] rounded bg-gray-400/60" />
        </div>
        <header class="mb-3 shrink-0">
          <h3 class="text-sm font-bold text-gray-900">Backlog</h3>
        </header>
        <div
            ref="backlogScrollRef"
            class="flex-1 overflow-y-auto min-h-0 relative"
            @scroll.passive="onBacklogScroll"
        >
          <PiPlanningRemoteCursors
              surface="backlog"
              :cursors="remotePiCursors"
              :content-width="backlogContentSize.w"
              :content-height="backlogContentSize.h"
              :scroll-left="0"
              :scroll-top="backlogScrollTop"
          />
          <PiPlanningBacklog
              :release="focusRelease"
              :releases="releases"
              :filters="filters"
              :sprint-by-fr="piState.sprintByFr"
              :teams="teams"
              :resources="resources"
              :product-managers="productManagers"
              :all-initiatives="allInitiatives"
              @update-bo="handleUpdateBo"
              @update-initiative="emit('update-initiative', $event)"
              @fr-drag-start="onBacklogFrDragStart"
          />
        </div>
      </section>

      <!-- Right: one row per team -->
      <section
          v-if="rightColumnsVisible"
          class="pi-teams-pane flex-1 min-w-0 flex flex-col rounded-lg bg-gray-100 overflow-hidden h-full min-h-0 relative group/teamsplit"
      >
        <div
            v-if="layout.columnVisible.backlog !== false"
            class="absolute inset-y-0 -left-1.5 w-3 flex items-center justify-center opacity-40 hover:opacity-100 transition-opacity cursor-col-resize z-30 select-none"
            @mousedown.prevent="onResizeStart('backlog', $event)"
            aria-label="Resize backlog vs sprint board"
        >
          <div class="h-10 w-1 rounded-full bg-gray-500/70" />
        </div>
        <div
            id="pi-planning-teams"
            ref="teamsPaneRef"
            class="overflow-x-auto overflow-y-auto flex-1 min-h-0 h-full relative"
            @scroll.passive="onTeamsPaneScroll"
        >
          <PiPlanningRemoteCursors
              surface="teams"
              :cursors="remotePiCursors"
              :content-width="teamsContentSize.w"
              :content-height="teamsContentSize.h"
              :scroll-left="teamsScroll.left"
              :scroll-top="teamsScroll.top"
          />
          <div class="min-w-max" :style="{ minWidth: teamBoardMinWidthPx + 'px' }">
            <header
                class="pi-team-header grid sticky top-0 z-10 bg-gray-200 border-b border-gray-300 text-xs font-bold text-gray-700 uppercase tracking-wide"
                :style="teamRowGridStyle"
            >
              <div
                  v-if="layout.columnVisible.team !== false"
                  class="px-3 py-2 border-r border-gray-300 relative group/col"
              >
                Team
                <div
                    class="absolute inset-y-0 -right-1 w-2 flex items-center justify-center opacity-0 group-hover/col:opacity-100 transition-opacity cursor-col-resize z-20 select-none"
                    @mousedown.prevent="onResizeStart('team', $event)"
                    aria-label="Resize team column"
                >
                  <div class="h-6 w-[5px] rounded bg-gray-400/60" />
                </div>
              </div>
              <div
                  v-if="layout.columnVisible.sprints !== false"
                  class="px-3 py-2 border-r border-gray-300 flex items-center justify-between gap-2 min-w-0 relative group/col"
              >
                <span class="shrink-0">Sprint</span>
                <div
                    v-if="planTeams.length"
                    class="flex flex-wrap items-center justify-end gap-1 min-w-0 ml-auto"
                >
                  <span class="text-[10px] font-semibold uppercase tracking-wide text-gray-500 shrink-0">
                    Teams
                  </span>
                  <button
                      v-for="team in planTeams"
                      :key="'team-filter-' + team.id"
                      type="button"
                      class="px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors shrink-0"
                      :class="isTeamFilterOn(team.id)
                        ? 'bg-gray-600 text-white border-transparent'
                        : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'"
                      :title="teamDisplayLabel(team)"
                      @click="toggleTeamFilter(team.id)"
                  >
                    {{ teamFilterLabel(team) }}
                  </button>
                </div>
                <div
                    class="absolute inset-y-0 -right-1 w-3 flex items-center justify-center opacity-40 hover:opacity-100 transition-opacity cursor-col-resize z-20 select-none"
                    @mousedown.prevent="onResizeStart('sprints', $event)"
                    aria-label="Resize sprint column"
                >
                  <div class="h-8 w-1 rounded-full bg-gray-500/70" />
                </div>
              </div>
              <div
                  v-if="layout.columnVisible.objectives !== false"
                  class="px-3 py-2 border-r border-gray-300 relative group/col"
              >
                Commitments
                <div
                    class="absolute inset-y-0 -right-1 w-2 flex items-center justify-center opacity-0 group-hover/col:opacity-100 transition-opacity cursor-col-resize z-20 select-none"
                    @mousedown.prevent="onResizeStart('objectives', $event)"
                    aria-label="Resize commitments column"
                >
                  <div class="h-6 w-[5px] rounded bg-gray-400/60" />
                </div>
              </div>
              <div
                  v-if="layout.columnVisible.risks !== false"
                  class="px-3 py-2 border-r border-gray-300 relative group/col"
              >
                Risks
                <div
                    class="absolute inset-y-0 -right-1 w-2 flex items-center justify-center opacity-0 group-hover/col:opacity-100 transition-opacity cursor-col-resize z-20 select-none"
                    @mousedown.prevent="onResizeStart('risks', $event)"
                    aria-label="Resize risks column"
                >
                  <div class="h-6 w-[5px] rounded bg-gray-400/60" />
                </div>
              </div>
              <div
                  v-if="layout.columnVisible.confidence !== false"
                  class="px-3 py-2 relative group/col"
              >
                Vote
                <div
                    class="absolute inset-y-0 -right-1 w-2 flex items-center justify-center opacity-0 group-hover/col:opacity-100 transition-opacity cursor-col-resize z-20 select-none"
                    @mousedown.prevent="onResizeStart('confidence', $event)"
                    aria-label="Resize vote column"
                >
                  <div class="h-6 w-[5px] rounded bg-gray-400/60" />
                </div>
              </div>
            </header>

            <template v-if="planWeekColumns.length && filteredPlanTeams.length">
              <PiPlanningTeamRow
                  v-for="team in filteredPlanTeams"
                  :key="team.id"
                  :team="team"
                  :release="focusRelease!"
                  :resource-plan="resourcePlan"
                  :sprint-columns="sprintColumns"
                  :plan-weeks="planWeekColumns"
                  :sprint-by-fr="piState.sprintByFr"
                  :sprint-idx-unit="piState.sprintIdxUnit"
                  :pi-state="piState"
                  :drop-hover="weekDropHover"
                  :collapsed="isSprintTeamCollapsed(team.id)"
                  :column1-mode="sprintColumn1Mode"
                  :column-visible="layout.columnVisible"
                  :grid-style="teamRowGridStyle"
                  :roster-expanded="isTeamRosterExpanded(team.id)"
                  :presence-others="presenceOnTeam(team.id)"
                  @toggle-roster="toggleTeamRoster(team.id)"
                  @toggle-collapse="toggleSprintTeam(team.id)"
                  @toggle-column1="toggleSprintColumn1"
                  @drag-over="onWeekDragOver"
                  @drag-leave="onWeekDragLeave"
                  @drop="onWeekDrop"
                  @resize-week-range="onFrWeekRangeResize"
                  @open-distribution="onOpenResourceDistribution"
                  @clear-fr="clearFrFromSprint"
                  @toggle-fr-dependencies="handleToggleFrDependencies"
                  @add-risk="handleAddRisk"
                  @update-risk="handleUpdateRisk"
                  @remove-risk="handleRemoveRisk"
                  @add-objective="handleAddObjective"
                  @update-objective="handleUpdateObjective"
                  @remove-objective="handleRemoveObjective"
                  @set-confidence="handleSetConfidence"
              />
            </template>
            <p v-else-if="sprintColumns.length && planTeams.length" class="text-sm text-gray-500 italic px-4 py-6">
              No teams selected. Use the team filters in the Sprint column header.
            </p>
            <p v-else class="text-sm text-gray-500 italic px-4 py-6">
              Link a resource plan with teams and sprint weeks to {{ focusTitle }} on Capacity.
            </p>
          </div>
        </div>
      </section>

      <div
          v-if="rightColumnsVisible"
          class="absolute inset-x-0 bottom-0 h-2.5 flex items-center justify-center cursor-row-resize select-none z-30 opacity-50 hover:opacity-100 transition-opacity"
          @mousedown.prevent="onBoardHeightResizeStart"
          aria-label="Resize sprint board height"
      >
        <div class="w-16 h-1 rounded-full bg-gray-500/60 group-hover/board:bg-gray-600/80" />
      </div>
      </div>
    </div>

    <PiPlanningRoamBoard
        v-if="focusRelease && roamBoardOpen"
        :pi-state="piState"
        :plan-teams="planTeams"
        :inbox-width="roamInboxWidthPx()"
        :board-height="roamBoardHeightPx()"
        :min-inbox-width="MIN_ROAM_INBOX_WIDTH"
        @set-roam="handleSetRoam"
        @resize-inbox-start="onRoamInboxResizeStart"
        @resize-height-start="onRoamBoardHeightResizeStart"
    />

    <section
        v-if="focusRelease && depsTimelineOpen"
        class="pi-deps-section flex flex-col min-h-0 rounded-lg overflow-hidden"
        :style="{ height: depsTimelineHeightPx() + 'px' }"
    >
      <div
          class="h-2 flex items-center justify-center cursor-row-resize select-none group/deps-resize shrink-0"
          @mousedown.prevent="onDepsTimelineResizeStart"
          aria-label="Resize dependency timeline height"
      >
        <div class="w-12 h-1 rounded bg-gray-400/40 group-hover/deps-resize:bg-gray-400/70 transition-colors" />
      </div>
      <div class="flex-1 min-h-0 overflow-hidden">
        <PiPlanningDependencyTimeline
            ref="depsTimelineRef"
            :rows="dependencyTimeline.rows"
            :edges="dependencyTimeline.edges"
            :sprint-columns="sprintColumns"
            :plan-weeks="planWeekColumns"
            :label-width="depsTimelineLabelWidthPx()"
            :chart-width="depsTimelineChartWidthPx()"
            @resize-label-start="onDepsLabelResizeStart"
            @resize-chart-start="onDepsChartWidthResizeStart"
        />
      </div>
    </section>

    <PiPlanningResourceDistributionModal
        v-if="distributionModal"
        :issue-key="distributionModal.issueKey"
        :title="distributionModal.title"
        :team-label="distributionModal.teamLabel"
        :start-week-idx="distributionModal.startWeekIdx"
        :end-week-idx="distributionModal.endWeekIdx"
        :fe-total="distributionModal.feTotal"
        :be-total="distributionModal.beTotal"
        :plan-weeks="planWeekColumns"
        :initial-week-effort="distributionModal.initialWeekEffort"
        @save="onSaveResourceDistribution"
        @cancel="onCancelResourceDistribution"
    />
  </div>
</template>

<style scoped>
.pi-board {
  align-items: stretch;
}
</style>
