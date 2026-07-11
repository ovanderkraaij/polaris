<template>
  <LoginView v-if="!store.authenticated"/>
  <div v-else>
    <div ref="headerRef" class="fixed top-0 left-0 bg-white w-full z-50 pl-5 pr-5">
      <RoadmapFilter
          ref="roadmapFilterRef"
          :filters="filters"
          :teams="teams"
          :productManagers="productManagers"
          :resources="resources"
          :themes="themes"
          :drivers="drivers"
          :domains="domains"
          :labels="labels"
          :active-users="users"
          :current-user="store.username"
          :all-initiatives="getAllInitiatives"
          :open-tab="openTab"
          :tabs="tabs"
          :drawer-top="headerHeight"
          @select-tab="toggleTabs"
          @update-filters="filters = $event"
          @update-labels="handleUpdateLabels"
          @update-business-objectives="handleUpdateBusinessObjectives"
          @create-epic="handleCreateEpic"
      />
    </div>
    <div :style="{ marginTop: headerHeight + 'px' }" class="ml-5 mr-5">
      <div class="relative flex flex-col min-w-0 break-words bg-white w-full mb-6 shadow-lg rounded">
        <div class="px-4 py-4 flex-auto">
          <div class="tab-content tab-space">
            <div v-if="!isStateLoaded">
              <p>Loading releases...</p>
            </div>
            <template v-else v-for="tab in tabs" :key="tab.id">
              <!-- v-show must be on a wrapper outside KeepAlive; v-show on the cached child does not hide it -->
              <div
                  v-if="isLayoutPersistentTab(tab.id) && visitedTabs.has(tab.id)"
                  v-show="openTab === tab.id"
              >
                <KeepAlive>
                  <component
                      :is="tab.component"
                      :ref="tab.id === 1 ? planningBoardRef : undefined"
                      :importing-epic-id="(tab.id === 1 || tab.id === 12) ? epicImportingId : undefined"
                      :status-message="tab.id === 12 ? easyRedmineMessage : undefined"
                      :visible-tab-labels="tab.id === 10 ? tabs.map(t => t.label) : undefined"
                      v-on="tabComponentListeners(tab)"
                      :releases="releases"
                      :teams="teams"
                      :resources="resources"
                      :resourcePlans="resourcePlans"
                      :all-initiatives="getAllInitiatives"
                      :developers="developers"
                      :active-users="users"
                      :current-user="store.username"
                      :productManagers="productManagers"
                      :filters="filters"
                      :tab-active="openTab === tab.id"
                      @update-releases="handleUpdateReleases"
                      @update-initiative="handleUpdateInitiative"
                      @update-resourcePlans="handleUpdateResourcePlans"
                      @update-teams="handleUpdateTeams"
                      @update-resources="handleUpdateResources"
                      @update-bo="handleUpdateBo"
                      @interface-ready="handlePlanningInterfaceReady"
                  />
                </KeepAlive>
              </div>
              <div v-else-if="!isLayoutPersistentTab(tab.id)" :class="{'hidden': openTab !== tab.id, 'block': openTab === tab.id}">
                <component
                    :is="tab.component"
                    v-if="openTab === tab.id"
                    :ref="tab.id === 12 ? easyRedmineRef : undefined"
                    :importing-epic-id="(tab.id === 1 || tab.id === 12) ? epicImportingId : undefined"
                    :status-message="tab.id === 12 ? easyRedmineMessage : undefined"
                    :visible-tab-labels="tab.id === 10 ? tabs.map(t => t.label) : undefined"
                    v-on="tabComponentListeners(tab)"
                    :releases="releases"
                    :teams="teams"
                    :resources="resources"
                    :resourcePlans="resourcePlans"
                    :all-initiatives="getAllInitiatives"
                    :developers="developers"
                    :active-users="users"
                    :current-user="store.username"
                    :productManagers="productManagers"
                    :filters="filters"
                    @update-releases="handleUpdateReleases"
                    @update-initiative="handleUpdateInitiative"
                    @update-resourcePlans="handleUpdateResourcePlans"
                    @update-teams="handleUpdateTeams"
                    @update-resources="handleUpdateResources"
                    @update-bo="handleUpdateBo"
                    @interface-ready="handlePlanningInterfaceReady"
                />
              </div>
            </template>
          </div>
        </div>
      </div>
    </div>
    <div
        v-if="toast"
        class="fixed bottom-6 left-1/2 -translate-x-1/2 z-[70] px-4 py-2 rounded shadow-lg bg-gray-900 text-white text-sm max-w-lg"
    >
      {{ toast }}
    </div>
  </div>
