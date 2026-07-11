// src/composables/useCapacity.ts
import { Release, Resource, ResourcePlan, Team, WeeklyCapacity, Cap, Effort, Margin } from "../classes/businessObjects";
import { formatIsoWeekTuesdayDate } from '@/utils/isoWeek';

type ResourceWithCap = Resource & { weeklyCapacity?: Record<number | string, WeeklyCapacity> };

export type ReleaseLike = { id: string; resourcePlanId?: any; planId?: any };

/* ----------------------------- internals ------------------------------ */

const weeksPerYear: Record<number, number> = {
    2025: 52, 2026: 53, 2027: 52, 2028: 52, 2029: 52,
    2030: 52, 2031: 52, 2032: 53, 2033: 52, 2034: 52,
    2035: 52, 2036: 52, 2037: 52, 2038: 52, 2039: 52,
};
function getWeeksInYear(year: number) { return weeksPerYear[year] ?? 52; }

/** dev-only “warn once” */
const __warned = new Set<string>();
function warnOnce(key: string, msg: string, ...args: any[]) {
    if (__warned.has(key)) return;
    __warned.add(key);
    // eslint-disable-next-line no-console
    console.warn(`[useCapacity] ${msg}`, ...args);
}

/** normalize for tolerant matching */
function norm(v: unknown): string {
    return String(v ?? "").trim().toLowerCase();
}

/** Extract the last integer from a string; good for "2025-19", "W19", "wk_19" → 19 */
function lastInt(s: string): number | null {
    const m = String(s).match(/(\d+)(?!.*\d)/);
    if (!m) return null;
    const n = Number(m[1]);
    return Number.isFinite(n) ? n : null;
}

/* ----------------------------- calendar helpers ------------------------------ */

export function getPlanWeekNumbers(plan: Pick<ResourcePlan, "year"|"firstweek"|"weeks">) {
    const out: { year: number; week: number }[] = [];
    let y = Number(plan.year), w = Number(plan.firstweek);
    const count = Number(plan.weeks);
    if (!Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(count) || count <= 0) return out;

    for (let i = 0; i < count; i++) {
        out.push({ year: y, week: w });
        const max = getWeeksInYear(y);
        w++; if (w > max) { w = 1; y++; }
    }
    return out;
}

/** PI sprints span this many resource-plan weeks. */
export const WEEKS_PER_SPRINT = 2;

export type PiSprintColumn = {
    sprintIdx: number;
    weeks: Array<{ year: number; week: number }>;
    weekLabel: string;
    /** Tooltip: sprint end date (Tuesday of the last ISO week in the sprint). */
    endDateTooltip: string;
};

export function formatSprintWeekRange(weeks: Array<{ year: number; week: number }>): string {
    if (!weeks.length) return '';
    if (weeks.length === 1) return `W${weeks[0].week}`;
    const first = weeks[0];
    const last = weeks[weeks.length - 1];
    if (first.year === last.year) return `W${first.week}–${last.week}`;
    return `W${first.week} '${String(first.year).slice(-2)}–W${last.week} '${String(last.year).slice(-2)}`;
}

export function sprintEndDateTooltip(weeks: Array<{ year: number; week: number }>): string {
    if (!weeks.length) return '';
    const last = weeks[weeks.length - 1];
    return `Ends on ${formatIsoWeekTuesdayDate(last)}`;
}

export function getPlanSprintColumns(
    plan: Pick<ResourcePlan, 'year' | 'firstweek' | 'weeks'> | undefined,
): PiSprintColumn[] {
    if (!plan) return [];
    const weeks = getPlanWeekNumbers(plan);
    const columns: PiSprintColumn[] = [];
    for (let i = 0; i < weeks.length; i += WEEKS_PER_SPRINT) {
        const chunk = weeks.slice(i, i + WEEKS_PER_SPRINT);
        columns.push({
            sprintIdx: i / WEEKS_PER_SPRINT,
            weeks: chunk,
            weekLabel: formatSprintWeekRange(chunk),
            endDateTooltip: sprintEndDateTooltip(chunk),
        });
    }
    return columns;
}

