<script setup lang="ts">
import {ref, computed, nextTick, onMounted} from 'vue';
import {processData} from '@/composables/processData';
import {useInitiativeCreation} from '@/composables/useInitiativeCreation';
import {nanoid} from 'nanoid';
import html2canvas from 'html2canvas';
import GanttQueryModal from '@/components/ProjectGanttModal.vue';
import draggable from 'vuedraggable';
import Multiselect from '@vueform/multiselect';
import type {Initiative, Release, SavedQuery} from '@/classes/businessObjects';

// Emits
const emit = defineEmits<{ (e: 'update-releases', value: Release[]): void }>();

// Props
interface Props {
  releases: any[];
  allInitiatives: any[];
  labels: any[];
  store: string;
  developers: any[];
  resourcePlans: any[];
  productManagers: any[];
  teams: any[];
  resources: any[];
}

const props = defineProps<Props>();

// Core state
const showGrid = ref(false);
const showModal = ref(false);
const selectedQuery = ref('');
const piKeysInput = ref('');
const selectedThemes = ref<string[]>([]);
const availableThemes = ref<string[]>([]);
const initiatives = ref<Initiative[]>([]);
const releasesWithUnknown = ref<Release[]>([]);
const visibleReleases = ref<string[]>([]);
const captureElement = ref(null);

// Computed
const filteredReleases = computed(() =>
    releasesWithUnknown.value.filter(r => visibleReleases.value.includes(r.id))
);
const gridColumnStyle = computed(() => {
  const releaseCount = visibleReleases.value.length;
  return {gridTemplateColumns: `200px repeat(${releaseCount}, minmax(150px, 1fr))`};
});

// Label aliasing
const labelAliases = ref<Record<string, string>>(JSON.parse(localStorage.getItem('labelAliases') || '{}'));

function getLabelName(label: string) {
  return labelAliases.value[label] || label;
}

function setLabelAlias(label: string, alias: string) {
  if (alias && alias !== label) {
    labelAliases.value[label] = alias;
    localStorage.setItem('labelAliases', JSON.stringify(labelAliases.value));
  }
}

function onAliasBlur(event: Event, label: string) {
  const el = event.target as HTMLElement;
  const newAlias = el.innerText.trim();
  newAlias ? setLabelAlias(label, newAlias) : (el.innerText = getLabelName(label));
}

function onAliasEnter(event: KeyboardEvent, label: string) {
  event.preventDefault();
  (event.target as HTMLElement).blur();
}

// Initiative handling
const {fetchInitiativesDrivingPI} = processData();
const {importToRoadmap} = useInitiativeCreation();

function initiativesFor(theme: string, releaseId: string) {
  const release = releasesWithUnknown.value.find(r => r.id === releaseId);
  return release?.initiatives.filter(i => i.labels?.includes(theme)) || [];
}

async function loadInitiatives() {
  showGrid.value = false;
  const keys = piKeysInput.value.split(',').map(k => k.trim()).filter(Boolean);
  const raw = await fetchInitiativesDrivingPI(keys);

  const enriched = raw.map(rawItem => {
    const enrichedFromRoadmap = props.allInitiatives.find(oi => oi.link === rawItem.key || oi.id === rawItem.id);
    return enrichedFromRoadmap
        ? enrichedFromRoadmap
        : {
          id: nanoid(),
          link: rawItem.key,
          title: rawItem.summary,
          labels: rawItem.labels ?? [],
          businessObjectives: [], // never trust Jira's BOs
        };
  });

  initiatives.value = Array.from(
      new Map(enriched.map(i => [i.link, i])).values()
  );

  const themeLabels = new Set<string>();
  initiatives.value.forEach(i => i.labels.forEach(l => themeLabels.add(l)));
  availableThemes.value = Array.from(themeLabels);

  releasesWithUnknown.value = props.releases.map(r => ({
    ...r,
    initiatives: [...(r.initiatives || [])]
  }));

  const unknown: Release = {id: 'unknown', title: 'Not in Polaris', initiatives: []};
  for (const i of initiatives.value) {
    let found = false;
    for (const r of releasesWithUnknown.value) {
      const match = props.releases.find(orig => orig.id === r.id)?.initiatives.find(init => init.link === i.link);
      if (match) {
        r.initiatives = r.initiatives.filter(existing => existing.link !== i.link);
        r.initiatives.push(i);
        found = true;
        break;
      }
    }
    if (!found && !unknown.initiatives.find(x => x.link === i.link)) {
      unknown.initiatives.push(i);
    }
  }
  releasesWithUnknown.value.push(unknown);
  visibleReleases.value = releasesWithUnknown.value.map(r => r.id);
  showGrid.value = true;
}