</template>

<script setup lang="ts">
import AppGuide from "@/components/AppGuide.vue";
import RoadmapPlanning from "@/components/RoadmapPlanning.vue";
import RoadmapFilter from "@/components/RoadmapFilter.vue";
import InitiativeLifeCycle from "@/components/InitiativeLifeCycle.vue";
import RoadmapBudget from "@/components/RoadmapBudget.vue"
import ResourceCapacity from "@/components/ResourceCapacity.vue"
import ProductRoadmap from "@/components/ProductRoadmap.vue";
import ProjectGantt from "@/components/ProjectGantt.vue";
// import RoadmapInternal from "@/components/RoadmapInternal.vue"; // hidden — re-enable with internalRoadmap tab
import ThemeRoadmap from "@/components/ThemeRoadmap.vue";
import LoginView from "@/components/LoginView.vue";
import Effort from "@/components/Effort.vue";
import EasyRedmineDashboard from "@/components/EasyRedmineDashboard.vue";
import RoadmapGantt from "@/components/RoadmapGantt.vue";
import ToolsTab from "@/components/ToolsTab.vue";
import PiPlanning from "@/components/PiPlanning.vue";
import {useStore} from "@/composables/useStore";
import { storeToRefs } from 'pinia';
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {useKeyModifier} from "@vueuse/core/index";
import {processData} from "@/composables/processData.ts";
import _ from 'lodash';
import {
  connectCollab,
  disconnectCollab,
  dispatchCollabOp,
  collabConnected,
  isCollabEnabledForVersion,
  sendCollabPresence,
} from '@/composables/collab/useCollab';
import {
  buildEpicReimportOps,
  buildInitialEpicImportOps,
  buildReleaseCollabOps,
  buildResourcePlanCollabOps,
} from '@/composables/collab/useReleaseCollabDispatch';
import { stripPiPlanningFromReleases } from '@/composables/collab/applyCollabOp';
import { pickSharedPatch } from '@/constants/PIFieldPolicies';
import {
  clearAllDependencyLines,
  scheduleDependencyRedraw,
  repositionAllDependencyLines,
} from '@/composables/useDependencyLines';
import {FilterState, DEFAULT_FILTERS, useMultiFilter} from "../composables/useMultiFilter";
import {Initiative} from "../classes/businessObjects";
import { createPortfolioEpic } from '@/composables/useTracker';
import type { CreateEpicFormPayload } from '@/components/CreateEpicModal.vue';

const isAuthenticated = ref(false);

const filters = ref<FilterState>({ ...DEFAULT_FILTERS });
const loading = ref(true);
const store = useStore();
const { version: storeVersion } = storeToRefs(store);
const usernameInput = ref("");
const passwordInput = ref("");
const loginError = ref("");
const dirtyVersion = ref<string>();
// ✅ Define timer variable first
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
const businessObjectivesLastUpdated = ref('');

console.log("🧪 BoardTabs store.version:", store.version);

const tryLogin = async () => {
  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        username: usernameInput.value,
        password: passwordInput.value,
      }),
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Login failed");
    }

    store.setUser(result.user);
  } catch (err) {
    loginError.value = err.message;
  }
};

const alt = useKeyModifier("Alt");
const OPEN_TAB_STORAGE_KEY = 'polaris.openTab.v1';

function readStoredOpenTab(): number | null {
  try {
    const raw = sessionStorage.getItem(OPEN_TAB_STORAGE_KEY);
    if (raw == null) return null;
    const id = Number.parseInt(raw, 10);
    return Number.isFinite(id) ? id : null;
  } catch {
    return null;
  }
}

function persistOpenTab(tabId: number) {
  try {
    sessionStorage.setItem(OPEN_TAB_STORAGE_KEY, String(tabId));
  } catch {
    /* private mode / quota */
  }
}

