<template>
  <div class="relative flex">
    <transition name="fade">
      <div
          v-if="switchingScenario"
          class="absolute inset-0 bg-white bg-opacity-60 z-50 flex flex-col items-center justify-center pointer-events-auto"
      >
        <svg class="animate-spin h-6 w-6 text-gray-600 mb-2" xmlns="http://www.w3.org/2000/svg" fill="none"
             viewBox="0 0 24 24">
          <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
          <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4l3-3-3-3v4a8 8 0 00-8 8z"/>
        </svg>
      </div>
    </transition>
    <div class="w-full bg-gray-100 p-2 border-b">
      <div class="flex items-center min-h-[38px] gap-2">
        <!-- Left: navigation + optional filter tools -->
        <div class="flex items-center gap-2 shrink-0 min-w-0">
          <button
              type="button"
              v-tippy="'Navigation menu'"
              class="ml-1 p-1.5 rounded hover:bg-gray-200 transition-colors"
              aria-label="Open navigation menu"
              @click="toggleNav"
          >
            <svg class="w-6 h-6 text-gray-800" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" d="M4 7h16M4 12h16M4 17h16"/>
            </svg>
          </button>

          <template v-if="showFilterControls">
            <div class="relative inline-block">
              <img
                  v-tippy="'Toggle filter panel'"
                  :src="isCollapsed ? '/images/filter_active.png' : '/images/filter.png'"
                  class="w-[30px] cursor-pointer transition-all"
                  @click="toggleCollapse"
              />
              <span
                  v-if="hasActiveFilters"
                  class="absolute left-1/2 -translate-x-1/2 bottom-[-2px] w-4 h-[2px] bg-orange-600 rounded-sm"
              />
            </div>

            <img
                v-if="[1, 2].includes(props.openTab)"
                v-tippy="'Toggle dependencies'"
                :src="showAllDependencies ? '/images/dependency_on.png' : '/images/dependency_off.png'"
                class="w-[18px] cursor-pointer transition-all"
                @click="toggleAllDependencies"
            />
          </template>

          <span class="text-sm font-semibold text-gray-900 truncate max-w-[12rem] sm:max-w-xs md:max-w-md">
            {{ activeTabLabel }}
          </span>
        </div>

        <!-- Center: scenario buttons -->
        <div class="flex-1 flex justify-center min-w-0">
          <div v-if="showScenarios" class="flex items-center gap-2">
            <button
                v-for="label in ['M', '1', '2', '3', '4', '5']"
                :key="label"
                v-tippy="label === 'M' ? 'Main' : scenarioNames[`scenario${label}`] || 'Empty scenario'"
                :class="[
                  'w-6 h-6 rounded-md flex items-center justify-center text-sm font-semibold border cursor-pointer transition',
                  isActiveScenario(label) ? 'bg-gray-600 text-white border-black' : 'bg-white text-black border-gray-300 hover:bg-gray-100',
                  !isScenarioInitialized(label) ? 'opacity-50' : '',
                ]"
                @mousedown="onButtonDown(label)"
                @mouseup="onButtonUp(label)"
                @mouseleave="cancelLongPress"
            >
              {{ label }}
            </button>
          </div>
        </div>

        <teleport to="body">
          <div v-if="showScenarioModal"
               class="fixed inset-0 bg-black bg-opacity-30 flex items-center justify-center z-50">
            <div class="bg-white rounded-xl shadow-lg p-6 w-96">
              <h2 class="text-lg font-semibold mb-4">Scenario</h2>

              <label class="block mb-2">
                <input v-model="scenarioName" placeholder="scenario name" type="text"
                       class="w-full mt-1 border rounded px-2 py-1"/>
              </label>

              <div class="mt-4 space-y-2">
                <label class="flex items-center gap-2">
                  <input type="radio" value="startFromMaster" v-model="option"/>
                  Start from Main
                </label>
                <label class="flex items-center gap-2">
                  <input type="radio" value="saveBackToMaster" v-model="option"/>
                  Save back to Main
                </label>
              </div>

              <div class="flex justify-end gap-2 mt-6">
                <button
                    :disabled="!option"
                    @click="applyScenario"
                    class="px-4 py-1 bg-brand text-white uppercase font-bold text-xs rounded disabled:opacity-50"
                >
                  Apply
                </button>
                <button @click="showScenarioModal = false"
                        class="px-3 py-1 bg-gray-200 uppercase font-bold text-xs rounded">Cancel
                </button>
              </div>
            </div>
          </div>
        </teleport>

        <!-- Right: create epic + session (always on roadmap tabs) -->
        <div class="flex items-center gap-2 mr-2 shrink-0">
          <button
              v-if="showCreateEpicButton"
              v-tippy="'Create Epic'"
              type="button"
              class="w-7 h-7 flex items-center justify-center rounded border border-gray-300 bg-white text-lg font-bold leading-none text-brand hover:bg-gray-50"
              aria-label="Create Epic"
              @click="showCreateEpicModal = true"
          >
            +
          </button>
          <ActiveUsers v-if="currentUser" :users="activeUsers" :current-user="currentUser"/>
        </div>
      </div>
    </div>

    <!-- Navigation drawer -->
    <transition name="fade">
      <div
          v-if="navOpen"
          class="fixed inset-0 z-20 bg-black/20"
          @click="navOpen = false"
          aria-hidden="true"
      />
    </transition>

    <transition name="slide">
      <nav
          v-show="navOpen"
          class="fixed left-5 w-80 z-30 bg-gray-100/95 shadow-md p-4 overflow-auto"
          :style="drawerStyle"
          aria-label="Main navigation"
      >
        <p class="text-xs font-bold uppercase tracking-wide text-gray-500 mb-3">Views</p>
        <ul class="space-y-1">
          <template v-for="(tab, index) in props.tabs" :key="tab.id">
            <li>
              <button
                  type="button"
                  class="w-full text-left px-3 py-2.5 rounded-md text-sm transition-colors flex items-center gap-2"
                  :class="
                    tab.id === props.openTab
                      ? 'font-bold text-gray-900'
                      : 'font-semibold text-gray-800 hover:bg-gray-200'
                  "
                  @click="selectTab(tab.id)"
              >
                <img
                    v-if="tab.id === props.openTab"
                    src="/images/polaris.png"
                    alt=""
                    class="w-4 h-4 object-contain shrink-0"
                />
                <span class="truncate">{{ tab.label }}</span>
              </button>
            </li>
            <li
                v-if="navSeparatorAfter(tab, index)"
                role="separator"
                class="my-2 list-none"
                aria-hidden="true"
            >
              <hr class="border-t border-gray-300" />
            </li>
          </template>
        </ul>
      </nav>
    </transition>

    <template v-if="showFilterControls">
    <transition name="fade">
      <div
          v-if="!isCollapsed"
          class="fixed inset-0 z-20 bg-black/20"
          @click="isCollapsed = true"
          aria-hidden="true"
      />
    </transition>

    <transition name="slide">

      <div
          v-show="!isCollapsed"
          class="fixed left-5 w-80 z-30 bg-gray-100/95 shadow-md p-4 pr-6 pt-0 overflow-auto transition-transform"
          :style="drawerStyle"
      >
        <div class="mt-4 flex justify-between mb-3">
          <button
              class="px-4 mr-1 py-2 bg-gray-300 w-[120px] text-black text-sm rounded shadow hover:bg-gray-400 transition"
              @click="onSaveCurrentFilter"
          >
            Save
          </button>

          <button
              class="px-4 mr-1 py-2 bg-gray-300 w-[120px] text-black text-sm rounded shadow hover:bg-gray-400 transition"
              @click="applyFilters"
          >
            Apply
          </button>

          <button
              class="px-4 py-2 bg-gray-300 w-[120px] text-black text-sm rounded shadow hover:bg-gray-400 transition"
              @click="resetFilters"
          >
            Reset
          </button>
        </div>

        <!-- Scope selector -->
        <div class="mb-2">
          <label class="block text-sm font-bold mb-1">Saved filters scope</label>
          <Multiselect
              v-model="filterScope"
              :options="filterScopeOptions"
              :close-on-select="true"
              :searchable="false"
              placeholder="Choose scope"
              :classes="{
    optionSelected: 'bg-[#172778] text-white',
    optionSelectedPointed: 'bg-[#172778] text-white'
  }"
          />
        </div>

        <!-- Saved filters picker (Multiselect look & feel) -->
        <div class="mb-2">
          <label class="block text-sm font-bold mb-1">Saved filters</label>
          <Multiselect
              v-model="selectedSavedName"
              :options="savedOptions"
              :close-on-select="true"
              :searchable="true"
              placeholder="Pick a saved filter"
              :no-options-text="'No saved filters'"
              :classes="{
    optionSelected: 'bg-[#172778] text-white',
    optionSelectedPointed: 'bg-[#172778] text-white'
  }"

          >
            <template #option="{ option }">
              <div class="flex items-center justify-between w-full">
                <span class="truncate">{{ option.label }}</span>
                <button
                    class="ml-2 p-1 rounded hover:bg-gray-200"
                    @click.stop="onDeleteSaved(option.value)"
                    v-tippy="'Delete'"
                    aria-label="Delete saved filter"
                >
                  🗑️
                </button>
              </div>
            </template>
          </Multiselect>
        </div>

        <div v-if="store.role != 'other'" class="mb-2">
          <label class="block text-sm font-bold mb-1">Filter Mode</label>
          <select v-model="tempFilters.mode" class="w-full border px-2 py-1 text-sm rounded h-9">
            <option value="AND">Match all</option>
            <option value="OR">Match any</option>
          </select>
        </div>

        <div class="mb-2">
          <label class="block text-sm font-bold mb-1">Program</label>
          <Multiselect
              v-model="tempFilters.domains"
              mode="tags"
              :close-on-select="false"
              :searchable="true"
              :options="domainOptions"
              placeholder="Choose program(s)"
          />
        </div>

        <!--
        <div class="mb-2">
          <label class="block text-sm font-bold mb-1">Drivers</label>
          <Multiselect
              v-model="tempFilters.drivers"
              mode="tags"
              :close-on-select="false"
              :searchable="true"
              :options="driverOptions"
              placeholder="Choose driver(s)"
          />
        </div>
        -->

        <div v-if="store.role != 'other'">
          <div class="mb-2">
            <label class="block text-sm font-bold mb-1">{{ trackerUi.tagsFilterTitle }}</label>
            <Multiselect
                v-model="tempFilters.labels"
                mode="tags"
                :close-on-select="false"
                :searchable="true"
                :options="labelOptions"
                :placeholder="'Choose ' + trackerUi.tagsFilterTitle.toLowerCase() + '(s)'"
            />
          </div>
        </div>

        <div class="mb-2">
          <label class="block text-sm font-bold mb-1">Product Managers</label>
          <Multiselect
              v-model="tempFilters.productManagers"
              mode="tags"
              :close-on-select="false"
              :searchable="true"
              :options="productManagerOptions"
              placeholder="Choose PM(s)"
          />
        </div>

        <div v-if="store.role != 'other'">
          <div class="mb-2">
            <label class="block text-sm font-bold mb-1">Resources</label>
            <Multiselect
                v-model="tempFilters.resources"
                mode="tags"
                :options="props.resources.map(r => ({ value: r.initials, label: r.initials }))"
                :close-on-select="false"
                :searchable="true"
                placeholder="Choose resource(s)"
            />
          </div>
        </div>

        <div v-if="store.role != 'other'">
          <div class="mb-2">
            <label class="block text-sm font-bold mb-1">Teams</label>
            <Multiselect
                v-model="tempFilters.teams"
                mode="tags"
                label="label"
                value-prop="abb"
                :close-on-select="false"
                :searchable="true"
                :options="teamOptions"
                placeholder="Choose team(s)"
            />
          </div>
        </div>

        <div class="mb-2">
          <label class="block text-sm font-bold mb-1">Themes</label>
          <Multiselect
              v-model="tempFilters.themes"
              mode="tags"
              :close-on-select="false"
              :searchable="true"
              :options="themeOptions"
              placeholder="Choose theme(s)"
          />
        </div>

        <div v-if="store.role != 'other'">

          <div class="text-sm font-bold mb-2">Development</div>
          <label class="flex items-center gap-2 text-sm">
            <input type="checkbox" v-model="tempFilters.hasBackend"/> Backend effort needed
          </label>


          <div class="mb-2">
            <label class="flex items-center gap-2 text-sm">
              <input type="checkbox" v-model="tempFilters.hasFrontend"/> Frontend effort needed
            </label>
          </div>
        </div>

        <div v-if="store.role != 'other'">
          <div class="mb-2">
            <div class="text-sm font-bold mb-2">Commercial</div>
            <label class="flex items-center gap-2 text-sm">
              <input type="checkbox" v-model="tempFilters.budgetLeft"/> Budget left
            </label>
            <label class="flex items-center gap-2 text-sm">
              <input type="checkbox" v-model="tempFilters.forecastLeft"/> Budget forecast left
            </label>
            <label class="flex items-center gap-2 text-sm">
              <input type="checkbox" v-model="tempFilters.hasBusinessCase"/> Business case available
            </label>
            <!--
            <label class="flex items-center gap-2 text-sm">
              <input type="checkbox" v-model="tempFilters.isCommercial"/> Commercial initiative
            </label>
            -->
            <label class="flex items-center gap-2 text-sm">
              <input type="checkbox" v-model="tempFilters.overBudgetLeft"/> Over budget
            </label>
            <label class="flex items-center gap-2 text-sm">
              <input type="checkbox" v-model="tempFilters.overForecastLeft"/> Over budget forecast
            </label>
            <label class="flex items-center gap-2 text-sm">
              <input type="checkbox" v-model="tempFilters.hasPitch"/> Pitch available
            </label>
          </div>
        </div>
        <!-- Business Objectives -->
        <div class="mb-2">
          <div class="text-sm font-bold mb-2">Business Objectives</div>

          <!-- 0–10 slider: "from that value" -->
          <label class="block text-sm mb-1">Minimum value (0–10)</label>
          <input
              type="range"
              min="0"
              max="10"
              v-model.number="tempFilters.bo_min_value"
              class="w-full accent-brand"
              v-tippy="`At least ${tempFilters.bo_min_value}`"
          />
          <div class="flex justify-between text-[11px] text-gray-500 -mt-1 mb-2">
            <span>0</span><span>10</span>
          </div>

          <!-- Shown on roadmap -->
          <label class="flex items-center gap-2 text-sm">
            <input type="checkbox" v-model="tempFilters.bo_shown_on_roadmap" />
            Shown on roadmap
          </label>
        </div>

        <!-- Market Value: Numeric sliders -->
        <div class="mb-2">
          <div class="text-sm font-bold mb-2">Market Value</div>
        </div>
        <!-- Render sliders for criteria with more than 2 options (range) -->
        <div v-for="criterion in criteria.filter(c => Object.keys(c.options).length > 2)" :key="criterion.name"
             class="mb-4">
          <label class="block text-sm ">{{ criterion.name }}</label>
          <input
              type="range"
              :min="Math.min(...Object.keys(criterion.options).map(Number))"
              :max="Math.max(...Object.keys(criterion.options).map(Number))"
              v-model.number="tempFilters[normalizeKey(criterion.name)]"
              class="w-full accent-brand"
              v-tippy="useTooltip(criterion.name).value"
          />
        </div>

        <!-- Render checkboxes for criteria with 2 options (boolean) -->
        <div v-for="criterion in criteria.filter(c => Object.keys(c.options).length <= 2)" :key="criterion.name"
             class="">
          <label class="flex items-center gap-2 text-sm" :v-tippy="getCriterionLabel(criterion.name, 1)">
            <input type="checkbox" v-model="tempFilters[normalizeKey(criterion.name)]" />
            <span v-tippy="criterion.tooltip">{{ criterion.name }}</span>
          </label>
        </div>

        <div v-if="store.role != 'other'">
        <div class="mb-2"></div>
        <div class="text-sm font-bold mb-2">Other criteria</div>
        <label class="flex items-center gap-2 text-sm">
          <input type="checkbox" v-model="tempFilters.hasDependencies"/> Depends on other initiatives
        </label>
        <template v-if="!isRedmineMode">
        <label class="flex items-center gap-2 text-sm">
          <input type="checkbox" v-model="tempFilters.hasKanban"/> {{ trackerUi.kanbanFilterLabel }}
        </label>
        <label class="flex items-center gap-2 text-sm">
          <input type="checkbox" v-model="tempFilters.hasPlan"/> {{ trackerUi.planFilterLabel }}
        </label>
        </template>
        </div>
        <div class="mb-4">&nbsp</div>
        <div class="mb-4">&nbsp</div>
      </div>
    </transition>
    </template>

    <CreateEpicModal
        :visible="showCreateEpicModal"
        :saving="createEpicSaving"
        :error="createEpicError"
        :product-managers="props.productManagers"
        :teams="props.teams"
        :resources="props.resources"
        :all-initiatives="props.allInitiatives"
        @cancel="closeCreateEpicModal"
        @save="onCreateEpicSave"
    />
  </div>
