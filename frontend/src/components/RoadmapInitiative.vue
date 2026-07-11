<script setup lang="ts">
import type {ID, Initiative} from "../classes/businessObjects";
import {computed, nextTick, onMounted, ref, watch} from 'vue';
import {onKeyStroke} from '@vueuse/core'
import {statuses, normalizeLifecycleStatus} from "@/constants/statuses";
import {domains} from "@/constants/domains";
import {themes as themeOptions} from "@/constants/themes";
import BudgetPieChart from "@/components/BudgetPieChart.vue";
import MarketValueCalculator from './MarketValueCalculator.vue'
import EpicDetailsPanel from '@/components/EpicDetailsPanel.vue';
import PIPill from '@/components/PIPill.vue';
import { epicPlanningRowStyle } from '@/constants/planningItemColors';
import { hasStrategicPinTotal, strategicPinDisplayScore } from '@/constants/marketValue';
import {updateJiraSummary} from '@/composables/useJira';
import debounce from 'lodash.debounce';
import {getInitiativeBgColor} from '@/composables/useStatuses';
import {
  dependencyAnchorId,
  isDependencyVisible,
  repositionAllDependencyLines,
  toggleDependencyVisibility,
} from '@/composables/useDependencyLines';
import {processData} from "@/composables/processData";
import {geInitiativeContentCardColor} from "@/composables/useStatuses";
import {getPiNeededCumulativeInclusive, getReleaseIndex, keyOf, getGroupedBudgetStats} from "@/composables/useBudget";
import { trackerIssueUrl } from '@/config/env';
import { useTrackerProvider } from '@/composables/useTrackerProvider';
import { getTrackerUiLabels, isRedmineProvider } from '@/constants/trackerUi';

const { provider, loadTrackerProvider } = useTrackerProvider();
const trackerUi = computed(() => getTrackerUiLabels(provider.value));
const isRedmineMode = computed(() => isRedmineProvider(provider.value));

const epicTags = computed(() => {
  const i = localInitiative.value;
  const raw = i?.tags ?? i?.labels;
  return Array.isArray(raw) ? raw.filter(Boolean) : [];
});

onMounted(() => {
  void loadTrackerProvider();
});

const {
  fetchBusinessObjectivesForInitiative,
  fetchLabelsForInitiative,
  updateEpicMarketValue,
  updateEpicThemes,
  updateEpicPrograms,
  saveData,
} = processData();

const debouncedEpicMarketValueToRedmine = debounce((link: string, total: number) => {
  void updateEpicMarketValue(link, total);
}, 400);

const debouncedEpicThemesToRedmine = debounce((link: string, themes: string[]) => {
  void updateEpicThemes(link, themes);
}, 400);

const debouncedEpicProgramsToRedmine = debounce((link: string, programs: string[]) => {
  void updateEpicPrograms(link, programs);
}, 400);

function pushEpicMetadataToRedmine() {
  const link = localInitiative.value?.link;
  if (!link || localInitiative.value?.candidate) return;
  const key = String(link);
  debouncedEpicThemesToRedmine(key, [...(localInitiative.value.themes || [])]);
  debouncedEpicProgramsToRedmine(key, [...(localInitiative.value.domains || [])]);
  debouncedPersistRoadmap();
}

const debouncedPersistRoadmap = debounce(() => {
  void saveData();
}, 600);
const showBudgetNumbers = ref(false);
const isDetailsOpen = ref(false);
const piKey = computed(() => keyOf(props.initiative));

// Define props based on the Initiative interface
const props = defineProps<{
  initiative: Initiative;
  allInitiatives: Array,
  allProductManagers: { type: Array, required: true },
  allTeams: { type: Array, required: true },
  allResources: { type: Array, required: true },
  showBudgetNumbers: Boolean,
  releases?: any[],
  currentReleaseId?: string | number,
  /** Compact BoRow-style layout for Roadmap Planning epics section */
  layout?: 'card' | 'row',
  /** Capacity/budget pill data (row layout) */
  piPill?: {
    label: string;
    overCapacity?: boolean;
    overBudget?: boolean;
    titleHint?: string;
    tipData?: Record<string, unknown> | null;
    capBars?: Record<string, number> | null;
    capTable?: Array<Record<string, unknown>> | null;
    releases?: unknown[];
    currentReleaseId?: string | number;
    piKey?: string;
    laneIdOverride?: string;
  } | null,
  /** When set, epic details open state is controlled by the parent. */
  detailsOpen?: boolean,
  /** Slim row for PI Planning backlog (hides link badge, effort, status, dependencies). */
  rowContext?: 'default' | 'piBacklog',
}>();

const layout = computed(() => props.layout ?? 'card');
const isPiBacklogRow = computed(() => props.rowContext === 'piBacklog');


function getInitiativeImage(type: string | null | undefined, commercial: boolean): string {
  if (commercial) return '/images/product_initiative.png';
  if (!type) return '/images/epic.png';

  const sanitized = type.toLowerCase().replace(/\s+/g, '_');
  return `/images/${sanitized}.png`;
}

const toggleBudgetDisplay = () => {
  showBudgetNumbers.value = !showBudgetNumbers.value;
};

const showThisField = (initiative: Initiative) => {
  return !initiative.candidate;
}


const hasValidBudgetStats = computed(() => {
  return (
      props.initiative &&
      props.initiative.budget !== undefined &&
      props.initiative.spent !== undefined
  );
});

const percentSpent = computed(() => {
  if (!hasValidBudgetStats.value) return 0;
  return budgetStats.value.budget > 0
      ? (budgetStats.value.spent / budgetStats.value.budget) * 100
      : 0;
});

const percentForecast = computed(() => {
  if (!hasValidBudgetStats.value) return 0;
  return budgetStats.value.budget > 0
      ? ((budgetStats.value.forecast) / budgetStats.value.budget) * 100
      : 0;
});

const feFromBOs = computed(() => {
  const bos = Array.isArray(localInitiative.value.businessObjectives)
      ? localInitiative.value.businessObjectives
      : [];
  return bos
      .filter(b => b?.deliveredInRelease)
      .reduce((sum, b) => sum + Number(b?.bFrontEnd || 0), 0);
});

const beFromBOs = computed(() => {
  const bos = Array.isArray(localInitiative.value.businessObjectives)
      ? localInitiative.value.businessObjectives
      : [];
  return bos
      .filter(b => b?.deliveredInRelease)
      .reduce((sum, b) => sum + Number(b?.bBackEnd || 0), 0);
});

const getBudgetColor = (percent: number) => {
  if (percent >= 100) return 'red';
  if (percent >= 80 && percent < 100) return 'orange';
  return 'green';
};

const updateJiraSummaryDebounced = debounce(updateJiraSummary, 2000);

const visibleTeams = computed(() => {
  const teamSet = new Set(props.initiative.teams);
  return props.allTeams.filter(team =>
      teamSet.has(team.abb)
  );
});

const isGrouped = computed(() =>
    props.initiative.budgetId !== "0" && !!props.initiative.budgetId
);

const budgetStats = computed(() => {
  if (isGrouped.value) {
    return getGroupedBudgetStats(props.initiative.budgetId, props.allInitiatives);
  }
  const toNumber = (val: any) => Number(val) || 0;

  const budget = toNumber(props.initiative.budget);
  const spent = toNumber(props.initiative.spent);
  const front = toNumber(props.initiative.bFrontEnd);
  const back = toNumber(props.initiative.bBackEnd);
  const effort = front + back;

  return {
    budget,
    spent,
    front,
    back,
    effort,
    remaining: budget - spent,
    forecast: spent + front + back
  };
});