export function weekIndexToSprintIdx(weekIdx: number): number {
    return Math.floor(weekIdx / WEEKS_PER_SPRINT);
}

export type PiPlanWeekColumn = {
    weekIdx: number;
    year: number;
    week: number;
    sprintIdx: number;
};

export function getPlanWeekColumns(
    plan: Pick<ResourcePlan, 'year' | 'firstweek' | 'weeks'> | undefined,
): PiPlanWeekColumn[] {
    if (!plan) return [];
    return getPlanWeekNumbers(plan).map((w, weekIdx) => ({
        weekIdx,
        year: w.year,
        week: w.week,
        sprintIdx: Math.floor(weekIdx / WEEKS_PER_SPRINT),
    }));
}

export function resolveWeekFromIndex(plan: ResourcePlan, index1: number) {
    const arr = getPlanWeekNumbers(plan);
    const obj = arr[index1 - 1];
    return obj ? obj.week : null;
}


/* ----------------------------- locating a plan ------------------------------ */

export function findPlanForRelease(
    allPlans: any[] | undefined,
    rel: ReleaseLike | undefined,
    releaseId?: string
): ResourcePlan | undefined {
    if (!Array.isArray(allPlans) || allPlans.length === 0) return undefined;
    const rid = releaseId || rel?.id;

    // A) direct ptr by releaseId on the plan
    let found = allPlans.find((p: any) => p?.releaseId === rid);
    if (found) return found as ResourcePlan;

    // B) release carries plan id
    const planId = rel?.resourcePlanId ?? (rel as any)?.planId;
    if (planId) {
        found = allPlans.find((p: any) => p?.id === planId);
        if (found) return found as ResourcePlan;
    }

    // C) nested link
    found = allPlans.find((p: any) => p?.release?.id === rid || p?.release?.releaseId === rid);
    if (found) return found as ResourcePlan;

    warnOnce(`no-plan-${rid}`, `No ResourcePlan resolved for release '${rid}'.`);
    return undefined;
}

/* ----------------------------- team helpers ------------------------------ */

/** Match by many common fields, case-insensitive */
export function getTeam(plan: ResourcePlan | undefined, teamKey: string) {
    if (!plan) return undefined;
    const look = String(teamKey ?? "").trim().toLowerCase();
    return (plan.teams || []).find((t: any) => {
        const keys = [t?.abb, t?.name, t?.value, t?.label]
            .map((v) => String(v ?? "").trim().toLowerCase());
        return keys.includes(look);
    }) as Team | undefined;
}

function teamKeyOf(t: any): string | undefined {
    if (typeof t === "string") return t;
    return (t?.value ?? t?.abb ?? t?.teamAbb) as string | undefined;
}

// --- Types the helpers return (optional but nice) ---
export type SplitCap = { netFE: number; netBE: number };
export type SplitEffort = { frontend: number; backend: number };
export type EffortCapPair = { cap: SplitCap; effort: SplitEffort };

// FE/BE for a single team (NET capacity, rounded ints)
// FE/BE for a single team (NET capacity, rounded ints)
export function getEffortCapForTeam(
    release: Release,
    plan: ResourcePlan | null | undefined,
    teamAbb: string
): EffortCapPair | null {
    if (!release || !plan) return null;

    const res = getEffortAndCapacityForTeamInRelease(
        release,
        plan,
        teamAbb
    );
    if (!res) return null;

    const cap: SplitCap = {
        netFE: Math.round(res.cap?.netFE ?? 0),
        netBE: Math.round(res.cap?.netBE ?? 0),
    };
    const effort: SplitEffort = {
        frontend: Math.round(res.effort?.frontend ?? 0),
        backend:  Math.round(res.effort?.backend  ?? 0),
    };

    return { cap, effort };
}