async function handleDrop(event, theme, newReleaseId) {
  const movedInitiative = event?.added?.element;
  if (!movedInitiative) return;

  const fromRelease = releasesWithUnknown.value.find(r => r.initiatives.some(i => i.id === movedInitiative.id));
  const toRelease = releasesWithUnknown.value.find(r => r.id === newReleaseId);
  if (!fromRelease || !toRelease || fromRelease.id === toRelease.id) return;

  const isNew = fromRelease.id === 'unknown' && !props.allInitiatives.find(i => i.link === movedInitiative.link);
  const finalInitiative = isNew ? await importToRoadmap(movedInitiative, props.allInitiatives) : movedInitiative;

  fromRelease.initiatives = fromRelease.initiatives.filter(i => i.link !== finalInitiative.link);
  if (!toRelease.initiatives.find(i => i.link === finalInitiative.link)) {
    toRelease.initiatives.push(finalInitiative);
  }
  const persistableReleases = releasesWithUnknown.value.filter(r => r.id !== 'unknown');
  emit('update-releases', persistableReleases);
}

// Visual blocks (freestyle UI elements)
const visualBlocks = ref<{ id: string; label: string; x: number; width: number }[]>([]);
let draggingBlock = null;
let resizingBlock = null;
let dragStartX = 0;

function addVisualBlock() {
  visualBlocks.value.push({id: nanoid(), label: 'Untitled', x: 0, width: 150});
}

function onBlockLabelBlur(event: Event, block) {
  const el = event.target as HTMLElement;
  block.label = el.innerText.trim() || 'Untitled';
}

function startBlockDrag(block, event) {
  draggingBlock = block;
  dragStartX = event.clientX;
  document.addEventListener('mousemove', onBlockDrag);
  document.addEventListener('mouseup', stopInteractions);
}

function onBlockDrag(event) {
  if (!draggingBlock) return;
  const dx = event.clientX - dragStartX;
  draggingBlock.x = Math.max(0, draggingBlock.x + dx);
  dragStartX = event.clientX;
}

function startBlockResize(block, event) {
  event.stopPropagation();
  resizingBlock = block;
  dragStartX = event.clientX;
  document.addEventListener('mousemove', onBlockResize);
  document.addEventListener('mouseup', stopInteractions);
}

function onBlockResize(event) {
  if (!resizingBlock) return;
  const dx = event.clientX - dragStartX;
  resizingBlock.width = Math.max(50, resizingBlock.width + dx);
  dragStartX = event.clientX;
}

function stopInteractions() {
  draggingBlock = null;
  resizingBlock = null;
  document.removeEventListener('mousemove', onBlockDrag);
  document.removeEventListener('mousemove', onBlockResize);
  document.removeEventListener('mouseup', stopInteractions);
}

// Query save/load
const savedQueries = ref<SavedQuery[]>([]);

function saveQuery(data) {
  const query = {
    name: data.name,
    keys: data.keys,
    themes: data.themes,
    blocks: JSON.parse(JSON.stringify(visualBlocks.value)),
    global: data.global
  };

  if (data.global) {
    processData().saveGlobalQuery(query); // backend
  } else {
    const personal = JSON.parse(localStorage.getItem('savedQueries') || '[]');
    personal.push(query);
    localStorage.setItem('savedQueries', JSON.stringify(personal));
  }

  selectedQuery.value = data.name;
  loadAllQueries();
}

onMounted(loadAllQueries);

async function loadAllQueries() {
  const globalQueries = await processData().getGlobalQueries(); // backend
  const personal = JSON.parse(localStorage.getItem('savedQueries') || '[]');
  savedQueries.value = [...personal, ...globalQueries];
}

