<template>
  <div class="html2canvas items-center justify-center h-full pt-2 mb-2">
    <div ref="captureElement" class="flex justify-center p-2 "
         style="width:1200px; margin:0px auto 0px auto">
      <div v-for="(release, index) in releaseBuckets" :key="release.id"
           class="flex-1 bg-white  ">
        <!-- Now / Next / Later header -->
        <h2 class="px-3 pt-3 pb-1">
          <!-- title (keeps .title-release for your capture code) -->
          <div
              class="title-release text-left text-[20px] leading-tight font-semibold"
              :style="{ color: getReleaseColor(index) }"
          >
            <span>{{ releaseNames[index]?.label || 'Future' }}</span>
          </div>

          <!-- underline bar -->
          <div
              class="mt-1 h-2 w-full rounded-[1px]"
              :style="{ backgroundColor: getReleaseColor(index) }"
          ></div>
        </h2>

        <div class="text-gray-800">
          <!-- BO display -->
          <div
              v-for="bo in getVisibleBOs(release)"
              :key="bo.issueKey"
              class="text-gray-800 p-3 m-2 bg-[#F9F9F9]"
          >
            <!-- Editable Title -->
            <div
                :contenteditable="isEditable"
                @blur="e => updateBOField(e, bo, 'rTitle')"
                class="font-semibold pb-1 outline-none text-[#1E2057] tracking-wide "
                :class="{ 'cursor-text': isEditable }"
                :data-placeholder="'Click to edit title'"
                :placeholder="bo.issueKey"
                v-html="bo.rTitle"
            ></div>

            <!-- Editable Summary -->
            <div
                :contenteditable="isEditable"
                @blur="e => updateBOField(e, bo, 'rSummary')"
                class="text-sm pb-1 font-medium outline-none text-[#1E2057]"
                :class="{ 'cursor-text': isEditable }"
                :placeholder="bo.summary"
                v-html="bo.rSummary"
            ></div>

            <div class="mt-1">
<span
    v-for="theme in sortedThemes(getBoThemes(bo))"
    :key="theme"
    class="rm-spans text-xs py-1 pl-2 pr-2 mr-1 mb-1 rounded inline-block whitespace-nowrap"
    :style="{ backgroundColor: getThemeBgColor(theme), color: getThemeColor(theme) }"
>
  {{ getThemeLabel(theme) }}
</span>
            </div>
          </div>
          <!-- Candidates -->
          <div
              v-for="candidate in getCandidates(release)"
              :key="candidate.id"
              class="flex flex-col  p-3  m-2 bg-gray-50"
          >
            <!-- Editable Title -->
            <div
                :contenteditable="isEditable"
                @blur="updateField('title', $event, candidate)"
                class="font-semibold pb-1 outline-none text-[#1E2057] tracking-wide "
                :class="{ 'cursor-text': isEditable }"
                :data-placeholder="'Click to edit title'"
                placeholder="Title"
                v-html="candidate.title"
            ></div>

            <!-- Editable Summary -->
            <div
                :contenteditable="isEditable"
                @blur="updateField('description', $event, candidate)"
                class="text-sm pb-1 font-medium outline-none text-[#1E2057]"
                :class="{ 'cursor-text': isEditable }"
                placeholder="Description"
                v-html="candidate.description"
            ></div>
            <div class="mt-1">
            <span
                v-for="theme in candidate.themes || []"
                :key="theme"
                class="rm-spans text-xs py-1 pl-2 pr-2 mr-1 mb-1 rounded inline-block whitespace-nowrap"
                :style="{ backgroundColor: getThemeBgColor(theme), color: getThemeColor(theme) }"
            >
            {{ getThemeLabel(theme) }}
            </span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="items-center text-center text-xs mt-4 text-white font-bold pb-5">
      <button @click="captureAndDownload" class="p-2 bg-gray-700 hover:bg-gray-800 text-white rounded mr-1 w-[100px] uppercase shadow-lg">Download
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import {computed, nextTick, ref, toRef} from 'vue';
import {useReleases} from "@/composables/useReleases";
import {useThemes} from "@/composables/useThemes";
import html2canvas from "html2canvas";
import {useMultiFilter, type FilterState} from '@/composables/useMultiFilter';
import {useStore} from "../composables/useStore";
import {getUniqueBOsForRelease, getBoThemes} from '@/composables/useBusinessObjectives'

interface Props {
  filters: FilterState;
  releases: any[];
  allInitiatives: any[];
}

const emit = defineEmits(['update-bo', 'update-initiative'])
const props = defineProps<Props>();
const filters = toRef(props, 'filters');
const store = useStore();
const {themes, getThemeColor, getThemeBgColor, getThemeLabel} = useThemes();
const {releaseNames, getReleaseColor} = useReleases();
const captureElement = ref(null);
// Derived from the authStatus-gated role selector: falsy unless authenticated,
// so no edit affordance renders while loading or from a stale cache.
const isEditable = computed(() => ['admin', 'pm', 'po'].includes(store.effectiveRole));

const releaseBuckets = computed(() => {
  const r0 = props.releases[0] || { id: '0', initiatives: [] };
  const r1 = props.releases[1] || { id: '1', initiatives: [] };
  const rest = props.releases.slice(2);

  return [
    r0,
    r1,
    {
      id: 'rest',
      title: 'Future',
      initiatives: rest.flatMap(r => r.initiatives || []),
    },
  ];
});

