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
            Epics
          </div>
          <div ref="sidebarScrollEl" class="overflow-y-auto flex-1 p-3" @scroll="onSidebarScroll">
      <input
          v-model="filterRaw"
          type="text"
          placeholder="Search epics"
          class="w-full p-2 border rounded mb-4"
      />

      <section class="mb-4">
        <details :open="leftExpanded" @toggle="onLeftExpandedToggle">
          <summary
              role="button"
              class="flex items-center justify-between cursor-pointer select-none"
          >
            <h3 class="font-semibold text-md">
              Epics
              <span class="ml-2 text-xs text-gray-500">({{ leftCards.length }})</span>
            </h3>
            <svg
                class="w-5 h-5 transition-transform"
                :class="leftExpanded ? 'rotate-90' : ''"
                fill="none" stroke="currentColor" viewBox="0 0 24 24"
            >
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
            </svg>
          </summary>

          <div
              class="mt-2 flex items-center justify-center h-[36px] border-2 border-dashed border-gray-300 rounded bg-gray-50 text-xs text-gray-600 select-none"
              @dragover.prevent
              @drop.prevent="onDropKeyToOwnBudget($event)"
          >
            Drop here to set own budget
          </div>

          <div class="mt-2 space-y-1">
            <div
                v-for="card in leftCards"
                :key="card.key"
                class="mb-1 rounded-md border overflow-hidden select-none"
                :style="epicPlanningRowStyle(true)"
            >
              <details :open="leftOpen[card.key] === true" @toggle="onLeftCardToggle(card.key, $event)">
                <summary
                    role="button"
                    class="list-none p-0 cursor-pointer"
                    v-tippy="String(card.title || '')"
                >
                  <div class="flex items-center gap-1 px-2 py-2 min-w-0">
                    <span
                        class="inline-flex items-center justify-center w-5 h-5 rounded text-gray-500 hover:text-gray-700 cursor-grab shrink-0"
                        title="Drag to a budget lane"
                        draggable="true"
                        @dragstart.stop="onDragStartKey($event, card.key)"
                        @click.stop
                    >⠋</span>
                    <img src="/images/epic.png" alt="" class="w-4 h-4 shrink-0 opacity-70"/>
                    <span
                        v-if="!card.candidate && card.link"
                        class="inline-flex shrink-0 justify-center items-center w-[12ch] text-[11px] font-semibold px-1.5 py-0.5 rounded border border-gray-300 bg-gray-100 text-gray-700 tabular-nums truncate"
                    >{{ card.link }}</span>
                    <span
                        class="inline-flex h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-gray-300/80 mx-1.5"
                        :class="keyHeaderStats(card.key).remaining < 0 ? 'bg-red-600' : 'bg-green-600'"
                    />
                    <span class="truncate text-sm font-semibold text-gray-900 flex-1 min-w-0">
                      {{ card.candidate ? (card.title || card.link || '—') : (card.title || card.link || '—') }}
                    </span>
                    <svg
                        class="w-5 h-5 shrink-0 transition-transform"
                        :class="leftOpen[card.key] ? 'rotate-90' : ''"
                        fill="none" stroke="currentColor" viewBox="0 0 24 24"
                    >
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
                    </svg>
                  </div>
                </summary>

              <div class="px-3 pb-3 pt-1 text-sm border-t border-gray-200/60 bg-white/40">
                <div class="flex items-center gap-2">
                  <label class="text-xs text-gray-600 w-20 shrink-0">Budget</label>
                  <input
                      :value="draftFor(card.key, card.representative.budget)"
                      type="text"
                      inputmode="numeric"
                      pattern="\d*"
                      autocomplete="off"
                      enterkeyhint="done"
                      class="w-full border rounded px-2 py-1 text-sm text-right"
                      @focus="onDraftFocus(card.key, card.representative.budget)"
                      @input="onDraftInput(card.key, ($event.target as HTMLInputElement).value)"
                      @beforeinput="onBeforeInputDigitsOnly($event)"
                      @keydown="onKeyDownDigitsOnly"
                      @paste.prevent="onPasteDigitsOnly($event, card.key)"
                      @drop.prevent="onDropDigitsOnly($event, card.key)"
                      @wheel.prevent
                      @keydown.enter.prevent="commitBudgetLeftByKey(card.key)"
                      @keydown.esc.prevent="revertDraft(card.key)"
                      @blur="commitBudgetLeftByKey(card.key)"
                  />
                </div>
                <!-- NEW: vertical stats, same semantics as the lane headers -->
                <div class="mt-3 text-xs text-gray-700 space-y-1">
                  <div class="flex items-center justify-between">
                    <span class="text-gray-600">Budget</span>
                    <strong class="tabular-nums">{{ keyHeaderStats(card.key).budget }}</strong>
                  </div>
                  <div class="flex items-center justify-between">
                    <span class="text-gray-600">Spent</span>
                    <strong class="tabular-nums">{{ keyHeaderStats(card.key).spent }}</strong>
                  </div>
                  <div class="flex items-center justify-between">
                    <span class="text-gray-600">Future</span>
                    <strong class="tabular-nums">{{ keyHeaderStats(card.key).future }}</strong>
                  </div>
                  <div class="flex items-center justify-between">
                    <span class="text-gray-600">Remaining</span>
                    <strong
                        class="tabular-nums"
                        :class="keyHeaderStats(card.key).remaining < 0 ? 'text-red-600' : ''"
                    >
                      {{ keyHeaderStats(card.key).remaining }}
                    </strong>
                  </div>
                </div>
              </div>
              </details>
            </div>

            <div v-if="leftCards.length === 0" class="text-xs text-gray-500 italic">
              No epics with own budgets. Clear the filter or check releases data.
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

        <!-- Right: budget lanes -->
        <div ref="rightScrollEl" class="flex-1 overflow-auto bg-gray-50 flex flex-col min-w-0" @scroll="onRightScroll">
          <div class="sticky top-0 z-10 px-4 py-2 flex items-center text-xs font-bold uppercase tracking-wide text-gray-600 border-b border-gray-200 bg-gray-100 shrink-0">
            <span>Budget lanes</span>
          </div>
          <div class="p-4 flex-1 min-h-0">
      <div class="flex items-center mb-3">
        <button
            @click="addLane"
            class="text-brand hover:text-brand-hover"
            title="Create a new shared budget lane"
        >
          + Add Budget
        </button>
        <div class="flex-1"></div>
      </div>

      <div v-if="laneList.length === 0" class="text-sm text-gray-500 italic">
        No budget lanes yet. Click “Add budget” and drag items from the left.
      </div>

      <div class="pr-1 space-y-1">
        <details
            v-for="lane in laneList"
            :key="lane.id"
            :open="isLaneExpanded(lane.id)"
            class="mb-1 rounded-md border overflow-hidden"
            :style="budgetLaneRowStyle()"
            @toggle="onLaneExpandedToggle(lane.id, $event)"
        >
          <summary
              role="button"
              class="list-none p-0 cursor-pointer"
          >
            <div class="flex items-center gap-2 px-2 py-2 min-w-0">
              <button
                  aria-label="Delete lane"
                  @click.stop="deleteLane(lane.id)"
                  class="text-red-600 hover:text-red-800 inline-flex items-center select-none shrink-0"
              >
                <TrashIcon class="w-4 h-4"/>
              </button>
              <span
                  class="inline-flex h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-gray-300/80"
                  :class="laneHeaderStats(lane).remaining < 0 ? 'bg-red-600' : 'bg-green-600'"
              />
              <span class="truncate text-sm font-semibold text-gray-900 flex-1 min-w-0" v-tippy="laneTitle(lane)">
                {{ laneTitle(lane) }}
              </span>
              <span
                  v-if="laneWarnings[lane.id]"
                  class="inline-flex items-center text-amber-600 text-xs shrink-0"
                  v-tippy="laneWarnings[lane.id]"
                  aria-label="Budget warning"
              >⚠︎</span>
              <div class="hidden xl:grid text-xs text-gray-700 grid-cols-4 gap-3 shrink-0 tabular-nums">
                <div><span class="text-gray-500">Budget </span><strong>{{ laneHeaderStats(lane).budget }}</strong></div>
                <div><span class="text-gray-500">Spent </span><strong>{{ laneHeaderStats(lane).spent }}</strong></div>
                <div><span class="text-gray-500">Future </span><strong>{{ laneHeaderStats(lane).future }}</strong></div>
                <div>
                  <span class="text-gray-500">Left </span>
                  <strong :class="laneHeaderStats(lane).remaining < 0 ? 'text-red-600' : ''">
                    {{ laneHeaderStats(lane).remaining }}
                  </strong>
                </div>
              </div>
              <svg
                  class="w-5 h-5 shrink-0 transition-transform"
                  :class="isLaneExpanded(lane.id) ? 'rotate-90' : ''"
                  fill="none" stroke="currentColor" viewBox="0 0 24 24"
              >
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
              </svg>
            </div>
          </summary>

          <div class="p-2 border-t border-gray-200/60 bg-white/30">
            <div class="overflow-x-auto">
              <div class="flex gap-2 p-1">
                <div
                    v-for="card in laneCards(lane)"
                    :key="card.key"
                    class="mb-1 rounded-md border overflow-hidden flex-shrink-0 w-[280px] select-none"
                    :style="epicPlanningRowStyle(true)"
                    @dragover.prevent
                    @drop.prevent="onDropKeyToLane($event, lane.id)"
                    v-tippy="`${(card as any).candidate ? (card.title || card.link || '—') : (card.link || '—')} - ${card.title || ''}`"
                >
                  <div
                      class="cursor-grab active:cursor-grabbing px-2 py-2"
                      draggable="true"
                      @dragstart="onDragStartKey($event, card.key)"
                  >
                    <div class="flex items-center gap-1 min-w-0 mb-2">
                      <img src="/images/epic.png" alt="" class="w-4 h-4 shrink-0 opacity-70"/>
                      <span
                          v-if="!(card as any).candidate && card.link"
                          class="inline-flex shrink-0 justify-center items-center w-[12ch] text-[11px] font-semibold px-1.5 py-0.5 rounded border border-gray-300 bg-gray-100 text-gray-700 tabular-nums truncate"
                      >{{ card.link }}</span>
                      <span class="truncate text-sm font-semibold text-gray-900 flex-1 min-w-0">{{ card.title || '—' }}</span>
                    </div>
                    <div class="space-y-2 text-sm border-t border-gray-200/60 pt-2 bg-white/40 -mx-2 px-2 pb-2">
                      <div class="flex items-center gap-2">
                        <label class="text-xs text-gray-600 w-16 shrink-0">Budget</label>
                        <input
                            :value="draftFor(card.key, card.representative.budget)"
                            type="text"
                            inputmode="numeric"
                            pattern="\d*"
                            autocomplete="off"
                            enterkeyhint="done"
                            class="w-full border rounded px-2 py-1 text-sm text-right bg-white"
                            @focus="onDraftFocus(card.key, card.representative.budget)"
                            @input="onDraftInput(card.key, ($event.target as HTMLInputElement).value)"
                            @beforeinput="onBeforeInputDigitsOnly($event)"
                            @keydown="onKeyDownDigitsOnly"
                            @paste.prevent="onPasteDigitsOnly($event, card.key)"
                            @drop.prevent="onDropDigitsOnly($event, card.key)"
                            @wheel.prevent
                            @keydown.enter.prevent="commitBudgetRightByKey(card.key, lane.id)"
                            @keydown.esc.prevent="revertDraft(card.key)"
                            @blur="commitBudgetRightByKey(card.key, lane.id)"
                        />
                      </div>
                      <div class="flex items-center justify-end">
                        <button
                            aria-label="Remove from lane"
                            class="text-red-600 text-xs inline-flex items-center"
                            @click.stop="removeKeyFromLane(card.key, lane.id)"
                        >
                          <TrashIcon class="w-3.5 h-3.5 mr-1"/>
                          Move to own budget
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div
                  class="flex items-center justify-center h-[40px] border-2 border-dashed border-gray-400 rounded bg-gray-100 m-2 mt-1 select-none"
                  @dragover.prevent
                  @drop.prevent="onDropKeyToLane($event, lane.id)"
              >
                <span class="text-gray-600 text-sm">Drag an epic here</span>
              </div>
            </div>
          </div>
        </details>
      </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {computed, nextTick, onMounted, ref, watch} from 'vue';