</template>
<script setup lang="ts">
import {computed, nextTick, onMounted, ref, watch} from 'vue';
import Multiselect from '@vueform/multiselect';
import ActiveUsers from "@/components/ActiveUsers.vue"
import CreateEpicModal, { type CreateEpicFormPayload } from '@/components/CreateEpicModal.vue';
import { fetchTrackerCapabilities } from '@/composables/useTracker';
import { removeDependencies, visibleDependencies } from '@/composables/useDependencyLines';
import {themes} from "@/constants/themes";
import {domains} from "@/constants/domains";
import {drivers} from "@/constants/drivers";
import {useMarketCriteria} from '@/composables/useMarketCriteria';
import { useTrackerProvider } from '@/composables/useTrackerProvider';
import { getTrackerUiLabels, isRedmineProvider } from '@/constants/trackerUi';
import {useStore} from '@/composables/useStore';
import { requestCollabSnapshotReload } from '@/composables/collab/useCollab';
import {processData} from '@/composables/processData';
import { DEFAULT_FILTERS, type FilterState } from '@/composables/useMultiFilter';
import type { SavedFilter, SavedFilterScope } from '@/composables/processData';

export type NavTab = { id: number; label: string };

/** Tabs that show filter panel + scenario switcher (same as before global bar). */
const FILTER_TOOLBAR_TABS = new Set([1, 2, 6, 7]);

