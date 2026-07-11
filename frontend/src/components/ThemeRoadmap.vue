<template>
  <div ref="captureElement">
    <!-- Header row (included in capture) -->
    <div class="flex justify-center w-[1440px] mx-auto pt-2 bg-white">

      <div class="grid w-full gap-0" :style="gridStyle">
        <!-- Left column (product logo) -->
        <div class="text-gray-800 flex items-center justify-center px-4">
          <h2 class="text-center m-0">
            <img
                src="/images/polaris.png"
                alt="Polaris"
                class="cap-h2-roadmap h-9 w-auto max-w-[280px] object-contain"
            />
          </h2>
        </div>

        <!-- Now / Next / Later -->
        <div
            v-for="(release, index) in releaseBuckets"
            :key="release.id"
            class="m-0 bg-white"
        >
          <h2 class="pt-3">
            <!-- title (keeps .title-release for your capture code) -->
            <div
                class="title-release px-3 mb-2 text-left text-[20px] leading-tight font-semibold"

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
        </div>
      </div>
    </div>

    <!-- One block per theme -->
    <div v-for="(theme, tIndex) in themesToShow" :key="theme" class="bg-white">
      <div
          class="flex justify-center w-[1440px] mx-auto py-0 border-t border-gray-200"
          :class="{ 'border-b': tIndex === themesToShow.length - 1 }"
      >
        <div class="grid w-full gap-0" :style="gridStyle">
          <!-- Theme title / left column -->
          <div class="flex items-center pr-3">
            <img :src="`/images/${theme}.svg`" class="w-[50px] h-auto ml-5 mr-3" alt="Theme Image"/>
            <h1 class="theme-title text-2xl font-bold" :style="{ color: getThemeBgColor(theme) }">
              {{ getThemeLabel(theme) }}
            </h1>
          </div>

          <!-- Columns per release bucket -->
          <div v-for="release in releaseBuckets" :key="release.id" class="w-full border-l border-gray-200">
            <div class="space-y-2 text-gray-800 p-2">
              <!-- BOs -->
              <div
                  v-for="bo in getVisibleBOsForTheme(release, theme)"
                  :key="bo.issueKey"
                  class="p-3 border rounded-md bg-gray-50"
              >
                <!-- Editable Title -->
                <div
                    :contenteditable="isEditable"
                    @blur="e => updateBOField(e, bo, 'rTitle')"
                    class="font-bold pb-1 outline-none tracking-wide"
                    :class="{ 'cursor-text': isEditable }"
                    data-placeholder="Click to edit title"
                    :placeholder="bo.issueKey"
                    v-html="bo.rTitle"
                ></div>

                <!-- Editable Summary -->
                <div
                    :contenteditable="isEditable"
                    @blur="e => updateBOField(e, bo, 'rSummary')"
                    class="text-sm pb-1 font-medium outline-none tracking-wide"
                    :class="{ 'cursor-text': isEditable }"
                    :placeholder="bo.summary"
                    v-html="bo.rSummary"
                ></div>

                <!-- Program chips (from the epic that owns this BO) -->
                <div class="mt-1 flex flex-wrap gap-1">
                  <span
                      v-for="d in sortedDomains(getDomainsForBo(bo))"
                      :key="d"
                      class="domain-pill inline-flex items-center justify-center rounded text-[11px] font-medium leading-[1] h-6 px-2"
                      :style="{ backgroundColor: getDomainBgColor(d) }"
                  >
                    {{ getDomainLabel(d) }}
                  </span>
                </div>
              </div>

              <!-- Candidates -->
              <div
                  v-for="candidate in getCandidatesForTheme(release, theme)"
                  :key="candidate.id"
                  class="flex flex-col p-3 border rounded-md bg-gray-50"
              >
                <!-- Editable Candidate Title -->
                <div
                    :contenteditable="isEditable"
                    @blur="updateCandidateField('title', $event, candidate)"
                    class="font-bold pb-1 outline-none"
                    :class="{ 'cursor-text': isEditable }"
                    data-placeholder="Click to edit title"
                    placeholder="Title"
                    v-html="candidate.title"
                ></div>

                <!-- Editable Candidate Summary -->
                <div
                    :contenteditable="isEditable"
                    @blur="updateCandidateField('description', $event, candidate)"
                    class="text-sm pb-1 font-medium outline-none"
                    :class="{ 'cursor-text': isEditable }"
                    placeholder="Description"
                    v-html="candidate.description"
                ></div>

                <!-- Program chips for candidates -->
                <div class="mt-1 flex flex-wrap gap-1">
                  <span
                      v-for="d in (candidate.domains || [])"
                      :key="d"
                      class="domain-pill inline-flex items-center justify-center rounded text-[11px] font-medium leading-[1] h-6 px-2"
                      :style="{ backgroundColor: getDomainBgColor(d) }"
                  >
                    {{ getDomainLabel(d) }}
                  </span>
                </div>
              </div>

              <!-- Spacer -->
              <p
                  v-if="getVisibleBOsForTheme(release, theme).length === 0 &&
                       getCandidatesForTheme(release, theme).length === 0"
                  class="text-gray-600 text-center p-4"
              >
                &nbsp;
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- Controls -->
  <div class="items-center text-center text-xs mt-4 text-white font-bold pb-5">
    <button @click="captureAndDownload" class="p-2 bg-gray-700 hover:bg-gray-800 text-white rounded mr-1 w-[100px] uppercase shadow-lg">Download
    </button>
  </div>