import {nanoid} from 'nanoid';
import {TrashIcon} from 'lucide-vue-next';
import {Release} from '@/classes/businessObjects';
import {getBudgetWarnings, getGroupStats, keyOf, looksLikeJiraKey} from '@/composables/useBudget';
import {
  createDebouncedSectionSaver,
  filterBudgetLayout,
  loadUiLayoutSection,
  type BudgetUiLayout,
} from '@/composables/useUiLayoutPrefs';
import { budgetLaneRowStyle, epicPlanningRowStyle } from '@/constants/planningItemColors';
import {
  clampSidebarWidth,
  DEFAULT_SIDEBAR_WIDTH,
  useSplitPanelResizer,
} from '@/composables/useSplitPanelLayout';

const props = defineProps({releases: {type: Array, required: true}});
const emit = defineEmits(['update-releases']);

// Local state
const localReleases = ref<Release[]>(props.releases as Release[]);
const filterRaw = ref('');
const filterText = ref('');
let _filterTimer: any = null;
const savedBudgetLayout = ref<BudgetUiLayout>(loadUiLayoutSection('budget'));
const saveBudgetLayout = createDebouncedSectionSaver('budget');
const leftExpanded = ref(savedBudgetLayout.value.leftExpanded);
const leftOpen = ref<Record<string, boolean>>({...savedBudgetLayout.value.leftOpen});
const expandedLanes = ref(new Set(savedBudgetLayout.value.expandedLanes));
const sidebarWidth = ref(clampSidebarWidth(savedBudgetLayout.value.sidebarWidth || DEFAULT_SIDEBAR_WIDTH));
const sidebarScrollTop = ref(savedBudgetLayout.value.sidebarScrollTop);
const rightScrollTop = ref(savedBudgetLayout.value.rightScrollTop);
const sidebarScrollEl = ref<HTMLElement | null>(null);
const rightScrollEl = ref<HTMLElement | null>(null);
const { onResizeStart, resetSidebarWidth } = useSplitPanelResizer(sidebarWidth);
const manualLaneIds = ref<Set<string>>(new Set());
const manualLaneOrder = ref<string[]>([]);
const lastBudgetByKey = ref(new Map<string, number>());
const collator = new Intl.Collator(undefined, {sensitivity: 'base', numeric: true});

