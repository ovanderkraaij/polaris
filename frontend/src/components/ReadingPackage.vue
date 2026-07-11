<script lang="ts" setup>
/* ============================================================
 * 1) Imports & Types
 * ========================================================== */
import {computed, onBeforeUnmount, onMounted, reactive, ref, watch} from 'vue';
import type {BusinessObjective, Initiative, Release} from '@/classes/businessObjects';
// Shared capacity utilities
import {
  barFillClass as barFillShared,
  beCapacity as beCapacityPlan,
  calculateTeamBugReservation,
  calculateTeamMiscReservation,
  feCapacity as feCapacityPlan,
  findPlanForRelease,
  fmtH as fmtHShared,
  getVisibleWeeks,
  pct as pctShared,
  type ReleaseLike,
  type ResourcePlan,
} from '@/composables/useCapacity';
import { trackerIssueUrl } from '@/config/env';

/* ============================================================
 * 2) Props & Emits (BoardTabs contract)
 * ========================================================== */
const props = defineProps<{
  releases: Release[],
  releaseId?: string,
  teams?: any[],
  resources?: any[],
  resourcePlans?: any[],
  productManagers?: any[],
  filters?: any,
}>();

const emit = defineEmits<{
  (e: 'update:releaseId', value: string): void
  (e: 'update-initiative', value: Initiative): void
  (e: 'update-releases', value: Release[]): void
  (e: 'interface-ready'): void
}>();

/* ============================================================
 * 3) Constants
 * ========================================================== */
const UNASSIGNED = 'UNASSIGNED' as const;
const ICONS = {
  pi: '/images/product_initiative.png',
  initiative: '/images/initiative.png',
  bo: '/images/new_feature.png',
  issue: '/images/task.png',
  epic: '/images/epic.png',
} as const;

/* ============================================================
 * 4) State
 * ========================================================== */
const selectedReleaseId = ref<string>('');

// Team toolbar per-team assignment state
type AssignState = {
  initId?: string;
  mode: 'bo' | 'tickets';
  boKey?: string;
  ticketKey?: string;
  initQuery?: string;
  boQuery?: string;
  ticketQuery?: string;
  openInit?: boolean;
  openBo?: boolean;
  openTicket?: boolean;
  kIndexInit?: number;
  kIndexBo?: number;
  kIndexTicket?: number;
};
const assignState = reactive<Record<string, AssignState>>({});

// Add-by-key draft (per team)
const addKeyDraft = reactive<Record<string, string>>({});

// Flash message (tiny toast)
const flashMessage = ref<string>('');

// Drag & drop state (PI card)
const dragging = ref<{ team: string; initId: string } | null>(null);
const dropOverTeam = ref<string | null>(null);

/* ============================================================
 * 5) Computed (release, team buckets)
 * ========================================================== */
(function initSelectedRelease() {
  const firstId = props.releases?.[0]?.id ?? '';
  const fromProp = props.releaseId || '';
  let fromStorage = '';
  try {
    fromStorage = localStorage.getItem('readingPackage.lastReleaseId') || '';
  } catch {
  }
  selectedReleaseId.value = fromProp || fromStorage || firstId;
})();

watch(() => props.releaseId, v => {
  if (v && v !== selectedReleaseId.value) selectedReleaseId.value = v;
});

watch(selectedReleaseId, id => {
  if (!id) return;
  emit('update:releaseId', id);
  try {
    localStorage.setItem('readingPackage.lastReleaseId', id);
  } catch {
  }
});

const release = computed<Release | undefined>(() =>
    props.releases.find(r => r.id === selectedReleaseId.value)
);

const teamBuckets = computed(() => {
  const buckets: Record<string, Initiative[]> = {};
  const inits = release.value?.initiatives ?? [];

  inits.forEach(init => {
    const tms: string[] =
        Array.isArray((init as any).teams) && (init as any).teams.length > 0
            ? (init as any).teams
            : [UNASSIGNED];
    tms.forEach(abb => {
      (buckets[abb] ||= []).push(init);
    });
  });

  Object.values(buckets).forEach(list => {
    list.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
  });

  const orderedKeys = Object.keys(buckets).sort((a, b) => {
    if (a === UNASSIGNED && b !== UNASSIGNED) return 1;
    if (b === UNASSIGNED && a !== UNASSIGNED) return -1;
    return a.localeCompare(b);
  });

  return {buckets, orderedKeys};
});

/* ============================================================
 * 6) Lifecycle
 * ========================================================== */
onMounted(() => emit('interface-ready'));

/* ============================================================
 * 7) Generic Helpers (clone, labels, links, status)
 * ========================================================== */
function safeClone<T>(obj: T): T {
  try {
    return structuredClone(obj);
  } catch {
    return JSON.parse(JSON.stringify(obj as any));
  }
}

function jiraHref(key?: string) {
  if (!key) return undefined;
  return trackerIssueUrl(key);
}

function statusLozengeClass(status: string) {
  const s = (status || '').toLowerCase();
  if (s.includes('todo') || s.includes('to do')) return 'bg-slate-50 border-slate-300 text-slate-700';
  if (s.includes('in progress')) return 'bg-blue-50 border-blue-200 text-blue-700';
  if (s.includes('blocked')) return 'bg-rose-50 border-rose-200 text-rose-700';
  if (s.includes('done') || s.includes('resolved') || s.includes('closed')) return 'bg-emerald-50 border-emerald-200 text-emerald-700';
  return 'bg-slate-50 border-slate-300 text-slate-700';
}

