<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { trackerIssueUrl } from '@/config/env';
import { planningBoRowStyle } from '@/constants/planningItemColors';
import { piFrDepAnchorId } from '@/composables/usePiPlanningDependencyLines';

const props = defineProps<{
  frKey: string;
  teamId: string;
  issueKey: string;
  title: string;
  businessValue: number;
  epicLink?: string;
  planningItemType?: 'featureRequest' | 'issue';
  hasDependencies?: boolean;
  dependencyLinesOn?: boolean;
}>();

const emit = defineEmits<{
  remove: [];
  'drag-start': [];
  'drag-end': [];
  'toggle-dependencies': [];
}>();

const menuOpen = ref(false);
const menuPos = ref({ x: 0, y: 0 });

const depInAnchorId = computed(() => piFrDepAnchorId(props.frKey, props.teamId, 'in'));
const depOutAnchorId = computed(() => piFrDepAnchorId(props.frKey, props.teamId, 'out'));

const tooltip = computed(() => `[${props.issueKey}] ${props.title || props.issueKey}`);

const dependencyIcon = computed(() =>
  props.dependencyLinesOn ? '/images/dependency_on.png' : '/images/dependency_off.png',
);

function onContextMenu(e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
  menuPos.value = { x: e.clientX, y: e.clientY };
  menuOpen.value = true;
}

function closeMenu() {
  menuOpen.value = false;
}

function onRemove() {
  closeMenu();
  emit('remove');
}

function onToggleDependencies(e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
  emit('toggle-dependencies');
}

function onDragStart(e: DragEvent) {
  const payload = {
    type: 'pi-sprint-fr',
    frKey: props.frKey,
    epicLink: props.epicLink || '',
    issueKey: props.issueKey,
    planningItemType: props.planningItemType || 'featureRequest',
  };
  const json = JSON.stringify(payload);
  e.dataTransfer?.setData('application/json', json);
  e.dataTransfer?.setData('text/plain', json);
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
  emit('drag-start');
}

function onDragEnd() {
  emit('drag-end');
}

onMounted(() => document.addEventListener('click', closeMenu));
onBeforeUnmount(() => document.removeEventListener('click', closeMenu));
</script>

<template>
  <div
      draggable="true"
      class="relative flex w-full max-w-full items-center rounded-md border border-gray-200/80 overflow-hidden cursor-grab active:cursor-grabbing"
      :style="planningBoRowStyle(planningItemType)"
      @contextmenu="onContextMenu"
      @dragstart="onDragStart"
      @dragend="onDragEnd"
  >
    <span
        :id="depInAnchorId"
        class="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-3 pointer-events-none"
        aria-hidden="true"
    />
    <span
        :id="depOutAnchorId"
        class="absolute right-0 top-1/2 -translate-y-1/2 w-1 h-3 pointer-events-none"
        aria-hidden="true"
    />
    <div class="flex w-full min-w-0 items-center gap-1 px-1 py-0.5">
      <button
          v-if="hasDependencies"
          type="button"
          class="shrink-0 p-0 rounded hover:bg-black/5"
          v-tippy="'Toggle dependency lines'"
          @click="onToggleDependencies"
          @mousedown.stop
      >
        <img :src="dependencyIcon" alt="" class="w-3.5 h-3.5" />
      </button>
      <span
          class="inline-flex justify-center items-center min-w-[2ch] shrink-0 tabular-nums text-[10px] font-semibold px-1 py-0.5 rounded bg-gray-200 text-gray-800 leading-none"
      >
        {{ businessValue }}
      </span>
      <a
          draggable="false"
          class="flex-1 min-w-0 truncate text-[11px] font-medium text-gray-900 hover:underline leading-snug"
          :href="trackerIssueUrl(issueKey)"
          target="_blank"
          rel="noopener"
          :title="title"
          v-tippy="tooltip"
          @click.stop
      >
        {{ title || issueKey }}
      </a>
    </div>
    <div
        v-if="menuOpen"
        class="fixed z-50 min-w-[10rem] rounded-md border border-gray-200 bg-white py-1 shadow-lg text-xs"
        :style="{ left: menuPos.x + 'px', top: menuPos.y + 'px' }"
        @click.stop
    >
      <button
          v-if="hasDependencies"
          type="button"
          class="w-full text-left px-3 py-1.5 text-gray-800 hover:bg-gray-100"
          @click="onToggleDependencies(); closeMenu()"
      >
        {{ dependencyLinesOn ? 'Hide' : 'Show' }} dependencies
      </button>
      <button
          type="button"
          class="w-full text-left px-3 py-1.5 text-gray-800 hover:bg-gray-100"
          @click="onRemove"
      >
        Remove from sprint
      </button>
    </div>
  </div>
</template>