// Helpers (key/jira)
const normBid = (v: any) => {
  if (v === undefined || v === null) return '0';
  const s = String(v).trim();
  return s === '' ? '0' : s;
};

const allPis = computed<any[]>(() => (localReleases.value ?? []).flatMap((r: any) => r.initiatives ?? []));

function parseLeadingJira(s: string) {
  const t = (s ?? '').trim();
  const m = t.match(/^\s*\[?([A-Z][A-Z0-9]+-\d+)\]?\s*(?:[-–:|]\s*)?(.*)$/i);
  return m ? { jira: m[1], rest: (m[2] ?? '').trim() } : { jira: '', rest: t };
}
function extractJiraAndPlainTitle(card: { title?: string; link?: string; key?: string }) {
  const title = (card?.title ?? '').trim();
  const link  = (card?.link  ?? '').trim();
  const key   = (card?.key   ?? '').trim();
  let jira = looksLikeJiraKey(link) ? link : '';
  let plain = title;
  if (!jira) {
    const { jira: j, rest } = parseLeadingJira(title);
    if (j) { jira = j; plain = rest; }
  }
  if (!jira && looksLikeJiraKey(key)) jira = key;
  return {jira, plain};
}

function groupByKey(list: any[]) {
  const map = new Map<string, any[]>();
  for (const pi of list) {
    const k = keyOf(pi);
    if (!k) continue;
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(pi);
  }
  return map;
}