function resolveOpenTab(role: string | undefined): number {
  const allowed = getTabs(role);
  const stored = readStoredOpenTab();
  if (stored != null && allowed.some((t) => t.id === stored)) {
    return stored;
  }
  return allowed[0]?.id ?? 1;
}

const openTab = ref(1);
const LAYOUT_PERSISTENT_TAB_IDS = new Set([1, 2, 4, 5, 13, 15]);
const visitedTabs = ref(new Set<number>([openTab.value]));

function isLayoutPersistentTab(tabId: number) {
  return LAYOUT_PERSISTENT_TAB_IDS.has(tabId);
}

watch(openTab, (tabId) => {
  visitedTabs.value.add(tabId);
  persistOpenTab(tabId);
  pushCollabPresence();
  nextTick(measureHeaderHeight);
});
const {
  fetchResources,
  releases,
  resourcePlans,
  teams,
  resources,
  developers,
  productManagers,
  labels,
  isStateLoaded,
  fetchData,
  saveData,
  isDirty,
  startPollingForUpdates,
  stopPollingForUpdates,
  refreshAllLabels,
  refreshAllBusinessObjectives,
  importEpicFromTracker,
  applyCollabDocument,
} = processData();

let disconnectCollabFn: (() => void) | null = null;
let presenceTimer: ReturnType<typeof setInterval> | null = null;

function collabActive() {
  return isCollabEnabledForVersion(storeVersion.value) && collabConnected.value;
}

function shouldApplyRemoteCollab() {
  return isCollabEnabledForVersion(storeVersion.value);
}

function syncCollabForVersion(version: string) {
  if (!store.authenticated || !store.username) return;
  if (isCollabEnabledForVersion(version)) {
    stopPollingForUpdates();
    startCollab(store.username);
  } else {
    stopCollab();
    void fetchData();
    startPollingForUpdates();
  }
}

function pushCollabPresence() {
  if (!collabConnected.value || !store.username) return;
  // PI Planning sends richer presence (team, cursor); avoid overwriting it.
  if (openTab.value === 15) return;
  const releaseId = releases.value?.[0]?.id;
  sendCollabPresence({
    tab: String(openTab.value),
    releaseId: releaseId ? String(releaseId) : undefined,
  });
}

function startCollab(username: string) {
  disconnectCollabFn?.();
  disconnectCollabFn = connectCollab(
    username,
    (doc) => {
      if (!shouldApplyRemoteCollab()) return;
      applyCollabDocument(doc as Record<string, unknown>);
    },
    { shouldApplyRemote: shouldApplyRemoteCollab },
  );
  if (presenceTimer) clearInterval(presenceTimer);
  pushCollabPresence();
  presenceTimer = setInterval(pushCollabPresence, 8000);
}

function stopCollab() {
  disconnectCollabFn?.();
  disconnectCollabFn = null;
  if (presenceTimer) {
    clearInterval(presenceTimer);
    presenceTimer = null;
  }
  disconnectCollab();
}

const easyRedmineRef = ref<{ reload?: () => Promise<void> } | null>(null);
const roadmapFilterRef = ref<{
  finishCreateEpic?: (opts: { ok: boolean; error?: string }) => void;
} | null>(null);
const epicImportingId = ref<number | null>(null);
const easyRedmineMessage = ref('');
const toast = ref<string | null>(null);
let toastTimer: ReturnType<typeof setTimeout> | null = null;

function showToast(msg: string) {
  toast.value = msg;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.value = null;
  }, 3000);
}

/** Vue dynamic `<component>` needs a stable listener object — `?: undefined` breaks `@import-epic`. */
function tabComponentListeners(tab: { id: number }) {
  if (tab.id !== 12) return {};
  return { 'import-epic': handleImportEpic };
}

// List of tabs with their corresponding components based on roles

// Set true to show Epic Lifecycle in the tab bar again.
const SHOW_EPIC_LIFECYCLE_TAB = false;