/** Scenario fork UI (M / 1–5). Logic stays; set true to show buttons again. */
const SHOW_SCENARIO_SWITCHER = false;

const store = useStore();
const { provider, loadTrackerProvider } = useTrackerProvider();
const trackerUi = computed(() => getTrackerUiLabels(provider.value));
const isRedmineMode = computed(() => isRedmineProvider(provider.value));

// Props to enable/disable buttons
const props = defineProps<{
  filters: FilterState;
  teams: any[];
  productManagers: any[];
  resources: any[];
  themes: any[];
  drivers: any[];
  domains: any[];
  labels: any[];
  activeUsers: any[];
  currentUser: string;
  allInitiatives: any[];
  openTab: number;
  tabs: NavTab[];
  drawerTop?: number;
}>();

const emit = defineEmits([
  'update-releases',
  'update-filters',
  'update-labels',
  'update-business-objectives',
  'create-epic',
  'select-tab',
]);

const canCreateEpic = ref(false);
const showCreateEpicModal = ref(false);
const createEpicSaving = ref(false);
const createEpicError = ref('');

const canCreateEpicRole = computed(() =>
    ['admin', 'pm', 'po', 'product'].includes(String(store.role || '').toLowerCase())
);

const showCreateEpicButton = computed(
    () => props.openTab === 1 && canCreateEpicRole.value && canCreateEpic.value
);

