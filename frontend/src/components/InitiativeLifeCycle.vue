<template>
  <div id="statuses" class="flex items-start overflow-x-auto gap-4">
    <draggable
        v-model="statuses"
        :animation="150"
        handle=".drag-handle"
        item-key="id"
        class="flex gap-4 items-start"
    >
      <template #item="{ element: status }">
        <div
            :key="status.value"
            class="release bg-gray-200 p-5 rounded relative group/status shrink-0 overflow-hidden"
            :data-status-value="status.value"
            :style="{
              width: getStatusWidth(String(status.value)) + 'px',
              minWidth: MIN_STATUS_WIDTH + 'px',
              maxWidth: MAX_STATUS_WIDTH + 'px',
            }"
        >
          <div
              class="absolute inset-y-0 -right-1 w-2 flex items-center justify-center
                     opacity-0 group-hover/status:opacity-100 transition-opacity
                     cursor-col-resize z-20 select-none"
              @mousedown="(e) => onStatusResizeStart(String(status.value), e)"
              @dblclick="setStatusWidth(String(status.value), DEFAULT_STATUS_WIDTH)"
              v-tippy="'Drag to resize. Double-click to reset.'"
              aria-label="Resize status column"
          >
            <div class="h-8 w-[6px] rounded bg-gray-400/60"></div>
          </div>

          <header class="font-bold mb-4 min-w-0">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center space-x-2 min-w-0">
                <p
                    class="shadow-lg rounded-full w-4 h-4 shrink-0 flex items-center justify-center text-white"
                    :style="{ backgroundColor: getStatusBgColor(status.value), borderColor: getStatusBgColor(status.value) }"
                >
                  &nbsp;
                </p>
                <p class="title-input bg-transparent focus:bg-white rounded px-1 truncate">
                  {{ status.label }}
                </p>
              </div>

              <span class="text-sm text-gray-600 shrink-0">
                {{ byStatusUnique[status.value]?.length || 0 }}
              </span>
            </div>
          </header>

          <draggable
              :list="byStatusUnique[status.value]"
              :group="{ name: 'initiatives', pull: 'clone' }"
              handle=".drag-handle"
              :animation="150"
              item-key="id"
              class="min-w-0"
              @change="onInitiativeMoved($event, status.value)"
              :move="canMove"
          >
            <template #item="{ element: initiative }: { element: Initiative }">
              <div class="min-w-0">
                <div v-show="shouldShowInitiative(initiative)">
                  <EpicRow
                      :initiative="initiative"
                      :all-teams="props.teams"
                      :all-resources="props.resources"
                      :all-productManagers="props.productManagers"
                      :all-initiatives="props.allInitiatives ?? []"
                      :releases="releases"
                      :details-open="isEpicExpanded(String(initiative.link || initiative.id))"
                      @details-open-change="(open) => setEpicExpanded(String(initiative.link || initiative.id), open)"
                      @update-initiative="updateInitiative"
                      @move-initiative="moveInitiative"
                  />
                </div>
              </div>
            </template>
          </draggable>
        </div>
      </template>
    </draggable>
  </div>
</template>

<script setup lang="ts">
import type {Release, Initiative} from "../classes/businessObjects";
import {computed, nextTick, onActivated, onBeforeUnmount, onMounted, ref, toRef, watch} from 'vue';
import draggable from "vuedraggable";
import {useKeyModifier} from '@vueuse/core'
import EpicRow from '@/components/EpicRow.vue';
import {useStatuses} from "@/composables/useStatuses";
import { useMultiFilter, type FilterState } from '@/composables/useMultiFilter';
import {
  removeDependencies,
  repositionAllDependencyLines,
  scheduleDependencyRedraw,
  visibleDependencies,
} from '@/composables/useDependencyLines';
import { pickSharedPatch } from '@/constants/PIFieldPolicies';
import {
  createDebouncedSectionSaver,
  filterLifecycleLayout,
  loadUiLayoutSection,
  type LifecycleUiLayout,
} from '@/composables/useUiLayoutPrefs';

const emit = defineEmits(["update-releases"]);
const alt = useKeyModifier("Alt");

const DEFAULT_STATUS_WIDTH = 480;
const MIN_STATUS_WIDTH = 360;
const MAX_STATUS_WIDTH = 960;

type WidthMap = Record<string, number>;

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
}

const props = defineProps<Props & { tabActive?: boolean }>();
const filters = toRef(props, 'filters');
const releases = ref<Release[]>(props.releases as Release[]);