// FE/BE totals across the plan (NET capacity, rounded ints)
export function getTotalEffortCap(
    release: Release,
    plan?: ResourcePlan | null
): EffortCapPair | null {
    const res = getTotalEffortAndCapacityForRelease(release, plan);
    if (!res) return null;

    const cap: SplitCap = {
        netFE: Math.round(res.cap?.netFE ?? 0),
        netBE: Math.round(res.cap?.netBE ?? 0),
    };
    const effort: SplitEffort = {
        frontend: Math.round(res.effort?.frontend ?? 0),
        backend:  Math.round(res.effort?.backend  ?? 0),
    };

    return { cap, effort };
}

/* ----------------------------- weeks visible in a plan ------------------------------ */

export function getVisibleWeeks(plan: ResourcePlan) {
    // Preferred: explicit plan window (year/firstweek/weeks)
    const seq = getPlanWeekNumbers(plan);
    if (seq.length) return seq.map(w => w.week);

    // Fallback: infer from any weeklyCapacity keys on resources
    const weeks = new Set<number>();
    for (const team of (plan.teams || [])) {
        const rsrcs: any[] = Array.isArray((team as any).resources)
            ? (team as any).resources
            : (team as any).resources ? [(team as any).resources] : [];
        for (const res of rsrcs) {
            const wc = (res?.weeklyCapacity ?? {}) as Record<string | number, any>;
            for (const k of Object.keys(wc)) {
                // accept pure numeric keys or parse the last number from a string key
                const asNum = Number(k);
                const wk = Number.isFinite(asNum) ? asNum : lastInt(k);
                if (wk != null && wk > 0) weeks.add(wk);
            }
        }
    }
    const out = Array.from(weeks).sort((a, b) => a - b);
    if (out.length === 0) {
        warnOnce(`no-weeks-${plan.id}`, `Plan '${plan.id}' has no visible weeks (no window and no weeklyCapacity keys).`);
    }
    return out;
}

/* ----------------------------- resource sums ------------------------------ */

function teamResourcesArray(team: Team): ResourceWithCap[] {
    const r: any = (team as any).resources;
    if (Array.isArray(r)) return r as ResourceWithCap[];
    if (r && typeof r === "object") return [r as ResourceWithCap];
    return [];
}

export function sumResourceOverVisibleWeeks(
    plan: ResourcePlan,
    resource: Resource,
    side: "frontEnd" | "backEnd"
) {
    let total = 0;
    const weeks = getVisibleWeeks(plan);
    const wc = (resource as ResourceWithCap)?.weeklyCapacity || {};

    for (const wk of weeks) {
        // try numeric & string keys first
        let cap: WeeklyCapacity | undefined =
            (wc as any)[wk] ?? (wc as any)[String(wk)];

        // last-resort: keys like "2025-19", "W19", etc. — match by the last integer
        if (!cap) {
            const k = Object.keys(wc).find((k) => lastInt(k) === wk);
            if (k) cap = (wc as any)[k];
        }

        total += Number(cap?.[side] ?? 0);
    }
    return total;
}

export function sumTeamOverVisibleWeeks(plan: ResourcePlan, team: Team, side: "frontEnd" | "backEnd") {
    let total = 0;
    for (const res of teamResourcesArray(team)) {
        total += sumResourceOverVisibleWeeks(plan, res, side);
    }
    return total;
}

export function teamGross(plan: ResourcePlan, team: Team) {
    const fe = sumTeamOverVisibleWeeks(plan, team, "frontEnd");
    const be = sumTeamOverVisibleWeeks(plan, team, "backEnd");
    return { fe, be, both: fe + be };
}

export function teamNet(plan: ResourcePlan, team: Team) {
    const { fe, be, both } = teamGross(plan, team);
    const reduction = ((Number((team as any).p1 || 0) + Number((team as any).other || 0)) / 100);
    return {
        fe: Math.round(fe * (1 - reduction)),
        be: Math.round(be * (1 - reduction)),
        both: Math.round(both * (1 - reduction)),
    };}

