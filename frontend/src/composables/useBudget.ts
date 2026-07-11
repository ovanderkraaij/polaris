// src/composables/useBudget.ts
// Centralized budget math (hours). Pure functions (no Vue deps).

import type { Initiative } from "@/classes/businessObjects";

export type Lane = "NoBudget" | "Healthy" | "Watch" | "AtRisk" | "Overrun";
export type LaneMode = "spent" | "forecast";
export type BudgetScope = "initiative" | "group";

export type BudgetStats = {
    scope: BudgetScope;
    id: string;            // initiative.id or budgetId
    title?: string;
    budget: number;        // hours
    spent: number;         // hours
    front: number;         // FE hours (lifecycle)
    back: number;          // BE hours (lifecycle)
    effort: number;        // front + back
    remaining: number;     // max(0, budget - spent)
    forecast: number;      // spent + effort
    overrunNow: number;    // max(0, spent - budget)
    overrunForecast: number;// max(0, forecast - budget)
    pctSpent: number;      // 0..999
    pctForecast: number;   // 0..999
};

export type GroupOpts = { includeCandidates?: boolean };

type InitiativeLike = Pick<Initiative,
    | "id" | "title" | "link" | "budgetId"
    | "budget" | "spent" | "bFrontEnd" | "bBackEnd" | "candidate"
    > & Partial<{
    effortByRelease: Record<string, { fe: number; be: number; spent?: number }>;
}>;

// ---------- helpers ----------
const n = (v: any) => (Number.isFinite(v) ? Number(v) : Number(v) || 0);
const clamp = (v: number, a=0, b=999) => Math.max(a, Math.min(b, v));
const pct = (part: number, total: number) => (total <= 0 ? (part > 0 ? 999 : 0) : clamp(Math.round((part/total)*100)));

export function groupMembersByJiraKey(
    budgetId: string,
    initiatives: InitiativeLike[],
    opts: GroupOpts = {}
): Map<string, InitiativeLike[]> {
    const { includeCandidates = false } = opts;
    const members = initiatives.filter(i => (String(i.budgetId ?? "0")) === String(budgetId));
    const filtered = includeCandidates ? members : members.filter(i => !i.candidate);
    const buckets = new Map<string, InitiativeLike[]>();
    for (const it of filtered) {
        const k = keyOf(it);
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k)!.push(it);
    }
    return buckets;
}

function foldDuplicates(group: InitiativeLike[]) {
    // Budget/Spent: take MAX across duplicates (ticket-level value)
    // FE/BE: SUM across duplicates (multi-release planning)
    const budget = Math.max(0, ...group.map(g => n(g.budget)));
    const spent  = Math.max(0, ...group.map(g => n(g.spent)));
    const front  = group.reduce((s,g)=> s + n(g.bFrontEnd), 0);
    const back   = group.reduce((s,g)=> s + n(g.bBackEnd), 0);
    const effort = front + back;
    const forecast = spent + effort;
    const remaining = Math.max(0, budget - spent);
    const overrunNow = Math.max(0, spent - budget);
    const overrunForecast = Math.max(0, forecast - budget);
    return {
        budget, spent, front, back, effort, forecast, remaining,
        overrunNow, overrunForecast,
        pctSpent: pct(spent, budget),
        pctForecast: pct(forecast, budget),
    };
}

// ---------- calculations ----------
export function getInitiativeStats(i: InitiativeLike): BudgetStats {
    const s = foldDuplicates([i]);
    return { scope: "initiative", id: i.id, title: i.title, ...s };
}

export function getGroupStats(
    budgetId: string,
    initiatives: InitiativeLike[],
    opts: GroupOpts = {}
): BudgetStats {
    const buckets = groupMembersByJiraKey(budgetId, initiatives, opts);
    let budget=0, spent=0, front=0, back=0;
    for (const group of buckets.values()) {
        const f = foldDuplicates(group);
        budget += f.budget; spent += f.spent; front += f.front; back += f.back;
    }
    const effort = front + back;
    const forecast = spent + effort;
    const remaining = Math.max(0, budget - spent);
    const overrunNow = Math.max(0, spent - budget);
    const overrunForecast = Math.max(0, forecast - budget);
    return {
        scope: "group", id: budgetId,
        budget, spent, front, back, effort, remaining, forecast,
        overrunNow, overrunForecast,
        pctSpent: pct(spent, budget),
        pctForecast: pct(forecast, budget),
    };
}