watch(
    () => props.releases,
    (next) => {
      releases.value = (next || []) as Release[];
    },
    { deep: true },
);

const savedLifecycleLayout = ref<LifecycleUiLayout>(loadUiLayoutSection('lifecycle'));
const saveLifecycleLayout = createDebouncedSectionSaver('lifecycle');
const expandedEpicLinks = ref(new Set(savedLifecycleLayout.value.expandedEpics));
const statusesScrollLeft = ref(savedLifecycleLayout.value.scrollLeft);
const statusWidths = ref<WidthMap>({ ...(savedLifecycleLayout.value.statusWidths || {}) });

const isResizingStatus = ref(false);
let resizeStartX = 0;
let resizeStartW = 0;
let resizingStatusKey: string | null = null;

function clampWidth(w: number) {
  return Math.min(MAX_STATUS_WIDTH, Math.max(MIN_STATUS_WIDTH, Math.round(w)));
}

function getStatusWidth(statusKey: string) {
  return clampWidth(statusWidths.value[statusKey] ?? DEFAULT_STATUS_WIDTH);
}

function setStatusWidth(statusKey: string, w: number) {
  statusWidths.value = { ...statusWidths.value, [statusKey]: clampWidth(w) };
}

function onStatusResizeStart(statusKey: string, e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
  isResizingStatus.value = true;
  resizingStatusKey = statusKey;
  resizeStartX = e.clientX;
  resizeStartW = getStatusWidth(statusKey);

  document.body.style.cursor = 'col-resize';
  document.body.style.userSelect = 'none';

  window.addEventListener('mousemove', onStatusResizeMove);
  window.addEventListener('mouseup', onStatusResizeEnd);
}

function onStatusResizeMove(e: MouseEvent) {
  if (!isResizingStatus.value || !resizingStatusKey) return;
  const dx = e.clientX - resizeStartX;
  setStatusWidth(resizingStatusKey, resizeStartW + dx);
}

function onStatusResizeEnd() {
  isResizingStatus.value = false;
  resizingStatusKey = null;
  window.removeEventListener('mousemove', onStatusResizeMove);
  window.removeEventListener('mouseup', onStatusResizeEnd);
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
}

function onKeydown(e: KeyboardEvent) {
  if (isResizingStatus.value && e.key === 'Escape') onStatusResizeEnd();
}

const isEpicExpanded = (link: string) => expandedEpicLinks.value.has(link);
const setEpicExpanded = (link: string, open: boolean) => {
  const next = new Set(expandedEpicLinks.value);
  if (open) next.add(link);
  else next.delete(link);
  expandedEpicLinks.value = next;
};

function persistLifecycleLayout() {
  saveLifecycleLayout({
    scrollLeft: statusesScrollLeft.value,
    expandedEpics: [...expandedEpicLinks.value],
    statusWidths: { ...statusWidths.value },
  });
}

watch([expandedEpicLinks, statusesScrollLeft, statusWidths], persistLifecycleLayout, { deep: true });

watch(expandedEpicLinks, () => {
  redrawDependencyLines();
}, { deep: true });

const {statuses, getInitiativesByStatus, getStatusBgColor} = useStatuses(releases)
const firstStatusValue = computed(() => (statuses.value?.[0]?.value));
const shouldShowInitiative = useMultiFilter(filters, props.allInitiatives);

const keyOf = (i: Initiative) => (i as any)?.link || i?.id;

const byStatusUnique = computed<Record<string, Initiative[]>>(() => {
  const src: Record<string, Initiative[]> = (getInitiativesByStatus as any)?.value ?? getInitiativesByStatus;
  const out: Record<string, Initiative[]> = {};
  const seen = new Set<string>();

  for (const s in src) out[s] = [];

  for (const s in src) {
    for (const i of (src[s] ?? [])) {
      const k = (i as any)?.link || i?.id;
      const targetStatus =
          (i as any)?.candidate ? (firstStatusValue.value ?? Object.keys(out)[0]) : s;

      if (!k) {
        out[targetStatus] ??= [];
        out[targetStatus].push(i);
        continue;
      }
      if (seen.has(k)) continue;

      seen.add(k);
      out[targetStatus] ??= [];
      out[targetStatus].push(i);
    }
  }

  for (const s in out) {
    out[s].sort(
        (a: any, b: any) =>
            (a.statusIndex ?? 0) - (b.statusIndex ?? 0) ||
            String(a.title || '').localeCompare(String(b.title || ''))
    );
  }

  return out;
});