// LEFT list
const leftCards = computed(() => {
  const map = groupByKey(allPis.value);
  const f = (filterText.value || '').toLowerCase();
  const cards: Array<{ key: string; link: string; title: string; candidate: boolean; representative: any }> = [];

  for (const [key, list] of map.entries()) {
    // Skip keys that are already in a combined (lane) budget
    const anyInLane = list.some(pi => normBid(pi.budgetId) !== '0');
    if (anyInLane) continue;

    const rep = list[0];
    const link = rep?.link || key;
    const isCandidate = list.some(pi => !!(pi as any)?.candidate);

    // Derive best human title; strip Jira prefix if present
    let title = '';
    for (const pi of list) {
      const rawTitle = (pi?.title ?? '').trim();
      if (!rawTitle) continue;
      const { plain } = extractJiraAndPlainTitle({ title: rawTitle, link: pi?.link ?? '', key });
      if (plain) { title = plain; break; }
    }
    if (!title) {
      const raw = (rep?.title ?? '').trim();
      const { plain } = extractJiraAndPlainTitle({ title: raw, link: rep?.link ?? '', key });
      title = plain || raw;
    }

    if (!f || link.toLowerCase().includes(f) || title.toLowerCase().includes(f)) {
      cards.push({ key, link, title, candidate: isCandidate, representative: rep });
    }
  }

  cards.sort((a, b) => {
    const byLink = String(a.link).localeCompare(String(b.link));
    return byLink !== 0 ? byLink : String(a.title).localeCompare(String(b.title));
  });

  return cards;
});

// Lanes
type Lane = { id: string; initiatives: any[]; createdAt: Date };
const budgetLanes = ref<Lane[]>([]);
const laneList = computed(() => budgetLanes.value);

const laneWarnings = ref<Record<string, string>>({});

function setLaneWarning(laneId: string, msg: string | null) {
  if (msg) {
    laneWarnings.value[laneId] = msg;
    // Auto-clear after a short delay (tweak to taste)
    setTimeout(() => {
      if (laneWarnings.value[laneId] === msg) delete laneWarnings.value[laneId];
    }, 3500);
  } else {
    delete laneWarnings.value[laneId];
  }
}