const mappedResources = computed(() =>
    props.allResources
        .map((r) => ({
          label: r.initials,
          value: r.initials,
        }))
        .sort((a, b) => a.label.localeCompare(b.label))
);

const isDependencyHighlighted = ref(false);


const validateInteger = (field, event) => {
  let value = event.target.value.replace(/\D/g, ""); // Remove non-digits
  localInitiative.value[field] = value; // Update reactive state
  emitUpdateInitiative();
};
const getBgAndOutline = (initiative) => {
  let css = '';
  let color = getInitiativeBgColor(initiative);
  css += "outline: 3px solid " + color + "; ";
  css += "background-color:" + geInitiativeContentCardColor(initiative) + ";";
  return css;
}

const isDependencedOn = (initiative) => {
  const allInitiatives = props.allInitiatives;
  if (!allInitiatives || !Array.isArray(allInitiatives)) {
    return false; // Default color
  }
  const highlightedInitiatives = allInitiatives.filter(i => i.dependency_visible === true);
  // Step 2: Collect all dependencies that are referenced by the highlighted initiatives
  const dependenciesToHighlight = new Set();
  highlightedInitiatives.forEach(highlighted => {
    if (Array.isArray(highlighted.dependencies)) {
      highlighted.dependencies.forEach(depId => dependenciesToHighlight.add(depId));
    }
  });
  // Step 3: Check if the current initiative is in the list of dependencies that should be highlighted
  const hasHighlightedDependency = dependenciesToHighlight.has(initiative.id);
  return hasHighlightedDependency
};

const availableDependencies = computed(() => {
  if (!props.allInitiatives || !Array.isArray(props.allInitiatives)) {
    return [];
  }

  const extractNumericPart = (link: string | undefined) => {
    const match = link?.match(/\d+$/);
    return match ? parseInt(match[0]) : Number.MAX_SAFE_INTEGER;
  };

  return props.allInitiatives
      .filter(i => i.id !== props.initiative?.id)
      .sort((a, b) => {
        const numA = extractNumericPart(a.link);
        const numB = extractNumericPart(b.link);
        if (numA !== numB) return numA - numB;

        return a.title.localeCompare(b.title);
      })
      .map(i => ({
        value: i.id,
        label: `${i.link ?? trackerUi.value.noIssueLabel} - ${i.title}`
      }));
});

const selectedDomainColors = computed(() =>
    localInitiative.value.domains.map((domain) => domainColors[domain] || "#d1d5db") // Default gray
);

const selectedDriverColors = computed(() =>
    localInitiative.value.drivers.map((driver) => driverColors[driver] || "#d1d5db") // Default gray
);



const localInitiative = ref({
  ...props.initiative
});

const selectedDomainValues = computed(() => {
  const arr = localInitiative.value?.domains ?? [];
  return new Set(
      arr.map((d: any) => (typeof d === 'string' ? d : d?.value)).filter(Boolean)
  );
});

const isDomainSelected = (value: string) => selectedDomainValues.value.has(value);

const selectedDriverValues = computed(() => {
  const arr = localInitiative.value?.drivers ?? [];
  return new Set(
      arr.map((d: any) => (typeof d === 'string' ? d : d?.value)).filter(Boolean)
  );
});

const isDriverSelected = (value: string) => selectedDriverValues.value.has(value);

// Toggle the dependency highlight state
const toggleDependencyHighlight = (initiative) => {
  toggleDependencyVisibility(initiative.id, props.allInitiatives as Array<{ id?: string; link?: string }>);
};

// Dynamically change the icon based on local visibility state
const getDependencySrc = (initiative) => {
  return isDependencyVisible(initiative.id)
      ? '/images/dependency_on.png'
      : '/images/dependency_off.png';
};

// Define emits
const emit = defineEmits<{
  (e: "delete", payload: ID): void;
  (e: "update-initiative", payload: Initiative): void;
  (e: "move-initiative", payload: Initiative): void;
  (e: "details-open-change", open: boolean): void;
  (e: "dragend"): void;
}>();

function onEpicDragEnd() {
  emit('move-initiative', props.initiative);
  emit('dragend');
  nextTick(() => {
    requestAnimationFrame(() => repositionAllDependencyLines());
  });
}

function onDetailsToggle(e: Event) {
  const open = (e.target as HTMLDetailsElement).open;
  const currentOpen = props.detailsOpen ?? isDetailsOpen.value;
  if (currentOpen === open) return;
  isDetailsOpen.value = open;
  emit('details-open-change', open);
}

function onTileDetailsToggle(e: Event) {
  const open = (e.target as HTMLDetailsElement).open;
  if (isDetailsOpen.value === open) return;
  isDetailsOpen.value = open;
}

watch(() => props.detailsOpen, (open) => {
  if (open !== undefined) isDetailsOpen.value = open;
}, {immediate: true});

const handleDragStart = (event) => {
  event.dataTransfer.setData("initiativeId", JSON.stringify(props.initiative));
};

// Track whether the input is focused
const focused = ref(false);
let syncingFromProps = false;

// Watch for changes in the initiative prop and update localInitiative accordingly
watch(
    () => props.initiative,
    (newInitiative) => {
      syncingFromProps = true;
      localInitiative.value = {...localInitiative.value, ...newInitiative};
      nextTick(() => {
        syncingFromProps = false;
      });
    },
    {deep: true, immediate: true}
)

watch(() => localInitiative.value.title, (newTitle, oldTitle) => {
  if (newTitle && newTitle !== oldTitle && localInitiative.value.link) {
    if (localInitiative.value.jiraTitle != newTitle) {
      //updateJiraSummaryDebounced(localInitiative.value.link, newTitle);
    }
    //localInitiative.value.jiraTitle = newTitle;
  }
});

watch([feFromBOs, beFromBOs], ([fe, be]) => {
  if (syncingFromProps) return;
  const nextFe = Number(fe);
  const nextBe = Number(be);
  const changed =
      Number(localInitiative.value.bFrontEnd || 0) !== nextFe ||
      Number(localInitiative.value.bBackEnd || 0) !== nextBe;
  if (!changed) return;

  localInitiative.value = {
    ...localInitiative.value,
    bFrontEnd: nextFe,
    bBackEnd: nextBe,
  };
  emitUpdateInitiative();
});

// Detect Backspace key press and emit a delete event if the input is focused
onKeyStroke('Backspace', () => {
  if (focused.value) {
    emit('delete', props.initiative.id); // Emit the delete event with the initiative ID
  }
});

// Emit the updated initiative to the parent when any field changes
function emitUpdateInitiative() {
  nextTick(() => {
    const updatedInitiative: Initiative = {...localInitiative.value}; // Ensure we send the entire updated initiative object
    emit('update-initiative', updatedInitiative); // Emit the updated initiative to the parent
  })
}

function onThemesChange(val: string[]) {
  localInitiative.value.themes = val;
  emitUpdateInitiative();
  pushEpicMetadataToRedmine();
}

function onProgramsChange(val: string[]) {
  localInitiative.value.domains = val;
  emitUpdateInitiative();
  pushEpicMetadataToRedmine();
}

// Function to get status label
const getStatusLabel = (statusValue) => {
  const normalized = normalizeLifecycleStatus(statusValue);
  const foundStatus = statuses.find(status => status.value === normalized);
  return foundStatus ? foundStatus.label : 'Unknown Status';
};

// Function to get background color (distinct per lifecycle status — used for dots & column headers)
const getStatusBgColor = (statusValue) => {
  const normalized = normalizeLifecycleStatus(statusValue);
  const foundStatus = statuses.find(status => status.value === normalized);
  return foundStatus ? foundStatus.bgColor : '#cccccc';
};