function patchAllMirrors(piKey: string, patch: Partial<Initiative>) {
  for (const rel of releases.value) {
    for (const i of rel.initiatives) {
      if (keyOf(i) === piKey) {
        Object.assign(i, patch);
      }
    }
  }
}

function updateInitiative(updatedInitiative: Initiative) {
  const piKey = keyOf(updatedInitiative);
  const sharedOnly = pickSharedPatch(updatedInitiative as any);
  patchAllMirrors(piKey, sharedOnly as any);
  emit("update-releases", releases.value);
}

function moveInitiative() {
  nextTick(() => repositionAllDependencyLines());
}

watch(
    () => [
      ...visibleDependencies.entries(),
      ...props.allInitiatives.map(i => ({ id: i.id, deps: i.dependencies }))
    ],
    () => {
      nextTick(() => {
        requestAnimationFrame(() => scheduleDependencyRedraw(props.allInitiatives, { view: 'lifecycle' }));
      });
    },
    { deep: true }
);

function redrawDependencyLines() {
  nextTick(() => {
    requestAnimationFrame(() => {
      scheduleDependencyRedraw(props.allInitiatives, { view: 'lifecycle' });
    });
  });
}

const onInitiativeMoved = (event: any, newStatus: string) => {
  if (event.moved) {
    const list = byStatusUnique.value[newStatus] || [];
    list.forEach((pi, idx) => {
      const k = (pi as any)?.link || pi?.id;
      if ((pi as any)?.candidate) {
        patchAllMirrors(k, { status: firstStatusValue.value ?? 0 } as Partial<Initiative>);
      } else {
        patchAllMirrors(k, { status: newStatus, statusIndex: idx } as Partial<Initiative>);
      }
    });
  } else if (event.added) {
    const added = event.added.element as Initiative;
    const k = (added as any)?.link || added?.id;

    if ((added as any)?.candidate) {
      const first = firstStatusValue.value ?? 0;
      const listFirst = byStatusUnique.value[first] || [];
      const idxFirst = Math.max(0, listFirst.findIndex(x => ((x as any)?.link || x?.id) === k));
      patchAllMirrors(k, { status: first, statusIndex: idxFirst } as Partial<Initiative>);
    } else {
      const list = byStatusUnique.value[newStatus] || [];
      const idx = Math.max(0, list.findIndex(x => ((x as any)?.link || x?.id) === k));
      patchAllMirrors(k, { status: newStatus, statusIndex: idx } as Partial<Initiative>);
    }
  }

  emit("update-releases", releases.value);
};

function canMove(evt: any) {
  const el = evt?.draggedContext?.element;
  if (el?.candidate) return evt?.from === evt?.to;
  return true;
}

onMounted(() => {
  const statusKeys = (statuses.value || []).map((s) => String(s.value));
  const filteredLayout = filterLifecycleLayout(savedLifecycleLayout.value, statusKeys);
  expandedEpicLinks.value = new Set(filteredLayout.expandedEpics);
  statusesScrollLeft.value = filteredLayout.scrollLeft;
  statusWidths.value = { ...filteredLayout.statusWidths };

  redrawDependencyLines();

  const knownLinks = new Set(
      (props.allInitiatives || [])
          .map((i: any) => String(i?.link || i?.id || ''))
          .filter(Boolean),
  );
  expandedEpicLinks.value = new Set(
      [...expandedEpicLinks.value].filter((link) => knownLinks.has(link)),
  );

  const container = document.querySelector('#statuses');
  if (container) {
    container.scrollLeft = statusesScrollLeft.value;
    container.addEventListener('scroll', handleStatusesScroll);
  }
  window.addEventListener('resize', repositionAllDependencyLines);
  window.addEventListener('keydown', onKeydown);
});

onActivated(() => {
  redrawDependencyLines();
});

watch(
    () => props.tabActive,
    (active) => {
      if (active) redrawDependencyLines();
    },
);

function handleStatusesScroll() {
  const container = document.querySelector('#statuses');
  if (container) statusesScrollLeft.value = container.scrollLeft;
  repositionAllDependencyLines();
}

onBeforeUnmount(() => {
  window.removeEventListener('resize', repositionAllDependencyLines);
  window.removeEventListener('keydown', onKeydown);
  onStatusResizeEnd();
  const container = document.querySelector('#statuses');
  if (container) {
    container.removeEventListener('scroll', handleStatusesScroll);
  }
  props.allInitiatives.forEach(initiative => {
    removeDependencies(initiative.id, props.allInitiatives);
  });
});
</script>