function laneCards(lane: Lane) {
  const map = groupByKey(lane.initiatives);
  const cards: Array<{ key: string; link: string; title: string; candidate: boolean; representative: any }> = [];
  for (const [key, list] of map.entries()) {
    const rep = list[0];
    const link = rep?.link || key;
    const isCandidate = list.some(pi => !!(pi as any)?.candidate);

    const rawTitle = (rep?.title ?? '').trim();
    const { plain } = extractJiraAndPlainTitle({ title: rawTitle, link: rep?.link ?? '', key });
    const title = plain || rawTitle;

    cards.push({ key, link, title, candidate: isCandidate, representative: rep });
  }
  cards.sort((a, b) => (Number(b.representative?.budget) || 0) - (Number(a.representative?.budget) || 0));
  return cards;
}

function laneStats(lane: Lane) {
  return getGroupStats(String(lane.id), allPis.value.map(pi => ({
    ...pi,
    budget: Number(pi.budget) || 0,
    spent: Number(pi.spent) || 0,
    bFrontEnd: Number(pi.bFrontEnd) || 0,
    bBackEnd: Number(pi.bBackEnd) || 0,
  })));
}

function laneHeaderStats(lane: Lane) {
  const s = laneStats(lane);
  const budget = Number(s.budget) || 0;
  const spent = Number(s.spent) || 0;
  const forecast = Number(s.forecast) || 0;

  const future = Math.max(forecast - spent, 0);
  // allow negatives: show actual difference
  const remaining = budget - forecast;

  return { budget, spent, future, remaining };
}

// Expanders — sync from <details> toggle events (avoid fighting controlled :open on re-render)
function onLeftExpandedToggle(event: Event) {
  const open = (event.target as HTMLDetailsElement).open;
  if (open === leftExpanded.value) return;
  leftExpanded.value = open;
}

function onLeftCardToggle(key: string, event: Event) {
  const open = (event.target as HTMLDetailsElement).open;
  const wasOpen = leftOpen.value[key] === true;
  if (open === wasOpen) return;
  leftOpen.value = { ...leftOpen.value, [key]: open };
}

function isLaneExpanded(id: string) { return expandedLanes.value.has(String(id)); }

function onLaneExpandedToggle(id: string, event: Event) {
  const k = String(id);
  const open = (event.target as HTMLDetailsElement).open;
  const wasOpen = expandedLanes.value.has(k);
  if (open === wasOpen) return;
  const next = new Set(expandedLanes.value);
  if (open) next.add(k);
  else next.delete(k);
  expandedLanes.value = next;
}

function onSidebarScroll() {
  if (sidebarScrollEl.value) sidebarScrollTop.value = sidebarScrollEl.value.scrollTop;
}

function onRightScroll() {
  if (rightScrollEl.value) rightScrollTop.value = rightScrollEl.value.scrollTop;
}

function applyFilteredBudgetLayout() {
  const laneIds = laneList.value.map((lane) => lane.id);
  const cardKeys = leftCards.value.map((card) => card.key);
  const filtered = filterBudgetLayout(savedBudgetLayout.value, laneIds, cardKeys);
  leftExpanded.value = filtered.leftExpanded;
  leftOpen.value = {...filtered.leftOpen};
  expandedLanes.value = new Set(filtered.expandedLanes);
  sidebarWidth.value = clampSidebarWidth(filtered.sidebarWidth || DEFAULT_SIDEBAR_WIDTH);
  sidebarScrollTop.value = filtered.sidebarScrollTop;
  rightScrollTop.value = filtered.rightScrollTop;
}

function persistBudgetLayout() {
  saveBudgetLayout({
    sidebarWidth: sidebarWidth.value,
    leftExpanded: leftExpanded.value,
    leftOpen: {...leftOpen.value},
    expandedLanes: [...expandedLanes.value],
    sidebarScrollTop: sidebarScrollTop.value,
    rightScrollTop: rightScrollTop.value,
  });
}

watch(
    [sidebarWidth, leftExpanded, leftOpen, expandedLanes, sidebarScrollTop, rightScrollTop],
    persistBudgetLayout,
    {deep: true},
);

// De-dupe helper
function laneCardsDedupeRaw(list: any[]) {
  const byKey = new Map<string, any>();
  for (const pi of list) {
    const k = keyOf(pi);
    if (!byKey.has(k)) byKey.set(k, pi);
  }
  return Array.from(byKey.entries()).map(([key, rep]) => ({
    key, link: rep?.link || key, title: rep?.title || '', representative: rep,
  }));
}