</template>

<script setup lang="ts">
import {computed, nextTick, ref, toRef} from 'vue';
import {useReleases} from "@/composables/useReleases";
import {useThemes} from "@/composables/useThemes";
import {type FilterState, useMultiFilter} from '@/composables/useMultiFilter';
import {getUniqueBOsForRelease, getBoThemes} from '@/composables/useBusinessObjectives';
import {useStore} from "@/composables/useStore";
import html2canvas from "html2canvas";
import {domains} from "@/constants/domains"; // /src/constants/domains.ts

interface Props {
  filters: FilterState;
  releases: any[];
  allInitiatives: any[];
}

const emit = defineEmits(['update-bo', 'update-initiative']);
const props = defineProps<Props>();
const filters = toRef(props, 'filters');

const store = useStore();
// Derived from the authStatus-gated role selector: falsy unless authenticated,
// so no edit affordance renders while loading or from a stale cache.
const isEditable = computed(() => ['admin', 'pm', 'po'].includes(store.effectiveRole));

const LEFT_COL_PX = 420;
const COL_PX = 340;

const {releaseNames, getReleaseColor} = useReleases();
const {themes, getThemeBgColor, getThemeLabel} = useThemes();

const captureElement = ref<HTMLElement | null>(null);

const gridStyle = computed(() => ({
  display: 'grid',
  gridTemplateColumns: `${LEFT_COL_PX}px ${COL_PX}px ${COL_PX}px ${COL_PX}px`,
}))

const shouldShowInitiative = useMultiFilter(filters, props.allInitiatives, props.releases);
const visiblePiLinks = computed(() => new Set(
    (props.allInitiatives || [])
        .filter(shouldShowInitiative)
        .map((i: any) => i?.link)
        .filter(Boolean)
));

// Quick lookup: PI by link
const initiativeByLink = computed<Record<string, any>>(() => {
  const map: Record<string, any> = {};
  (props.allInitiatives || []).forEach((i: any) => {
    if (i?.link) map[i.link] = i;
  });
  return map;
});