export function teamGrossByCalendarWeek(
    team: Team,
    calendarWeek: number,
    side: "frontEnd" | "backEnd"
) {
    let total = 0;
    for (const res of teamResourcesArray(team)) {
        const wc = (res as ResourceWithCap)?.weeklyCapacity || {};

        // 1) try direct numeric / string keys
        let cap: WeeklyCapacity | undefined =
            (wc as any)[calendarWeek] ?? (wc as any)[String(calendarWeek)];

        // 2) last-resort: keys like "W19", "2025-19"
        if (!cap) {
            const k = Object.keys(wc).find(k => lastInt(k) === calendarWeek);
            if (k) cap = (wc as any)[k];
        }

        total += Number(cap?.[side] ?? 0);
    }
    return total;
}

/* ----------------------------- reservations ------------------------------ */

/** Prefer explicit plan.reservations if present; else derive from team % × gross. */
export function teamBugReservation(plan: ResourcePlan, team: Team, teamKey: string) {
    const explicit = (plan as any)?.reservations?.[teamKey]?.bugs;
    if (Number.isFinite(explicit)) return Number(explicit);
    const { both } = teamGross(plan, team);
    return both * (Number((team as any).p1 || 0) / 100);
}

export function teamMiscReservation(plan: ResourcePlan, team: Team, teamKey: string) {
    const explicit = (plan as any)?.reservations?.[teamKey]?.misc;
    if (Number.isFinite(explicit)) return Number(explicit);
    const { both } = teamGross(plan, team);
    return both * (Number((team as any).other || 0) / 100);
}

export function calculateTeamTotal(plan: ResourcePlan, teamKey: string, side: "frontEnd" | "backEnd" | "both") {
    const team = getTeam(plan, teamKey);
    if (!team) return 0;
    const g = teamGross(plan, team);
    return side === "frontEnd" ? g.fe : side === "backEnd" ? g.be : g.both;
}

export function calculateTeamBugReservation(plan: ResourcePlan, teamKey: string) {
    const team = getTeam(plan, teamKey);
    if (!team) return 0;
    return teamBugReservation(plan, team, teamKey);
}

export function calculateTeamMiscReservation(plan: ResourcePlan, teamKey: string) {
    const team = getTeam(plan, teamKey);
    if (!team) return 0;
    return teamMiscReservation(plan, team, teamKey);
}

export function teamNetByWeekIndex(plan: ResourcePlan, team: Team, weekIndex1: number, side: "frontEnd" | "backEnd") {
    const wk = resolveWeekFromIndex(plan, weekIndex1);
    if (wk == null) return 0;
    const gross = teamGrossByCalendarWeek(team, wk, side);
    const reduction = ((Number((team as any).p1 || 0) + Number((team as any).other || 0)) / 100);
    return gross * (1 - reduction);
}

/** Net FE/BE capacity for a PI sprint (one or more plan weeks). */
export function teamNetCapacityForPlanWeeks(
    plan: ResourcePlan,
    team: Team,
    weeks: Array<{ year: number; week: number }>,
): { fe: number; be: number } {
    const planWeeks = getPlanWeekNumbers(plan);
    let fe = 0;
    let be = 0;
    for (const wk of weeks) {
        const idx = planWeeks.findIndex((p) => p.year === wk.year && p.week === wk.week);
        if (idx < 0) continue;
        fe += teamNetByWeekIndex(plan, team, idx + 1, 'frontEnd');
        be += teamNetByWeekIndex(plan, team, idx + 1, 'backEnd');
    }
    return { fe: Math.round(fe), be: Math.round(be) };
}

/* ----------------------------- public capacity helpers ------------------------------ */

export function feCapacity(plan: ResourcePlan, teamKey: string) {
    return calculateTeamTotal(plan, teamKey, "frontEnd");
}
export function beCapacity(plan: ResourcePlan, teamKey: string) {
    return calculateTeamTotal(plan, teamKey, "backEnd");
}