function truncateTitle(s?: string, max = 60) {
  if (!s) return '';
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

function initiativeKind(i: Initiative): 'pi' | 'initiative' {
  return i.jiraType === 'Initiative' ? 'initiative' : 'pi';
}

function teamDisplayLabel(teamAbb: string) {
  if (teamAbb === UNASSIGNED) return 'Unassigned';
  const plan = currentPlanForSelectedRelease();
  const t = plan
      ? (plan.teams || []).find((x: any) =>
          x?.abb === teamAbb || x?.value === teamAbb || x?.name === teamAbb || x?.label === teamAbb
      )
      : undefined;
  return t?.label || t?.name || t?.abb || t?.value || teamAbb;
}

function planTeamKey(teamAbb: string) {
  const plan = currentPlanForSelectedRelease();
  if (!plan) return teamAbb;

  const t = (plan.teams || []).find((x: any) =>
      x?.abb === teamAbb ||
      x?.name === teamAbb ||
      x?.value === teamAbb ||
      x?.label === teamAbb        // <- important for your data
  );
  // Prefer a stable key we can pass back into the capacity functions:
  return t?.abb ?? t?.name ?? t?.value ?? t?.label ?? teamAbb;
}

/* ============================================================
 * 8) Selection Logic (BOs & Tickets) + Estimates & Notes
 *      (Declared BEFORE seeding helpers & watchers to avoid hoisting issues)
 * ========================================================== */
type SelectionKey = `${string}::${string}::${string}`;
const boSelections = reactive<Record<SelectionKey, Set<string>>>({});
// Keyed by `${releaseId}::${team}::${initiativeId}::${boKey}` -> Set(ticketLink)
const teamTicketSelections: Record<string, Set<string>> = reactive({});
const ticketSelections = reactive<Record<SelectionKey, Record<string, Set<string>>>>({});
const epicEstimates = reactive<Record<string, { fe?: number; be?: number }>>({});

function selKey(teamAbb: string, initId: string): SelectionKey {
  return `${selectedReleaseId.value}::${teamAbb}::${initId}`;
}

// 🔧 Canonical key for per-team ticket selection sets
function ticketSelKey(releaseId: string, teamAbb: string, initId: string, boKey: string) {
  return `${releaseId}::${teamAbb}::${initId}::${boKey}`;
}

function ensureBoKey(key: SelectionKey) {
  if (!boSelections[key]) boSelections[key] = new Set<string>();
}

function ensureTicketKey(key: SelectionKey, boKey: string) {
  if (!ticketSelections[key]) ticketSelections[key] = {};
  if (!ticketSelections[key][boKey]) ticketSelections[key][boKey] = new Set<string>();
}

// After: always use ticketSelKey(...) so read/write match
function ensureTicketSelSet(teamAbb: string, initId: string, boKey: string): Set<string> {
  const k = ticketSelKey(selectedReleaseId.value, teamAbb, initId, boKey);
  if (!teamTicketSelections[k]) teamTicketSelections[k] = new Set<string>();
  return teamTicketSelections[k];
}

function boSort(a: BusinessObjective, b: BusinessObjective) {
  const mvA = a.marketValue ?? 0, mvB = b.marketValue ?? 0;
  if (mvB !== mvA) return mvB - mvA;
  return (a.issueKey || '').localeCompare(b.issueKey || '');
}

function boAvailableFor(init: Initiative): BusinessObjective[] {
  const bos = (init as any).businessObjectives;
  if (Array.isArray(bos) && bos.length) return bos.slice(); // clone for reactivity

  // Legacy/fallback
  const legacy = (init as any).linkedBOs;
  return Array.isArray(legacy) ? legacy.slice() : [];
}

function isBoSelected(teamAbb: string, init: Initiative, bo: BusinessObjective) {
  const key = selKey(teamAbb, init.id);
  const set = boSelections[key];
  return !!set && set.has(bo.issueKey);
}

function teamBoSelected(teamAbb: string) {
  const s = ensureAssignState(teamAbb);
  if (!s.initId) return [];
  const init = assignedInit(teamAbb);
  if (!init) return [];
  const key = selKey(teamAbb, s.initId);
  const set = boSelections[key] || new Set<string>();
  return boAvailableFor(init).filter(b => set.has(b.issueKey));
}

function teamBoHidden(teamAbb: string) {
  const s = ensureAssignState(teamAbb);
  if (!s.initId) return [];
  const init = assignedInit(teamAbb);
  if (!init) return [];
  const selected = new Set(teamBoSelected(teamAbb).map(b => b.issueKey));
  return boAvailableFor(init).filter(b => !selected.has(b.issueKey));
}

// Tickets (selected per team+init+bo)
function selectedTicketsForBO(teamAbb: string, init: Initiative, bo: BusinessObjective): any[] {
  const allTickets = Array.isArray((init as any).tickets) ? (init as any).tickets : [];
  return allTickets.filter(t => isTicketSelected(teamAbb, init, bo, t));
}

function firstSelectedTicketForBO(teamAbb: string, init: Initiative, bo: BusinessObjective) {
  return selectedTicketsForBO(teamAbb, init, bo)[0];
}

function remainingSelectedTicketsForBO(teamAbb: string, init: Initiative, bo: BusinessObjective) {
  const arr = selectedTicketsForBO(teamAbb, init, bo);
  return arr.slice(1);
}

function teamAssignableTickets(teamAbb: string) {
  const s = ensureAssignState(teamAbb);
  if (!s.initId || !s.boKey) return [];
  const init = (release.value?.initiatives || []).find(i => i.id === s.initId);
  if (!init) return [];
  const selectedLinks = selectedTicketsForBO(teamAbb, init, {issueKey: s.boKey} as any).map(t => t.link);
  return (init as any).tickets?.filter((t: any) => !selectedLinks.includes(t.link)) || [];
}

// Toggle (remove) a ticket from the BO for this team; also unlinks the BO from the ticket
function toggleTicket(teamAbb: string, init: Initiative, bo: BusinessObjective, t: any) {
  const r = release.value;
  if (!r) return;

  const tickets = Array.isArray(init.tickets) ? init.tickets : [];
  const idx = tickets.findIndex(x => x.link === t.link);
  if (idx === -1) return;

  // Unlink this BO from the ticket
  const prevLinked = new Set<string>(Array.isArray(tickets[idx].linkedBOs) ? tickets[idx].linkedBOs : []);
  prevLinked.delete(bo.issueKey);

  const updated = {
    ...tickets[idx],
    linkedBOs: Array.from(prevLinked),
    deliveredInRelease: prevLinked.size > 0,
  };

  // Replace ticket immutably on the initiative
  const nextTickets = tickets.slice();
  nextTickets[idx] = updated;
  const updatedInit = {...init, tickets: nextTickets};

  // Persist via parent
  replaceInitiativeAndEmitRelease(updatedInit);

  // Keep local selection mirrors in sync
  const selKeyStr = ticketSelKey(selectedReleaseId.value, teamAbb, init.id, bo.issueKey);
  if (teamTicketSelections[selKeyStr]) {
    teamTicketSelections[selKeyStr].delete(t.link);
  }

  const boKey = selKey(teamAbb, init.id); // SelectionKey for this (team, init)
  if (ticketSelections[boKey]?.[bo.issueKey]) {
    ticketSelections[boKey][bo.issueKey].delete(t.link);
  }

  // Tiny toast
  flashMessage.value = `Removed ${t.link} from ${bo.issueKey}`;
  setTimeout(() => (flashMessage.value = ''), 2500);
}

// Estimates & notes
function epiKey(rid: string, teamAbb: string, initId: string, boKey: string, ticketKey: string) {
  return `${rid}::${teamAbb}::${initId}::${boKey}::${ticketKey}`;
}

function ensureEstObj(rid: string, teamAbb: string, initId: string, boKey: string, ticketKey: string) {
  const k = epiKey(rid, teamAbb, initId, boKey, ticketKey);
  return (epicEstimates[k] ||= {fe: undefined, be: undefined});
}

function depsForTicket(t: any): string[] {
  return Array.isArray(t?.dependencies) ? t.dependencies : [];
}

function getTeamNote(ticket: any, teamAbb: string): string {
  return (ticket?.teamNotes && ticket.teamNotes[teamAbb]) || '';
}

function setTeamNote(ticket: any, teamAbb: string, val: string) {
  if (!ticket.teamNotes) ticket.teamNotes = {};
  ticket.teamNotes[teamAbb] = val;
  const init = release.value?.initiatives.find(i => (i as any).tickets?.some((tt: any) => tt === ticket));
  if (init) applyInitiativeChange(init.id, (copy) => copy);
}

function getTeamEstimates(ticket: any, teamAbb: string): { fe?: number; be?: number } {
  if (!ticket.teamEstimates) ticket.teamEstimates = {};
  if (!ticket.teamEstimates[teamAbb]) ticket.teamEstimates[teamAbb] = {fe: undefined, be: undefined};
  return ticket.teamEstimates[teamAbb];
}

function getTeamEstimate(ticket: any, teamAbb: string, side: 'fe' | 'be'): number {
  const obj = getTeamEstimates(ticket, teamAbb);
  return Number(obj?.[side] ?? 0);
}

function setTeamEstimate(ticket: any, teamAbb: string, side: 'fe' | 'be', val: number) {
  const obj = getTeamEstimates(ticket, teamAbb);
  obj[side] = Number.isFinite(val) ? val : 0;

  // persist by emitting the initiative update (same pattern as setTeamNote)
  const init = release.value?.initiatives.find(i => (i as any).tickets?.some((tt: any) => tt === ticket));
  if (init) applyInitiativeChange(init.id, (copy) => copy);
}

function onEditEstimate(ticket: any, teamAbb: string, side: 'fe' | 'be', ev: Event) {
  const v = Number((ev.target as HTMLInputElement).value);
  setTeamEstimate(ticket, teamAbb, side, v);
}

// Sum FE/BE from per-ticket, per-team estimates
function _sumEstimates(teamAbb: string, side: 'fe' | 'be'): number {
  let sum = 0;
  for (const t of _iterSelectedTicketsForTeam(teamAbb)) {
    const raw = t?.teamEstimates?.[teamAbb]?.[side] ?? 0;
    const n = Number(raw);
    if (Number.isFinite(n)) sum += n;
  }
  return sum;
}

function _sumTeamEstimatesFromTickets(teamAbb: string, side: 'fe' | 'be'): number {
  let sum = 0;
  for (const t of _iterSelectedTicketsForTeam(teamAbb)) {
    const est = getTeamEstimates(t as any, teamAbb)?.[side];
    const v = Number(est ?? 0);
    if (Number.isFinite(v)) sum += v;
  }
  return sum;
}

function filterBOsForView(bos: BO[], opts: { includeClosed: boolean }) {
  // If you have status on the object, filter by it.
  // If not, include all and rely on visual status chips (this matches your note).
  return opts.includeClosed ? bos : bos.filter(b => (b as any).status !== 'Done'); // example
}

// ----- Dependencies UI (compact multi-line w/ +N more) -----
const MAX_DEP_CHIPS = 4;
const DEP_UI = { MAX_CHIPS: 6, MAX_LINES_PX: 38 }; // ~2 lines incl. gaps; tweak to taste

function formatDep(d: any): string {
  // We only have keys right now; if later you add issuetype/status, show it here.
  if (typeof d === 'string') return d;
  const key  = d?.key || d?.link || d?.issueKey || '';
  const type = d?.type || d?.issuetype || d?.issueType || '';
  return type ? `${key} ${type}` : key;
}

function depsLimitedForTicket(t: any, max = DEP_UI.MAX_CHIPS) {
  const all = depsForTicket(t) || [];
  const visible = all.slice(0, max);
  const hidden = Math.max(0, all.length - visible.length);
  return { visible, hidden, all };
}

function depLabel(d: any): string {
  // d can be either a string like "PROJ-123" or an object { key, issueType }
  if (!d) return '';
  if (typeof d === 'string') return d;
  const key = d.key || d.link || d.id || '';
  const type = d.issueType || d.type || '';
  return type ? `${key} (${type})` : key;
}

/** Split visible/hidden deps for a ticket */
function depsDisplay(ticket: any) {
  const deps = depsForTicket(ticket); // existing helper you have
  const arr = Array.isArray(deps) ? deps.slice() : [];
  const visible = arr.slice(0, MAX_DEP_CHIPS);
  const hiddenCount = Math.max(0, arr.length - visible.length);
  return { visible, hiddenCount };
}

/* ============================================================
 * 9) BO Seeding & Persistence Helpers
 * ========================================================== */
/** Does any team still have this BO selected for the initiative? */
function anyTeamHasBoSelected(initId: string, issueKey: string): boolean {
  const teams = teamBuckets.value?.orderedKeys || [];
  for (const teamAbb of teams) {
    const key = selKey(teamAbb, initId);
    if (boSelections[key]?.has(issueKey)) return true;
  }
  return false;
}

/** Set deliveredInRelease on initiative’s BO and emit update-initiative */
function setBoDeliveredFlag(init: Initiative, boKey: string, delivered: boolean) {
  const bos = Array.isArray(init.businessObjectives) ? init.businessObjectives.map(b => ({...b})) : [];
  const idx = bos.findIndex(b => b.issueKey === boKey);
  if (idx === -1) return;
  bos[idx] = {...bos[idx], deliveredInRelease: delivered};
  replaceInitiativeAndEmitRelease({...init, businessObjectives: bos});
}


/** Seed selections from data (BOs with deliveredInRelease = true) & auto-select single PI per team */
function initializeBoSelectionsFromData() {
  const buckets = teamBuckets.value?.buckets || {};
  const ordered = teamBuckets.value?.orderedKeys || [];

  for (const teamAbb of ordered) {
    const list = buckets[teamAbb] || [];

    // Auto-select the single PI/I for this team in the toolbar
    if (list.length === 1) {
      const s = ensureAssignState(teamAbb);
      if (!s.initId) s.initId = list[0].id;
    }

    for (const init of list) {
      const bos = boAvailableFor(init);
      if (!Array.isArray(bos)) continue;
      const key = selKey(teamAbb, init.id);
      for (const bo of bos) {
        if ((bo as any).deliveredInRelease === true) {
          ensureBoKey(key);
          boSelections[key].add(bo.issueKey);
        }
      }
    }
  }
}

// Is this ticket already selected for *any* BO in this team (for this initiative)?
function isTicketAlreadySelectedInTeam(teamAbb: string, initId: string, ticketLink: string): boolean {
  const prefix = `${selectedReleaseId.value}::${teamAbb}::${initId}::`; // note trailing :: to scope to BO-keyed entries
  return Object.keys(teamTicketSelections).some(k =>
      k.startsWith(prefix) && teamTicketSelections[k]?.has?.(ticketLink)
  );
}

/* ============================================================
 * 10) Promote/Demote BO (updates local selection + persists flag)
 * ========================================================== */
function promoteBo(teamAbb: string, bo: BusinessObjective) {
  const r = release.value;
  if (!r) return;
  const init = r.initiatives.find(i => i.id === ensureAssignState(teamAbb).initId);
  if (!init) return;

  setBoDeliveredFlag(init, bo.issueKey, true);

  // ✅ fix: pass a SelectionKey, not two args
  const key = selKey(teamAbb, init.id);
  ensureBoKey(key);
  boSelections[key].add(bo.issueKey);
}

function demoteBo(teamAbb: string, bo: BusinessObjective) {
  const r = release.value;
  if (!r) return;
  const init = r.initiatives.find(i => i.id === ensureAssignState(teamAbb).initId);
  if (!init) return;

  setBoDeliveredFlag(init, bo.issueKey, false);

  // ✅ fix: same here
  const key = selKey(teamAbb, init.id);
  ensureBoKey(key);
  boSelections[key].delete(bo.issueKey);

  const k = ticketSelKey(selectedReleaseId.value, teamAbb, init.id, bo.issueKey);
  if (teamTicketSelections[k]) teamTicketSelections[k].clear();
}

/* ============================================================
 * 11) Toolbar Logic (assign state, filters, keyboard, toasts)
 * ========================================================== */
// Ensure a team has assign state
function ensureAssignState(teamAbb: string) {
  if (!assignState[teamAbb]) {
    assignState[teamAbb] = reactive({
      mode: "tickets",     // 🔥 default to tickets instead of "bo"
      initId: undefined,
      initQuery: "",
      openInit: false,
      kIndexInit: -1,
      boKey: undefined,
      boQuery: "",
      openBo: false,
      kIndexBo: -1,
      ticketKey: undefined,
      ticketQuery: "",
      openTicket: false,
      kIndexTicket: -1,
    });
  }
  return assignState[teamAbb];
}

function assignedInit(teamAbb: string) {
  const s = ensureAssignState(teamAbb);
  if (!s.initId) return undefined;

  // Prefer the same array the team section renders from:
  const bucketList = teamBuckets.value?.buckets?.[teamAbb] || [];
  let found = bucketList.find(i => i.id === s.initId);
  if (found) return found;

  // Fallback to the source-of-truth array (in case of instance drift):
  const rel = release.value;
  return rel?.initiatives.find(i => i.id === s.initId);
}

function filteredInits(teamAbb: string) {
  const s = ensureAssignState(teamAbb);
  const list = teamBuckets.value?.buckets[teamAbb] || [];
  const q = (s.initQuery || '').toLowerCase();
  if (!q) return list;
  return list.filter(i =>
      (i.link || '').toLowerCase().includes(q) ||
      (i.title || i.jiraTitle || '').toLowerCase().includes(q)
  );
}

function filteredSelectedBOs(teamAbb: string) {
  const s = ensureAssignState(teamAbb);
  const init = assignedInit(teamAbb);
  if (!init) return [];
  const bos = boAvailableFor(init).filter(b => isBoSelected(teamAbb, init, b));
  const q = (s.boQuery || '').toLowerCase();
  if (!q) return bos;
  return bos.filter(b =>
      (b.issueKey || '').toLowerCase().includes(q) ||
      (b.title || b.summary || '').toLowerCase().includes(q)
  );
}

function filteredAssignableTickets(teamAbb: string) {
  const s = ensureAssignState(teamAbb);
  const list = teamAssignableTickets(teamAbb);
  const q = (s.ticketQuery || '').toLowerCase();
  if (!q) return list;
  return list.filter(t =>
      (t.link || '').toLowerCase().includes(q) ||
      (t.title || t.jiraTitle || '').toLowerCase().includes(q)
  );
}

function handleListKey(
    ev: KeyboardEvent,
    size: number,
    getIndex: () => number,
    setIndex: (n: number) => void,
    onEnter: () => void
) {
  if (ev.key === 'ArrowDown') {
    ev.preventDefault();
    setIndex(Math.min(size - 1, getIndex() + 1));
  } else if (ev.key === 'ArrowUp') {
    ev.preventDefault();
    setIndex(Math.max(0, getIndex() - 1));
  } else if (ev.key === 'Enter') {
    ev.preventDefault();
    onEnter();
  } else if (ev.key === 'Escape') (ev.currentTarget as HTMLElement)?.blur();
}

function toast(msg: string) {
  flashMessage.value = msg;
  window.setTimeout(() => (flashMessage.value = ''), 1600);
}

function canSubmitLink(teamAbb: string) {
  const s = ensureAssignState(teamAbb);
  return !!(s.initId && s.boKey && s.ticketKey);
}

/** click-outside handler (per instance) */
function useClickOutside(handler: () => void) {
  const el = ref<HTMLElement | null>(null);

  function onDoc(e: MouseEvent) {
    if (!el.value) return;
    if (!el.value.contains(e.target as Node)) handler();
  }

  onMounted(() => document.addEventListener('mousedown', onDoc));
  onBeforeUnmount(() => document.removeEventListener('mousedown', onDoc));
  return el;
}

// --- A) Per-team popover root elements (for click-outside) ---
const popEls = reactive<Record<string, {
  init?: HTMLElement | null;
  bo?: HTMLElement | null;
  ticket?: HTMLElement | null;
}>>({});

function setInitPopoverEl(team: string) {
  return (el: HTMLElement | null) => {
    (popEls[team] ||= {}).init = el;
  };
}

function setBoPopoverEl(team: string) {
  return (el: HTMLElement | null) => {
    (popEls[team] ||= {}).bo = el;
  };
}

function setTicketPopoverEl(team: string) {
  return (el: HTMLElement | null) => {
    (popEls[team] ||= {}).ticket = el;
  };
}

// Close open dropdowns if a click occurs outside their root element
function onGlobalMouseDown(ev: MouseEvent) {
  const target = ev.target as Node | null;
  for (const team of teamBuckets.value?.orderedKeys ?? []) {
    const s = ensureAssignState(team);
    const els = popEls[team] || {};
    if (s.openInit && els.init && target && !els.init.contains(target)) s.openInit = false;
    if (s.openBo && els.bo && target && !els.bo.contains(target)) s.openBo = false;
    if (s.openTicket && els.ticket && target && !els.ticket.contains(target)) s.openTicket = false;
  }
}

onMounted(() => document.addEventListener('mousedown', onGlobalMouseDown));
onBeforeUnmount(() => document.removeEventListener('mousedown', onGlobalMouseDown));


// --- B) Utilities: clear query after selecting an item so the placeholder shows the selected label ---
function pickInit(team: string, initId: string) {
  const s = ensureAssignState(team);
  s.initId = initId;
  s.initQuery = '';          // clear search so placeholder shows the selected PI label
  s.kIndexInit = -1;
  s.openInit = false;
}

function pickBo(team: string, issueKey: string) {
  const s = ensureAssignState(team);
  s.boKey = issueKey;
  s.boQuery = '';
  s.kIndexBo = -1;
  s.openBo = false;
}

function pickTicket(team: string, link: string) {
  const s = ensureAssignState(team);
  s.ticketKey = link;
  s.ticketQuery = '';
  s.kIndexTicket = -1;
  s.openTicket = false;
}

// Selected labels for dropdown triggers
function selectedInitLabel(teamAbb: string) {
  const s = ensureAssignState(teamAbb);
  if (!s.initId) return '';
  const i = (release.value?.initiatives || []).find(x => x.id === s.initId);
  if (!i) return '';
  return `${i.link} — ${truncateTitle(i.title || i.jiraTitle)}`;
}

function selectedBoLabel(teamAbb: string) {
  const s = ensureAssignState(teamAbb);
  if (!s.boKey) return '';
  const init = assignedInit(teamAbb);
  const bo = init ? boAvailableFor(init).find(b => b.issueKey === s.boKey) : undefined;
  return bo ? `${bo.issueKey} — ${truncateTitle(bo.title || bo.summary)}` : '';
}

function selectedTicketLabel(teamAbb: string) {
  const s = ensureAssignState(teamAbb);
  if (!s.ticketKey) return '';
  const init = assignedInit(teamAbb);
  const t = (init as any)?.tickets?.find((x: any) => x.link === s.ticketKey);
  return t ? `${t.link} — ${truncateTitle(t.title || t.jiraTitle)}` : '';
}

/** Link & select ticket to BO (UI + persistence marker) */
// Link the chosen ticket to the chosen BO for this team, and mark it selected in the UI
async function performTeamLink(teamAbb: string) {
  const as = ensureAssignState(teamAbb);
  const r = release.value;
  if (!r || !as.initId || !as.boKey || !as.ticketKey) return;

  const init = r.initiatives.find(i => i.id === as.initId);
  if (!init) return;

  // Source tickets: existing initiative tickets (preferred) OR candidate from the picker
  const existingTickets = Array.isArray(init.tickets) ? init.tickets : [];
  const existing = existingTickets.find(t => t.link === as.ticketKey);
  const candidate = filteredAssignableTickets(teamAbb).find(t => t.link === as.ticketKey);

  // Build updated ticket with the BO linked
  const prevLinked = new Set<string>(
      Array.isArray(existing?.linkedBOs)
          ? existing!.linkedBOs
          : Array.isArray(candidate?.linkedBOs)
              ? candidate!.linkedBOs
              : []
  );
  prevLinked.add(as.boKey);

  const updatedTicket = {
    ...(existing ?? candidate ?? {link: as.ticketKey, title: as.ticketKey, jiraType: 'Epic'}),
    linkedBOs: Array.from(prevLinked),
    deliveredInRelease: prevLinked.size > 0
  };

  // Immutably replace/add ticket in initiative
  const nextTickets = (() => {
    const byKey = new Map<string, any>();
    for (const t of existingTickets) byKey.set(t.link, t);
    byKey.set(updatedTicket.link, {...byKey.get(updatedTicket.link), ...updatedTicket});
    return Array.from(byKey.values());
  })();

  const updatedInit = {...init, tickets: nextTickets};

  // Persist via parent
  replaceInitiativeAndEmitRelease(updatedInit);

  // Reflect selection in this team’s UI gate
  const selKey = ticketSelKey(selectedReleaseId.value, teamAbb, as.initId, as.boKey);
  if (!teamTicketSelections[selKey]) teamTicketSelections[selKey] = new Set<string>();
  teamTicketSelections[selKey]!.add(updatedTicket.link);

  // Optional: clear pickers after link
  as.ticketKey = undefined;
  as.ticketQuery = '';

  // ✅ Flash message
  flashMessage.value = `Linked ${updatedTicket.link} → ${as.boKey}`;
  setTimeout(() => (flashMessage.value = ''), 2500);
}


/* ============================================================
 * 12) Drag & Drop (PI card between teams)
 * ========================================================== */
function onDragStart(teamAbb: string, initId: string, e: DragEvent) {
  dragging.value = {team: teamAbb, initId};
  e.dataTransfer?.setData('text/plain', JSON.stringify(dragging.value));
}

function onDragEnd() {
  dragging.value = null;
  dropOverTeam.value = null;
}

function onDragOverTeam(teamAbb: string) {
  dropOverTeam.value = teamAbb;
}

function onDragLeaveTeam() {
  dropOverTeam.value = null;
}

function onDropOnTeam(teamAbb: string) {
  if (!dragging.value) return;
  const {initId} = dragging.value;
  dropOverTeam.value = null;
  const r = release.value;
  if (!r) return;
  const init = r.initiatives.find(i => i.id === initId);
  if (!init) return;

  const teams = Array.isArray((init as any).teams) ? (init as any).teams : [];
  if (teamAbb === UNASSIGNED) {
    (init as any).teams = [];
  } else {
    if (!teams.includes(teamAbb)) teams.push(teamAbb);
    (init as any).teams = Array.from(new Set(teams));
  }
  applyInitiativeChange(init.id, (copy) => copy);
}

function cardDragClass(teamAbb: string, initId: string) {
  const isDragging = dragging.value?.initId === initId && dragging.value?.team === teamAbb;
  return isDragging ? 'ring-2 ring-emerald-300' : '';
}

/* ============================================================
 * 13) Jira Refresh Hooks (stubbed; wire to processData if desired)
 * ========================================================== */
async function refreshAll() {
  // TODO: call composable to refresh all initiatives from Jira
  toast('🔄 Refresh triggered');
}

async function refreshOne(init: Initiative) {
  // TODO: call composable to refresh a single initiative from Jira
  toast(`🔄 Refreshed ${init.link}`);
}

/* ============================================================
 * 14) Persistence Wrappers (emit to BoardTabs)
 * ========================================================== */
function applyInitiativeChange(initId: string, mutator: (copy: Initiative) => Initiative | void) {
  const r = release.value;
  if (!r) return;
  const found = r.initiatives.find(i => i.id === initId);
  if (!found) return;
  const copy = safeClone(found);
  const res = (mutator(copy) as Initiative) || copy;
  emit('update-initiative', res);
}

function removeInitiativeFromRelease(initId: string) {
  const r = release.value;
  if (!r) return;
  const next = safeClone(r);
  next.initiatives = next.initiatives.filter(i => i.id !== initId);
  const idx = props.releases.findIndex(rr => rr.id === r.id);
  if (idx >= 0) {
    const all = safeClone(props.releases);
    all[idx] = next;
    emit('update-releases', all);
    toast('🗑️ Removed from release');
  }
}

function replaceInitiativeInRelease(updated: Initiative) {
  if (!release.value) return;
  const r = release.value;
  const newInits = r.initiatives.map((i) => (i.id === updated.id ? updated : i));
  const newRelease = {...r, initiatives: newInits};
  // Update local computed source & notify parent
  // If you keep releases in props + emit up:
  const newReleases = props.releases.map((rel) =>
      rel.id === r.id ? newRelease : rel
  );
  emit('update-releases', newReleases);
}

function replaceInitiativeAndEmitRelease(updatedInit: Initiative) {
  const r = release.value;
  if (!r) return;
  const newInits = r.initiatives.map(i => (i.id === updatedInit.id ? updatedInit : i));
  const newRelease = {...r, initiatives: newInits};
  const newReleases = props.releases.map(rel => (rel.id === r.id ? newRelease : rel));
  emit('update-releases', newReleases);
}

/* ============================================================
 * 15) Seeding Watcher (after release & teamBuckets are defined)
 * ========================================================== */
watch(
    () => ({
      rid: release.value?.id ?? '',
      keys: teamBuckets.value?.orderedKeys?.join(',') ?? '',
      counts: (teamBuckets.value?.orderedKeys ?? [])
          .map(k => teamBuckets.value.buckets[k]?.length || 0)
          .join(','),
    }),
    () => {
      initializeBoSelectionsFromData();
    },
    {immediate: true}
);
watch(
    () => ({
      keys: teamBuckets.value?.orderedKeys?.join(',') ?? '',
      rid: release.value?.id ?? ''
    }),
    () => {
      const {buckets, orderedKeys} = teamBuckets.value || {buckets: {}, orderedKeys: []};
      for (const teamAbb of orderedKeys) {
        const s = ensureAssignState(teamAbb);
        const list = buckets[teamAbb] || [];
        if (!s.initId && list.length > 0) {
          s.initId = list[0].id; // auto-pick the first PI/I
        }
      }
    },
    {immediate: true}
);
/* ============================================================
 * 16) Expose small refs for template (optional)
 * ========================================================== */
const dropOverTeamRef = dropOverTeam;

/* Fixes

 */
// === Hydrate selections from persisted JSON ===
// Call this whenever selectedReleaseId or releases change.
function rehydrateSelectionsFromRelease() {
  const rel = release.value;
  if (!rel) return;

  // Reset in-memory selections for this release
  // (don’t nuke other releases in the same session)
  const prefix = `${selectedReleaseId.value}::`;
  for (const key of Object.keys(boSelections)) {
    if (key.startsWith(prefix)) delete boSelections[key];
  }
  for (const key of Object.keys(ticketSelections)) {
    if (key.startsWith(prefix)) delete ticketSelections[key];
  }

  // Walk initiatives
  for (const init of rel.initiatives || []) {
    const teams = Array.isArray(init.teams) && init.teams.length ? init.teams : [UNASSIGNED];

    // BOs: mark selected when deliveredInRelease === true
    const bos: BusinessObjective[] = Array.isArray(init.businessObjectives)
        ? (init.businessObjectives as any)
        : [];
    for (const bo of bos) {
      if (!bo?.issueKey) continue;
      if (bo.deliveredInRelease === true) {
        for (const teamAbb of teams) {
          const k = selKey(teamAbb, init.id);
          if (!boSelections[k]) boSelections[k] = new Set<string>();
          boSelections[k].add(bo.issueKey);
        }
      }
    }

    // Tickets: select per BO if linked in JSON
    const tickets = Array.isArray((init as any).tickets) ? (init as any).tickets : [];
    for (const t of tickets) {
      const linked = Array.isArray(t.linkedBOs) ? t.linkedBOs : [];
      if (linked.length === 0) continue;
      for (const boKey of linked) {
        for (const teamAbb of teams) {
          const k = selKey(teamAbb, init.id);
          if (!ticketSelections[k]) ticketSelections[k] = {};
          if (!ticketSelections[k][boKey]) ticketSelections[k][boKey] = new Set<string>();
          ticketSelections[k][boKey].add(t.link);
        }
      }
    }
  }
}

// Rehydrate whenever the selected release changes
watch(selectedReleaseId, () => {
  rehydrateSelectionsFromRelease();
}, {immediate: true});

// Also rehydrate if releases prop changes (e.g., after a save/load)
watch(() => props.releases, () => {
  rehydrateSelectionsFromRelease();
}, {deep: true});

function isTicketSelected(teamAbb: string, init: Initiative, bo: BusinessObjective, ticket: any): boolean {
  const k = selKey(teamAbb, init.id);
  const set = ticketSelections[k]?.[bo.issueKey];

  // If we already have hydrated selection, honor it
  if (set && set.size > 0) return set.has(ticket.link);

  // Fallback to persisted JSON (makes UI robust across reloads)
  const linked = Array.isArray(ticket.linkedBOs) ? ticket.linkedBOs : [];
  return linked.includes(bo.issueKey);
}

// --- Shared-ticket helpers (warning if a ticket is linked to multiple selected BOs in the same team) ---
function countSelectedBOsForTicket(teamAbb: string, init: Initiative, ticket: any): number {
  const selectedBos = (init.businessObjectives || []).filter((bo: any) => isBoSelected(teamAbb, init, bo));
  const boKeys = new Set(selectedBos.map((b: any) => b.issueKey));
  const linked = Array.isArray(ticket.linkedBOs) ? ticket.linkedBOs : [];
  let n = 0;
  for (const key of linked) {
    if (boKeys.has(key)) n++;
  }
  return n;
}

function isTicketSharedAcrossSelectedBOs(teamAbb: string, init: Initiative, ticket: any): boolean {
  return countSelectedBOsForTicket(teamAbb, init, ticket) > 1;
}

// ---------- Capacity/Effort mock data + helpers ----------

// Optional: quick demo seed so you can see bars immediately.
// Set to false if you already have real data to hydrate from props.
const CAPACITY_DEMO_SEED = false;
// --- Capacity footer state (per team) ---
const capacityOpen = reactive<Record<string, boolean>>({});

function toggleCapacityFooter(team: string) {
  capacityOpen[team] = !capacityOpen[team];
}

function isCapOpen(team: string) {
  return !!capacityOpen[team];
}

// --- Formatting & math ---
function pct(part?: number, total?: number) {
  const p = Number(part ?? 0);
  const t = Number(total ?? 0);
  if (t <= 0) return p > 0 ? 100 : 0;
  return Math.max(0, Math.min(100, Math.round((p / t) * 100)));
}

function barFillClass(effort: number, capacity: number) {
  if (capacity <= 0 && effort > 0) return 'bg-rose-500';
  return effort <= capacity ? 'bg-emerald-500' : 'bg-rose-500';
}

function fmtH(n?: number) {
  const v = Number(n ?? 0);
  return `${v}h`;
}

/**
 * DATA ACCESSORS
 * Replace the bodies with your real logic as needed.
 * The defaults below:
 * - compute FE/BE effort by summing epicEstimates for this release+team
 * - set capacities to 0 (you should wire to resource plans)
 * - set Bug/Misc reservations to 0 (or your policy)
 */

// Helper to iterate this team's selected tickets quickly
function* _iterSelectedTicketKeysForTeam(team: string) {
  // ticketSelections: Record<`${rid}::${team}::${initId}`, Record<boKey, Set<link>>>
  const ridPrefix = `${selectedReleaseId.value}::${team}::`;
  for (const [k, boMap] of Object.entries(ticketSelections)) {
    if (!k.startsWith(ridPrefix)) continue;
    for (const set of Object.values(boMap)) {
      for (const link of set as Set<string>) yield link;
    }
  }
}

// Iterate selected ticket OBJECTS for a team (de-duped by link)
function* _iterSelectedTicketsForTeam(teamAbb: string) {
  const r = release.value;
  if (!r) return;
  const seen = new Set<string>();

  for (const init of r.initiatives || []) {
    for (const bo of boAvailableFor(init)) {
      if (!isBoSelected(teamAbb, init, bo)) continue;
      for (const t of (init as any).tickets || []) {
        if (!isTicketSelected(teamAbb, init, bo, t)) continue;
        if (t?.link && !seen.has(t.link)) {
          seen.add(t.link);
          yield t; // full ticket object
        }
      }
    }
  }
}

// ==== Capacity/Effort footer helpers (demo fallbacks) ====
// Remove or tweak these once your real methods are fully wired.
// They safely call your existing methods if present; otherwise use demo numbers.
const DEMO = {
  feCap: 0,   // 8 FE * 40h
  beCap: 0,   // 10 BE * 40h
  feEff: 0,
  beEff: 0,
  bugs: 0,
  misc: 0,
};


function _feEff(teamAbb: string) {
  const v = (typeof feEffort === 'function') ? feEffort(teamAbb) : undefined;
  return CAPACITY_DEMO_SEED ? (v || DEMO.feEff) : (v ?? DEMO.feEff);
}

function _beEff(teamAbb: string) {
  const v = (typeof beEffort === 'function') ? beEffort(teamAbb) : undefined;
  return CAPACITY_DEMO_SEED ? (v || DEMO.beEff) : (v ?? DEMO.beEff);
}

// Safe toggler / state using your isCapOpen & toggleCapacityFooter if present
function _isOpen(teamAbb: string) {
  if (typeof (isCapOpen as any) === 'function') return isCapOpen(teamAbb);
  // fallback: keep in a tiny reactive flag per team
  (assignState[teamAbb] ||= {} as any);
  if (assignState[teamAbb].__capOpen == null) assignState[teamAbb].__capOpen = false;
  return assignState[teamAbb].__capOpen;
}

function _toggle(teamAbb: string) {
  if (typeof (toggleCapacityFooter as any) === 'function') return toggleCapacityFooter(teamAbb);
  (assignState[teamAbb] ||= {} as any);
  assignState[teamAbb].__capOpen = !assignState[teamAbb].__capOpen;
}

// Reserved and available capacity
function _reserved(teamAbb: string) {
  const cap = _totCap(teamAbb);
  const bugsUsed = Math.min(_bugs(teamAbb), cap);
  const miscUsed = Math.min(_misc(teamAbb), Math.max(0, cap - bugsUsed));
  return bugsUsed + miscUsed;
}

function _available(teamAbb: string) {
  return Math.max(0, _totCap(teamAbb) - _reserved(teamAbb));
}

// ---- Capacity footer helpers (normalization + totals) ----
function _grandEff(team: string) {
  // FE + BE + Bugs + Misc
  return _feEff(team) + _beEff(team) + _bugs(team) + _misc(team);
}

function _over(team: string) {
  return Math.max(0, _grandEff(team) - _totCap(team));
}

/** When total <= capacity, segments are % of capacity.
 *  When total  > capacity, segments are % of total (so they still fill exactly 100% of the bar). */
function _segDenom(team: string) {
  const cap = _totCap(team);
  const total = _grandEff(team);
  return Math.max(cap, total);
}

/** Width % helper for a segment value in hours */
function _w(value: number, team: string) {
  const d = _segDenom(team);
  return (d > 0 ? (100 * value) / d : 0).toFixed(2) + '%';
}

// Portion of capacity we actually draw (never > capacity)
function _usedWithinCap(team: string) {
  const cap = _totCap(team);
  const eff = _totEff(team);
  return Math.min(eff, cap);
}

// --- Capacity bar math (segments normalized to TOTAL EFFORT, overflow shown inside) ---
// Scale FE/BE/Bugs/Misc so they fit within capacity when over capacity,
// and use the leftover as the overflow (red) segment.
// All 5 segments (FE, BE, Bugs, Misc, Overflow) sum to 100%.
function _segWidthScaled(teamAbb: string, value: number) {
  const tot = _totEff(teamAbb) || 0;
  const cap = _totCap(teamAbb) || 0;
  if (tot <= 0) return '0%';
  // If under capacity: factor = 1 (segments fill the whole bar)
  // If over capacity: shrink segments proportionally to fit into "cap/tot" of the bar
  const factor = tot <= cap ? 1 : (cap / tot);
  const pct = (value / tot) * factor * 100;
  return `${Math.max(0, Math.min(100, pct))}%`;
}

function _overflowWidthScaled(teamAbb: string) {
  const tot = _totEff(teamAbb) || 0;
  const cap = _totCap(teamAbb) || 0;
  if (tot <= cap || tot <= 0) return '0%';
  // Overflow uses the remaining portion (tot - cap) / tot of the bar
  const pct = ((tot - cap) / tot) * 100;
  return `${Math.max(0, Math.min(100, pct))}%`;
}

// put next to your other helpers
function _pctExact(n?: number, d?: number) {
  const num = Number(n ?? 0);
  const den = Number(d ?? 0);
  if (den <= 0) return 0;
  return Math.round((num / den) * 100); // no clamping
}

function _segmentsContainerWidth(team: string) {
  const cap = _totCap(team);
  const eff = _totEff(team);
  if (cap <= 0) return '0%';
  const ratio = Math.min(eff / cap, 1);
  return `${Math.round(ratio * 10000) / 100}%`; // e.g. 83.33%
}

// widths inside the effort container
function _segWidthWithinEff(team: string, value: number) {
  const eff = _totEff(team);
  if (eff <= 0) return '0%';
  return `${Math.round((value / eff) * 10000) / 100}%`;
}

// --- Tools (per-team open/close) ---
const toolsOpen = reactive<Record<string, boolean>>({});

function _isToolsOpen(team: string) {
  if (toolsOpen[team] == null) toolsOpen[team] = false; // default collapsed to save space
  return !!toolsOpen[team];
}

function _toggleTools(team: string) {
  toolsOpen[team] = !_isToolsOpen(team);
}

// ===== ResourceCapacity wiring (temporary copy from ResourceCapacity) =====

// 1) Find the plan for the currently selected release.
// Adjust this if your shape differs (try both common shapes).
function currentPlanForSelectedRelease(): ResourcePlan | undefined {
  const plans = Array.isArray((props as any).resourcePlans) ? (props as any).resourcePlans : [];
  return findPlanForRelease(plans, release.value as unknown as ReleaseLike, selectedReleaseId.value);
}

// 2) Helpers copied (and slightly hardened) from ResourceCapacity

// 3) Bridge your existing wrappers to the real methods (keep DEMO fallback working).
// ---- Effort (still from local epicEstimates) ----
function feEffort(team: string): number {
  return _sumEstimates(team, 'fe');
}

function beEffort(team: string): number {
  return _sumEstimates(team, 'be');
}

// ---- Capacity from shared useCapacity.ts (per selected release plan) ----
function _feCap(teamAbb: string) {
  const plan = currentPlanForSelectedRelease();
  const key = planTeamKey(teamAbb);
  return plan ? feCapacityPlan(plan, key) : 0;
}

function _beCap(teamAbb: string) {
  const plan = currentPlanForSelectedRelease();
  const key = planTeamKey(teamAbb);
  return plan ? beCapacityPlan(plan, key) : 0;
}

function _bugs(teamAbb: string) {
  const plan = currentPlanForSelectedRelease();
  const key = planTeamKey(teamAbb);
  return Math.round(plan ? calculateTeamBugReservation(plan, key) : 0);
}

function _misc(teamAbb: string) {
  const plan = currentPlanForSelectedRelease();
  const key = planTeamKey(teamAbb);
  return Math.round(plan ? calculateTeamMiscReservation(plan, key) : 0);
}

// --- Per-segment math for FE/BE (unused vs overflow) ---
function _feWithin(team: string) {
  return Math.min(_feEff(team), _feCap(team));
}

function _feUnused(team: string) {
  return Math.max(0, _feCap(team) - _feEff(team));
}

function _feOver(team: string) {
  return Math.max(0, _feEff(team) - _feCap(team));
}

function _beWithin(team: string) {
  return Math.min(_beEff(team), _beCap(team));
}

function _beUnused(team: string) {
  return Math.max(0, _beCap(team) - _beEff(team));
}

function _beOver(team: string) {
  return Math.max(0, _beEff(team) - _beCap(team));
}

// Rail denominator so widths are comparable (stable rail size)
function _railDenom(team: string) {
  return Math.max(_totCap(team), _totEff(team));
}

function _wByDenom(team: string, value: number) {
  const d = _railDenom(team);
  if (d <= 0) return '0%';
  return `${Math.round((value / d) * 10000) / 100}%`;
}


function _feUnusedCap(team: string) {
  // FE unused against its own cap
  return Math.max(0, _feCap(team) - Math.min(_feEff(team), _feCap(team)));
}

function _beUnusedCap(team: string) {
  return Math.max(0, _beCap(team) - Math.min(_beEff(team), _beCap(team)));
}

// total gray region at the right (percent of the rail)
function _grayRightPct(team: string) {
  const usedPct = Number(_segmentsContainerWidth(team).replace('%', '')) || 0;
  return Math.max(0, 100 - usedPct);
}

// percent of the rail that should be FE-gray / BE-gray
function _feGrayPct(team: string) {
  const feU = _feUnusedCap(team), beU = _beUnusedCap(team);
  const totalU = feU + beU;
  if (totalU <= 0) return '0%';
  return `${(_grayRightPct(team) * feU / totalU).toFixed(2)}%`;
}

function _beGrayPct(team: string) {
  const feU = _feUnusedCap(team), beU = _beUnusedCap(team);
  const totalU = feU + beU;
  if (totalU <= 0) return '0%';
  return `${(_grayRightPct(team) * beU / totalU).toFixed(2)}%`;
}

// ---- Totals (unchanged logic) ----
function _totCap(teamAbb: string) {
  return _feCap(teamAbb) + _beCap(teamAbb);
}

function _totEff(teamAbb: string) {
  return _feEff(teamAbb) + _beEff(teamAbb) + _bugs(teamAbb) + _misc(teamAbb);
}


// ---- Safe presentation wrappers that use shared helpers ----
function _pct(n: number, d: number) {
  return pctShared(n, d);
}

function _fmtH(v: number) {
  return fmtHShared(v);
}

function _barFillClass(n: number, d: number) {
  return barFillShared(n, d);
}

// tiny helper for debug only (since lastInt isn’t exported)
function _lastInt(s: string): number | null {
  const m = String(s).match(/(\d+)(?!.*\d)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

// robust team locator (matches abb/name/value/label)
function _findTeam(plan: any, teamAbb: string) {
  return (plan?.teams || []).find((t: any) =>
      t?.abb === teamAbb || t?.name === teamAbb || t?.value === teamAbb || t?.label === teamAbb
  );
}

// --- Value badge helpers ---------------------------------------------
function valueBadge(bo: BusinessObjective) {
  const v = Number((bo as any).marketValue ?? 0);
  // Simple tiering; tweak thresholds/colors to taste
  if (v >= 80)   return { text: `Value ${v}`, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  if (v >= 50)   return { text: `Value ${v}`, cls: 'bg-amber-50 text-amber-700 border-amber-200' };
  if (v > 0)     return { text: `Value ${v}`, cls: 'bg-slate-50 text-slate-700 border-slate-200' };
  return null; // hide when empty
}

// DEBUG: dump plan/team/resources & weeklyCapacity keys
function __debugDump(teamAbb: string) {
  try {
    const plan = currentPlanForSelectedRelease();
    if (!plan) {
      console.log('[RP] dump: no plan');
      return;
    }

    const team = _findTeam(plan, teamAbb);
    const weeks = getVisibleWeeks(plan);

    const resArray: any[] = Array.isArray((team as any)?.resources)
        ? (team as any).resources
        : (team as any)?.resources ? [(team as any).resources] : [];

    console.log('[RP] dump', {
      plan: {
        id: (plan as any).id,
        year: (plan as any).year,
        firstweek: (plan as any).firstweek,
        weeks: (plan as any).weeks
      },
      visibleWeeks: weeks,
      teamMatched: team ? {abb: team.abb, name: team.name, value: team.value, label: team.label} : null,
      resourceCount: resArray.length,
    });

    resArray.forEach((res, i) => {
      const wc = res?.weeklyCapacity || {};
      const keys = Object.keys(wc);
      // Map each key to the week number we’ll try to read (by lastInt)
      const keyMap = keys.map(k => ({key: k, numeric: Number(k), lastInt: _lastInt(k)}));
      console.log(`[RP] res#${i}`, {name: res?.name || res?.label || res?.id || `(index ${i})`, wcKeys: keys, keyMap});
    });
  } catch (e) {
    console.error('[RP] dump error', e);
  }
}

// DEBUG: show calculated FE/BE/bugs/misc + totals from useCapacity for a team
function __debugCap(teamAbb: string) {
  try {
    const plan = currentPlanForSelectedRelease();
    if (!plan) {
      console.log('[RP] cap: no plan');
      return;
    }
    const key = planTeamKey(teamAbb);
    const fe = feCapacityPlan(plan, key);
    const be = beCapacityPlan(plan, key);
    const bugs = Math.round(calculateTeamBugReservation(plan, key));
    const misc = Math.round(calculateTeamMiscReservation(plan, key));
    const totCap = fe + be;
    const totEff = _feEff(teamAbb) + _beEff(teamAbb) + bugs + misc;

    console.log('[RP] cap', {
      teamAbb, key,
      fe, be, bugs, misc,
      totCap, totEff,
      visibleWeeks: getVisibleWeeks(plan),
    });
  } catch (e) {
    console.error('[RP] cap error', e);
  }
}

function __debugTeams() {
  const plan = currentPlanForSelectedRelease();
  const list = Array.isArray((plan as any)?.teams) ? (plan as any).teams : [];
  console.log('[RP] teams in plan:', list.map((t: any) => ({
    abb: t?.abb, name: t?.name, value: t?.value, label: t?.label
  })));
}

</script>

<template>
  <!-- Header -->
  <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
    <div class="flex items-baseline gap-3">
      <h2 class="text-xl font-semibold">Reading Package</h2>
      <p v-if="release" class="text-sm text-slate-500">{{ release.title }}</p>
    </div>
    <span v-if="!currentPlanForSelectedRelease()"
          class="ml-2 text-[11px] px-2 py-0.5 rounded border border-amber-300 bg-amber-50 text-amber-800">
  No resource plan linked to this release
</span>
    <div v-if="releases?.length" class="flex items-center gap-2">
      <label class="text-sm text-slate-500" for="rp-release">Release</label>
      <select
          id="rp-release"
          v-model="selectedReleaseId"
          class="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
      >
        <option v-for="r in releases" :key="r.id" :value="r.id">{{ r.title }}</option>
      </select>
      <button
          class="ml-2 px-3 py-2 text-sm rounded-lg border border-slate-300 hover:bg-slate-50"
          title="Refresh all PI/I from Jira"
          @click="refreshAll"
      >
        Refresh all
      </button>
    </div>
  </div>

  <div class="space-y-6">
    <div v-if="release">
      <div
          v-for="teamAbb in teamBuckets.orderedKeys"
          :key="teamAbb"
          :class="dropOverTeamRef === teamAbb ? 'ring-2 ring-emerald-300' : ''"
          class="mb-6 rounded-2xl border border-slate-200 bg-white shadow-sm"
          @dragleave="onDragLeaveTeam"
          @drop="onDropOnTeam(teamAbb)"
          @dragover.prevent="onDragOverTeam(teamAbb)"
      >

        <!-- Section Header -->
        <div
            class="flex items-center justify-between px-4 py-3 select-none rounded-t-2xl bg-slate-50"
        >
          <div class="flex items-center gap-3">
            <div class="h-2.5 w-2.5 rounded-full bg-slate-400"></div>
            <h3 class="font-medium">{{ teamDisplayLabel(teamAbb) }}</h3>
            <span class="text-xs text-slate-500">({{ teamBuckets.buckets[teamAbb].length }} items)</span>
          </div>

          <!-- Tools toggle (matches Show/Hide capacity pattern) -->
          <button
            class="flex items-center gap-1 text-slate-500 text-xs hover:text-slate-900"
            @click.stop="_toggleTools(teamAbb)"
            :aria-expanded="_isToolsOpen(teamAbb)"
        >
          <span>{{ _isToolsOpen(teamAbb) ? 'Hide tools' : 'Show tools' }}</span>
          <span class="transition-transform" :class="{ 'rotate-180': _isToolsOpen(teamAbb) }">▾</span>
        </button>
        </div>


        <!-- Team Tools (with click-outside close + selected display) -->
        <div class="px-4 pb-4" v-show="_isToolsOpen(teamAbb)">
          <transition name="fade">
            <div
                v-if="flashMessage"
                class="mb-2 inline-flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm text-emerald-800"
                role="status"
            >
              {{ flashMessage }}
            </div>
          </transition>

          <div class="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <!-- Toolbar row -->
            <div class="flex flex-wrap items-center gap-3">
              <!-- Mode toggle -->
              <div class="inline-flex rounded-lg border border-slate-300 overflow-hidden" role="tablist"
                   aria-label="Toolbar mode">
                <button
                    class="px-3 py-1.5 text-xs flex items-center gap-1"
                    :class="ensureAssignState(teamAbb).mode === 'bo' ? 'bg-white' : 'bg-slate-100 text-slate-600'"
                    @click="ensureAssignState(teamAbb).mode = 'bo'"
                    role="tab"
                    :aria-selected="ensureAssignState(teamAbb).mode === 'bo'"
                    title="Manage Business Objectives"
                >
                  <span>📋</span><span>Manage BOs</span>
                </button>
                <button
                    class="px-3 py-1.5 text-xs flex items-center gap-1 border-l border-slate-300"
                    :class="ensureAssignState(teamAbb).mode === 'tickets' ? 'bg-white' : 'bg-slate-100 text-slate-600'"
                    :disabled="!assignedInit(teamAbb) || teamBoSelected(teamAbb).length === 0"
                    @click="ensureAssignState(teamAbb).mode = 'tickets'"
                    role="tab"
                    :aria-selected="ensureAssignState(teamAbb).mode === 'tickets'"
                    title="Link Tickets to BOs"
                >
                  <span>🔗</span><span>Link Tickets</span>
                </button>
              </div>

              <!-- INIT combobox -->
              <div class="relative w-64" :ref="setInitPopoverEl(teamAbb)">
                <div
                    class="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs cursor-text"
                    @click="ensureAssignState(teamAbb).openInit = true"
                    aria-haspopup="listbox"
                    :aria-expanded="ensureAssignState(teamAbb).openInit"
                >
                  <img :src="ICONS.pi" class="h-4 w-4 rounded" alt=""/>
                  <input
                      class="flex-1 outline-none text-sm"
                      :placeholder="selectedInitLabel(teamAbb) || 'Select PI / Initiative…'"
                      v-model="ensureAssignState(teamAbb).initQuery"
                      autocomplete="off"
                      @focus="ensureAssignState(teamAbb).openInit = true"
                      @keydown="handleListKey(
              $event,
              filteredInits(teamAbb).length,
              () => ensureAssignState(teamAbb).kIndexInit!,
              n => ensureAssignState(teamAbb).kIndexInit = n,
              () => {
                const idx = ensureAssignState(teamAbb).kIndexInit!;
                const list = filteredInits(teamAbb);
                if (idx >= 0 && idx < list.length) {
                  pickInit(teamAbb, list[idx].id); // clears query + closes
                }
              }
            )"
                      :aria-label="selectedInitLabel(teamAbb) || 'Select PI / Initiative'"
                  />
                </div>
                <div
                    v-if="ensureAssignState(teamAbb).openInit"
                    class="absolute z-10 mt-1 w-full rounded-lg border border-slate-300 bg-white shadow-lg max-h-64 overflow-auto"
                    role="listbox"
                >
                  <div
                      v-for="(i, idx) in filteredInits(teamAbb)"
                      :key="i.id"
                      @mousedown.prevent="pickInit(teamAbb, i.id)"
                      class="flex items-start gap-2 px-2 py-1.5 text-sm hover:bg-slate-50 cursor-pointer"
                      :class="ensureAssignState(teamAbb).kIndexInit === idx ? 'bg-slate-100' : ''"
                      role="option"
                  >
                    <img :src="ICONS[initiativeKind(i)]" class="h-4 w-4 rounded mt-0.5" alt=""/>
                    <div class="min-w-0">
                      <div class="font-medium">
                        <span class="text-slate-800">{{ i.link }}</span>
                        <span class="mx-1 text-slate-400">—</span>
                        <span class="text-slate-700">{{ truncateTitle(i.title || i.jiraTitle) }}</span>
                      </div>
                      <div class="text-[11px] text-slate-500">{{ i.jiraStatus }}</div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- BO combobox (tickets mode only) -->
              <div
                  class="relative w-64"
                  v-if="ensureAssignState(teamAbb).mode === 'tickets'"
                  :ref="setBoPopoverEl(teamAbb)"
              >
                <div
                    class="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                    :class="teamBoSelected(teamAbb).length === 0 ? 'opacity-60' : 'cursor-text'"
                    @click="teamBoSelected(teamAbb).length && (ensureAssignState(teamAbb).openBo = true)"
                >
                  <img :src="ICONS.bo" class="h-4 w-4 rounded" alt=""/>
                  <input
                      class="flex-1 outline-none text-sm"
                      :placeholder="selectedBoLabel(teamAbb) || 'Select BO…'"
                      v-model="ensureAssignState(teamAbb).boQuery"
                      :disabled="teamBoSelected(teamAbb).length === 0"
                      autocomplete="off"
                      @focus="teamBoSelected(teamAbb).length && (ensureAssignState(teamAbb).openBo = true)"
                      @keydown="handleListKey(
              $event,
              filteredSelectedBOs(teamAbb).length,
              () => ensureAssignState(teamAbb).kIndexBo!,
              n => ensureAssignState(teamAbb).kIndexBo = n,
              () => {
                const idx = ensureAssignState(teamAbb).kIndexBo!;
                const list = filteredSelectedBOs(teamAbb);
                if (idx >= 0 && idx < list.length) {
                  pickBo(teamAbb, list[idx].issueKey); // clears query + closes
                }
              }
            )"
                      aria-label="Select Business Objective"
                  />
                </div>
                <div
                    v-if="ensureAssignState(teamAbb).openBo"
                    class="absolute z-10 mt-1 w-full rounded-lg border border-slate-300 bg-white shadow-lg max-h-64 overflow-auto"
                    role="listbox"
                >
                  <div
                      v-for="(b, idx) in filteredSelectedBOs(teamAbb)"
                      :key="b.issueKey"
                      @mousedown.prevent="pickBo(teamAbb, b.issueKey)"
                      class="flex items-start gap-2 px-2 py-1.5 text-sm hover:bg-slate-50 cursor-pointer"
                      :class="ensureAssignState(teamAbb).kIndexBo === idx ? 'bg-slate-100' : ''"
                      role="option"
                  >
                    <img :src="ICONS.bo" class="h-4 w-4 rounded mt-0.5" alt=""/>
                    <div class="min-w-0">
                      <div class="font-medium">
                        <span class="text-slate-800">{{ b.issueKey }}</span>
                        <span class="mx-1 text-slate-400">—</span>
                        <span class="text-slate-700">{{ truncateTitle(b.title || b.summary) }}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Ticket combobox (tickets mode only) -->
              <div
                  class="relative w-72"
                  v-if="ensureAssignState(teamAbb).mode === 'tickets'"
                  :ref="setTicketPopoverEl(teamAbb)"
              >
                <div
                    class="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                    :class="!ensureAssignState(teamAbb).boKey ? 'opacity-60' : 'cursor-text'"
                    @click="ensureAssignState(teamAbb).boKey && (ensureAssignState(teamAbb).openTicket = true)"
                >
                  <img :src="ICONS.issue" class="h-4 w-4 rounded" alt=""/>
                  <input
                      class="flex-1 outline-none text-sm"
                      :placeholder="selectedTicketLabel(teamAbb) || 'Select Ticket…'"
                      v-model="ensureAssignState(teamAbb).ticketQuery"
                      :disabled="!ensureAssignState(teamAbb).boKey"
                      autocomplete="off"
                      @focus="ensureAssignState(teamAbb).boKey && (ensureAssignState(teamAbb).openTicket = true)"
                      @keydown="handleListKey(
              $event,
              filteredAssignableTickets(teamAbb).length,
              () => ensureAssignState(teamAbb).kIndexTicket!,
              n => ensureAssignState(teamAbb).kIndexTicket = n,
              () => {
                const idx = ensureAssignState(teamAbb).kIndexTicket!;
                const list = filteredAssignableTickets(teamAbb);
                if (idx >= 0 && idx < list.length) {
                  pickTicket(teamAbb, list[idx].link); // clears query + closes
                }
              }
            )"
                      aria-label="Select Ticket"
                  />
                </div>
                <div
                    v-if="ensureAssignState(teamAbb).openTicket"
                    class="absolute z-10 mt-1 w-full rounded-lg border border-slate-300 bg-white shadow-lg max-h-64 overflow-auto"
                    role="listbox"
                >
                  <div
                      v-for="(t, idx) in filteredAssignableTickets(teamAbb)"
                      :key="t.link"
                      @mousedown.prevent="pickTicket(teamAbb, t.link)"
                      class="flex items-start gap-2 px-2 py-1.5 text-sm hover:bg-slate-50 cursor-pointer"
                      :class="ensureAssignState(teamAbb).kIndexTicket === idx ? 'bg-slate-100' : ''"
                      role="option"
                  >
                    <img :src="ICONS.issue" class="h-4 w-4 rounded mt-0.5" alt=""/>
                    <div class="min-w-0">
                      <div class="font-medium">
                        <span class="text-slate-800">{{ t.link }}</span>
                        <span class="mx-1 text-slate-400">—</span>
                        <span class="text-slate-700">{{ truncateTitle(t.title || t.jiraTitle) }}</span>
                      </div>
                      <div class="text-[11px] text-slate-500">{{ t.jiraStatus }}</div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Link + Add -->
              <div class="ml-auto flex items-center gap-2">
                <button
                    class="px-3 py-1.5 text-xs rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                    :disabled="!canSubmitLink(teamAbb) || ensureAssignState(teamAbb).mode !== 'tickets'"
                    @click="performTeamLink(teamAbb)"
                    title="Link selected Ticket to BO"
                >
                  Link &amp; Select
                </button>

                <!-- Add Jira key(s) -->
                <input
                    v-model="addKeyDraft[teamAbb]"
                    class="px-2 py-1 rounded-lg border border-slate-300 text-xs min-w-[220px] bg-white"
                    placeholder="Add tracker key(s): e.g. PROJ-1049, GRID-56"
                />
                <button
                    class="px-2 py-1 text-xs rounded-lg bg-slate-900 text-white hover:bg-slate-800"
                    @click.stop="$emit('update-releases', releases)"
                    title="(Stub) Add to team — wire to your add handler if needed"
                >
                  Add to {{ teamDisplayLabel(teamAbb) }}
                </button>
              </div>
            </div>

            <!-- Mode content (separate from the toolbar row) -->
            <div class="mt-3" :key="ensureAssignState(teamAbb).mode">
              <!-- BOS IN / BOS OUT (Manage BOs) -->
              <template v-if="ensureAssignState(teamAbb).mode === 'bo'">
                <div v-if="!assignedInit(teamAbb)" class="text-xs text-slate-500 py-2">
                  Select a PI / Initiative to manage its BOs.
                </div>

                <div v-else class="space-y-3">
                  <!-- BOS IN -->
                  <div>
                    <div class="text-[11px] uppercase tracking-wide text-slate-500 mb-1">
                      BOS IN
                      <span class="ml-1 text-[10px] px-1 rounded border border-slate-200 text-slate-600 bg-slate-50">
                {{ teamBoSelected(teamAbb).length }}
              </span>
                    </div>

                    <div v-if="teamBoSelected(teamAbb).length" class="flex flex-wrap gap-2">
                      <button
                          v-for="bo in [...teamBoSelected(teamAbb)].sort((a,b)=>a.issueKey.localeCompare(b.issueKey))"
                          :key="bo.issueKey"
                          class="group flex items-start gap-2 rounded-lg border border-emerald-200 bg-white hover:bg-emerald-50 px-2 py-1 text-left"
                          :aria-label="`Remove ${bo.issueKey} from this team/release`"
                          @click="demoteBo(teamAbb, bo)"
                          v-tippy="{ content: (bo.title || bo.summary) || bo.issueKey }"
                      >
                        <img :src="ICONS.bo" alt="" class="h-4 w-4 rounded mt-0.5"/>
                        <div class="min-w-0">
                          <div class="text-xs font-medium text-emerald-900">
                            <span class="text-slate-800">{{ bo.issueKey }}</span>
                            <span class="mx-1 text-slate-400">—</span>
                            <span class="text-slate-700">{{ truncateTitle(bo.title || bo.summary, 30) }}</span>
                          </div>
                        </div>
                      </button>
                    </div>
                    <div v-else class="text-xs text-slate-400">None.</div>
                  </div>

                  <!-- BOS OUT -->
                  <div>
                    <div class="text-[11px] uppercase tracking-wide text-slate-500 mb-1">
                      BOS OUT
                      <span class="ml-1 text-[10px] px-1 rounded border border-slate-200 text-slate-600 bg-slate-50">
                {{ teamBoHidden(teamAbb).length }}
              </span>
                    </div>

                    <div v-if="teamBoHidden(teamAbb).length" class="flex flex-wrap gap-2">
                      <button
                          v-for="bo in [...teamBoHidden(teamAbb)].sort((a,b)=>a.issueKey.localeCompare(b.issueKey))"
                          :key="bo.issueKey"
                          class="group flex items-start gap-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2 py-1 text-left"
                          :aria-label="`Add ${bo.issueKey} to this team/release`"
                          @click="promoteBo(teamAbb, bo)"
                          v-tippy="{ content: (bo.title || bo.summary) || bo.issueKey }"
                      >
                        <img :src="ICONS.bo" alt="" class="h-4 w-4 rounded mt-0.5"/>
                        <div class="min-w-0">
                          <div class="text-xs font-medium text-slate-800">
                            <span class="text-slate-800">{{ bo.issueKey }}</span>
                            <span class="mx-1 text-slate-400">—</span>
                            <span class="text-slate-700">{{ truncateTitle(bo.title || bo.summary, 30) }}</span>
                          </div>
                        </div>
                      </button>
                    </div>
                    <div v-else class="text-xs text-slate-400">None.</div>
                  </div>
                </div>
              </template>
            </div>
            <!-- TICKETS mode content is rendered in the grid, not here -->
          </div>
        </div>

        <!-- Columns -->
        <div
            class="grid grid-cols-12 gap-2 px-4 py-2 border-t border-slate-200 text-xs font-medium text-slate-500 uppercase tracking-wide"
        >
          <div class="col-span-2">PI / Initiative</div>
          <div class="col-span-3">Business Objective</div>
          <div class="col-span-3">Ticket</div>
          <div class="col-span-2">FE / BE</div>
          <div class="col-span-1">Dependencies</div>
          <div class="col-span-1">Notes</div>
        </div>

        <!-- Rows -->
        <div class="px-4 pb-4">
          <div class="space-y-2">
            <div
                v-for="init in teamBuckets.buckets[teamAbb]"
                :key="init.id"
                :class="cardDragClass(teamAbb, init.id)"
                class="rounded-xl border border-slate-200 overflow-hidden"
                draggable="true"
                @dragend="onDragEnd"
                @dragstart="onDragStart(teamAbb, init.id, $event)"
            >
              <div class="grid grid-cols-12 gap-2 items-stretch">
                <!-- PI/I card -->
                <div class="col-span-2 bg-slate-50 p-3 cursor-grab active:cursor-grabbing">
                  <div class="relative rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px] flex flex-col">
                    <div class="absolute top-2 right-2 flex flex-col gap-1">
                      <button
                          class="text-[11px] px-1.5 py-0.5 rounded border border-slate-300 hover:bg-slate-50"
                          title="Refresh from Jira"
                          @click.stop="refreshOne(init)"
                      >Refresh
                      </button>
                      <button
                          class="text-[11px] px-1.5 py-0.5 rounded border border-rose-200 text-rose-700 hover:bg-rose-50"
                          title="Remove from release"
                          @click.stop="removeInitiativeFromRelease(init.id)"
                      >Remove
                      </button>
                    </div>
                    <div class="min-w-0 pr-20">
                      <div class="flex items-start gap-2">
                        <img :src="ICONS[initiativeKind(init)]" alt="" class="h-4 w-4 rounded mt-0.5"/>
                        <div class="min-w-0 text-left">
                          <div class="text-sm leading-snug">
                            <a :href="jiraHref(init.link)" class="text-brand hover:underline" rel="noopener"
                               target="_blank">{{ init.link }}</a>
                            <span v-if="init.link && (init.title || init.jiraTitle)"
                                  class="mx-1 text-slate-400">—</span>
                            <span class="whitespace-normal break-words">{{
                                init.title || init.jiraTitle || 'Untitled'
                              }}</span>
                          </div>
                          <div v-if="init.jiraStatus" :class="statusLozengeClass(init.jiraStatus)"
                               class="mt-1 inline-block text-[11px] rounded px-1.5 py-0.5 border">
                            {{ init.jiraStatus }}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <!-- Right side -->
                <div class="col-span-10">
                  <div class="divide-y divide-slate-100">
                    <!-- BO rows -->
                    <div
                        v-for="bo in boAvailableFor(init).filter(b => isBoSelected(teamAbb, init, b)).sort(boSort)"
                        :key="bo.issueKey"
                        class="p-3"
                    >
                      <div class="grid grid-cols-10 gap-2">
                        <!-- BO card -->
                        <div class="col-span-3">
                          <div
                              class="relative rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px] flex flex-col">
                            <button
                                class="absolute top-2 right-2 text-[11px] px-1.5 py-0.5 rounded border border-rose-200 text-rose-700 hover:bg-rose-50"
                                title="Hide BO in this team/release"
                                @click.stop="demoteBo(teamAbb, bo)"
                            >Remove
                            </button>
                            <div class="min-w-0 pr-16">
                              <div class="flex items-start gap-2">
                                <img :src="ICONS.bo" alt="" class="h-4 w-4 rounded mt-0.5"/>
                                <div class="min-w-0 text-left">
                                  <div class="text-sm font-medium leading-snug">
                                    <a :href="jiraHref(bo.issueKey)" class="text-brand hover:underline"
                                       rel="noopener"
                                       target="_blank">{{ bo.issueKey }}</a>
                                    <span class="mx-1 text-slate-400">—</span>
                                    <a :href="jiraHref(bo.issueKey)" :title="bo.title || bo.summary || bo.issueKey"
                                       class="hover:underline whitespace-normal break-words"
                                       rel="noopener"
                                       target="_blank">
                                      {{ bo.title || bo.summary || bo.issueKey }}
                                    </a>
                                    <!-- ✅ Value badge -->
                                    <span v-if="valueBadge(bo)" :class="['ml-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[11px]', valueBadge(bo)!.cls]">
    <span>◆</span><span>{{ valueBadge(bo)!.text }}</span>
  </span>
                                  </div>
                                  <div v-if="bo.description" class="text-xs text-slate-600 mt-1 line-clamp-2">
                                    {{ bo.description }}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>

                        <!-- Ticket first row -->
                        <div class="col-span-3">
                          <template v-if="firstSelectedTicketForBO(teamAbb, init, bo)">
                            <div class="relative rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px]">
                              <button
                                  class="absolute top-2 right-2 text-xs px-1.5 py-0.5 rounded border border-rose-200 text-rose-700 hover:bg-rose-50"
                                  title="Unlink from BO"
                                  @click.stop="toggleTicket(teamAbb, init, bo, firstSelectedTicketForBO(teamAbb, init, bo) as any)"
                              >Remove
                              </button>
                              <div class="min-w-0 pr-16">
                                <div class="flex items-start gap-2">
                                  <img :src="ICONS.issue" alt="" class="h-4 w-4 rounded mt-0.5"/>
                                  <div class="min-w-0 text-left">
                                    <div class="text-sm leading-snug">
                                      <a
                                          :href="jiraHref((firstSelectedTicketForBO(teamAbb, init, bo) as any).link)"
                                          class="text-brand hover:underline" rel="noopener"
                                          target="_blank"
                                      >{{ (firstSelectedTicketForBO(teamAbb, init, bo) as any).link }}</a>
                                      <span class="mx-1 text-slate-400">—</span>
                                      <a
                                          :href="jiraHref((firstSelectedTicketForBO(teamAbb, init, bo) as any).link)"
                                          class="hover:underline whitespace-normal break-words" rel="noopener"
                                          target="_blank"
                                      >
                                        {{
                                          (firstSelectedTicketForBO(teamAbb, init, bo) as any).title
                                          || (firstSelectedTicketForBO(teamAbb, init, bo) as any).jiraTitle
                                          || (firstSelectedTicketForBO(teamAbb, init, bo) as any).link
                                        }}
                                      </a>
                                    </div>
                                    <div
                                        v-if="(firstSelectedTicketForBO(teamAbb, init, bo) as any).jiraStatus"
                                        :class="statusLozengeClass((firstSelectedTicketForBO(teamAbb, init, bo) as any).jiraStatus)"
                                        class="mt-1 inline-block text-[11px] rounded px-1.5 py-0.5 border"
                                    >
                                      {{ (firstSelectedTicketForBO(teamAbb, init, bo) as any).jiraStatus }}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </template>
                          <template v-else>
                            <div
                                class="rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px] flex items-center justify-center text-sm text-slate-400">
                              No selected tickets
                            </div>
                          </template>
                        </div>

                        <!-- FE/BE first row -->
                        <div class="col-span-2">
                          <template v-if="firstSelectedTicketForBO(teamAbb, init, bo)">
                            <div class="rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px] flex flex-col">
                              <div class="w-full flex items-center gap-2">
                                <input
                                    :value="getTeamEstimate(firstSelectedTicketForBO(teamAbb, init, bo) as any, teamAbb, 'fe')"
                                    class="w-[48%] px-2 py-1 border border-slate-300 rounded text-sm"
                                    min="0" placeholder="FE" step="1" type="number"
                                    @input="onEditEstimate(firstSelectedTicketForBO(teamAbb, init, bo) as any, teamAbb, 'fe', $event)"
                                />
                                <input
                                    :value="getTeamEstimate(firstSelectedTicketForBO(teamAbb, init, bo) as any, teamAbb, 'be')"
                                    class="w-[48%] px-2 py-1 border border-slate-300 rounded text-sm"
                                    min="0" placeholder="BE" step="1" type="number"
                                    @input="onEditEstimate(firstSelectedTicketForBO(teamAbb, init, bo) as any, teamAbb, 'be', $event)"
                                />
                              </div>
                            </div>
                          </template>
                          <template v-else>
                            <div class="rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px]"></div>
                          </template>
                        </div>

                        <!-- Dependencies first row -->
                        <!-- Dependencies -->
                        <div class="col-span-1">
                          <template v-if="firstSelectedTicketForBO(teamAbb, init, bo)">
                            <div class="relative rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px]">
                              <div class="w-full flex flex-wrap gap-1 overflow-hidden">
                                <!-- visible chips -->
                                <span
                                    v-for="d in depsDisplay(firstSelectedTicketForBO(teamAbb, init, bo)).visible"
                                    :key="String((d && d.key) || d)"
                                    class="px-2 py-0.5 rounded-full text-[11px] leading-tight border border-slate-300 bg-white whitespace-nowrap"
                                    v-tippy="{ content: depLabel(d) }"
                                >
          {{ typeof d === 'string' ? d : (d.key || d.link || d.id) }}
        </span>

                                <!-- +N more chip -->
                                <span
                                    v-if="depsDisplay(firstSelectedTicketForBO(teamAbb, init, bo)).hiddenCount > 0"
                                    class="px-2 py-0.5 rounded-full text-[11px] leading-tight border border-slate-300 bg-white whitespace-nowrap"
                                    v-tippy="{ content: `${depsDisplay(firstSelectedTicketForBO(teamAbb, init, bo)).hiddenCount} more…` }"
                                >
          +{{ depsDisplay(firstSelectedTicketForBO(teamAbb, init, bo)).hiddenCount }} more
        </span>
                              </div>

                              <!-- bottom fade so the cutoff looks intentional -->
                              <div class="pointer-events-none absolute bottom-0 left-0 right-0 h-6 bg-gradient-to-t from-slate-100 to-transparent rounded-b"></div>
                            </div>
                          </template>
                          <template v-else>
                            <div class="rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px]"></div>
                          </template>
                        </div>

                        <!-- Notes first row (per ticket) -->
                        <div class="col-span-1">
                          <template v-if="firstSelectedTicketForBO(teamAbb, init, bo)">
                            <div class="rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px] flex">
                              <textarea
                                  :value="getTeamNote(firstSelectedTicketForBO(teamAbb, init, bo) as any, teamAbb)"
                                  class="w-full h-full min-h-[72px] px-2 py-1 border border-slate-300 rounded text-sm"
                                  placeholder="Notes"
                                  @input="setTeamNote(firstSelectedTicketForBO(teamAbb, init, bo) as any, teamAbb, ($event.target as HTMLTextAreaElement).value)"
                              />
                            </div>
                          </template>
                          <template v-else>
                            <div class="rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px]"></div>
                          </template>
                        </div>

                        <!-- Remaining ticket rows -->
                        <template v-for="t in remainingSelectedTicketsForBO(teamAbb, init, bo)" :key="t.link + ':row'">
                          <div class="col-span-3"></div>
                          <div class="col-span-3">
                            <div class="relative rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px]">
                              <button
                                  class="absolute top-2 right-2 text-xs px-1.5 py-0.5 rounded border border-rose-200 text-rose-700 hover:bg-rose-50"
                                  title="Unlink from BO"
                                  @click.stop="toggleTicket(teamAbb, init, bo, t)"
                              >Remove
                              </button>
                              <div class="min-w-0 pr-16">
                                <div class="flex items-start gap-2">
                                  <img :src="ICONS.issue" alt="" class="h-4 w-4 rounded mt-0.5"/>
                                  <div class="min-w-0 text-left">
                                    <div class="text-sm leading-snug">
                                      <a :href="jiraHref(t.link)" class="text-brand hover:underline" rel="noopener"
                                         target="_blank">{{ t.link }}</a>
                                      <span class="mx-1 text-slate-400">—</span>
                                      <a :href="jiraHref(t.link)" class="hover:underline whitespace-normal break-words"
                                         rel="noopener"
                                         target="_blank">
                                        {{ t.title || t.jiraTitle || t.link }}
                                      </a>
                                    </div>
                                    <div v-if="t.jiraStatus"
                                         :class="statusLozengeClass(t.jiraStatus)"
                                         class="mt-1 inline-block text-[11px] rounded px-1.5 py-0.5 border">
                                      {{ t.jiraStatus }}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>

                          <div class="col-span-2">
                            <div class="rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px] flex flex-col">
                              <div class="w-full flex items-center gap-2">
                                <input
                                    :value="getTeamEstimate(t, teamAbb, 'fe')"
                                    class="w-[48%] px-2 py-1 border border-slate-300 rounded text-sm"
                                    min="0" placeholder="FE" step="1" type="number"
                                    @input="onEditEstimate(t, teamAbb, 'fe', $event)"
                                />
                                <input
                                    :value="getTeamEstimate(t, teamAbb, 'be')"
                                    class="w-[48%] px-2 py-1 border border-slate-300 rounded text-sm"
                                    min="0" placeholder="BE" step="1" type="number"
                                    @input="onEditEstimate(t, teamAbb, 'be', $event)"
                                />
                              </div>
                            </div>
                          </div>

                          <div class="col-span-1">
                            <div class="relative rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px]">
                              <div class="w-full flex flex-wrap gap-1 overflow-hidden">
      <span
          v-for="d in depsDisplay(t).visible"
          :key="String((d && d.key) || d)"
          class="px-2 py-0.5 rounded-full text-[11px] leading-tight border border-slate-300 bg-white whitespace-nowrap"
          v-tippy="{ content: depLabel(d) }"
      >
        {{ typeof d === 'string' ? d : (d.key || d.link || d.id) }}
      </span>
                                <span
                                    v-if="depsDisplay(t).hiddenCount > 0"
                                    class="px-2 py-0.5 rounded-full text-[11px] leading-tight border border-slate-300 bg-white whitespace-nowrap"
                                    v-tippy="{ content: `${depsDisplay(t).hiddenCount} more…` }"
                                >
        +{{ depsDisplay(t).hiddenCount }} more
      </span>
                              </div>
                              <div class="pointer-events-none absolute bottom-0 left-0 right-0 h-6 bg-gradient-to-t from-slate-100 to-transparent rounded-b"></div>
                            </div>
                          </div>



                          <div class="col-span-1">
                            <div class="rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px] flex">
                              <textarea
                                  :value="getTeamNote(t, teamAbb)"
                                  class="w-full h-full min-h-[72px] px-2 py-1 border border-slate-300 rounded text-sm"
                                  placeholder="Notes"
                                  @input="setTeamNote(t, teamAbb, ($event.target as HTMLTextAreaElement).value)"
                              />
                            </div>
                          </div>
                        </template>
                      </div>
                    </div>

                    <!-- Empty state when no BOs selected -->
                    <div
                        v-if="boAvailableFor(init).filter(b => isBoSelected(teamAbb, init, b)).length === 0"
                        class="p-3"
                    >
                      <div class="grid grid-cols-10 gap-2">
                        <div class="col-span-3">
                          <div
                              class="rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px] flex items-center text-sm text-slate-500">
                            No Business Objectives selected for this team/release.
                          </div>
                        </div>
                        <div class="col-span-3">
                          <div
                              class="rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px] flex items-center text-sm text-slate-400">
                            Select BOs via Team Tools ↑
                          </div>
                        </div>
                        <div class="col-span-2">
                          <div class="rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px]"></div>
                        </div>
                        <div class="col-span-1">
                          <div class="rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px]"></div>
                        </div>
                        <div class="col-span-1">
                          <div class="rounded border border-slate-200 bg-slate-100 p-2 min-h-[100px]"></div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div> <!-- right -->
              </div> <!-- row -->
            </div>
          </div>
        </div>
        <!-- Capacity / Effort Footer -->
        <div class="border-t border-slate-200 bg-slate-50/60 px-4 py-2">
          <!-- Collapsed summary (toggle) -->
          <button
              class="w-full flex items-center justify-between text-left text-xs text-slate-700 hover:text-slate-900"
              @click="_toggle(teamAbb)"
          >
            <div class="flex flex-wrap items-center gap-2">
              <!-- Total -->
              <span
                  :class="[
    'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border',
    _totEff(teamAbb) > _totCap(teamAbb)
      ? 'border-slate-300 bg-white text-slate-700'
      : 'border-slate-300 bg-white text-slate-700'
  ]"
              >
  <span class="font-medium">Total</span>
  <span class="text-slate-500">·</span>
  <span>{{ _fmtH(_totEff(teamAbb)) }} / {{ _fmtH(_totCap(teamAbb)) }}</span>
  <span class="text-slate-400">
    ({{ _pctExact(_totEff(teamAbb), _totCap(teamAbb)) }}%)
  </span>