function getTabs(role: string | undefined) {
  if (!role) return [];

  const baseTabs = {
    roadmapPlanning: {id: 1, label: "Roadmap Planning", component: RoadmapPlanning},
    initiativeLifecycle: {id: 2, label: "Epic Lifecycle", component: InitiativeLifeCycle},
    budget: {id: 4, label: "Budget", component: RoadmapBudget},
    capacityAdv: {id: 5, label: "Capacity", component: ResourceCapacity},
    commercialRoadmap: {id: 6, label: "Commercial Roadmap", component: ProductRoadmap},
    themeRoadmap: {id: 7, label: "Theme Roadmap", component: ThemeRoadmap},
    // internalRoadmap: {id: 8, label: "Internal Roadmap", component: RoadmapInternal},
    projectGantt: {id: 9, label: "Project", component: ProjectGantt},
    guide: {id: 10, label: "Guide", component: AppGuide},
    effort: {id: 11, label: "Effort", component: Effort},
    easyRedmine: {id: 12, label: "Easy 8", component: EasyRedmineDashboard},
    roadmapGantt: {id: 13, label: "Gantt", component: RoadmapGantt},
    tools: {id: 14, label: "Tools", component: ToolsTab},
    piPlanning: {id: 15, label: "PI Planning", component: PiPlanning},
  };

  const roleTabs: Record<string, string[]> = {
    admin: [
      'roadmapPlanning',
      'roadmapGantt',
      'initiativeLifecycle',
      'budget',
      'capacityAdv',
      'commercialRoadmap',
      'themeRoadmap',
      'piPlanning',
      'effort',
      'easyRedmine',
      'tools',
      'guide',
    ],
    pm: [
      'roadmapPlanning',
      'roadmapGantt',
      'initiativeLifecycle',
      'budget',
      'commercialRoadmap',
      'themeRoadmap',
      'piPlanning',
      'effort',
      'easyRedmine',
      'tools',
      'guide'
    ],
    po: [
      'roadmapPlanning',
      'roadmapGantt',
      'initiativeLifecycle',
      'budget',
      'commercialRoadmap',
      'themeRoadmap',
      'piPlanning',
      'effort',
      'easyRedmine',
      'tools',
      'guide'
    ],
    director: [
      'roadmapPlanning',
      'roadmapGantt',
      'capacityAdv',
      'commercialRoadmap',
      'themeRoadmap',
      'piPlanning',
      'effort',
      'easyRedmine',
      'tools',
      'guide'
    ],
    other: [
      'commercialRoadmap',
      'themeRoadmap',
      'tools',
      'guide'
    ]
  };

  const selectedKeys = roleTabs[role ?? 'other'] ?? roleTabs['other'];
  return selectedKeys
      .filter((key) => SHOW_EPIC_LIFECYCLE_TAB || key !== 'initiativeLifecycle')
      .map((key) => baseTabs[key]);
}

const tabs = computed(() => getTabs(store.role));

// The top nav is position:fixed, so its height must offset the content below it.
const headerRef = ref<HTMLElement | null>(null);
const headerHeight = ref(54);
let headerResizeObserver: ResizeObserver | null = null;

function measureHeaderHeight() {
  if (headerRef.value) {
    headerHeight.value = headerRef.value.offsetHeight;
  }
}

function toggleTabs(tabNumber) {
  openTab.value = tabNumber
}

watch(openTab, (newTab) => {
  const allInitiatives = getAllInitiatives.value;

  if (newTab === 1 || newTab === 2) {
    nextTick(() => {
      requestAnimationFrame(() => {
        if (newTab === 1) {
          scheduleDependencyRedraw(allInitiatives, {
            view: 'planning',
            releases: releases.value,
            shouldShowInitiative,
          });
        } else {
          scheduleDependencyRedraw(allInitiatives, { view: 'lifecycle' });
        }
      });
    });
  } else {
    clearAllDependencyLines();
  }
});

const isUIReady = ref(false);
/** False until Roadmap Planning finishes its first mirror/planning sync (avoids autosave wiping JSON). */
const planningSyncReady = ref(false);
const planningBoardRef = ref<{
  refreshPlanningPool?: (epicLinks?: string[]) => Promise<boolean | void>;
  afterExternalEpicImport?: (
      piLink: string,
      releaseId: string,
      initiative?: Initiative
  ) => void;
  rehydratePlanningSelections?: () => void;
} | null>(null);

function getPlanningBoard() {
  const r = planningBoardRef.value;
  if (Array.isArray(r)) {
    return (r[0] as typeof planningBoardRef.value) ?? null;
  }
  return r ?? null;
}