function loadQuery(query: { name: string; keys: string; themes: string[]; blocks?: any[] }) {
  piKeysInput.value = query.keys;
  selectedThemes.value = query.themes;
  selectedQuery.value = query.name;
  visualBlocks.value = query.blocks ? JSON.parse(JSON.stringify(query.blocks)) : [];
  applyConfiguration();
}

async function deleteQuery(name: string) {
  // Find the query to check if it's global
  const query = savedQueries.value.find(q => q.name === name);

  if (query?.global) {
    await processData().deleteGlobalQuery(name); // Delete on backend
  } else {
    // Delete from localStorage
    const personal = JSON.parse(localStorage.getItem('savedQueries') || '[]');
    const filtered = personal.filter(q => q.name !== name);
    localStorage.setItem('savedQueries', JSON.stringify(filtered));
  }

  // Update UI
  savedQueries.value = savedQueries.value.filter(q => q.name !== name);
}

function applyQuery(query: string) {
  piKeysInput.value = query;
  showModal.value = false;
  loadInitiatives();
}

function applyConfiguration() {
  showModal.value = false;
  loadInitiatives();
}

function openConfigurator() {
  showModal.value = true;
}

// Screenshot
function modifyElementsForCapture(modify = true) {
  const adjustPadding = document.querySelectorAll('.adjust-padding');
  const originalClasses = new Map();
  adjustPadding.forEach((el) => {
    if (modify) {
      originalClasses.set(el, el.className);
      el.classList.add('pb-3', 'pt-0');
    } else {
      el.className = originalClasses.get(el) || el.className;
    }
  });
  return originalClasses;
}

function restoreOriginalClasses(originalClasses) {
  originalClasses.forEach((className, el) => {
    el.className = className;
  });
}

async function captureImage() {
  const originalClasses = modifyElementsForCapture(true);
  await nextTick();
  return new Promise((resolve) => {
    requestAnimationFrame(async () => {
      const canvas = await html2canvas(captureElement.value, {scale: 2, useCORS: true});
      restoreOriginalClasses(originalClasses);
      resolve(canvas.toDataURL('image/png'));
    });
  });
}

function downloadImage(imageData, filename) {
  const link = document.createElement('a');
  link.href = imageData;
  link.download = filename;
  link.click();
}

async function captureAndDownload() {
  const imageData = await captureImage();
  const filename = `${getTimestamp()}_gantt.png`;
  downloadImage(imageData, filename);
}