</span>

              <!-- FE -->
              <span
                  v-tippy="{ content: `Front-end effort ${_feEff(teamAbb)}h / ${_feCap(teamAbb)}h (${_pct(_feEff(teamAbb), _feCap(teamAbb))}%)` }"
                  :class="[
    'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border',
    _feOver(teamAbb) > 0
      ? 'border-rose-300 bg-rose-50 text-rose-700'
      : 'border-slate-300 bg-white text-slate-700'
  ]"
              >
  <span class="font-medium">FE</span>
  <span class="text-slate-500">·</span>
  <span>{{ _fmtH(_feEff(teamAbb)) }} / {{ _fmtH(_feCap(teamAbb)) }}</span>
  <span class="text-slate-400">
    ({{ _pct(_feEff(teamAbb), _feCap(teamAbb)) }}%)
  </span>
</span>

              <!-- BE -->
              <span
                  v-tippy="{ content: `Back-end effort ${_beEff(teamAbb)}h / ${_beCap(teamAbb)}h (${_pct(_beEff(teamAbb), _beCap(teamAbb))}%)` }"
                  :class="[
    'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border',
    _beOver(teamAbb) > 0
      ? 'border-rose-300 bg-rose-50 text-rose-700'
      : 'border-slate-300 bg-white text-slate-700'
  ]"
              >
  <span class="font-medium">BE</span>
  <span class="text-slate-500">·</span>
  <span>{{ _fmtH(_beEff(teamAbb)) }} / {{ _fmtH(_beCap(teamAbb)) }}</span>
  <span class="text-slate-400">
    ({{ _pct(_beEff(teamAbb), _beCap(teamAbb)) }}%)
  </span>
