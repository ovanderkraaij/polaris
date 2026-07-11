export type PiCursorSurface = 'teams' | 'backlog';

/** Pointer position as 0–1 fractions of the scrollable content area. */
export type PiCursorNorm = {
    surface: PiCursorSurface;
    x: number;
    y: number;
};

export function samplePiCursorFromEvent(
    e: MouseEvent,
    opts: {
        teamsPane: HTMLElement | null;
        backlogScroll: HTMLElement | null;
        teamsEnabled: boolean;
        backlogEnabled: boolean;
    },
): PiCursorNorm | null {
    const { teamsPane, backlogScroll, teamsEnabled, backlogEnabled } = opts;

    if (teamsEnabled && teamsPane) {
        const rect = teamsPane.getBoundingClientRect();
        if (
            e.clientX >= rect.left &&
            e.clientX <= rect.right &&
            e.clientY >= rect.top &&
            e.clientY <= rect.bottom
        ) {
            const inner = teamsPane.querySelector('.min-w-max') as HTMLElement | null;
            const cw = Math.max(1, inner?.scrollWidth ?? teamsPane.scrollWidth);
            const ch = Math.max(1, inner?.scrollHeight ?? teamsPane.scrollHeight);
            const cx = e.clientX - rect.left + teamsPane.scrollLeft;
            const cy = e.clientY - rect.top + teamsPane.scrollTop;
            return {
                surface: 'teams',
                x: clamp01(cx / cw),
                y: clamp01(cy / ch),
            };
        }
    }

    if (backlogEnabled && backlogScroll) {
        const rect = backlogScroll.getBoundingClientRect();
        if (
            e.clientX >= rect.left &&
            e.clientX <= rect.right &&
            e.clientY >= rect.top &&
            e.clientY <= rect.bottom
        ) {
            const cw = Math.max(1, backlogScroll.clientWidth);
            const ch = Math.max(1, backlogScroll.scrollHeight);
            const cx = e.clientX - rect.left;
            const cy = e.clientY - rect.top + backlogScroll.scrollTop;
            return {
                surface: 'backlog',
                x: clamp01(cx / cw),
                y: clamp01(cy / ch),
            };
        }
    }

    return null;
}

export function piCursorToViewportPx(
    normX: number,
    normY: number,
    contentW: number,
    contentH: number,
    scrollLeft: number,
    scrollTop: number,
): { left: number; top: number } {
    return {
        left: normX * contentW - scrollLeft,
        top: normY * contentH - scrollTop,
    };
}

function clamp01(n: number): number {
    if (!Number.isFinite(n)) return 0;
    return Math.min(1, Math.max(0, n));
}