const showFilterControls = computed(() => FILTER_TOOLBAR_TABS.has(props.openTab));

const activeTabLabel = computed(
    () => props.tabs.find((t) => t.id === props.openTab)?.label ?? '',
);

const showScenarios = computed(
    () => SHOW_SCENARIO_SWITCHER && showFilterControls.value && store.role !== 'other',
);

const drawerTopPx = computed(() => props.drawerTop ?? 54);

const drawerStyle = computed(() => ({
  top: `${drawerTopPx.value}px`,
  height: `calc(100vh - ${drawerTopPx.value}px)`,
}));

const navOpen = ref(false);
const isCollapsed = ref(true);

const NAV_GANTT_TAB_ID = 13;
const NAV_CAPACITY_TAB_ID = 5;

/** Separator after Gantt and after Capacity (when those tabs appear in this role's menu). */
function navSeparatorAfter(tab: NavTab, index: number): boolean {
  if (!props.tabs[index + 1]) return false;
  return tab.id === NAV_GANTT_TAB_ID || tab.id === NAV_CAPACITY_TAB_ID;
}

function selectTab(tabId: number) {
  emit('select-tab', tabId);
  navOpen.value = false;
}

function toggleNav() {
  navOpen.value = !navOpen.value;
  if (navOpen.value) {
    isCollapsed.value = true;
  }
}