function getTimestamp() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}`;
}
</script>

<template>
  <div class="p-4 space-y-4">
    <!-- Configure Button -->
    <button @click="showModal = true" class="bg-brand text-white px-4 py-2 rounded">
      Configure project
    </button>

    <!-- Info Bar -->
    <div
        v-if="showGrid && selectedThemes.length && piKeysInput"
        class="bg-gray-50 p-4 rounded shadow border text-sm"
    >
      <div class="grid grid-cols-[150px_1fr] gap-4 items-start">
        <div class="font-semibold">Query:</div>
        <div>{{ selectedQuery || 'Unnamed Query' }}</div>

        <div class="font-semibold">Product Initiatives:</div>
        <div>{{ piKeysInput }}</div>

        <div class="font-semibold">Themes:</div>
        <div class="flex flex-wrap gap-2 bg-white rounded border border-gray-300 p-2">
          <span
              v-for="label in selectedThemes"
              :key="label"
              class="bg-[#c1c1c1] text-white text-md font-semibold text-sm px-2.5 py-0.5 rounded border border-[#c1c1c1]"
          >
            {{ label }}
          </span>
        </div>

        <div class="font-semibold">Visible Releases:</div>
        <div class="min-w-[250px]">
          <Multiselect
              v-model="visibleReleases"
              mode="tags"
              :close-on-select="false"
              :searchable="true"
              :options="releasesWithUnknown.map(r => ({ value: r.id, label: r.title }))"
              placeholder="Select releases"
              class="w-full"
          />
        </div>
      </div>
    </div>

    <!-- Gantt Grid -->
    <div v-if="showGrid && visibleReleases.length" class="overflow-auto html2canvas">
      <!-- Visual Row (freestyle blocks) -->
      <button
          @click="addVisualBlock"
          class="mt-1 text-xs bg-gray-200 border rounded px-2 py-0.5 hover:bg-gray-300 hidden"
      >
        + Add Block
      </button>

      <div ref="captureElement">
        <!-- FreeStyleBar -->
        <div class="relative w-full hidden">
          <div class="relative h-[40px]" ref="freestyleRow">
            <div
                v-for="block in visualBlocks"
                :key="block.id"
                class="absolute top-0 bg-gray-50 p-2 border cursor-move adjust-padding"
                :style="{ left: block.x + 'px', width: block.width + 'px' }"
                @mousedown="startBlockDrag(block, $event)"
            >
              <div
                  contenteditable
                  @blur="onBlockLabelBlur($event, block)"
                  @keydown.enter.prevent="$event.target.blur()"
                  class="outline-none font-semibold truncate"
              >
                {{ block.label }}
              </div>
              <div
                  class="absolute right-0 top-0 h-full w-2 cursor-ew-resize"
                  @mousedown.stop="startBlockResize(block, $event)"
              ></div>
            </div>
          </div>
        </div>


        <!-- Gantt Grid -->
        <div>
          <!-- Column Headers -->
          <div
              class="grid bg-gray-50"
              :style="gridColumnStyle"
          >
            <div class="adjust-padding font-bold pb-1 text-left border flex items-center pl-2">
              Theme / Release
            </div>
            <div
                v-for="r in filteredReleases"
                :key="r.id"
                class="font-bold border-b p-2 text-center border-r border-t flex items-center justify-center adjust-padding"
            >
              {{ r.title }}
            </div>
          </div>

          <!-- Theme Rows -->
          <div
              v-for="(theme, index) in selectedThemes"
              :key="theme"
              class="grid border-l"
              :style="gridColumnStyle"
              :class="index % 2 === 0 ? 'bg-white' : 'bg-gray-50'"
          >
            <!-- Theme label with editable alias -->
            <div
                class="font-semibold flex border-r border-b items-center pl-2 adjust-padding"
                contenteditable
                :data-label="theme"
                @blur="onAliasBlur($event, theme)"
                @keydown.enter.prevent="onAliasEnter($event, theme)"
            >
              {{ getLabelName(theme) }}
            </div>

            <!-- Initiative drop zones per release -->
            <div
                v-for="r in filteredReleases"
                :key="`${theme}-${r.id}`"
                class="border-r border-b pt-2 pb-1 p-1 min-h-[50px]"
            >
              <draggable
                  :list="initiativesFor(theme, r.id)"
                  :group="'releases'"
                  item-key="id"
                  class="min-h-[40px]"
                  @change="e => handleDrop(e, theme, r.id)"
              >
                <template #item="{ element }">
                  <div
                      class="relative bg-gray-100 p-2 mb-1 rounded shadow text-sm bg-blue-950 text-white adjust-padding"
                      :data-id="element.id"
                  >
                    <!-- Initiative title -->
                    <div v-tippy="element.key">{{ element.title }}</div>

                    <!-- ⭐ Star for BO delivery -->
                    <span
                        v-if="element.businessObjectives?.some(bo => bo.deliveredInRelease)"
                        v-tippy="element.businessObjectives.filter(bo => bo.deliveredInRelease).map(bo => bo.summary).join(', ')"
                        class="absolute top-1/2 -right-1.5 -translate-y-1/2 translate-x-1/2 text-yellow-300 text-[4em] leading-none h-full flex items-center"                    >
                      ★
                    </span>
                  </div>
                </template>
              </draggable>
            </div>
          </div>
        </div>
      </div>

      <div class="items-center text-center text-xs mt-4 text-white font-bold pb-5">
        <button @click="captureAndDownload" class="p-2 bg-gray-700 hover:bg-gray-800 text-white rounded mr-1 w-[100px] uppercase shadow-lg">
          Download
        </button>
      </div>
    </div>

    <!-- Modal -->
    <GanttQueryModal
        v-if="showModal"
        v-model:piKeys="piKeysInput"
        v-model:themes="selectedThemes"
        :availableThemes="availableThemes"
        :savedQueries="savedQueries"
        @apply="applyConfiguration"
        @save="saveQuery"
        @load="loadQuery"
        @delete="deleteQuery"
        @close="showModal = false"
    />
  </div>
</template>