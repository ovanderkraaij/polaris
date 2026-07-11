import type { Ref } from 'vue';

export const DEFAULT_SIDEBAR_WIDTH = 240;
export const MIN_SIDEBAR_WIDTH = 200;
export const MAX_SIDEBAR_WIDTH = 520;

export function clampSidebarWidth(width: number): number {
    return Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, Math.round(width)));
}

/** Drag resize handle for Gantt-style left palette / right workspace splits. */
export function useSplitPanelResizer(
    sidebarWidth: Ref<number>,
    resetWidth: number = DEFAULT_SIDEBAR_WIDTH,
) {
    let resizing = false;
    let resizeStartX = 0;
    let resizeStartW = 0;

    function onResizeStart(e: MouseEvent) {
        resizing = true;
        resizeStartX = e.clientX;
        resizeStartW = sidebarWidth.value;
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';
        window.addEventListener('mousemove', onResizeMove);
        window.addEventListener('mouseup', onResizeEnd);
    }

    function onResizeMove(e: MouseEvent) {
        if (!resizing) return;
        sidebarWidth.value = clampSidebarWidth(resizeStartW + (e.clientX - resizeStartX));
    }

    function onResizeEnd() {
        resizing = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        window.removeEventListener('mousemove', onResizeMove);
        window.removeEventListener('mouseup', onResizeEnd);
    }

    function resetSidebarWidth() {
        sidebarWidth.value = clampSidebarWidth(resetWidth);
    }

    return { onResizeStart, resetSidebarWidth };
}
