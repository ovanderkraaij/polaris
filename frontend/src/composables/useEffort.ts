// src/composables/useEffort.ts
import type { Initiative, Release, Team } from '@/classes/businessObjects';

export type Effort = { frontend: number; backend: number; total: number };
export type TeamEffortMap = Record<string, Effort>;

/** Split a single initiative’s FE/BE effort equally across its teams (same logic the pill uses). */
export function splitInitiativeEffortByTeam(initiative: Initiative): TeamEffortMap {
    const teams: string[] = Array.isArray(initiative.teams) ? initiative.teams : [];
    const n = Math.max(teams.length, 1);
    const fe = Number(initiative.bFrontEnd) || 0;
    const be = Number(initiative.bBackEnd) || 0;

    const perFe = fe / n;
    const perBe = be / n;

    const map: TeamEffortMap = {};
    if (teams.length === 0) {
        map['unassigned'] = { frontend: fe, backend: be, total: fe + be };
    } else {
        for (const abb of teams) {
            map[abb] = { frontend: perFe, backend: perBe, total: perFe + perBe };
        }
    }
    return map;
}

/** Sum per-team efforts across multiple initiatives (e.g., an entire release). */
export function accumulateTeamEffort(initiatives: Initiative[]): TeamEffortMap {
    const acc: TeamEffortMap = {};
    for (const it of initiatives) {
        const piece = splitInitiativeEffortByTeam(it);
        for (const [team, e] of Object.entries(piece)) {
            const cur = acc[team] || { frontend: 0, backend: 0, total: 0 };
            acc[team] = {
                frontend: cur.frontend + e.frontend,
                backend:  cur.backend  + e.backend,
                total:    cur.total    + e.total,
            };
        }
    }
    return acc;
}

/**
 * Adaptor helpers so you can keep your existing capacity math intact.
 * Pass your current capacity function as rawCapCalc to avoid losing logic.
 */
export function makeGetEffortCapForTeam(
    perTeamEffort: TeamEffortMap,
    rawCapCalc: (release: Release, teamAbb: string, plan: any | null) => { netFE: number; netBE: number }
) {
    return (release: Release, teamAbb: string, plan: any | null) => {
        const effort = perTeamEffort[teamAbb] || { frontend: 0, backend: 0, total: 0 };
        const cap = rawCapCalc(release, teamAbb, plan);
        return { cap, effort: { frontend: effort.frontend, backend: effort.backend } };
    };
}

export function makeGetTotalEffortCap(
    perTeamEffort: TeamEffortMap,
    rawCapCalc: (release: Release, teamAbb: string, plan: any | null) => { netFE: number; netBE: number },
    teams: Team[] // needs at least { abb: string }
) {
    return (release: Release, plan: any | null) => {
        let feEff = 0, beEff = 0, feCap = 0, beCap = 0;

        for (const t of teams) {
            const e = perTeamEffort[t.abb];
            if (e) { feEff += e.frontend; beEff += e.backend; }
            const c = rawCapCalc(release, t.abb, plan);
            feCap += c.netFE; beCap += c.netBE;
        }
        if (perTeamEffort['unassigned']) {
            feEff += perTeamEffort['unassigned'].frontend;
            beEff += perTeamEffort['unassigned'].backend;
        }
        return { cap: { netFE: feCap, netBE: beCap }, effort: { frontend: feEff, backend: beEff } };
    };
}