// Buckets: now / next / later
const releaseBuckets = computed(() => {
  const r0 = props.releases[0] || {id: '0', initiatives: []};
  const r1 = props.releases[1] || {id: '1', initiatives: []};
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

// ---- Program helpers (domains constant = Polaris programs)
const domainMap = computed(() => {
  const map: Record<string, any> = {};
  (domains || []).forEach((d: any) => {
    map[d.value] = d;
  });
  return map;
});

function getDomainBgColor(d: string) {
  return domainMap.value[d]?.bgColor || '#d1d5db';
}

function getDomainLabel(d: string) {
  return domainMap.value[d]?.label || d;
}

function sortedDomains(list: string[] = []) {
  return [...list].sort((a, b) => getDomainLabel(a).localeCompare(getDomainLabel(b)));
}

// Domains on BOs come from the owning PI
function getDomainsForBo(bo: any): string[] {
  const link = bo?.initiativeLink || bo?.parentLink;
  if (!link) return [];
  const pi = initiativeByLink.value[link];
  if (!pi) return [];
  if (Array.isArray(pi.domains) && pi.domains.length) return pi.domains;
  if (Array.isArray(pi.parentDomains) && pi.parentDomains.length) return pi.parentDomains;
  return [];
}

// Get BOs for a release that are also visible in the commercial view
function getVisibleBOs(release: any) {
  const bos = (getUniqueBOsForRelease(release, 'product', props.filters) || [])
      .filter((bo: any) => {
        const link = bo?.initiativeLink || bo?.parentLink || '';
        return link && visiblePiLinks.value.has(link);
      });
  return bos;
}

// Theme-filtered BOs per bucket
function getVisibleBOsForTheme(release: any, theme: string) {
  return getVisibleBOs(release).filter((bo: any) => getBoThemes(bo)?.includes(theme));
}

// Candidates
function getCandidates(release: any) {
  return (release.initiatives || []).filter(
      (i: any) => i.candidate && !i.hideOnRoadmap && shouldShowInitiative(i)
  );
}

function getCandidatesForTheme(release: any, theme: string) {
  return getCandidates(release).filter((c: any) => (c.themes || []).includes(theme));
}

// Theme list = union of themes present in visible BOs/candidates across all buckets
const themesToShow = computed(() => {
  const set = new Set<string>();
  for (const release of releaseBuckets.value) {
    for (const bo of getVisibleBOs(release)) {
      for (const t of getBoThemes(bo) || []) set.add(String(t));
    }
    for (const c of getCandidates(release)) {
      for (const t of (c.themes || [])) set.add(String(t));
    }
  }
  const order = themes.map(t => t.value);
  return Array.from(set).sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    if (ia === -1 && ib === -1) return getThemeLabel(a).localeCompare(getThemeLabel(b));
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });
});

// Editing handlers
function updateBOField(event: FocusEvent, bo: any, field: 'rTitle' | 'rSummary') {
  const target = event.target as HTMLElement | null;
  if (!target) return;
  const value = target.innerText.trim();
  if (bo[field] !== value) {
    bo[field] = value;
    emit('update-bo', {issueKey: bo.issueKey, [field]: value});
  }
}

function updateCandidateField(field: 'title' | 'description', event: FocusEvent, candidate: any) {
  const target = event.target as HTMLElement | null;
  if (!target) return;
  const value = target.innerText.trim();
  candidate[field] = value;
  emit('update-initiative', candidate);
}