const getPercentageBudget = (initiative) => {
  return Math.round((initiative.spent / initiative.budget) * 100) ? Math.round((initiative.spent / initiative.budget) * 100) : 0;
}

const getBudgetStyle = (initiative) => {
  let style = "text-black ";
  if (initiative.budget) {
    if ((initiative.spent / initiative.budget) * 100 > 100) {
      style = "text-red-500 ";
    } else {
      style = "text-lime-500";
    }
  }
  return style;
}

const sanitizeNumber = (value) => {
  const num = parseFloat(value);
  return isNaN(num) ? 0 : num; // Convert invalid values to 0
};

// Computed property for remaining budget
const remainingBudget = computed(() => {
  const budget = sanitizeNumber(localInitiative.value.budget);
  const spent = sanitizeNumber(localInitiative.value.spent);
  return Math.max(0, budget - spent); // Ensure remaining is never negative
});

// Sync computed remaining to localInitiative.remaining
localInitiative.value.remaining = remainingBudget.value;
const showMarketValueModal = ref(false)

//localInitiative.value.marketValue = initiative.marketValue || { total: 0, breakdown: {} }

function updateMarketValue(value: { total: number; breakdown: Record<string, number> }) {
  localInitiative.value.marketValue = value.total;
  localInitiative.value = {
    ...localInitiative.value,
    marketValue: { ...value },
  };
  emitUpdateInitiative();
  showMarketValueModal.value = false;

  const link = localInitiative.value?.link;
  if (link && !localInitiative.value?.candidate) {
    debouncedEpicMarketValueToRedmine(String(link), value.total);
    debouncedPersistRoadmap();
    void saveData();
  }
}

function toggleExpanded(initiative) {
  initiative.expanded = !initiative.expanded;
  nextTick(() => {
    setTimeout(() => {
      repositionAllDependencyLines();
    }, 200);
  });
}

function isBOSelectedElsewhere(bo: any) {
  const piLink = localInitiative.value?.link;
  if (!bo?.issueKey || !piLink) return false;

  // Scan all initiatives with the same PI link, excluding this card,
  // and see if this BO is selected in any of them.
  for (const it of (props.allInitiatives || [])) {
    if (!it || it.id === localInitiative.value.id) continue;
    if (it.link !== piLink) continue;

    const selected = Array.isArray(it.businessObjectives)
        ? it.businessObjectives.find((b: any) =>
            b?.issueKey === bo.issueKey && !!b.deliveredInRelease)
        : null;

    if (selected) return true;
  }
  return false;
}

function onBOCheckboxChange(bo: any, evt: Event) {
  const checked = (evt.target as HTMLInputElement).checked;

  // Block selecting here if it’s already selected elsewhere (manual deselect rule)
  if (checked && isBOSelectedElsewhere(bo)) {
    (evt.target as HTMLInputElement).checked = false; // revert the UI toggle
    return;
  }

  // Otherwise accept the change and persist via parent as before
  bo.deliveredInRelease = checked;
  emitUpdateInitiative();
}

watch(isDetailsOpen, (open) => {
  // Reposition after layout settles; skip on open to avoid tooltip flicker from immediate DOM churn.
  if (!open) {
    nextTick(() => repositionAllDependencyLines());
    return;
  }
  setTimeout(() => repositionAllDependencyLines(), 280);
});

// --- release context helpers ---
const releaseIndex = computed(() => {
  if (!props.releases || props.currentReleaseId === undefined) return -1;
  return getReleaseIndex(props.releases, props.currentReleaseId);
});

// cumulative needed BEFORE this release (all past releases)
const cumulativeBefore = computed(() => {
  if (!props.releases || releaseIndex.value <= 0) return 0;
  return getPiNeededCumulativeInclusive(piKey.value, props.releases, releaseIndex.value - 1);
});

// cumulative needed INCLUDING this release
const cumulativeUpToHere = computed(() => {
  if (!props.releases || releaseIndex.value < 0) return 0;
  return getPiNeededCumulativeInclusive(piKey.value, props.releases, releaseIndex.value);
});
// now redefine “left” and “right” views for the pies
const leftSpent = computed(() => {
  return Number(budgetStats.value.spent || 0) + Number(cumulativeBefore.value);
});

const rightSpent = computed(() => {
  return Number(budgetStats.value.spent || 0) + Number(cumulativeUpToHere.value);
});

const neededThisRelease = computed(() => {
  return Math.max(
      0,
      Number(cumulativeUpToHere.value) - Number(cumulativeBefore.value)
  );
});

// Alias for clarity in template (numbers panel)
const cumulativeNeededUpToHere = computed(() => Number(cumulativeUpToHere.value));

const marketValueTotal = computed(() => {
  const mv = localInitiative.value?.marketValue;
  return typeof mv === 'object' ? Number((mv as { total?: number })?.total ?? 0) : Number(mv ?? 0);
});

const selectedThemeValues = computed(() => {
  const arr = localInitiative.value?.themes ?? [];
  return new Set(
      arr.map((t: string | { value?: string }) => (typeof t === 'string' ? t : t?.value)).filter(Boolean)
  );
});

const visibleThemeChips = computed(() => {
  const selected = selectedThemeValues.value;
  return themeOptions.filter((t) => selected.has(t.value)).slice(0, 3);
});

const themeOverflowCount = computed(() => {
  const n = selectedThemeValues.value.size;
  return n > 3 ? n - 3 : 0;
});

const visibleProgramDomains = computed(() => {
  const selected = selectedDomainValues.value;
  return domains.filter((d) => selected.has(d.value)).slice(0, 3);
});

const programOverflowCount = computed(() => {
  const n = selectedDomainValues.value.size;
  return n > 3 ? n - 3 : 0;
});


const feDisplay = computed(() =>
    localInitiative.value.candidate
        ? Number(localInitiative.value.bFrontEnd || 0)
        : Number(feFromBOs.value)
);

const beDisplay = computed(() =>
    localInitiative.value.candidate
        ? Number(localInitiative.value.bBackEnd || 0)
        : Number(beFromBOs.value)
);

const hasFeaturesInRelease = computed(() => {
  const link = localInitiative.value?.link;
  if (link && props.releases?.length && props.currentReleaseId === undefined) {
    for (const r of props.releases) {
      for (const pi of r?.initiatives || []) {
        if (String(pi?.link) !== String(link)) continue;
        const bos = Array.isArray(pi.businessObjectives) ? pi.businessObjectives : [];
        if (bos.some((bo) => bo?.deliveredInRelease === true)) return true;
      }
    }
    return false;
  }
  const bos = Array.isArray(localInitiative.value?.businessObjectives)
      ? localInitiative.value.businessObjectives
      : [];
  return bos.some((bo) => bo?.deliveredInRelease === true);
});

const rowTooltip = computed(() => {
  const link = localInitiative.value?.link || '';
  const title = localInitiative.value?.title || '';
  const status = getStatusLabel(localInitiative.value?.status);
  const base = `[${link}] ${title} · FE ${feDisplay.value}h · BE ${beDisplay.value}h · ${status}`;
  const noFrHint = props.currentReleaseId !== undefined
      ? 'No features in this release'
      : 'No features selected on roadmap';
  return hasFeaturesInRelease.value ? base : `${base} · ${noFrHint}`;
});

const epicRowStyle = computed(() => epicPlanningRowStyle(hasFeaturesInRelease.value));