function closeCreateEpicModal() {
  if (createEpicSaving.value) return;
  showCreateEpicModal.value = false;
  createEpicError.value = '';
}

async function onCreateEpicSave(payload: CreateEpicFormPayload) {
  createEpicSaving.value = true;
  createEpicError.value = '';
  try {
    emit('create-epic', payload);
  } catch (err: unknown) {
    createEpicError.value = err instanceof Error ? err.message : 'Create failed';
    createEpicSaving.value = false;
  }
}

/** Called by parent when create finishes (success or failure). */
function finishCreateEpic(opts: { ok: boolean; error?: string }) {
  createEpicSaving.value = false;
  if (opts.ok) {
    showCreateEpicModal.value = false;
    createEpicError.value = '';
  } else {
    createEpicError.value = opts.error || 'Create failed';
  }
}

defineExpose({ finishCreateEpic });

const {
  fetchData,
  labels,
  saveData,
  scenarioNames,
  loadScenarioNames,
  saveScenarioNames,
  existingScenarios,
  isDirty,
  switchingScenario,
  loadSavedFilters,
  saveOrUpdateSavedFilter,
  deleteSavedFilter
} = processData();

onMounted(() => {
  loadScenarioNames();
  void loadTrackerProvider();
  void fetchTrackerCapabilities()
      .then((caps) => {
        canCreateEpic.value = !!caps.canCreateEpic;
      })
      .catch(() => {
        canCreateEpic.value = false;
      });
});