// Rebuild lanes
function regroupLanes() {
  const grouped: Record<string, any[]> = {};
  for (const pi of allPis.value) {
    const bid = normBid(pi.budgetId);
    if (bid === '0') continue;
    (grouped[bid] ??= []).push(pi);
  }
  for (const id of manualLaneIds.value) grouped[id] ??= [];

  type Card = { key: string; link: string; title: string; representative: any };
  type LaneDesc = { id: string; items: any[]; cards: Card[]; jira: string; plain: string };

  const laneDescs: LaneDesc[] = Object.keys(grouped).map((id) => {
    const items = grouped[id];
    const cards = laneCardsDedupeRaw(items);
    const sorted = [...cards].sort((a, b) => {
      const A = extractJiraAndPlainTitle(a);
      const B = extractJiraAndPlainTitle(b);
      const cJ = collator.compare(A.jira, B.jira);
      if (cJ !== 0) return cJ;
      return collator.compare(A.plain, B.plain);
    });
    const first = sorted[0];
    const { jira, plain } = first ? extractJiraAndPlainTitle(first) : { jira: '', plain: '' };
    return { id, items, cards, jira, plain };
  });

  laneDescs.sort((a, b) => {
    if (!a.jira && !b.jira) return collator.compare(a.plain, b.plain);
    if (!a.jira) return 1;
    if (!b.jira) return -1;
    const cJ = collator.compare(a.jira, b.jira);
    if (cJ !== 0) return cJ;
    return collator.compare(a.plain, b.plain);
  });

  const next: Lane[] = [];
  for (const d of laneDescs) {
    const existing = budgetLanes.value.find(l => l.id === d.id);
    const lane = existing ?? { id: d.id, createdAt: new Date(), initiatives: [] };
    lane.initiatives = d.items;
    next.push(lane);
  }
  budgetLanes.value = next;
}

function laneTitle(lane: Lane) {
  const cards = laneCardsDedupeRaw(lane.initiatives);
  if (!cards.length) return `Budget ${lane.id}`;

  // pick max budget
  let max = -1;
  let pick = cards[0];
  for (const c of cards) {
    const b = Number(c.representative?.budget) || 0;
    if (b > max) {
      max = b;
      pick = c;
    }
  }
  // if all zero, fall back to old sort
  if (max === 0) {
    const fallback = [...cards].sort((a, b) => {
      const A = extractJiraAndPlainTitle(a);
      const B = extractJiraAndPlainTitle(b);
      const cJ = collator.compare(A.jira, B.jira);
      if (cJ !== 0) return cJ;
      return collator.compare(A.plain, B.plain);
    })[0]!;
    pick = fallback;
  }

  // Prefer candidate title if available
  const chosen = pick?.representative ?? {};
  const candidate = !!(chosen as any)?.candidate;
  const rawTitle = (pick?.title ?? chosen?.title ?? '').trim();
  const { jira, plain } = extractJiraAndPlainTitle({ title: rawTitle, link: chosen?.link ?? '', key: pick?.key ?? '' });

  if (candidate && (plain || rawTitle)) return plain || rawTitle;
  if (jira) return `${jira} - ${plain || ''}`.trim().replace(/\s+-\s+$/, '');
  return (plain || rawTitle || 'New budget');
}

// Add/Remove lanes
function addLane() {
  const id = nanoid(6);
  manualLaneIds.value.add(id);
  manualLaneOrder.value.push(id);
  budgetLanes.value = [...budgetLanes.value, { id, initiatives: [], createdAt: new Date() }];
  expandedLanes.value.add(id);
}
function deleteLane(id: string) {
  for (const pi of allPis.value) {
    if (normBid(pi.budgetId) === String(id)) pi.budgetId = '0';
  }
  manualLaneIds.value.delete(String(id));
  manualLaneOrder.value = manualLaneOrder.value.filter(x => x !== String(id));
  budgetLanes.value = budgetLanes.value.filter(l => l.id !== String(id));
  emit('update-releases', localReleases.value);
  regroupLanes();
}

// Dragging by Jira key
function onDragStartKey(ev: DragEvent, key: string) {
  ev.dataTransfer?.setData('application/json', JSON.stringify({ type: 'piKey', key }));
  ev.dataTransfer!.effectAllowed = 'move';
  const el = ev.currentTarget as HTMLElement | null;
  if (el && ev.dataTransfer?.setDragImage) ev.dataTransfer.setDragImage(el, 12, 12);
}
function onDropKeyToLane(ev: DragEvent, laneId: string) {
  const raw = ev.dataTransfer?.getData('application/json');
  if (!raw) return;
  try {
    const payload = JSON.parse(raw);
    if (payload.type !== 'piKey' || !payload.key) return;
    for (const pi of allPis.value) {
      if (keyOf(pi) === payload.key) pi.budgetId = String(laneId);
    }
    emit('update-releases', localReleases.value);
    regroupLanes();
  } catch {
  }
}
function removeKeyFromLane(key: string, laneId: string) {
  for (const pi of allPis.value) {
    if (keyOf(pi) === key && normBid(pi.budgetId) === String(laneId)) pi.budgetId = '0';
  }
  emit('update-releases', localReleases.value);
  regroupLanes();
}