export function laneFor(stats: BudgetStats, mode: LaneMode = "forecast"): Lane {
    if (stats.budget <= 0) return "NoBudget";
    const v = mode === "spent" ? stats.pctSpent : stats.pctForecast;
    if (v < 80) return "Healthy";
    if (v < 95) return "Watch";
    if (v <= 100) return "AtRisk";
    return "Overrun";
}

// Optional release slice (only if initiatives expose effortByRelease)
export function sliceByRelease(
    budgetId: string,
    initiatives: InitiativeLike[],
    releaseId: string,
    opts: GroupOpts = {}
): BudgetStats {
    const base = getGroupStats(budgetId, initiatives, opts);
    const buckets = groupMembersByJiraKey(budgetId, initiatives, opts);
    let front=0, back=0, spent=0;
    for (const group of buckets.values()) {
        for (const it of group) {
            const s = it.effortByRelease?.[releaseId];
            if (s) { front += n(s.fe); back += n(s.be); spent += n(s.spent); }
        }
    }
    const effort = front + back;
    const forecast = spent + effort;
    const remaining = Math.max(0, base.budget - spent);
    const overrunNow = Math.max(0, spent - base.budget);
    const overrunForecast = Math.max(0, forecast - base.budget);
    return {
        ...base,
        spent, front, back, effort, remaining, forecast,
        overrunNow, overrunForecast,
        pctSpent: pct(spent, base.budget),
        pctForecast: pct(forecast, base.budget),
    };
}