</script>
<template>
  <div
      v-tippy="layout === 'row' ? rowTooltip : localInitiative.title"
      class=""
      @focus="focused = true"
      @blur="focused = false"
      tabindex="0"
  >
    <!-- Compact row layout (Roadmap Planning epics) -->
    <div
        v-if="layout === 'row'"
        class="mb-1 rounded-md border overflow-hidden"
        :style="epicRowStyle"
    >
      <details
          class="group/epic"
          :open="detailsOpen"
          @toggle="onDetailsToggle"
      >
        <summary class="list-none p-0">
          <div
              :id="dependencyAnchorId(localInitiative.id)"
              :data-epic-dep-link="String(localInitiative.link || '')"
              class="flex items-center gap-1 px-2 py-2 select-none epic-summary drag-handle cursor-grab min-w-0"
              @dragstart="handleDragStart"
              @dragend="onEpicDragEnd"
          >
            <img src="/images/epic.png" alt="" class="w-4 h-4 shrink-0 opacity-70"/>

            <template v-if="!isPiBacklogRow">
            <PIPill
                v-if="piPill?.label && piPill.label !== '__no_pi__'"
                :label="piPill.label"
                :overCapacity="!!piPill.overCapacity"
                :overBudget="!!piPill.overBudget"
                :titleHint="piPill.titleHint || piPill.label"
                :tipData="piPill.tipData"
                :capBars="piPill.capBars"
                :capTable="piPill.capTable"
                fixedWidthClass="w-[12ch]"
                :releases="piPill.releases"
                :currentReleaseId="piPill.currentReleaseId"
                :piKey="piPill.piKey"
                :laneIdOverride="piPill.laneIdOverride"
                class="shrink-0"
                @click.stop
            />
            <span
                v-else-if="localInitiative.link"
                class="inline-flex shrink-0 justify-center items-center w-[12ch] text-[11px] font-semibold px-1.5 py-0.5 rounded border border-gray-300 bg-gray-100 text-gray-700 tabular-nums"
            >
              {{ localInitiative.link }}
            </span>
            </template>

            <button
                v-if="!localInitiative.hideMarketValue"
                type="button"
                class="inline-flex shrink-0 justify-center items-center min-w-[5ch] [font-variant-numeric:tabular-nums] text-[11px] font-semibold px-1.5 py-0.5 rounded bg-gray-200 text-gray-800 leading-none hover:bg-gray-300"
                :title="hasStrategicPinTotal(marketValueTotal) ? `${marketValueTotal} (pin)` : 'Market value'"
                v-tippy="hasStrategicPinTotal(marketValueTotal) ? `${marketValueTotal} (pin)` : 'Market value'"
                @click.stop="showMarketValueModal = true"
            >
              <template v-if="!hasStrategicPinTotal(marketValueTotal)">{{ marketValueTotal }}</template>
              <template v-else>{{ strategicPinDisplayScore(marketValueTotal) }}★</template>
            </button>

            <span
                v-if="!isPiBacklogRow"
                class="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-semibold tabular-nums text-gray-600"
                v-tippy="'Effort FE │ BE (hours)'"
            >
              <span class="inline-block w-[3ch] text-right">{{ feDisplay }}</span>
              <span class="text-gray-400">│</span>
              <span class="inline-block w-[3ch] text-right">{{ beDisplay }}</span>
              <span
                  v-if="initiative.status !== undefined"
                  class="inline-flex h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-gray-300/80 mx-1.5"
                  :style="{ backgroundColor: getStatusBgColor(initiative.status) }"
                  v-tippy="getStatusLabel(initiative.status)"
                  :aria-label="getStatusLabel(initiative.status)"
              />
            </span>

            <div class="flex-1 min-w-0 text-left">
              <template v-if="localInitiative.candidate">
                <input
                    v-model="localInitiative.title"
                    type="text"
                    class="w-full min-w-0 text-sm font-medium border border-gray-300 rounded px-2 py-0.5 bg-[#FFF8E2]"
                    placeholder="Epic title"
                    @click.stop
                    @input="emitUpdateInitiative"
                />
              </template>
              <a
                  v-else
                  class="block truncate text-sm font-medium text-gray-900 hover:underline"
                  :href="trackerIssueUrl(localInitiative.link)"
                  target="_blank"
                  rel="noopener"
                  :title="localInitiative.title"
                  @click.stop
              >
                {{ localInitiative.title }}
              </a>
            </div>

            <div v-if="visibleThemeChips.length || themeOverflowCount" class="flex items-center gap-0.5 shrink-0">
              <span
                  v-for="theme in visibleThemeChips"
                  :key="theme.value"
                  v-tippy="theme.label"
                  class="w-5 h-5 flex items-center justify-center rounded-full text-[8px] font-bold opacity-90"
                  :style="{ backgroundColor: theme.bgColor, color: theme.color || '#fff' }"
              >
                {{ theme.abbrev || theme.label[0] }}
              </span>
              <span v-if="themeOverflowCount" class="text-[10px] text-gray-500">+{{ themeOverflowCount }}</span>
            </div>

            <div v-if="visibleProgramDomains.length || programOverflowCount" class="flex items-center gap-0.5 shrink-0">
              <span
                  v-for="domain in visibleProgramDomains"
                  :key="domain.value"
                  v-tippy="domain.label"
                  class="w-5 h-5 flex items-center justify-center rounded-full text-[8px] font-bold border opacity-80"
                  :style="{ backgroundColor: domain.bgColor, borderColor: domain.bgColor, color: domain.color || '#1f2937' }"
              >
                {{ domain.abbrev || domain.label[0] }}
              </span>
              <span v-if="programOverflowCount" class="text-[10px] text-gray-500">+{{ programOverflowCount }}</span>
            </div>

            <img
                v-if="!isPiBacklogRow"
                :src="getDependencySrc(localInitiative)"
                alt=""
                class="w-4 h-4 shrink-0 cursor-pointer opacity-70"
                v-tippy="'Toggle dependencies'"
                @click.stop="toggleDependencyHighlight(localInitiative)"
            />

            <svg
                class="w-4 h-4 shrink-0 opacity-70 transition-transform group-open/epic:rotate-90"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                aria-hidden="true"
            >
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
            </svg>
          </div>
        </summary>

        <EpicDetailsPanel
            :initiative="initiative"
            :local-initiative="localInitiative"
            :tracker-ui="trackerUi"
            :is-redmine-mode="isRedmineMode"
            :epic-tags="epicTags"
            :all-teams="allTeams"
            :mapped-resources="mappedResources"
            :available-dependencies="availableDependencies"
            :show-budget-section="true"
            :budget-stats="budgetStats"
            :left-spent="leftSpent"
            :right-spent="rightSpent"
            :planned-before="cumulativeBefore"
            :planned-this-release="neededThisRelease"
            :get-budget-color="getBudgetColor"
            :on-emit-update="emitUpdateInitiative"
            :on-themes-change="onThemesChange"
            :on-programs-change="onProgramsChange"
            :on-b-o-checkbox-change="onBOCheckboxChange"
            :is-b-o-selected-elsewhere="isBOSelectedElsewhere"
        />
      </details>
    </div>

    <!-- Legacy card layout (Initiative Life Cycle, etc.) -->
    <div
        v-else
        class="shadow-lg rounded-lg w-full min-w-0 mb-4"
        :style="getBgAndOutline(initiative)"
    >
      <div class="" style="margin: 0 auto">
        <div
            :id="dependencyAnchorId(localInitiative.id)"
            class="grid rounded-xl drag-handle cursor-move justify-items-center
                 [grid-template-columns:auto_auto_minmax(0,1fr)_auto_auto]
                 [grid-auto-rows:auto] gap-x-2 w-full"
            @dragstart="handleDragStart"
            @dragend="onEpicDragEnd"
        >
          <!-- Col 1 & 2: Market value -->
          <div class="p-2 col-span-2 h-1" v-tippy="'Market value'">
            <div v-if="!localInitiative.hideMarketValue">
              <div
                  class="w-[65px] text-blue-900 font-bold cursor-pointer"
                  @click="showMarketValueModal = true"
              >
                {{
                  (localInitiative?.marketValue &&
                      typeof localInitiative.marketValue === 'object' &&
                      localInitiative.marketValue.total) ?? '0'
                }}
              </div>
            </div>
          </div>

          <!-- Col 3: Effort inputs -->
          <div class="p-2 text-center text-sm font-bold w-full min-w-0">
            <div class="grid grid-cols-2 gap-1">
              <div
                  class="p-1 bg-gray-100 rounded-lg text-center"
                  v-tippy="{ content: 'Effort front end (hours)', offset: [0, 4] }"
              >
                <!-- Front-end effort -->
                <template v-if="localInitiative.candidate">
                  <input
                      placeholder="front-end"
                      class="w-full min-w-0 mb-0 pb-0 text-sm bg-gray-100 text-center"
                      v-tippy="'Effort front end (hours)'"
                      v-model.number="localInitiative.bFrontEnd"
                      @input="emitUpdateInitiative"
                  />
                </template>
                <template v-else>
                  <div
                      class="w-full min-w-0 mb-0 pb-0 text-sm bg-gray-100 text-center cursor-text"
                      v-tippy="'Effort front end (hours)'"
                  >
                    <div class="w-full min-w-0 mb-0 pb-0 text-sm bg-gray-100 text-center cursor-text"
                         v-tippy="'Effort front end (hours)'">
                      {{ feFromBOs }}
                    </div>
                  </div>
                </template>
              </div>
              <template v-if="localInitiative.candidate">
                <input
                    placeholder="back-end"
                    class="w-full min-w-0 mb-0 pb-0 text-sm bg-gray-100 text-center"
                    v-tippy="'Effort back end (hours)'"
                    v-model.number="localInitiative.bBackEnd"
                    @input="emitUpdateInitiative"
                />
              </template>
              <template v-else>
                <div
                    class="w-full min-w-0 mb-0 pt-1 pb-0 text-sm bg-gray-100 text-center cursor-text"
                    v-tippy="'Effort back end (hours)'"
                >
                  {{ beFromBOs }}
                </div>
              </template>
            </div>
          </div>

          <!-- Col 4: Resources icon -->
          <div class="p-2 text-center">
            <img
                :src="'/images/resource' + (initiative.resources?.length > 0 ? '' : '_red') + '.png'"
                class="w-[22px] cursor-pointer"
                v-tippy="'Dependency on resource(s)'"
            />
          </div>

          <!-- Col 5: Dependencies toggle -->
          <div v-tippy="'Toggle dependencies'" class="p-2 text-center">
            <img
                :src="getDependencySrc(localInitiative)"
                class="w-[24px] cursor-pointer transition-all"
                @click="toggleDependencyHighlight(localInitiative)"
            />
          </div>

          <!-- Row: Title (spans all) -->
          <div class="text-center flex -mt-4 items-center justify-center col-span-5 w-full">
            <div class="w-full max-w-none text-[23px] font-bold text-gray-800 text-center px-2 min-w-0 m-4">
              <template v-if="localInitiative.candidate">
                <input
                    v-model="localInitiative.title"
                    type="text"
                    class="border rounded px-2 py-1 text-center w-full bg-[#FFF8E2]"
                    @blur="emitUpdateInitiative"
                    @keyup.enter="$event.target.blur()"
                />
              </template>
              <template v-else>
                <div
                    class="truncate bg-transparent"
                    v-tippy="localInitiative.title"
                >
                  {{ localInitiative.title }}
                </div>
              </template>
            </div>
          </div>

          <!-- Row: Budget pies + Teams -->
          <div class="row-span-2 col-span-2 transparent flex justify-center items-center mb-4">
            <div class="w-14 h-14 opacity-70 cursor-pointer" @click="toggleBudgetDisplay">
              <template v-if="!props.showBudgetNumbers">
                <!-- Left budget pie: includes spent + all past releases -->
                <BudgetPieChart
                    v-tippy="'Budget left (before this release)'"
                    :budget="budgetStats.budget"
                    :spent="leftSpent"
                />

              </template>
              <template v-else>
                <div class="text-xs font-semibold text-center flex flex-col justify-center items-center h-full">
    <span v-tippy="'Budget'" class="text-gray-400">
      {{ budgetStats.budget.toLocaleString() }}
    </span>
                  <span v-tippy="'Used before this release (spent + past efforts)'" class="text-gray-400">
      {{ Number(leftSpent).toLocaleString() }}
    </span>
                  <span v-tippy="'Remaining before this release'" :style="{ color: getBudgetColor(
      budgetStats.budget > 0 ? (Number(leftSpent) / budgetStats.budget) * 100 : 0
    ) }">
      {{ (budgetStats.budget - Number(leftSpent)).toLocaleString() }}
    </span>
                </div>
              </template>
            </div>
          </div>

          <div class="p-2 text-center flex -mt-5 items-center justify-center">
            <span
                v-for="team in visibleTeams"
                :key="team.value"
                class="w-8 h-8 flex items-center justify-center rounded-full text-xs font-semibold shadow opacity-60 ml-1"
                v-tippy="team.label"
                :style="{ backgroundColor: team.color, color: team.bgColor }"
            >
              {{ team.abb }}
            </span>
            <span
                v-if="visibleTeams.length === 0"
                class="w-8 h-8 flex items-center justify-center rounded-full text-xs font-bold shadow text-white opacity-60"
                style="background-color: #e53935;"
                v-tippy="'No team'"
            >
              X
            </span>
          </div>

          <div class="row-span-2 col-span-2 transparent flex justify-center items-center mb-4">
            <div class="w-14 h-14 opacity-70 cursor-pointer" @click="toggleBudgetDisplay">
              <template v-if="!props.showBudgetNumbers">
                <!-- Right budget pie: includes spent + past + this release -->
                <!-- Right pie -->
                <BudgetPieChart
                    v-tippy="'Budget left forecast (up to this release)'"
                    :budget="budgetStats.budget"
                    :spent="rightSpent"
                />
              </template>
              <template v-else>
                <div class="text-xs font-semibold text-center flex flex-col justify-center items-center h-full">
    <span v-tippy="'Budget'" class="text-gray-400">
      {{ budgetStats.budget.toLocaleString() }}
    </span>
                  <span v-tippy="'Used up to this release (spent + past + this)'" class="text-gray-400">
      {{ Number(rightSpent).toLocaleString() }}
    </span>
                  <span v-tippy="'Remaining after applying this release'" :style="{ color: getBudgetColor(
      budgetStats.budget > 0 ? (Number(rightSpent) / budgetStats.budget) * 100 : 0
    ) }">
      {{ (budgetStats.budget - Number(rightSpent)).toLocaleString() }}
    </span>
                </div>
              </template>
            </div>
          </div>

          <!-- Status pill -->
          <div class="text-center mb-2">
            <div class="flex flex-wrap items-center justify-center">
                <span
                    v-tippy="'Lifecycle status'"
                    v-if="initiative.status !== undefined"
                    class="text-black p-1 pl-2 pr-2 text-xs font-bold rounded"
                    :style="{ backgroundColor: getStatusBgColor(initiative.status) }"
                >
                  {{ getStatusLabel(initiative.status) }}
                </span>
            </div>
          </div>
        </div>

        <!-- Expandable details -->
        <div class="w-full max-w-full place-items-center">
          <details
              class="group w-full max-w-full overflow-hidden border-t border-gray-300"
              @toggle="onTileDetailsToggle"
          >

            <summary class="flex items-center justify-between p-2 cursor-pointer w-full">
              <!-- Left: Program | [ICON] [KEY] -->
              <div class="flex items-center gap-2 text-xs">
                <div class="flex items-center gap-1">
      <span
          v-tippy="domain.label"
          v-for="domain in domains"
          :key="domain.value"
          class="w-6 h-6 flex items-center justify-center rounded-full text-[9px] font-bold border opacity-60"
          :style="{
          backgroundColor: isDomainSelected(domain.value) ? domain.bgColor : '#fff',
          borderColor: isDomainSelected(domain.value) ? domain.bgColor : '#9ca3af'
        }"
      >
        {{ domain.abbrev || domain.label[0] }}
      </span>
                </div>

                <span>|</span>

                <img
                    :src="getInitiativeImage(initiative.jiraType, initiative.commercial)"
                    :alt="trackerUi.issueTypeAlt"
                    class="w-4"
                />
                <a
                    class="text-black no-underline hover:no-underline focus:no-underline visited:text-black"
                    target="_blank"
                    :href="trackerIssueUrl(initiative.link)"
                    v-tippy="initiative.link"
                >
                  {{ initiative.link }}
                </a>
              </div>

              <!-- Right: chevron -->
              <svg
                  :class="['w-5 h-5 transition-transform', isDetailsOpen ? 'rotate-90' : 'rotate-0']"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
              >
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
              </svg>
            </summary>

            <EpicDetailsPanel
                :initiative="initiative"
                :local-initiative="localInitiative"
                :tracker-ui="trackerUi"
                :is-redmine-mode="isRedmineMode"
                :epic-tags="epicTags"
                :all-teams="allTeams"
                :mapped-resources="mappedResources"
                :available-dependencies="availableDependencies"
                :show-budget-section="false"
                :budget-stats="budgetStats"
                :left-spent="leftSpent"
                :right-spent="rightSpent"
                :get-budget-color="getBudgetColor"
                :on-emit-update="emitUpdateInitiative"
                :on-themes-change="onThemesChange"
                :on-programs-change="onProgramsChange"
                :on-b-o-checkbox-change="onBOCheckboxChange"
                :is-b-o-selected-elsewhere="isBOSelectedElsewhere"
            />
          </details>
        </div>
      </div>
    </div>

    <MarketValueCalculator
        v-if="showMarketValueModal"
        :initialValue="localInitiative.marketValue"
        :initiative="localInitiative"
        @save="updateMarketValue"
        @close="showMarketValueModal = false"
    />
  </div>