// Timestamp helper (YYYY-MM-DD_HH-MM)
function getTimestamp() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const HH = String(now.getHours()).padStart(2, "0");
  const MM = String(now.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}_${HH}-${MM}`;
}

/**
 * Prepare DOM for crisp capture and return a restore() function.
 * - Preserve spaces in theme titles.
 * - Normalize pill metrics/centering.
 * - Optionally remove shadows (commented).
 */

// One-shot preparer: tweak DOM for capture and return a restore() to undo.
function prepareForCapture() {
  const undos: Array<() => void> = [];
  const root = captureElement.value as HTMLElement | null;
  if (!root) return () => {};

  // ── TWEAK KNOBS (adjust these values) ──────────────────────────────────────
  const RELEASE_BAR_GAP_DELTA_PX = 15;   // extra px between release title and the colored bar
  const ROADMAP_TITLE_GAP_DELTA_PX = 0; // extra px between "DX Roadmap" and the border beneath
  // ───────────────────────────────────────────────────────────────────────────

  // helper to push/restore a single element's inline styles (per property)
  const pushStyle = (
      el: HTMLElement,
      props: Array<keyof CSSStyleDeclaration>,
      apply: Partial<CSSStyleDeclaration>
  ) => {
    const prev: Partial<CSSStyleDeclaration> = {};
    props.forEach(p => (prev[p] = el.style[p]));
    Object.assign(el.style, apply);
    undos.push(() => Object.assign(el.style, prev));
  };

  // === A) Increase gap between release title and its colored underline ===
  // targets: the colored bar under each title -> <h2> ... <div class="mt-1 h-2 w-full ...">
  root.querySelectorAll<HTMLElement>('h2 > div.mt-1.h-2').forEach(bar => {
    const cs = getComputedStyle(bar);
    const current = parseFloat(cs.marginTop) || 0;
    pushStyle(bar, ['marginTop'], { marginTop: `${current + RELEASE_BAR_GAP_DELTA_PX}px` });
  });

  // === B) Increase gap between "DX Roadmap" header and the first top border ===
  // easiest: add top margin to the FIRST row that has the top border (the first theme row container)
  const firstBorderRow = root.querySelector<HTMLElement>('.border-t.border-gray-200');
  if (firstBorderRow) {
    const cs = getComputedStyle(firstBorderRow);
    const current = parseFloat(cs.marginTop) || 0;
    pushStyle(firstBorderRow, ['marginTop'], { marginTop: `${current + ROADMAP_TITLE_GAP_DELTA_PX}px` });
  }

  // === (Existing) capture tweaks you already had ===

  // 1) THEME TITLES — force visible spacing between words (image only)
  root.querySelectorAll<HTMLElement>('h1.theme-title').forEach(el => {
    const prev = {
      wordSpacing: el.style.wordSpacing,
      whiteSpace: el.style.whiteSpace,
      fontFeatureSettings: (el.style as any).fontFeatureSettings,
    };
    el.style.wordSpacing = '0.35em';
    el.style.whiteSpace = 'normal';
    (el.style as any).fontFeatureSettings = '"liga" 0, "clig" 0';
    undos.push(() => {
      el.style.wordSpacing = prev.wordSpacing;
      el.style.whiteSpace = prev.whiteSpace;
      (el.style as any).fontFeatureSettings = prev.fontFeatureSettings ?? '';
    });
  });

  // 2a) ROADMAP TITLE (optical nudge)
  root.querySelectorAll<HTMLElement>('.cap-h2-roadmap').forEach(span => {
    pushStyle(span, ['display', 'transform'], {
      display: 'inline-block',
      transform: 'translateY(-13px)',
    });
  });

  // 2b) HEADER TEXT — move only the text up
  root.querySelectorAll<HTMLElement>('.cap-h2').forEach(span => {
    pushStyle(span, ['display', 'transform'], {
      display: 'inline-block',
      transform: 'translateY(-11px)',
    });
  });

  // 3) THEME TITLES — move the title text up
  root.querySelectorAll<HTMLElement>('h1.theme-title').forEach(h1 => {
    pushStyle(h1, ['transform'], { transform: 'translateY(-11px)' });
  });

  // 4) TIGHTEN VERTICAL WHITESPACE AROUND CARDS (image only)
  root.querySelectorAll<HTMLElement>('.space-y-2.text-gray-800.p-1').forEach(col => {
    pushStyle(col, ['paddingTop', 'paddingBottom'], { paddingTop: '0px', paddingBottom: '0px' });
  });

  root.querySelectorAll<HTMLElement>('.p-3.border.rounded-md').forEach(card => {
    pushStyle(card, ['paddingTop', 'paddingBottom'], { paddingTop: '5px', paddingBottom: '8px' });
  });

  root.querySelectorAll<HTMLElement>('.p-3.border.rounded-md .font-bold, .p-3.border.rounded-md .text-sm').forEach(el => {
    const prev = el.style.transform;
    pushStyle(el, ['transform'], { transform: (prev ? prev + ' ' : '') + 'translateY(-4px)' });
  });

  // 5) DOMAIN PILL — keep pill position; nudge text up ~3px
  root.querySelectorAll<HTMLElement>('.domain-pill').forEach(pill => {
    pushStyle(
        pill,
        ['display', 'alignItems', 'justifyContent', 'height', 'lineHeight', 'paddingTop', 'paddingBottom'],
        {
          display: 'inline-flex',
          alignItems: 'flex-start',
          justifyContent: 'center',
          height: '24px',
          lineHeight: '1',
          paddingTop: '1px',
          paddingBottom: '0px',
        }
    );
  });

  // return restore
  return () => undos.reverse().forEach(fn => fn());
}


// === Capture logic ===
const captureAndDownload = async () => {
  if (!captureElement.value) return;

  const restore = prepareForCapture();
  await nextTick();

  const canvas = await html2canvas(captureElement.value, {
    scale: 2,
    useCORS: true,
  });

  restore(); // put CSS back exactly as it was

  const link = document.createElement("a");
  const filename = `${getTimestamp()}_theme-roadmap.png`;
  link.href = canvas.toDataURL("image/png");
  link.download = filename;
  link.click();
};
</script>

<style>
h1, h2 {
  letter-spacing: normal;
}

/* No extra CSS needed: pills are centered via utility classes, capture ensures exact metrics */
</style>