/** Small presentational helpers */
export function pct(n?: number, d?: number) {
    const num = Number(n ?? 0), den = Number(d ?? 0);
    if (den <= 0) return num > 0 ? 100 : 0;
    return Math.max(0, Math.min(100, Math.round((num / den) * 100)));
}
export function fmtH(n?: number) { return `${Number(n ?? 0)}h`; }
export function barFillClass(effort: number, capacity: number) {
    if (capacity <= 0 && effort > 0) return "bg-rose-500";
    return effort <= capacity ? "bg-emerald-500" : "bg-rose-500";
}

function resolveCapEntry(
    wc: Record<number | string, WeeklyCapacity>,
    calendarWeek: number | null,
    index1: number
): WeeklyCapacity | undefined {
    // 1) Direct calendar-week lookups (19 or "19")
    if (calendarWeek != null) {
        const byCal = wc[calendarWeek as any] ?? wc[String(calendarWeek)];
        if (byCal) return byCal;
    }

    // 2) Last-resort: scan string keys like "W19", "2025-19"
    for (const k of Object.keys(wc)) {
        const n = lastInt(k);
        if (n == null) continue;
        if (calendarWeek != null && n === calendarWeek) return wc[k]!;
        if (n === index1) return wc[k]!;
    }
    return undefined;
}

/* ----------------------------- dev explainer (optional) ------------------------------ */

/**
 * Quick console explainer to diagnose “0 capacity”.
 * Usage (from a component): explainCapacity(plan, "FE") or window.__rp_explain("FE")
 */
export function explainCapacity(plan: ResourcePlan | undefined, teamKey: string) {
    if (!plan) return { ok: false, why: "no-plan" };
    const team = getTeam(plan, teamKey);
    if (!team) return { ok: false, why: "no-team", teamKey, teams: (plan.teams || []).map(t => ({ abb: (t as any).abb, name: (t as any).name, label: (t as any).label, value: (t as any).value })) };

    const weeks = getVisibleWeeks(plan);
    const gross = teamGross(plan, team);
    const bugs = teamBugReservation(plan, team, teamKey);
    const misc = teamMiscReservation(plan, team, teamKey);

    return {
        ok: true,
        plan: { id: (plan as any).id, year: (plan as any).year, firstweek: (plan as any).firstweek, weeks: (plan as any).weeks },
        teamMatch: { teamKey, matched: { abb: (team as any).abb, name: (team as any).name, label: (team as any).label, value: (team as any).value } },
        visibleWeeks: weeks.length,
        fe: gross.fe, be: gross.be, both: gross.both,
        bugs, misc,
        reservationsSource: (plan as any)?.reservations?.[teamKey] ? "explicit" : "derived"
    };
}