const filterScope = ref<SavedFilterScope>('personal');
const filterScopeOptions = [
  { value: 'personal', label: 'Personal' },
  { value: 'global',   label: 'Global' },
];

const saved = ref<SavedFilter[]>([]);
const selectedSavedName = ref<string | null>(null);
const savedOptions = computed(() => saved.value.map(f => ({ value: f.name, label: f.name })));

const userIdFallback = computed(() =>
    (store as any)?.user?.id || props.currentUser || 'anon'
);

async function reloadSavedList() {
  // For personal scope, we pass current user so the helper sets x-user header
  saved.value = await loadSavedFilters(
      filterScope.value,
      filterScope.value === 'personal' ? userIdFallback.value : undefined
  );
}

watch(filterScope, reloadSavedList, { immediate: true });

watch(selectedSavedName, (name) => {
  const hit = saved.value.find(s => s.name === name);
  if (!hit) return;
  tempFilters.value = deepClone(hit.filters);
});

async function onSaveCurrentFilter() {
  const name = prompt('Name this filter');
  if (!name) return;

  const trimmed = name.trim();
  if (!trimmed) return;

  // Cap at 50 (BE also enforces)
  if (!saved.value.some(s => s.name === trimmed) && saved.value.length >= 50) {
    alert('This scope already has 50 saved filters. Please delete one first.');
    return;
  }

  const res = await saveOrUpdateSavedFilter(
      {
        name: trimmed,
        scope: filterScope.value,
        filters: deepClone(tempFilters.value),
      },
      filterScope.value === 'personal' ? userIdFallback.value : undefined
  );

  if (!res.ok) {
    alert(res.error || 'Could not save filter');
    return;
  }

// Prefer server-returned list to avoid a follow-up GET race
  if (Array.isArray(res.list)) {
    saved.value = res.list;
  } else {
    await reloadSavedList();
  }

  selectedSavedName.value = trimmed;
}

async function onDeleteSaved(name: string) {
  const ok = confirm(`Delete saved filter "${decodeURIComponent(name)}"?`);
  if (!ok) return;

  const res = await deleteSavedFilter(
      name,
      filterScope.value,
      filterScope.value === 'personal' ? userIdFallback.value : undefined
  );

  if (!res.ok) {
    alert(res.error || 'Delete failed');
    return;
  }

  if (selectedSavedName.value === name) selectedSavedName.value = null;

// Prefer the list the server just wrote
  if (Array.isArray(res.list)) {
    saved.value = res.list;
  } else {
    await reloadSavedList();
  }
}


const hasActiveFilters = computed(() => {
  const f = props.filters || {};
  const anyNonEmptyArray = (k: string) => Array.isArray(f[k]) && f[k].length > 0;
  const anyTrue = (k: string) => !!f[k];
  const anyPositive = (k: string) => Number(f[k] || 0) > 0;

  if (['teams', 'domains', 'productManagers', 'drivers', 'themes', 'resources', 'labels'].some(anyNonEmptyArray)) return true;

  if ([
    'hasAssignee', 'hasDependencies', 'hasBackend', 'hasBusinessCase', 'isCommercial',
    'hasFrontend', 'hasKanban', 'hasPitch', 'hasPlan', 'buying', 'using', 'vision',
    'competition', 'strategic_pin_override', 'bo_shown_on_roadmap'
  ].some(anyTrue)) return true;

  if ([
    'budgetLeft', 'forecastLeft', 'overBudgetLeft', 'overForecastLeft',
    'effortLeftMin', 'mvTotal', 'evidence_importance', 'product_impact', 'organization_importance', 'bo_min_value'
  ].some(anyPositive)) return true;

  return false;
});