function handlePlanningInterfaceReady() {
  planningSyncReady.value = true;
  // Initial planning/mirror sync mutates releases; do not autosave that pass to disk.
  isDirty.value = false;
  handleUIReady();
}

// Watch for tab switch or initial mount
const handleUIReady = () => {
  const allInitiatives = getAllInitiatives.value;

  nextTick(() => {
    requestAnimationFrame(() => {
      scheduleDependencyRedraw(allInitiatives, {
        view: 'planning',
        releases: releases.value,
        shouldShowInitiative,
      });
    });
  });
};

// Optional: reposition on window resize
const handleResize = () => {
  repositionAllDependencyLines();
};

const users = ref<string[]>([]);
const suppressReleaseCollabOps = ref(false);

onMounted(() => {
  handleUIReady();
  window.addEventListener('resize', handleResize);
  fetchResources();
  if (store.authenticated && store.username) {
    startHeartbeat();
  }

  measureHeaderHeight();
  if (typeof ResizeObserver !== 'undefined' && headerRef.value) {
    headerResizeObserver = new ResizeObserver(() => measureHeaderHeight());
    headerResizeObserver.observe(headerRef.value);
  }
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize);
  stopCollab();
  stopPollingForUpdates();
  stopHeartbeat();
  if (headerResizeObserver) {
    headerResizeObserver.disconnect();
    headerResizeObserver = null;
  }
});

function findFirstPlanningRelease() {
  return (releases.value || []).find((r) => r?.id) ?? null;
}

function removeEpicShellsForLink(epicLink: string) {
  for (const r of releases.value || []) {
    r.initiatives = (r.initiatives || []).filter(
        (pi: Initiative & { _mirrorShell?: boolean }) =>
            String(pi?.link) !== epicLink || !pi._mirrorShell
    );
  }
}

/** Persist tracker import; sync planning board only when that tab is active. */
async function persistTrackerImport(
    epicLink: string,
    opts?: { initiative?: Initiative; releaseId?: string }
) {
  await nextTick();
  const localRelease = findFirstPlanningRelease();
  if (!localRelease) return;

  const board = getPlanningBoard();
  suppressReleaseCollabOps.value = true;
  try {
    let collabBase = _.cloneDeep(releases.value);

    if (collabActive()) {
      try {
        const snap = await fetch('/api/collab/snapshot');
        if (snap.ok) {
          const body = await snap.json();
          if (Array.isArray(body?.state?.releases)) {
            collabBase = _.cloneDeep(body.state.releases);
          }
        }
      } catch {
        /* fall back to local releases */
      }
    }

    const targetReleaseId = opts?.releaseId ?? localRelease.id;
    if (opts?.initiative) {
      const target = collabBase.find((r) => String(r.id) === String(targetReleaseId));
      if (target) {
        target.initiatives = target.initiatives || [];
        const link = String(epicLink);
        const initiative = {
          ...opts.initiative,
          deliveredInRelease: true,
        };
        delete (initiative as Initiative & { _mirrorShell?: boolean })._mirrorShell;
        const dupIdx = target.initiatives.findIndex((pi) => String(pi?.link) === link);
        if (dupIdx >= 0) {
          target.initiatives[dupIdx] = {
            ...target.initiatives[dupIdx],
            ...initiative,
            deliveredInRelease: true,
          };
        } else {
          target.initiatives.push(initiative);
        }
      }
    }

    if (collabActive() && opts?.initiative) {
      const initOnRelease = collabBase
          .find((r) => String(r.id) === String(targetReleaseId))
          ?.initiatives?.find((pi) => String(pi?.link) === String(epicLink));
      const initiative = initOnRelease || opts.initiative;
      const ops = buildInitialEpicImportOps(collabBase, targetReleaseId, initiative);
      for (const op of ops) {
        dispatchCollabOp(op, { optimistic: false });
      }
      try {
        const snap = await fetch('/api/collab/snapshot');
        if (snap.ok) {
          const body = await snap.json();
          if (body?.state) {
            applyCollabDocument(body.state as Record<string, unknown>);
          }
        }
      } catch {
        releases.value = collabBase;
        releases.value = [...releases.value];
      }
    } else {
      releases.value = collabBase;
      handleUpdateReleases([...releases.value]);
      await saveData({ version: dirtyVersion.value });
    }

    await nextTick();

    if (openTab.value === 1 && board?.afterExternalEpicImport) {
      board.afterExternalEpicImport(
          epicLink,
          targetReleaseId,
          opts?.initiative as Record<string, unknown> | undefined,
      );
      if (board.refreshPlanningPool) {
        await board.refreshPlanningPool([epicLink]);
      }
    }
  } finally {
    suppressReleaseCollabOps.value = false;
  }

  isDirty.value = false;
  if (openTab.value === 1) handleUIReady();
}

