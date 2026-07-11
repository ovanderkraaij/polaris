<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { CollabPresence } from '@/composables/collab/types';
import type { PiCursorSurface } from '@/composables/collab/piCollabCursor';
import { piCursorToViewportPx } from '@/composables/collab/piCollabCursor';
import { collabUserColor } from '@/composables/collab/collabUserColor';

const CURSOR_STALE_MS = 15000;

const props = defineProps<{
  cursors: CollabPresence[];
  surface: PiCursorSurface;
  contentWidth: number;
  contentHeight: number;
  scrollLeft: number;
  scrollTop: number;
}>();

const now = ref(Date.now());
let tickTimer: ReturnType<typeof setInterval> | null = null;

onMounted(() => {
  tickTimer = setInterval(() => {
    now.value = Date.now();
  }, 500);
});

onBeforeUnmount(() => {
  if (tickTimer) clearInterval(tickTimer);
});

const visibleCursors = computed(() =>
  props.cursors
    .filter(
      (p) =>
        p.cursorSurface === props.surface &&
        p.cursorX != null &&
        p.cursorY != null &&
        p.cursorAt != null &&
        now.value - p.cursorAt < CURSOR_STALE_MS,
    )
    .map((p) => {
      const pos = piCursorToViewportPx(
        p.cursorX!,
        p.cursorY!,
        props.contentWidth,
        props.contentHeight,
        props.scrollLeft,
        props.scrollTop,
      );
      return { ...p, left: pos.left, top: pos.top };
    }),
);
</script>

<template>
  <div class="pointer-events-none absolute inset-0 z-[100] overflow-hidden" aria-hidden="true">
    <div
        v-for="p in visibleCursors"
        :key="p.clientId || p.username"
        class="absolute will-change-[left,top]"
        :style="{
          left: `${p.left}px`,
          top: `${p.top}px`,
          transition: 'left 80ms linear, top 80ms linear',
        }"
    >
      <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          class="drop-shadow-sm"
          aria-hidden="true"
      >
        <path
            d="M5.5 3.21V20.8c0 .45.54.67.85.35l4.86-4.86a.5.5 0 0 1 .35-.15h6.87a.5.5 0 0 0 .35-.85L6.35 2.86a.5.5 0 0 0-.85.35Z"
            :fill="collabUserColor(p.username)"
            stroke="white"
            stroke-width="1.2"
        />
      </svg>
      <span
          class="absolute left-4 top-3 px-1.5 py-0.5 rounded text-[10px] text-white font-semibold whitespace-nowrap shadow-sm"
          :style="{ backgroundColor: collabUserColor(p.username) }"
      >
        {{ p.username }}
      </span>
    </div>
  </div>
</template>