const shouldShowInitiative = useMultiFilter(filters, props.allInitiatives, props.releases);

function updateBOField(event, bo, field) {
  const value = event.target.innerText;
  if (bo[field] !== value) {
    bo[field] = value;
    emit('update-bo', {
      issueKey: bo.issueKey,
      [field]: value,
    });
  }
}

function updateField(field: 'title' | 'description',  event: FocusEvent, initiative) {
  const target = event.target as HTMLElement;
  if (!target) return;
  const value = target.innerText.trim();

  // Update the candidate object
  initiative[field] = value;

  // Emit the updated candidate to the parent
  emit('update-initiative', initiative);
}


function sortedThemes(themes: string[] = []) {
  return [...themes].sort((a, b) => getThemeLabel(a).localeCompare(getThemeLabel(b)));
}

const visiblePiLinks = computed(() => new Set(
    (props.allInitiatives || [])
        .filter(shouldShowInitiative)
        .map((i:any) => i?.link)
        .filter(Boolean)
));

function getVisibleBOs(release) {
  return (getUniqueBOsForRelease(release, 'product', props.filters) || []).filter((bo:any) => {
    const link = bo?.initiativeLink || bo?.parentLink || '';
    return link && visiblePiLinks.value.has(link);
  });
}

function getCandidates(release) {
  return (release.initiatives || []).filter(
      i => i.candidate && !i.hideOnRoadmap && shouldShowInitiative(i)
  );
}

// One-shot preparer: tweak DOM for capture and return a restore() to undo.
function prepareForCapture() {
  const undos: Array<() => void> = [];
  const root = captureElement.value as HTMLElement | null;
  if (!root) return () => {};

  // ── TWEAK KNOBS (adjust here) ────────────────────────────────────────────────
  const HEADER_GAP_EXTRAPX = 7; // gap between header title and colored underline (PNG only)

  // Reduce/Increase top padding inside each content card (BO + candidate).
  // Use negative to reduce (e.g. -6 trims 6px), positive to add, 0 to keep.
  const CARD_TOP_DELTA_PX = -6;

  // Per-side pill padding delta (in px). Negative reduces, positive adds.
  const PILL_PAD_DELTA_PX = {
    top: -11,
    right: -1,
    bottom: +7,
    left: -1,
  };
  // ────────────────────────────────────────────────────────────────────────────

  // Helper to snapshot/restore inline styles
  const pushStyle = (el: HTMLElement, apply: Partial<CSSStyleDeclaration>) => {
    const prev = el.getAttribute('style') ?? '';
    Object.assign(el.style, apply);
    undos.push(() => (prev ? el.setAttribute('style', prev) : el.removeAttribute('style')));
  };

  // 1) HEADER: add extra gap between title and underline
  root.querySelectorAll<HTMLElement>('h2 > div.mt-1.h-2').forEach(bar => {
    const mt = parseFloat(getComputedStyle(bar).marginTop) || 0;
    pushStyle(bar, { marginTop: `${mt + HEADER_GAP_EXTRAPX}px` });
  });

  // 2) CARDS: nudge only the TOP padding
  if (CARD_TOP_DELTA_PX !== 0) {
    root.querySelectorAll<HTMLElement>('.p-3.m-2').forEach(card => {
      const cs = getComputedStyle(card);
      const current = parseFloat(cs.paddingTop) || 0;
      const next = Math.max(0, current + CARD_TOP_DELTA_PX);
      pushStyle(card, { paddingTop: `${next}px` });
    });
  }

  // 3) THEME PILLS: per-side padding deltas
  root.querySelectorAll<HTMLElement>('.rm-spans').forEach(pill => {
    const cs = getComputedStyle(pill);
    const clamp = (n: number) => Math.max(0, n);

    const pt = clamp((parseFloat(cs.paddingTop) || 0) + (PILL_PAD_DELTA_PX.top ?? 0));
    const pr = clamp((parseFloat(cs.paddingRight) || 0) + (PILL_PAD_DELTA_PX.right ?? 0));
    const pb = clamp((parseFloat(cs.paddingBottom) || 0) + (PILL_PAD_DELTA_PX.bottom ?? 0));
    const pl = clamp((parseFloat(cs.paddingLeft) || 0) + (PILL_PAD_DELTA_PX.left ?? 0));

    pushStyle(pill, {
      paddingTop: `${pt}px`,
      paddingRight: `${pr}px`,
      paddingBottom: `${pb}px`,
      paddingLeft: `${pl}px`,
    });
  });

  // Return restore()
  return () => undos.reverse().forEach(fn => fn());
}

// === Capture logic (uses the single preparer above) ===
const captureAndDownload = async () => {
  if (!captureElement.value) return;

  const restore = prepareForCapture();
  await nextTick();

  try {
    const canvas = await html2canvas(captureElement.value, {
      scale: 2,
      useCORS: true,
    });
    const imageData = canvas.toDataURL('image/png');
    const filename = `${getTimestamp()}_roadmap.png`;
    const link = document.createElement('a');
    link.href = imageData;
    link.download = filename;
    link.click();
  } finally {
    restore(); // always put the DOM back
  }
};

const getTimestamp = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}_${String(now.getHours()).padStart(2, "0")}-${String(now.getMinutes()).padStart(2, "0")}`;
};

</script>

<style>
.html2canvas {
  box-sizing: border-box !important;
}
</style>