</span>

              <!-- Bugs -->
              <span
                  v-tippy="{ content: `Bugs reserve ${_bugs(teamAbb)}h of ${_totCap(teamAbb)}h (${_pct(_bugs(teamAbb), _totCap(teamAbb))}%)` }"
                  class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-slate-300 bg-white"
              >
  <span>🐞 Bugs</span>
  <span class="text-slate-500">·</span>
  <span>{{ _fmtH(_bugs(teamAbb)) }}</span>
  <span class="text-slate-400">({{ _pct(_bugs(teamAbb), _totCap(teamAbb)) }}%)</span>
</span>

              <!-- Misc -->
              <span
                  v-tippy="{ content: `Misc reserve ${_misc(teamAbb)}h of ${_totCap(teamAbb)}h (${_pct(_misc(teamAbb), _totCap(teamAbb))}%)` }"
                  class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-slate-300 bg-white"
              >
  <span>🧰 Misc</span>
  <span class="text-slate-500">·</span>
  <span>{{ _fmtH(_misc(teamAbb)) }}</span>
  <span class="text-slate-400">({{ _pct(_misc(teamAbb), _totCap(teamAbb)) }}%)</span>
</span>
              <!-- Overflow pill (appears only if needed) -->
              <span
                  v-if="_over(teamAbb) > 0"
                  v-tippy="{ content: `Overflow: exceeded by ${_over(teamAbb)}h` }"
                  class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-rose-300 bg-rose-50 text-rose-700"
              >
        <span class="font-medium">Overflow</span>
        <span class="text-slate-500">·</span>
        <span>+{{ _fmtH(_over(teamAbb)) }}</span>
        <span class="text-slate-400">({{ _pct(_over(teamAbb), _totCap(teamAbb)) }}%)</span>
      </span>
            </div>

            <!-- Toggle caret -->
            <div class="flex items-center gap-1 text-slate-500">
              <span>{{ _isOpen(teamAbb) ? 'Hide' : 'Show' }} capacity</span>
              <span class="transition-transform" :class="{ 'rotate-180': _isOpen(teamAbb) }">▾</span>
            </div>
          </button>

          <!-- Expanded single bar -->
          <!-- Expanded single bar -->
          <div v-if="_isOpen(teamAbb)" class="mt-2 rounded-lg border border-slate-200 bg-white p-3">
            <div class="relative h-8 rounded-md bg-slate-100 ring-1 ring-inset ring-slate-200">
              <!-- Single rail; pieces sized by denom = max(totalCap, totalEff) -->
              <div class="absolute inset-0 flex overflow-hidden rounded-md z-0">
                <!-- FE within -->
                <div
                    v-if="_feWithin(teamAbb) > 0"
                    class="h-full flex items-center justify-center text-[10px] font-medium text-white bg-emerald-400"
                    :style="{ width: _wByDenom(teamAbb, _feWithin(teamAbb)) }"
                    v-tippy="{ content: `FE within: ${_fmtH(_feWithin(teamAbb))}` }"
                    aria-label="Front-end effort within capacity"
                >
                  FE {{ _fmtH(_feEff(teamAbb)) }}
                </div>
                <!-- FE unused (gray) OR overflow (red) -->
                <div
                    v-if="_feUnused(teamAbb) > 0"
                    class="h-full flex items-center justify-center text-[10px] font-medium text-slate-700 bg-slate-200"
                    :style="{ width: _wByDenom(teamAbb, _feUnused(teamAbb)) }"
                    v-tippy="{ content: `FE unused: ${_fmtH(_feUnused(teamAbb))}` }"
                    aria-label="Front-end unused capacity"
                />
                <div
                    v-else-if="_feOver(teamAbb) > 0"
                    class="h-full flex items-center justify-center text-[10px] font-semibold text-white bg-rose-500/90"
                    :style="{ width: _wByDenom(teamAbb, _feOver(teamAbb)) }"
                    v-tippy="{ content: `FE overflow: +${_fmtH(_feOver(teamAbb))}` }"
                    aria-label="Front-end overflow"
                >
                  +{{ _fmtH(_feOver(teamAbb)) }}
                </div>

                <!-- BE within -->
                <div
                    v-if="_beWithin(teamAbb) > 0"
                    class="h-full flex items-center justify-center text-[10px] font-medium text-white bg-sky-400"
                    :style="{ width: _wByDenom(teamAbb, _beWithin(teamAbb)) }"
                    v-tippy="{ content: `BE within: ${_fmtH(_beWithin(teamAbb))}` }"
                    aria-label="Back-end effort within capacity"
                >
                  BE {{ _fmtH(_beEff(teamAbb)) }}
                </div>
                <!-- BE unused (gray) OR overflow (red) -->
                <div
                    v-if="_beUnused(teamAbb) > 0"
                    class="h-full flex items-center justify-center text-[10px] font-medium text-slate-700 bg-slate-200"
                    :style="{ width: _wByDenom(teamAbb, _beUnused(teamAbb)) }"
                    v-tippy="{ content: `BE unused: ${_fmtH(_beUnused(teamAbb))}` }"
                    aria-label="Back-end unused capacity"
                />
                <div
                    v-else-if="_beOver(teamAbb) > 0"
                    class="h-full flex items-center justify-center text-[10px] font-semibold text-white bg-rose-500/90"
                    :style="{ width: _wByDenom(teamAbb, _beOver(teamAbb)) }"
                    v-tippy="{ content: `BE overflow: +${_fmtH(_beOver(teamAbb))}` }"
                    aria-label="Back-end overflow"
                >
                  +{{ _fmtH(_beOver(teamAbb)) }}
                </div>

                <!-- Bugs -->
                <div
                    v-if="_bugs(teamAbb) > 0"
                    class="h-full flex items-center justify-center text-[10px] font-medium text-slate-900 bg-amber-300"
                    :style="{ width: _wByDenom(teamAbb, _bugs(teamAbb)) }"
                    v-tippy="{ content: `Bugs: ${_fmtH(_bugs(teamAbb))}` }"
                    aria-label="Bugs reservation"
                >
                  {{ _fmtH(_bugs(teamAbb)) }}
                </div>

                <!-- Misc -->
                <div
                    v-if="_misc(teamAbb) > 0"
                    class="h-full flex items-center justify-center text-[10px] font-medium text-slate-900 bg-violet-300"
                    :style="{ width: _wByDenom(teamAbb, _misc(teamAbb)) }"
                    v-tippy="{ content: `Misc: ${_fmtH(_misc(teamAbb))}` }"
                    aria-label="Miscellaneous reservation"
                >
                  {{ _fmtH(_misc(teamAbb)) }}
                </div>
              </div>
            </div>

            <!-- Legend -->
            <div class="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
              <div class="flex items-center gap-1"><span class="h-2 w-2 rounded-sm bg-emerald-400"></span>FE</div>
              <div class="flex items-center gap-1"><span class="h-2 w-2 rounded-sm bg-sky-400"></span>BE</div>
              <div class="flex items-center gap-1"><span class="h-2 w-2 rounded-sm bg-slate-300"></span>Unused (FE/BE)
              </div>
              <div class="flex items-center gap-1"><span class="h-2 w-2 rounded-sm bg-rose-500/90"></span>Overflow</div>
              <div class="flex items-center gap-1"><span class="h-2 w-2 rounded-sm bg-amber-300"></span>Bugs</div>
              <div class="flex items-center gap-1"><span class="h-2 w-2 rounded-sm bg-violet-300"></span>Misc</div>
            </div>
          </div>
        </div>
        <!-- End footer -->
      </div>
    </div>

    <div v-else class="text-slate-500">No release selected.</div>
  </div>
</template>