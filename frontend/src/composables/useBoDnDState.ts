import { ref } from "vue";

export type ViewMode = "global" | "byPi";
export type Section = "in" | "out";

export type PanelSnapshot = {
    inOpen: boolean;
    outOpen: boolean;
    inMode: ViewMode;
    outMode: ViewMode;
    inScrollTop: number;
    outScrollTop: number;
    active: { issueKey: string; section: Section } | null;
    orderIn?: string[];   // array of BO issueKeys
    orderOut?: string[];
    focusSel?: string;    // optional CSS selector to restore focus
};

export function useBoDnDState(opts: {
    // view modes
    getViewModeIn: (rid: string) => ViewMode;
    getViewModeOut: (rid: string) => ViewMode;
    setViewModeIn: (rid: string, m: ViewMode) => void;
    setViewModeOut: (rid: string, m: ViewMode) => void;

    // DOM accessors (you’ll pass lambdas from the board)
    getDetailsEls: (rid: string) => { inEl: HTMLDetailsElement | null; outEl: HTMLDetailsElement | null };
    getScrollEls: (rid: string) => { inEl: HTMLElement | null; outEl: HTMLElement | null };

    // business-logic callbacks (already exist)
    selectBO: (piLink: string, boKey: string, releaseId: string) => void;
    unselectBO: (piLink: string, boKey: string) => void;
    mirrorSelections: () => void;

    // freeze / thaw hooks (you already have these in the board)
    getCurrentOrder: (rid: string, section: Section) => string[]; // visible BO issueKeys in render order
    freezeOrder: (rid: string, section: Section, keys: string[]) => void;
    clearFreeze: (rid: string, section: Section) => void;

    // metrics & toasts
    showToast: (msg: string, onUndo?: () => void) => void;
    pendingMs?: number;
}) {
    const PENDING_MS = opts.pendingMs ?? 2000;

    type Pending = { to: Section; timer: number; releaseId: string; value: boolean };
    const pendingMoves = ref(new Map<string, Pending>());

    function snapshot(rid: string): PanelSnapshot {
        const { inEl, outEl } = opts.getDetailsEls(rid);
        const vmIn = opts.getViewModeIn(rid);
        const vmOut = opts.getViewModeOut(rid);
        return {
            inOpen: !!inEl?.open,
            outOpen: !!outEl?.open,
            inMode: vmIn,
            outMode: vmOut,
            inScrollTop: opts.getScrollEls(rid).inEl?.scrollTop ?? 0,
            outScrollTop: opts.getScrollEls(rid).outEl?.scrollTop ?? 0,
            active: null,
            orderIn: opts.getCurrentOrder(rid, "in"),
            orderOut: opts.getCurrentOrder(rid, "out"),
            focusSel: ":focus"
        };
    }

    function restore(rid: string, snap: PanelSnapshot) {
        const { inEl, outEl } = opts.getDetailsEls(rid);
        if (inEl) inEl.open = snap.inOpen;
        if (outEl) outEl.open = snap.outOpen;
        if (opts.getViewModeIn(rid) !== snap.inMode) opts.setViewModeIn(rid, snap.inMode);
        if (opts.getViewModeOut(rid) !== snap.outMode) opts.setViewModeOut(rid, snap.outMode);

        const sc = opts.getScrollEls(rid);
        if (sc.inEl) sc.inEl.scrollTop = snap.inScrollTop;
        if (sc.outEl) sc.outEl.scrollTop = snap.outScrollTop;

        if (snap.orderIn) opts.freezeOrder(rid, "in", snap.orderIn);
        if (snap.orderOut) opts.freezeOrder(rid, "out", snap.orderOut);
    }

    function startDrag(rid: string) {
        const snap = snapshot(rid);
        // Freeze current visible order so rows don’t reshuffle mid-gesture.
        if (snap.orderIn) opts.freezeOrder(rid, "in", snap.orderIn);
        if (snap.orderOut) opts.freezeOrder(rid, "out", snap.orderOut);
        return snap;
    }

    function finalize(rid: string) {
        // Thaw lists (let computed sorts apply again)
        opts.clearFreeze(rid, "in");
        opts.clearFreeze(rid, "out");
    }

    function cancelDrag(rid: string, snap: PanelSnapshot) {
        restore(rid, snap);
        finalize(rid);
    }

    function dropBO({
                        boKey,
                        piLink,
                        targetReleaseId,
                        to
                    }: {
        boKey: string;
        piLink: string;
        targetReleaseId: string;
        to: Section;
    }) {
        // Clear previous pending timer for this BO
        const existing = pendingMoves.value.get(boKey);
        if (existing) window.clearTimeout(existing.timer);

        const timer = window.setTimeout(() => {
            // commit
            if (to === "in") {
                opts.selectBO(piLink, boKey, targetReleaseId);
            } else {
                opts.unselectBO(piLink, boKey);
            }
            opts.mirrorSelections();
            const m = pendingMoves.value;
            m.delete(boKey);
            pendingMoves.value = new Map(m);
        }, PENDING_MS);

        const m = new Map(pendingMoves.value);
        m.set(boKey, { to, timer, releaseId: targetReleaseId, value: to === "in" });
        pendingMoves.value = m;

        opts.showToast(
            `Business Objective moved to “Objectives ${to === "in" ? "In" : "Out"}”.`,
            () => {
                const pm = pendingMoves.value.get(boKey);
                if (pm) window.clearTimeout(pm.timer);
                const cp = new Map(pendingMoves.value);
                cp.delete(boKey);
                pendingMoves.value = cp;
                // No commit happened yet — nothing else to undo.
            }
        );
    }

    // Optional: edge autoscroll during drag
    function autoscroll(container: HTMLElement, clientY: number) {
        const rect = container.getBoundingClientRect();
        const margin = 48;
        const speed = 14;
        if (clientY < rect.top + margin) container.scrollTop -= speed;
        else if (clientY > rect.bottom - margin) container.scrollTop += speed;
    }

    return { startDrag, cancelDrag, finalize, dropBO, autoscroll, pendingMoves };
}