// Validation
function onBlurBudgetLeftByKey(key: string) {
  const instances = allPis.value.filter(pi => keyOf(pi) === key);
  if (!instances.length) return;
  const rep = instances[0];
  const newVal = Number(rep?.budget) || 0;
  for (const pi of instances) pi.budget = newVal;
  emit('update-releases', localReleases.value);
  lastBudgetByKey.value.delete(key);
}
function onBlurBudgetRightByKey(key: string, laneId: string) {
  const instances = allPis.value.filter(pi => keyOf(pi) === key);
  if (!instances.length) return;

  const oldBudget = (lastBudgetByKey.value.get(key) ?? Number(instances[0]?.budget)) || 0;
  const newBudget = Number(instances[0]?.budget) || 0;

  const s = getGroupStats(String(laneId), allPis.value);
  const lanePis = allPis.value.filter(pi => normBid(pi.budgetId) === String(laneId));

  const perKey = new Map<string, number>();
  for (const pi of lanePis) {
    const k = keyOf(pi);
    if (k === key) continue;
    perKey.set(k, Number(pi.budget) || 0);
  }
  const currentTotalMinusKey = Array.from(perKey.values()).reduce((a, b) => a + b, 0);
  const candidateTotal = currentTotalMinusKey + newBudget;

  const { block } = getBudgetWarnings(candidateTotal, { spent: s.spent, forecast: s.forecast });
  const finalBudget = block
      ? Math.max(0, s.spent - currentTotalMinusKey)
      : newBudget;

  for (const pi of instances) pi.budget = finalBudget;
  emit('update-releases', localReleases.value);
  lastBudgetByKey.value.delete(key);
}

// Filter UX
watch(filterRaw, (v) => {
  if (_filterTimer) clearTimeout(_filterTimer);
  _filterTimer = setTimeout(() => (filterText.value = v), 120);
});

function onDropKeyToOwnBudget(ev: DragEvent) {
  const raw = ev.dataTransfer?.getData('application/json');
  if (!raw) return;
  try {
    const { type, key } = JSON.parse(raw);
    if (type !== 'piKey' || !key) return;
    for (const pi of allPis.value) if (keyOf(pi) === key) pi.budgetId = '0';
    emit('update-releases', localReleases.value);
    regroupLanes();
  } catch {
  }
}

// Lifecycle
onMounted(() => {
  regroupLanes();
  nextTick(() => {
    applyFilteredBudgetLayout();
    if (sidebarScrollEl.value) sidebarScrollEl.value.scrollTop = sidebarScrollTop.value;
    if (rightScrollEl.value) rightScrollEl.value.scrollTop = rightScrollTop.value;
  });
  clearTimeout(_filterTimer);
});
watch(() => props.releases, (nv) => {
  budgetDraftByKey.value = {}; // avoid stale drafts if data refreshes
  localReleases.value = nv as Release[];
  regroupLanes();
}, {deep: true});

// ─── Draft editing ───────────────────────────────────────────────────────────
const budgetDraftByKey = ref<Record<string, string>>({});
const isSavingKey = ref<Set<string>>(new Set());

function draftFor(key: string, fallback: number | undefined) {
  const d = budgetDraftByKey.value[key];
  return d != null ? d : String(Number(fallback ?? 0));
}

function onDraftFocus(key: string, current: number | undefined) {
  if (!(key in budgetDraftByKey.value)) {
    budgetDraftByKey.value[key] = String(Number(current ?? 0));
  }
}

function onDraftInput(key: string, raw: string) {
  budgetDraftByKey.value[key] = sanitizeDigits(raw);
}

function onPasteDigitsOnly(e: ClipboardEvent, key: string) {
  const s = sanitizeDigits(e.clipboardData?.getData('text') ?? '');
  budgetDraftByKey.value[key] = s;
}

function onDropDigitsOnly(e: DragEvent, key: string) {
  const text = e.dataTransfer?.getData('text') ?? '';
  budgetDraftByKey.value[key] = sanitizeDigits(text);
}

function revertDraft(key: string) {
  delete budgetDraftByKey.value[key];
}

// Input hard-enforcement helpers (typing/IME/paste/drop)
/* CHANGE 1: strong numeric-only enforcement across input paths */
function sanitizeDigits(s: string) {
  return String(s).replace(/\D+/g, '');
}

function onBeforeInputDigitsOnly(e: InputEvent) {
  // Blocks non-digit insertions at the composition/IME level
  if (e.data && /\D/.test(e.data)) e.preventDefault();
}