</template>
<style>

.transition-all {
  transition: background-color 0.3s ease, border-color 0.3s ease;
}

[placeholder]:empty::before {
  content: attr(placeholder);
  color: #aaa;
}

.task-field {
  border: 2px solid gray;
  border-radius: 5px;
  border-color: rgb(229, 231, 235);
}

.multiselect {
  align-items: center;
  background: var(--ms-bg, #fff);
  border: var(--ms-border-width, 1px) solid var(--ms-border-color, #d1d5db);
  border-radius: var(--ms-radius, 4px);
  box-sizing: border-box;
  cursor: pointer;
  display: flex;
  font-size: var(--ms-font-size, 1rem);
  justify-content: flex-end;
  margin: 0 auto;
  min-height: calc(var(--ms-border-width, 1px) * 2 + var(--ms-font-size, 1rem) * var(--ms-line-height, 1.375) + var(--ms-py, .5rem) * 2);
  outline: none;
  position: relative;
  width: 100%
}

.multiselect.is-open {
  border-radius: var(--ms-radius, 4px) var(--ms-radius, 4px) 0 0
}

.multiselect.is-open-top {
  border-radius: 0 0 var(--ms-radius, 4px) var(--ms-radius, 4px)
}

.multiselect.is-disabled {
  background: var(--ms-bg-disabled, #f3f4f6);
  cursor: default
}

.multiselect.is-active {
  border: var(--ms-border-width-active, var(--ms-border-width, 1px)) solid var(--ms-border-color-active, var(--ms-border-color, #d1d5db));
  box-shadow: 0 0 0 var(--ms-ring-width, 3px) var(--ms-ring-color, rgba(16, 185, 129, .188))
}

.multiselect-wrapper {
  align-items: center;
  box-sizing: border-box;
  cursor: pointer;
  display: flex;
  justify-content: flex-end;
  margin: 0 auto;
  min-height: calc(var(--ms-border-width, 1px) * 2 + var(--ms-font-size, 1rem) * var(--ms-line-height, 1.375) + var(--ms-py, .5rem) * 2);
  outline: none;
  position: relative;
  width: 100%
}

.multiselect-multiple-label, .multiselect-placeholder, .multiselect-single-label {
  align-items: center;
  background: transparent;
  box-sizing: border-box;
  display: flex;
  height: 100%;
  left: 0;
  line-height: var(--ms-line-height, 1.375);
  max-width: 100%;
  padding-left: var(--ms-px, .875rem);
  padding-right: calc(1.25rem + var(--ms-px, .875rem) * 3);
  pointer-events: none;
  position: absolute;
  top: 0
}

.multiselect-placeholder {
  color: var(--ms-placeholder-color, #9ca3af)
}

.multiselect-single-label-text {
  display: block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap
}

.multiselect-search {
  -webkit-appearance: none;
  -moz-appearance: none;
  appearance: none;
  background: var(--ms-bg, #fff);
  border: 0;
  border-radius: var(--ms-radius, 4px);
  bottom: 0;
  box-sizing: border-box;
  font-family: inherit;
  font-size: inherit;
  height: 100%;
  left: 0;
  outline: none;
  padding-left: var(--ms-px, .875rem);
  position: absolute;
  right: 0;
  top: 0;
  width: 100%
}

.multiselect-search::-webkit-search-cancel-button, .multiselect-search::-webkit-search-decoration, .multiselect-search::-webkit-search-results-button, .multiselect-search::-webkit-search-results-decoration {
  -webkit-appearance: none
}

.multiselect-tags {
  flex-grow: 1;
  flex-shrink: 1;
  flex-wrap: wrap;
  margin: var(--ms-tag-my, .25rem) 0 0;
  padding-left: var(--ms-py, .5rem)
}

.multiselect-tag, .multiselect-tags {
  align-items: center;
  display: flex;
  min-width: 0
}

.multiselect-tag {
  background: var(--ms-tag-bg, #c1c1c1);
  border-radius: var(--ms-tag-radius, 4px);
  color: var(--ms-tag-color, #fff);
  font-size: var(--ms-tag-font-size, .875rem);
  font-weight: var(--ms-tag-font-weight, 600);
  line-height: var(--ms-tag-line-height, 1.25rem);
  margin-bottom: var(--ms-tag-my, .25rem);
  margin-right: var(--ms-tag-mx, .25rem);
  padding: var(--ms-tag-py, .125rem) 0 var(--ms-tag-py, .125rem) var(--ms-tag-px, .5rem);
  white-space: nowrap
}

.multiselect-tag.is-disabled {
  background: var(--ms-tag-bg-disabled, #9ca3af);
  color: var(--ms-tag-color-disabled, #fff);
  padding-right: var(--ms-tag-px, .5rem)
}

.multiselect-tag-wrapper {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap
}

.multiselect-tag-wrapper-break {
  white-space: normal;
  word-break: break-all
}

.multiselect-tag-remove {
  align-items: center;
  border-radius: var(--ms-tag-remove-radius, 4px);
  display: flex;
  justify-content: center;
  margin: var(--ms-tag-remove-my, 0) var(--ms-tag-remove-mx, .125rem);
  padding: var(--ms-tag-remove-py, .25rem) var(--ms-tag-remove-px, .25rem)
}

.multiselect-tag-remove:hover {
  background: rgba(0, 0, 0, .063)
}

.multiselect-tag-remove-icon {
  background-color: currentColor;
  display: inline-block;
  height: .75rem;
  -webkit-mask-image: url("data:image/svg+xml;charset=utf-8,%3Csvg viewBox='0 0 320 512' fill='currentColor' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='m207.6 256 107.72-107.72c6.23-6.23 6.23-16.34 0-22.58l-25.03-25.03c-6.23-6.23-16.34-6.23-22.58 0L160 208.4 52.28 100.68c-6.23-6.23-16.34-6.23-22.58 0L4.68 125.7c-6.23 6.23-6.23 16.34 0 22.58L112.4 256 4.68 363.72c-6.23 6.23-6.23 16.34 0 22.58l25.03 25.03c6.23 6.23 16.34 6.23 22.58 0L160 303.6l107.72 107.72c6.23 6.23 16.34 6.23 22.58 0l25.03-25.03c6.23-6.23 6.23-16.34 0-22.58L207.6 256z'/%3E%3C/svg%3E");
  mask-image: url("data:image/svg+xml;charset=utf-8,%3Csvg viewBox='0 0 320 512' fill='currentColor' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='m207.6 256 107.72-107.72c6.23-6.23 6.23-16.34 0-22.58l-25.03-25.03c-6.23-6.23-16.34-6.23-22.58 0L160 208.4 52.28 100.68c-6.23-6.23-16.34-6.23-22.58 0L4.68 125.7c-6.23 6.23-6.23 16.34 0 22.58L112.4 256 4.68 363.72c-6.23 6.23-6.23 16.34 0 22.58l25.03 25.03c6.23 6.23 16.34 6.23 22.58 0L160 303.6l107.72 107.72c6.23 6.23 16.34 6.23 22.58 0l25.03-25.03c6.23-6.23 6.23-16.34 0-22.58L207.6 256z'/%3E%3C/svg%3E");
  -webkit-mask-position: center;
  mask-position: center;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-size: contain;
  mask-size: contain;
  opacity: .8;
  width: .75rem
}

.multiselect-tags-search-wrapper {
  display: inline-block;
  flex-grow: 1;
  flex-shrink: 1;
  height: 100%;
  margin: 0 var(--ms-tag-mx, 4px) var(--ms-tag-my, 4px);
  position: relative
}

.multiselect-tags-search-copy {
  display: inline-block;
  height: 1px;
  visibility: hidden;
  white-space: pre-wrap;
  width: 100%
}

.multiselect-tags-search {
  -webkit-appearance: none;
  -moz-appearance: none;
  appearance: none;
  border: 0;
  bottom: 0;
  box-sizing: border-box;
  font-family: inherit;
  font-size: inherit;
  left: 0;
  outline: none;
  padding: 0;
  position: absolute;
  right: 0;
  top: 0;
  width: 100%
}

.multiselect-tags-search::-webkit-search-cancel-button, .multiselect-tags-search::-webkit-search-decoration, .multiselect-tags-search::-webkit-search-results-button, .multiselect-tags-search::-webkit-search-results-decoration {
  -webkit-appearance: none
}

.multiselect-inifite {
  align-items: center;
  display: flex;
  justify-content: center;
  min-height: calc(var(--ms-border-width, 1px) * 2 + var(--ms-font-size, 1rem) * var(--ms-line-height, 1.375) + var(--ms-py, .5rem) * 2);
  width: 100%
}

.multiselect-inifite-spinner, .multiselect-spinner {
  animation: multiselect-spin 1s linear infinite;
  background-color: var(--ms-spinner-color, #10b981);
  flex-grow: 0;
  flex-shrink: 0;
  height: 1rem;
  -webkit-mask-image: url("data:image/svg+xml;charset=utf-8,%3Csvg viewBox='0 0 512 512' fill='currentColor' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='m456.433 371.72-27.79-16.045c-7.192-4.152-10.052-13.136-6.487-20.636 25.82-54.328 23.566-118.602-6.768-171.03-30.265-52.529-84.802-86.621-144.76-91.424C262.35 71.922 256 64.953 256 56.649V24.56c0-9.31 7.916-16.609 17.204-15.96 81.795 5.717 156.412 51.902 197.611 123.408 41.301 71.385 43.99 159.096 8.042 232.792-4.082 8.369-14.361 11.575-22.424 6.92z'/%3E%3C/svg%3E");
  mask-image: url("data:image/svg+xml;charset=utf-8,%3Csvg viewBox='0 0 512 512' fill='currentColor' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='m456.433 371.72-27.79-16.045c-7.192-4.152-10.052-13.136-6.487-20.636 25.82-54.328 23.566-118.602-6.768-171.03-30.265-52.529-84.802-86.621-144.76-91.424C262.35 71.922 256 64.953 256 56.649V24.56c0-9.31 7.916-16.609 17.204-15.96 81.795 5.717 156.412 51.902 197.611 123.408 41.301 71.385 43.99 159.096 8.042 232.792-4.082 8.369-14.361 11.575-22.424 6.92z'/%3E%3C/svg%3E");
  -webkit-mask-position: center;
  mask-position: center;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-size: contain;
  mask-size: contain;
  width: 1rem;
  z-index: 10
}

.multiselect-spinner {
  margin: 0 var(--ms-px, .875rem) 0 0
}

.multiselect-clear {
  display: flex;
  flex-grow: 0;
  flex-shrink: 0;
  opacity: 1;
  padding: 0 var(--ms-px, .875rem) 0 0;
  position: relative;
  transition: .3s;
  z-index: 10
}

.multiselect-clear:hover .multiselect-clear-icon {
  background-color: var(--ms-clear-color-hover, #000)
}

.multiselect-clear-icon {
  background-color: var(--ms-clear-color, #999);
  display: inline-block;
  -webkit-mask-image: url("data:image/svg+xml;charset=utf-8,%3Csvg viewBox='0 0 320 512' fill='currentColor' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='m207.6 256 107.72-107.72c6.23-6.23 6.23-16.34 0-22.58l-25.03-25.03c-6.23-6.23-16.34-6.23-22.58 0L160 208.4 52.28 100.68c-6.23-6.23-16.34-6.23-22.58 0L4.68 125.7c-6.23 6.23-6.23 16.34 0 22.58L112.4 256 4.68 363.72c-6.23 6.23-6.23 16.34 0 22.58l25.03 25.03c6.23 6.23 16.34 6.23 22.58 0L160 303.6l107.72 107.72c6.23 6.23 16.34 6.23 22.58 0l25.03-25.03c6.23-6.23 6.23-16.34 0-22.58L207.6 256z'/%3E%3C/svg%3E");
  mask-image: url("data:image/svg+xml;charset=utf-8,%3Csvg viewBox='0 0 320 512' fill='currentColor' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='m207.6 256 107.72-107.72c6.23-6.23 6.23-16.34 0-22.58l-25.03-25.03c-6.23-6.23-16.34-6.23-22.58 0L160 208.4 52.28 100.68c-6.23-6.23-16.34-6.23-22.58 0L4.68 125.7c-6.23 6.23-6.23 16.34 0 22.58L112.4 256 4.68 363.72c-6.23 6.23-6.23 16.34 0 22.58l25.03 25.03c6.23 6.23 16.34 6.23 22.58 0L160 303.6l107.72 107.72c6.23 6.23 16.34 6.23 22.58 0l25.03-25.03c6.23-6.23 6.23-16.34 0-22.58L207.6 256z'/%3E%3C/svg%3E");
  transition: .3s
}

.multiselect-caret, .multiselect-clear-icon {
  height: 1.125rem;
  -webkit-mask-position: center;
  mask-position: center;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-size: contain;
  mask-size: contain;
  width: .625rem
}

.multiselect-caret {
  background-color: var(--ms-caret-color, #999);
  flex-grow: 0;
  flex-shrink: 0;
  margin: 0 var(--ms-px, .875rem) 0 0;
  -webkit-mask-image: url("data:image/svg+xml;charset=utf-8,%3Csvg viewBox='0 0 320 512' fill='currentColor' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M31.3 192h257.3c17.8 0 26.7 21.5 14.1 34.1L174.1 354.8c-7.8 7.8-20.5 7.8-28.3 0L17.2 226.1C4.6 213.5 13.5 192 31.3 192z'/%3E%3C/svg%3E");
  mask-image: url("data:image/svg+xml;charset=utf-8,%3Csvg viewBox='0 0 320 512' fill='currentColor' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M31.3 192h257.3c17.8 0 26.7 21.5 14.1 34.1L174.1 354.8c-7.8 7.8-20.5 7.8-28.3 0L17.2 226.1C4.6 213.5 13.5 192 31.3 192z'/%3E%3C/svg%3E");
  pointer-events: none;
  position: relative;
  transform: rotate(0deg);
  transition: transform .3s;
  z-index: 10
}

.multiselect-caret.is-open {
  pointer-events: auto;
  transform: rotate(180deg)
}

.multiselect-dropdown {
  -webkit-overflow-scrolling: touch;
  background: var(--ms-dropdown-bg, #fff);
  border: var(--ms-dropdown-border-width, 1px) solid var(--ms-dropdown-border-color, #d1d5db);
  border-radius: 0 0 var(--ms-dropdown-radius, 4px) var(--ms-dropdown-radius, 4px);
  bottom: 0;
  display: flex;
  flex-direction: column;
  left: calc(var(--ms-border-width, 1px) * -1);
  margin-top: calc(var(--ms-border-width, 1px) * -1);
  max-height: var(--ms-max-height, 10rem);
  outline: none;
  overflow-y: scroll;
  position: absolute;
  right: calc(var(--ms-border-width, 1px) * -1);
  transform: translateY(100%);
  z-index: 100
}

.multiselect-dropdown.is-top {
  border-radius: var(--ms-dropdown-radius, 4px) var(--ms-dropdown-radius, 4px) 0 0;
  bottom: auto;
  top: var(--ms-border-width, 1px);
  transform: translateY(-100%)
}

.multiselect-dropdown.is-hidden {
  display: none
}

.multiselect-options {
  display: flex;
  flex-direction: column;
  list-style: none;
  margin: 0;
  padding: 0
}

.multiselect-group {
  margin: 0;
  padding: 0
}

.multiselect-group-label {
  align-items: center;
  background: var(--ms-group-label-bg, #e5e7eb);
  box-sizing: border-box;
  color: var(--ms-group-label-color, #374151);
  cursor: default;
  display: flex;
  font-size: .875rem;
  font-weight: 600;
  justify-content: flex-start;
  line-height: var(--ms-group-label-line-height, 1.375);
  padding: var(--ms-group-label-py, .3rem) var(--ms-group-label-px, .75rem);
  text-align: left;
  text-decoration: none
}

.multiselect-group-label.is-pointable {
  cursor: pointer
}

.multiselect-group-label.is-pointed {
  background: var(--ms-group-label-bg-pointed, #d1d5db);
  color: var(--ms-group-label-color-pointed, #374151)
}

.multiselect-group-label.is-selected {
  background: var(--ms-group-label-bg-selected, #059669);
  color: var(--ms-group-label-color-selected, #fff)
}

.multiselect-group-label.is-disabled {
  background: var(--ms-group-label-bg-disabled, #f3f4f6);
  color: var(--ms-group-label-color-disabled, #d1d5db);
  cursor: not-allowed
}

.multiselect-group-label.is-selected.is-pointed {
  background: var(--ms-group-label-bg-selected-pointed, #0c9e70);
  color: var(--ms-group-label-color-selected-pointed, #fff)
}

.multiselect-group-label.is-selected.is-disabled {
  background: var(--ms-group-label-bg-selected-disabled, #75cfb1);
  color: var(--ms-group-label-color-selected-disabled, #d1fae5)
}

.multiselect-group-options {
  margin: 0;
  padding: 0
}

.multiselect-option {
  align-items: center;
  box-sizing: border-box;
  cursor: pointer;
  display: flex;
  font-size: var(--ms-option-font-size, 1rem);
  justify-content: flex-start;
  line-height: var(--ms-option-line-height, 1.375);
  padding: var(--ms-option-py, .5rem) var(--ms-option-px, .75rem);
  text-align: left;
  text-decoration: none
}

.multiselect-option.is-pointed {
  background: var(--ms-option-bg-pointed, #f3f4f6);
  color: var(--ms-option-color-pointed, #1f2937)
}

.multiselect-option.is-selected {
  background: var(--ms-option-bg-selected, #10b981);
  color: var(--ms-option-color-selected, #fff)
}

.multiselect-option.is-disabled {
  background: var(--ms-option-bg-disabled, #fff);
  color: var(--ms-option-color-disabled, #d1d5db);
  cursor: not-allowed
}

.multiselect-option.is-selected.is-pointed {
  background: var(--ms-option-bg-selected-pointed, #26c08e);
  color: var(--ms-option-color-selected-pointed, #fff)
}

.multiselect-option.is-selected.is-disabled {
  background: var(--ms-option-bg-selected-disabled, #87dcc0);
  color: var(--ms-option-color-selected-disabled, #d1fae5)
}

.multiselect-no-options, .multiselect-no-results {
  color: var(--ms-empty-color, #4b5563);
  padding: var(--ms-option-py, .5rem) var(--ms-option-px, .75rem)
}

.multiselect-fake-input {
  background: transparent;
  border: 0;
  bottom: -1px;
  font-size: 0;
  height: 1px;
  left: 0;
  outline: none;
  padding: 0;
  position: absolute;
  right: 0;
  width: 100%
}

.multiselect-fake-input:active, .multiselect-fake-input:focus {
  outline: none
}

.multiselect-assistive-text {
  clip: rect(0 0 0 0);
  height: 1px;
  margin: -1px;
  overflow: hidden;
  position: absolute;
  width: 1px
}

.multiselect-spacer {
  display: none
}

[dir=rtl] .multiselect-multiple-label, [dir=rtl] .multiselect-placeholder, [dir=rtl] .multiselect-single-label {
  left: auto;
  padding-left: calc(1.25rem + var(--ms-px, .875rem) * 3);
  padding-right: var(--ms-px, .875rem);
  right: 0
}

[dir=rtl] .multiselect-search {
  padding-left: 0;
  padding-right: var(--ms-px, .875rem)
}

[dir=rtl] .multiselect-tags {
  padding-left: 0;
  padding-right: var(--ms-py, .5rem)
}

[dir=rtl] .multiselect-tag {
  margin-left: var(--ms-tag-mx, .25rem);
  margin-right: 0;
  padding: var(--ms-tag-py, .125rem) var(--ms-tag-px, .5rem) var(--ms-tag-py, .125rem) 0
}

[dir=rtl] .multiselect-tag.is-disabled {
  padding-left: var(--ms-tag-px, .5rem)
}

[dir=rtl] .multiselect-caret, [dir=rtl] .multiselect-spinner {
  margin: 0 0 0 var(--ms-px, .875rem)
}

[dir=rtl] .multiselect-clear {
  padding: 0 0 0 var(--ms-px, .875rem)
}

@keyframes multiselect-spin {
  0% {
    transform: rotate(0)
  }
  to {
    transform: rotate(1turn)
  }
}
</style>