// ---------- lightweight validation for a new pool total ----------
export function getBudgetWarnings(newTotal: number, s: { spent: number; forecast: number }) {
    return {
        block: newTotal < n(s.spent),
        warn:  newTotal < n(s.forecast)
    };
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared helpers for lanes & cumulative math (RoadmapBudget + PIPill)
// ─────────────────────────────────────────────────────────────────────────────

/** Normalizes a budgetId to a string; empty/null -> "0" (own budget) */
export function normBid(v: any): string {
    if (v === undefined || v === null) return '0';
    const s = String(v).trim();
    return s === '' ? '0' : s;
}

/** Detects something like ABC-123 */
export function looksLikeJiraKey(v?: string | null) {
    return !!v && /^[A-Z][A-Z0-9]+-\d+$/i.test(String(v).trim());
}

/** Stable key per PI: prefer tracker link (Jira or Redmine id); else id; else a composite */
export function keyOf(i: any): string {
    const link = (i?.link ?? '').toString().trim();
    if (link) return link;
    if (i?.id) return String(i.id);
    return `${i?.releaseId ?? 'r?'}:${i?.title ?? 't?'}:${i?.createdAt ?? ''}`;
}

/** Numeric forecast (hours) for a PI instance */
export function piForecast(pi: any): number {
    const fe = Number(pi?.bFrontEnd) || 0;
    const be = Number(pi?.bBackEnd) || 0;
    // If you keep another "forecast" field, prefer that:
    // const f = Number(pi?.forecast);
    // return Number.isFinite(f) ? f : (fe + be);
    return fe + be;
}

/** Get release index (array order). Returns -1 if not found. */
export function getReleaseIndex(releases: any[], currentReleaseId: any): number {
    if (!Array.isArray(releases)) return -1;
    const idx = releases.findIndex(r => String(r?.id ?? r?.releaseId) === String(currentReleaseId));
    return idx;
}

/** Dedupe by Jira key and sum lane budget (unique cards). */
export function getLaneBudgetTotal(laneId: string, releases: any[]): number {
    if (!laneId || !Array.isArray(releases)) return 0;
    const byKey = new Map<string, number>();
    for (const r of releases ?? []) {
        for (const pi of (r?.initiatives ?? [])) {
            if (normBid(pi?.budgetId) !== String(laneId)) continue;
            const k = keyOf(pi);
            // Store/overwrite; budgets for same key should be synced
            byKey.set(k, Number(pi?.budget) || 0);
        }
    }
    let total = 0;
    for (const v of byKey.values()) total += v;
    return total;
}

/** Sum of forecasts for all PIs in a lane up to and including a release index. */
export function getLaneNeededUpToRelease(laneId: string, releases: any[], upToIndex: number): number {
    if (!laneId || !Array.isArray(releases)) return 0;
    let total = 0;
    const last = Math.min(upToIndex, releases.length - 1);
    for (let i = 0; i <= last; i++) {
        const r = releases[i];
        for (const pi of (r?.initiatives ?? [])) {
            if (normBid(pi?.budgetId) !== String(laneId)) continue;
            total += piForecast(pi);
        }
    }
    return total;
}

/** Needed up to a release for one PI (by Jira key), across releases. */
export function getPiNeededUpToRelease(piKey: string, releases: any[], upToIndex: number): number {
    if (!piKey || !Array.isArray(releases)) return 0;
    let total = 0;
    const last = Math.min(upToIndex, releases.length - 1);
    for (let i = 0; i <= last; i++) {
        const r = releases[i];
        for (const pi of (r?.initiatives ?? [])) {
            if (keyOf(pi) !== piKey) continue;
            total += piForecast(pi);
        }
    }
    return total;
}

/** A PI's budget total (own) deduped by key across releases. */
export function getPiBudgetTotal(piKey: string, releases: any[]): number {
    if (!piKey || !Array.isArray(releases)) return 0;
    // Budget should be synced across copies; pick any non-zero we see last
    let budget = 0;
    for (const r of releases ?? []) {
        for (const pi of (r?.initiatives ?? [])) {
            if (keyOf(pi) !== piKey) continue;
            const b = Number(pi?.budget) || 0;
            if (b) budget = b;
        }
    }
    return budget;
}

/** Try to infer the laneId for a PI by its key (fallback to '0'). */
export function getLaneIdForPi(piKey: string, releases: any[]): string {
    if (!piKey || !Array.isArray(releases)) return '0';
    for (const r of releases ?? []) {
        for (const pi of (r?.initiatives ?? [])) {
            if (keyOf(pi) !== piKey) continue;
            return normBid(pi?.budgetId);
        }
    }
    return '0';
}

// Robust: try totalsByPi first; else sum copies in the release.
export function getPiNeedInRelease(piKey: string, releases: any[], idx: number): number {
    if (!Array.isArray(releases) || idx < 0 || idx >= releases.length) return 0;
    const rel = releases[idx];

    // 1) Preferred: precomputed totals (same as before)
    const row = rel?.totalsByPi?.[piKey];
    const feFromTotals = Number(row?.feE ?? 0);
    const beFromTotals = Number(row?.beE ?? 0);
    const totalFromTotals = feFromTotals + beFromTotals;
    if (totalFromTotals > 0) return totalFromTotals;

    // 2) NEW: Sum per-BO FE/BE for BOs delivered in THIS release (if any)
    let feBO = 0, beBO = 0, haveAnyBOEff = false;
    for (const pi of (rel?.initiatives ?? [])) {
        if (keyOf(pi) !== piKey) continue;
        for (const bo of (pi?.businessObjectives ?? [])) {
            if (!bo?.issueKey || !bo?.deliveredInRelease) continue;
            const fe = Number(bo?.bFrontEnd ?? 0);
            const be = Number(bo?.bBackEnd  ?? 0);
            feBO += fe; beBO += be;
            if (fe > 0 || be > 0) haveAnyBOEff = true;
        }
    }
    if (haveAnyBOEff) return feBO + beBO;

    // 3) Fallback: sum initiative FE/BE in this release (legacy behavior)
    let fe = 0, be = 0;
    for (const pi of (rel?.initiatives ?? [])) {
        if (keyOf(pi) !== piKey) continue;
        fe += Number(pi?.bFrontEnd) || 0;
        be += Number(pi?.bBackEnd) || 0;
    }
    return fe + be;
}

export function getPiNeededCumulativeInclusive(
    piKey: string,
    releases: any[],
    idxInclusive: number
): number {
    if (!Array.isArray(releases) || idxInclusive < 0) return 0;
    const last = Math.min(idxInclusive, releases.length - 1);
    let sum = 0;
    for (let i = 0; i <= last; i++) sum += getPiNeedInRelease(piKey, releases, i);
    return sum;
}

export function getGroupedBudgetStats(
    budgetId: string,
    initiatives: Initiative[],
    opts: GroupOpts = {}
) {
    // Ungrouped: caller can use this as a per-initiative helper (unchanged behavior)
    if (budgetId === "0" || !budgetId) {
        return (initiative: Initiative) => {
            const toNumber = (v: any) => Number(v) || 0;
            const front = toNumber(initiative.bFrontEnd);
            const back  = toNumber(initiative.bBackEnd);
            const spent = toNumber(initiative.spent);
            const budget= toNumber(initiative.budget);
            const effort = front + back;
            return {
                budget,
                spent,
                front,
                back,
                effort,
                remaining: budget - spent,
                forecast: spent + effort,
            };
        };
    }

    // Grouped: aggregate by unique PI key and fold duplicates to avoid double counting
    const buckets = groupMembersByJiraKey(budgetId, initiatives, opts);
    let budget = 0, spent = 0, front = 0, back = 0;
    for (const group of buckets.values()) {
        const f = foldDuplicates(group);        // MAX(budget/spent), SUM(fe/be)
        budget += f.budget;
        spent  += f.spent;
        front  += f.front;
        back   += f.back;
    }
    const effort    = front + back;
    const forecast  = spent + effort;
    const remaining = Math.max(0, budget - spent);

    return { budget, spent, front, back, effort, remaining, forecast };
}

export function isOverInAnyRelease(
    initiative: any,
    releases: any[] = [],
    allInitiatives: any[] = []
): boolean {
    // Resolve budget/spent (handles grouped budgets too)
    const grouped = initiative.budgetId && initiative.budgetId !== '0';
    const stats = grouped
        ? getGroupedBudgetStats(initiative.budgetId, allInitiatives)
        : {
            budget: Number(initiative.budget) || 0,
            spent: Number(initiative.spent) || 0,
        };

    const budget = Number(stats.budget) || 0;
    const baseSpent = Number(stats.spent) || 0;

    // No releases? Fall back to simple “this card’s own forecast”
    if (!releases?.length) {
        const forecast = Number(initiative.bFrontEnd) + Number(initiative.bBackEnd);
        return baseSpent + forecast > budget;
    }

    const piKey = keyOf(initiative);

    // Walk each release and see if we ever cross the budget line
    for (let idx = 0; idx < releases.length; idx++) {
        const cumNeed = getPiNeededCumulativeInclusive(piKey, releases, idx);
        const rightSpent = baseSpent + Number(cumNeed);
        if (rightSpent > budget) return true;
    }
    return false;
}

export function getLaneBaseSpentTotal(laneId: string, releases: any[]): number {
    if (!laneId || !Array.isArray(releases)) return 0;
    const byKey = new Map<string, number>();
    for (const r of releases ?? []) {
        for (const pi of (r?.initiatives ?? [])) {
            if (normBid(pi?.budgetId) !== String(laneId)) continue;
            const k = keyOf(pi);
            const s = Number(pi?.spent) || 0;
            // mirror foldDuplicates: take MAX across duplicates for ticket-level values
            const prev = byKey.get(k) || 0;
            if (s > prev) byKey.set(k, s);
        }
    }
    let total = 0; for (const v of byKey.values()) total += v;
    return total;
}

export function getPiBaseSpent(piKey: string, releases: any[]): number {
    if (!piKey || !Array.isArray(releases)) return 0;
    // match getPiBudgetTotal behavior: pick the last non-zero we see
    let spent = 0;
    for (const r of releases ?? []) {
        for (const pi of (r?.initiatives ?? [])) {
            if (keyOf(pi) !== piKey) continue;
            const s = Number(pi?.spent) || 0;
            if (s) spent = s;
        }
    }
    return spent;
}