function onKeyDownDigitsOnly(e: KeyboardEvent) {
  const k = e.key;
  // Allow control/meta/alt combos (copy/paste/select all/undo/redo)
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  // Allow navigation/edit keys
  const allowed = ['Backspace', 'Delete', 'Tab', 'Escape', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
  if (allowed.includes(k)) return;
  // Allow digits only
  if (/^\d$/.test(k)) return;
  // Block everything else
  e.preventDefault();
}

// Save queue
const saveQueue = (() => {
  let chain = Promise.resolve();
  const enqueue = <T>(fn: () => Promise<T> | T) => {
    chain = chain.then(() => fn()).catch(() => {
    });
    return chain;
  };
  return {enqueue};
})();

function coerceBudgetFromDraft(key: string) {
  const n = Number(budgetDraftByKey.value[key] ?? 0);
  return Number.isFinite(n) ? n : 0;
}

// LEFT commit
async function commitBudgetLeftByKey(key: string) {
  if (!(key in budgetDraftByKey.value)) return;
  const newVal = coerceBudgetFromDraft(key);
  isSavingKey.value.add(key);
  await saveQueue.enqueue(async () => {
    const instances = allPis.value.filter(pi => keyOf(pi) === key);
    if (!instances.length) return;
    // APPLY AS TYPED (no clamping to spent)
    for (const pi of instances) pi.budget = newVal;
    emit('update-releases', localReleases.value);
  });
  isSavingKey.value.delete(key);
  delete budgetDraftByKey.value[key];
}

// RIGHT commit
async function commitBudgetRightByKey(key: string, laneId: string) {
  if (!(key in budgetDraftByKey.value)) return;
  const newBudget = coerceBudgetFromDraft(key);

  isSavingKey.value.add(key);
  await saveQueue.enqueue(async () => {
    // 1) Compute lane totals BEFORE applying (for the warning check)
    const s = getGroupStats(String(laneId), allPis.value);
    const lanePis = allPis.value.filter(pi => normBid(pi.budgetId) === String(laneId));

    let currentTotalMinusKey = 0;
    for (const pi of lanePis) {
      const k = keyOf(pi);
      if (k === key) continue;
      currentTotalMinusKey += Number(pi.budget) || 0;
    }
    const candidateTotal = currentTotalMinusKey + newBudget;

    // 2) Only WARN; do not clamp/override
    const { block, warnMessage } = getBudgetWarnings(candidateTotal, { spent: s.spent, forecast: s.forecast }) as any;
    if (block) {
      // Show a gentle warning on the lane header; keep user's value as-is
      const msg = warnMessage
          ? String(warnMessage)
          : `Combined budget (${candidateTotal}) is below lane spent (${s.spent}).`;
      setLaneWarning(String(laneId), msg);
    } else {
      // Clear any previous warning for this lane
      setLaneWarning(String(laneId), null);
    }

    // 3) Apply user's requested value UNCONDITIONALLY
    const instances = allPis.value.filter(pi => keyOf(pi) === key);
    for (const pi of instances) pi.budget = newBudget;

    emit('update-releases', localReleases.value);
  });
  isSavingKey.value.delete(key);
  delete budgetDraftByKey.value[key];
}

function keyHeaderStats(key: string) {
  // All instances of this PI across releases
  const instances = allPis.value.filter(pi => keyOf(pi) === key);
  if (!instances.length) return { budget: 0, spent: 0, future: 0, remaining: 0, forecast: 0 };

  // Live budget while typing (fallback to saved)
  const budget =
      Number(budgetDraftByKey.value[key] ?? instances[0]?.budget ?? 0) || 0;

  // Spent: use the highest historic "spent" value we have (safe floor)
  const spent = Math.max(...instances.map(pi => Number(pi.spent) || 0), 0);

  // Effort across all releases for this PI = FE + BE
  const effort = instances.reduce(
      (sum, pi) => sum + (Number(pi.bFrontEnd) || 0) + (Number(pi.bBackEnd) || 0),
      0
  );

  // Keep semantics identical to lane header:
  // forecast = spent + effort
  // future   = forecast - spent (i.e., effort)
  // remaining = budget - forecast
  const forecast  = spent + effort;
  const future    = Math.max(forecast - spent, 0);
  const remaining = budget - forecast;

  return { budget, spent, future, remaining, forecast };
}

</script>

<style scoped>
details > summary {
  list-style: none;
}
details > summary::-webkit-details-marker {
  display: none;
}
::-webkit-scrollbar { height: 6px; width: 8px; }
::-webkit-scrollbar-thumb { background: #bbb; border-radius: 3px; }
</style>