export function getEffortAndCapacityForTeamInRelease(
    release: Release,
    plan: ResourcePlan,
    teamAbb: string
): { effort: Effort; cap: Cap; margins?: { p1: number; other: number } } {
    // Special bucket: initiatives with no teams
    if (teamAbb === "unassigned") {
        let frontendEffort = 0;
        let backendEffort = 0;

        for (const initiative of release.initiatives || []) {
            const teams = initiative.teams || [];
            if (teams.length > 0) continue;
            frontendEffort += Number(initiative.bFrontEnd || 0);
            backendEffort  += Number(initiative.bBackEnd  || 0);
        }

        // Capacity for "unassigned" is the sum of *remaining* net capacity across all real teams.
        // (So panel can show where the slack could come from.)
        let totalNetFE = 0;
        let totalNetBE = 0;
        for (const t of plan.teams || []) {
            const { cap, effort } = getEffortAndCapacityForTeamInRelease(release, plan, t.abb);
            totalNetFE += Math.max(0, cap.netFE - effort.frontend);
            totalNetBE += Math.max(0, cap.netBE - effort.backend);
        }

        return {
            cap: {
                gross:  0,
                grossFE: 0,
                grossBE: 0,
                net:    0,
                netFE:  Math.round(totalNetFE),
                netBE:  Math.round(totalNetBE),
            },
            effort: {
                frontend: Math.round(frontendEffort),
                backend:  Math.round(backendEffort),
                total:    Math.round(frontendEffort + backendEffort),
            }
        };
    }

    // Normal team
    const team = (plan.teams || []).find(t => t.abb === teamAbb);
    if (!team) {
        return {
            cap:    { gross: 0, grossFE: 0, grossBE: 0, net: 0, netFE: 0, netBE: 0 },
            effort: { frontend: 0, backend: 0, total: 0 },
        };
    }

    // ---- Effort: sum initiatives assigned to this team in THIS release
    let frontendEffort = 0;
    let backendEffort  = 0;

    for (const initiative of release.initiatives || []) {
        const teams = initiative.teams || [];
        if (teams.some((t: any) => (typeof t === "string" ? t : t?.value) === teamAbb)) {
            frontendEffort += Number(initiative.bFrontEnd || 0);
            backendEffort  += Number(initiative.bBackEnd  || 0);
        }
    }

    // ---- Capacity: use *visible window* helpers so it matches ResourceCapacity.vue
    const gross = teamGross(plan, team);  // sums FE/BE over getPlanWeekNumbers(plan)
    const net   = teamNet(plan, team);    // applies Bugs% + Misc% to the same visible window

    const cap: Cap = {
        gross:  Math.round(gross.both),
        grossFE: Math.round(gross.fe),
        grossBE: Math.round(gross.be),
        net:    Math.round(net.both),
        netFE:  Math.round(net.fe),
        netBE:  Math.round(net.be),
    };

    return {
        cap,
        effort: {
            frontend: Math.round(frontendEffort),
            backend:  Math.round(backendEffort),
            total:    Math.round(frontendEffort + backendEffort),
        },
        margins: {
            p1: team.p1 || 0,
            other: team.other || 0,
        },
    };
}

export function getTotalEffortAndCapacityForRelease(
    release: Release,
    plan?: ResourcePlan
): { effort: Effort; cap: Cap; margins: Margin } {
    if (!release || !plan || !Array.isArray(plan.teams)) {
        return {
            effort: { frontend: 0, backend: 0, total: 0 },
            cap: { gross: 0, grossFE: 0, grossBE: 0, net: 0, netFE: 0, netBE: 0 },
            margins: { p1: 0, other: 0 }
        };
    }

    const totalCap: Cap = {
        gross: 0, grossFE: 0, grossBE: 0, net: 0, netFE: 0, netBE: 0
    };
    const totalMargins: Margin = { p1: 0, other: 0 };

    let totalFrontend = 0;
    let totalBackend = 0;

    for (const team of plan.teams || []) {
        const { cap, effort, margins } = getEffortAndCapacityForTeamInRelease(release, plan, team.abb);
        totalCap.gross   += cap.gross;
        totalCap.grossFE += cap.grossFE;
        totalCap.grossBE += cap.grossBE;
        totalCap.net     += cap.net;
        totalCap.netFE   += cap.netFE;
        totalCap.netBE   += cap.netBE;

        if (margins) {
            totalMargins.p1   += margins.p1 || 0;
            totalMargins.other+= margins.other || 0;
        }

        totalFrontend += effort.frontend;
        totalBackend  += effort.backend;
    }

    const unassigned = getUnassignedEffort(release);
    totalFrontend += unassigned.frontend;
    totalBackend  += unassigned.backend;

    return {
        cap: totalCap,
        effort: {
            frontend: Math.round(totalFrontend),
            backend: Math.round(totalBackend),
            total: Math.round(totalFrontend + totalBackend)
        },
        margins: {
            p1: Math.round(totalMargins.p1) || 0,
            other: Math.round(totalMargins.other) || 0
        }
    };
}

export function getUnassignedEffort(release: Release): Effort {
    let frontendEffort = 0;
    let backendEffort = 0;

    for (const initiative of release.initiatives || []) {
        const teams = initiative.teams || [];
        if (teams.length > 0) continue;

        frontendEffort += Number(initiative.bFrontEnd || 0);
        backendEffort += Number(initiative.bBackEnd || 0);
    }

    return {
        frontend: Math.round(frontendEffort),
        backend: Math.round(backendEffort),
        total: Math.round(frontendEffort + backendEffort)
    };
}