const isScenarioInitialized = (label: string) => {
  if (label === 'M') return true; // Main is always initialized
  return existingScenarios.value.has(`scenario${label}`);
};
// Modal state
const showScenarioModal = ref(false);
const selectedScenario = ref('M');
const scenarioName = ref('');
const longPressTriggered = ref(false);
const option = ref<'startFromMaster' | 'saveBackToMaster' | null>(null);

const lastLabelUpdateTooltip = computed(() => {
  const ts = props.labels?.lastUpdate;
  return ts
      ? `${trackerUi.value.tagsFilterTitle} updated: ${new Date(ts).toLocaleString()}`
      : trackerUi.value.refreshTagsTitle;
});


const selectScenario = async (label: string) => {
  const scenarioKey = label === 'M' ? 'roadmaps' : `scenario${label}`;

  // Prevent switching if already in progress
  if (switchingScenario.value) return;

  // 💡 If scenario is uninitialized, open modal and exit
  const scenarioDisplayName = scenarioNames.value[scenarioKey]?.trim();
  if (!scenarioDisplayName && scenarioKey !== 'roadmaps') {
    selectedScenario.value = scenarioKey;
    scenarioName.value = `Scenario ${label}`;
    option.value = 'startFromMaster';
    showScenarioModal.value = true;
    return;
  }

  switchingScenario.value = true;

  try {
    // Save current state if dirty before switching
    const previousVersion = store.version;

    if (isDirty.value) {
      await saveData({version: previousVersion});
      isDirty.value = false;
    }

    // Switch scenario and fetch data
    store.setStoreVersion(scenarioKey);
    await fetchData();

  } catch (err) {
    console.error('Failed to switch scenarios', err);

  } finally {
    await nextTick(); // Wait for Vue DOM updates
    await new Promise(resolve => setTimeout(resolve, 3000)); // Slight delay for polish
    switchingScenario.value = false;
  }
};

const isActiveScenario = (label: string) => {
  const version = store.version;
  console.log("isActiveScenario:", version);
  return (label === 'M' && version === 'roadmaps') ||
      (label !== 'M' && version === `scenario${label}`);
};

const applyScenario = async () => {
  if (scenarioName.value.trim()) {
    scenarioNames.value[selectedScenario.value] = scenarioName.value.trim();
    await saveScenarioNames();
  }

  console.log("selectedScenario.value", selectedScenario.value);

  if (option.value === 'startFromMaster') {
    await fetch('/api/copy', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({source: 'roadmaps', target: selectedScenario.value}),
    });
    store.setStoreVersion(selectedScenario.value);
    //await saveData({ version: selectedScenario.value }); // ✅ pass explicitly
  } else if (option.value === 'saveBackToMaster') {
    await fetch('/api/copy', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        source: selectedScenario.value,
        target: 'roadmaps',
      }),
    });
    store.setStoreVersion('roadmaps');
    await fetchData(); // reload updated master
    await requestCollabSnapshotReload();
  } else {
    store.setStoreVersion(selectedScenario.value);
    await fetchData(); // just open the scenario
  }

  showScenarioModal.value = false;
};

const longPressTimeout = ref<ReturnType<typeof setTimeout> | null>(null);

const onButtonDown = (label: string) => {
  longPressTriggered.value = false;

  longPressTimeout.value = setTimeout(() => {
    if (label === 'M') return;

    const scenarioKey = `scenario${label}`;
    selectedScenario.value = scenarioKey;
    scenarioName.value = `Scenario ${label}`;
    option.value = 'startFromMaster';
    showScenarioModal.value = true;
    longPressTriggered.value = true;
  }, 600);
};

const onButtonUp = async (label: string) => {
  if (longPressTimeout.value) {
    clearTimeout(longPressTimeout.value);
    longPressTimeout.value = null;

    if (longPressTriggered.value) return; // Modal already shown

    if (label === 'M') {
      await selectScenario(label);
      return;
    }

    const scenarioKey = `scenario${label}`;
    const exists = existingScenarios.value.has(scenarioKey); // ✅ CHECK THIS instead

    console.log("🧪 scenarioKey:", scenarioKey);
    console.log("🧪 existingScenarios:", [...existingScenarios.value]);
    console.log("🧪 exists?", exists);


    if (!exists) {
      selectedScenario.value = scenarioKey;
      scenarioName.value = `Scenario ${label}`;
      option.value = 'startFromMaster';
      showScenarioModal.value = true;
    } else {
      await selectScenario(label);
    }
  }
};