async function handleCreateEpic(payload: CreateEpicFormPayload) {
  dirtyVersion.value = store.version?.value || 'roadmaps';
  try {
    const created = await createPortfolioEpic({
      title: payload.title,
      description: payload.description,
      themes: payload.themes,
      programs: payload.domains,
      featureRequestIds: payload.featureRequestIds,
      role: store.role,
    });

    const epicId = created.id;
    const epicLink = String(epicId);
    removeEpicShellsForLink(epicLink);

    const result = await importEpicFromTracker(epicId, {
      releases: releases.value,
      teams: teams.value,
    });

    if (result.mode !== 'initial' || !result.initiative) {
      throw new Error('Epic was created in the tracker but could not be imported into Polaris.');
    }

    const release = findFirstPlanningRelease();
    if (!release) {
      throw new Error('No release column available to add the epic.');
    }
    release.initiatives = release.initiatives || [];

    const initiative: Initiative = {
      ...result.initiative,
      deliveredInRelease: true,
      productManagers: payload.productManagers,
      teams: payload.teams,
      resources: payload.resources,
      dependencies: payload.dependencies,
      themes: payload.themes.length ? payload.themes : result.initiative.themes,
      domains: payload.domains.length ? payload.domains : result.initiative.domains,
    };
    delete (initiative as Initiative & { _mirrorShell?: boolean })._mirrorShell;

    const dupIdx = release.initiatives.findIndex((pi) => String(pi?.link) === epicLink);
    if (dupIdx >= 0) {
      release.initiatives[dupIdx] = {
        ...release.initiatives[dupIdx],
        ...initiative,
      };
    } else {
      release.initiatives.push(initiative);
    }

    await persistTrackerImport(epicLink, { initiative, releaseId: release.id });

    let msg = `Epic ${epicId} created and added to “${release.title || release.id}”.`;
    if (created.linkedFeatureRequestIds?.length) {
      msg += ` Linked ${created.linkedFeatureRequestIds.length} feature request(s).`;
    }
    if (created.warnings?.length) {
      msg += ` Some Easy 8 fields may not have synced (${created.warnings.map((w) => w.field).join(', ')}).`;
    }
    showToast(msg);
    roadmapFilterRef.value?.finishCreateEpic?.({ ok: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Create failed';
    roadmapFilterRef.value?.finishCreateEpic?.({ ok: false, error: message });
  }
}

async function handleImportEpic(epicId: number, importMode: 'initial' | 'reimport') {
  epicImportingId.value = epicId;
  easyRedmineMessage.value = '';
  dirtyVersion.value = store.version?.value || 'roadmaps';
  const epicLink = String(epicId);
  const beforeReleases = _.cloneDeep(releases.value);
  try {
    const result = await importEpicFromTracker(epicId, {
      releases: releases.value,
      teams: teams.value,
    });

    if (result.mode === 'initial' && result.initiative) {
      const release = findFirstPlanningRelease();
      if (!release) {
        throw new Error('No release column available to add the epic.');
      }

      removeEpicShellsForLink(epicLink);
      const initiative = {
        ...result.initiative,
        deliveredInRelease: true,
      };
      delete (initiative as Initiative & { _mirrorShell?: boolean })._mirrorShell;

      await persistTrackerImport(epicLink, { initiative, releaseId: release.id });
      easyRedmineMessage.value = `Epic ${epicId} saved to release “${release.title || release.id}”. Open Roadmap Planning to place priorities.`;
    } else {
      dirtyVersion.value = store.version?.value || 'roadmaps';
      if (collabActive()) {
        let serverBefore = beforeReleases;
        try {
          const snap = await fetch('/api/collab/snapshot');
          if (snap.ok) {
            const body = await snap.json();
            if (Array.isArray(body?.state?.releases)) {
              serverBefore = _.cloneDeep(body.state.releases);
            }
          }
        } catch {
          /* use client beforeReleases */
        }
        const ops = buildEpicReimportOps(serverBefore, releases.value, epicLink);
        if (ops.length) {
          for (const op of ops) {
            dispatchCollabOp(op, { optimistic: false });
          }
        }
        try {
          const snap = await fetch('/api/collab/snapshot');
          if (snap.ok) {
            const body = await snap.json();
            if (body?.state) {
              applyCollabDocument(body.state as Record<string, unknown>);
            }
          }
        } catch {
          releases.value = [...releases.value];
        }
        await nextTick();
        getPlanningBoard()?.rehydratePlanningSelections?.();
        handleUIReady();
      } else {
        handleUpdateReleases([...releases.value]);
        await saveData({ version: dirtyVersion.value });
        isDirty.value = false;
      }
      easyRedmineMessage.value = `Epic ${epicId}: synced from Easy 8 (metadata, effort, features) across ${result.updatedCount} roadmap copy/copies.`;
    }

    if (importMode === 'initial' && result.mode === 'reimport') {
      easyRedmineMessage.value = `Epic ${epicId} is already on the roadmap — full Easy 8 sync completed and saved.`;
    }

    await easyRedmineRef.value?.reload?.();
  } catch (err: unknown) {
    easyRedmineMessage.value =
        err instanceof Error ? err.message : 'Import failed';
  } finally {
    setTimeout(() => {
      epicImportingId.value = null;
    }, 600);
  }
}

const handleUpdateReleases = (updatedReleases) => {
  const prev = _.cloneDeep(releases.value);
  releases.value = updatedReleases;
  releases.value = [...releases.value];
  if (collabActive() && !suppressReleaseCollabOps.value) {
    const ops = buildReleaseCollabOps(prev, updatedReleases);
    for (const op of ops) {
      dispatchCollabOp(op, { optimistic: false });
    }
    return;
  }
  isDirty.value = true;
  dirtyVersion.value = store.version?.value || 'roadmaps';
};

const handleUpdateResourcePlans = (updatedResourcePlans) => {
  const prev = _.cloneDeep(resourcePlans.value);
  resourcePlans.value = updatedResourcePlans;
  resourcePlans.value = [...resourcePlans.value];
  if (collabActive()) {
    const ops = buildResourcePlanCollabOps(prev, updatedResourcePlans);
    for (const op of ops) {
      dispatchCollabOp(op, { optimistic: false });
    }
    return;
  }
  isDirty.value = true;
  dirtyVersion.value = store.version;
};

const handleUpdateTeams = (updatedTeams) => {
  teams.value = updatedTeams
  teams.value = [...teams.value];
  if (collabActive()) {
    dispatchCollabOp({ type: 'teams.update', teams: _.cloneDeep(updatedTeams) }, { optimistic: false });
    return;
  }
  isDirty.value = true;
  dirtyVersion.value = store.version;
};

const handleUpdateResources = (updatedResources) => {
  resources.value = updatedResources
  resources.value = [...resources.value];
  if (collabActive()) {
    dispatchCollabOp({ type: 'resources.update', resources: _.cloneDeep(updatedResources) }, { optimistic: false });
    return;
  }
  isDirty.value = true;
  dirtyVersion.value = store.version;
};

const handleUpdateLabels = async () => {
  await refreshAllLabels(labels.value, getAllInitiatives.value);
  if (collabActive()) {
    dispatchCollabOp({
      type: 'labels.update',
      labels: {
        items: [...labels.value.items],
        lastUpdate: labels.value.lastUpdate.toISOString(),
      },
    }, { optimistic: false });
    return;
  }
  isDirty.value = true;
  dirtyVersion.value = store.version;
};

const handleUpdateBusinessObjectives = async () => {
  if (isDirty.value) {
    console.warn(
      '[roadmap] Skipping bulk FR refresh — save or reload first (unsaved edits in memory).'
    );
    return;
  }
  await refreshAllBusinessObjectives(getAllInitiatives.value);
  await planningBoardRef.value?.refreshPlanningPool?.();
  isDirty.value = true;
  dirtyVersion.value = store.version;
};

function handleUpdateBo(updatedBO) {
  const key = updatedBO?.issueKey;
  if (!key) return;
  let changed = false;
  for (const release of releases.value) {
    for (const initiative of release.initiatives || []) {
      const bos = initiative.businessObjectives || [];
      const index = bos.findIndex((bo) => bo.issueKey === key);
      if (index !== -1) {
        bos[index] = { ...bos[index], ...updatedBO };
        changed = true;
      }
    }
  }
  if (changed) {
    releases.value = [...releases.value];
    if (collabActive()) {
      dispatchCollabOp({ type: 'bo.patch', issueKey: key, patch: { ...updatedBO } }, { optimistic: false });
      return;
    }
    isDirty.value = true;
    dirtyVersion.value = store.version?.value || 'roadmaps';
  }
}

function handleUpdateInitiative(updated: Initiative) {
  const release = releases.value.find(r =>
      (r.initiatives || []).some(i => i.id === updated.id)
  );
  if (!release) return;

  const index = release.initiatives.findIndex(i => i.id === updated.id);
  if (index !== -1) {
    release.initiatives[index] = updated;
  }

  if (collabActive()) {
    const link = updated.link;
    if (link) {
      const shared = pickSharedPatch(updated as Record<string, unknown>);
      if (Object.keys(shared).length) {
        dispatchCollabOp({ type: 'epic.patchShared', epicLink: String(link), patch: shared }, { optimistic: false });
      }
    } else {
      dispatchCollabOp({
        type: 'initiative.patch',
        initiativeId: updated.id,
        patch: { ...updated },
      }, { optimistic: false });
    }
    releases.value = [...releases.value];
    return;
  }

  isDirty.value = true;
  dirtyVersion.value = store.version;
}

const getAllInitiatives = computed(() => {
  if (!releases.value) return [];
  return releases.value.flatMap(release => release.initiatives || []);
});

const shouldShowInitiative = useMultiFilter(filters, getAllInitiatives);

watch(storeVersion, (version, prev) => {
  if (!store.authenticated || prev == null) return;
  if (version === prev) return;
  syncCollabForVersion(version);
});

function onSessionReady() {
  syncCollabForVersion(storeVersion.value);
  stopHeartbeat();
  startHeartbeat();
}

watch(() => store.authenticated, (isAuth) => {
  if (!isAuth) {
    stopCollab();
    stopPollingForUpdates();
    stopHeartbeat();
    return;
  }
  openTab.value = resolveOpenTab(store.role);
  onSessionReady();
}, {immediate: true});

watch(() => store.username, (name, prev) => {
  if (!store.authenticated || !name || !prev || name === prev) return;
  onSessionReady();
});

// Autosave only for non-collab scenarios (scenario forks)
watch(
    [releases, resourcePlans, teams, resources],
    () => {
      if (!isStateLoaded.value || collabActive()) return;
      isDirty.value = true;
      dirtyVersion.value = store.version;
    },
    {deep: true}
);

// Autosave only for non-collab scenarios (scenario forks)
function startAutoSaveLoop() {
  setInterval(async () => {
    if (collabActive()) return;
    if (!isStateLoaded.value || !isDirty.value) return;
    if (!planningSyncReady.value) return;
    await saveData({version: dirtyVersion.value});
    isDirty.value = false;
  }, 2000);
}

startAutoSaveLoop();

function startHeartbeat() {
  if (heartbeatTimer) return; // prevent duplicates

  // ✅ Fire first heartbeat right away
  sendHeartbeat();

  // ✅ Then repeat every 30 seconds
  heartbeatTimer = setInterval(() => {
    sendHeartbeat();
  }, 15000);
}

function stopHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
    console.log("🛑 Heartbeat stopped");
  }
}

function sendHeartbeat() {
  if (!store.username) {
    console.warn("⚠️ No username set yet for heartbeat.");
    return;
  }

  console.log("🔥 Sending heartbeat from:", store.username);

  fetch("/api/heartbeat", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({username: store.username}),
  });
}

</script>