const cancelLongPress = () => {
  if (longPressTimeout.value) {
    clearTimeout(longPressTimeout.value);
    longPressTimeout.value = null;
  }
  longPressTriggered.value = false;
};

watch(() => props.openTab, (tab) => {
  navOpen.value = false;
  if (!FILTER_TOOLBAR_TABS.has(tab)) {
    isCollapsed.value = true;
  }
});

const tempFilters = ref<FilterState>(
    deepClone(Object.keys(props.filters || {}).length ? props.filters : DEFAULT_FILTERS)
);

watch(
    () => props.filters,
    (newFilters) => {
      tempFilters.value = deepClone(newFilters);
    },
    { deep: true, immediate: true }
);

const applyFilters = () => {
  emit('update-filters', deepClone(tempFilters.value));
};

const resetFilters = () => {
  const fresh = deepClone(DEFAULT_FILTERS);
  tempFilters.value = fresh;              // replace local object
  ensureCriteriaKeys();                   // re-hydrate any dynamic sliders/flags
  emit('update-filters', deepClone(fresh));
};

const {criteria, getCriterionLabel, normalizeKey} = useMarketCriteria();

function ensureCriteriaKeys() {
  criteria.value.forEach(c => {
    const key = normalizeKey(c.name);
    if (!(key in tempFilters.value)) {
      const isBoolean = Object.keys(c.options).length <= 2;
      tempFilters.value[key] = isBoolean ? false : 0;
    }
  });
}


onMounted(ensureCriteriaKeys);

const useTooltip = (criterionName: string) => {
  return computed(() => {
    const key = normalizeKey(criterionName);
    const criterion = criteria.value.find(c => normalizeKey(c.name) === key);
    const value = tempFilters.value[key];
    const tooltip = criterion.options?.[value] ?? criterion.options?.[Math.min(...Object.keys(criterion.options).map(Number))] ?? '';
    return "At least " + tooltip;
  });
};


function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

const teamOptions = computed(() => [
  {value: 'unassigned', label: 'Unassigned', abb: "unassigned", bgColor: '#999', color: '#fff'},
  ...(props.teams || [])
]);

const domainOptions = computed(() => [
  {value: 'unassigned', label: 'Unassigned'},
  ...(domains || [])
]);

const productManagerOptions = computed(() => {
  const set = new Set<string>();

  // From initiatives themselves
  (props.allInitiatives || []).forEach(i => {
    (i?.productManagers || []).forEach((pm: string) => {
      if (pm && pm.trim()) set.add(pm.trim());
    });
  });

  // (Optional) also look into children/epics if they carry PMs
  (props.allInitiatives || []).forEach(i => {
    (i?.tickets || []).forEach((t: any) => {
      (t?.productManagers || []).forEach((pm: string) => {
        if (pm && pm.trim()) set.add(pm.trim());
      });
    });
  });

  const list = Array.from(set).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' })
  );

  return [{ value: 'unassigned', label: 'Unassigned' }, ...list.map(pm => ({ value: pm, label: pm.toUpperCase() }))];
});

const driverOptions = computed(() => [
  {value: 'unassigned', label: 'Unassigned'},
  ...(drivers || [])
]);

const themeOptions = computed(() => [
  {value: 'unassigned', label: 'Unassigned'},
  ...(themes || [])
]);

const resourceOptions = computed(() => [
  {value: 'unassigned', label: 'Unassigned'},
  ...(props.resources || [])
]);

const labelOptions = computed(() => {
  const opts = props.labels?.items || [];
  return opts;
});

// Toggle collapse state
const toggleCollapse = () => {
  isCollapsed.value = !isCollapsed.value;
  if (!isCollapsed.value) {
    navOpen.value = false;
  }
};

const showAllDependencies = ref(false);

// Assumes you have access to `props.allInitiatives`
const toggleAllDependencies = () => {
  showAllDependencies.value = !showAllDependencies.value;

  props.allInitiatives?.forEach((initiative) => {
    visibleDependencies.set(initiative.id, showAllDependencies.value);
  });
  if (!showAllDependencies.value) {
    props.allInitiatives?.forEach((initiative) => {
      removeDependencies(initiative.id, props.allInitiatives);
    });
  }
};
</script>
<style scoped>
.slide-enter-active, .slide-leave-active {
  transition: transform 0.3s ease;
}

.slide-enter-from, .slide-leave-to {
  transform: translateX(-100%);
}

.slide-enter-to, .slide-leave-from {
  transform: translateX(0);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
