import type { PlanningItemType } from '@/types/tracker';

/** Bar / accent fills aligned with epic & FR tracker icons */
export const PLANNING_EPIC_COLOR = '#9287D1';
export const PLANNING_EPIC_BORDER = '#7B6FBC';
export const PLANNING_FR_COLOR = '#8BC6A4';
export const PLANNING_FR_BORDER = '#6DAD85';

export const PLANNING_EPIC_TINT_BG = 'rgba(146, 135, 209, 0.14)';
/** Epic row in planning with no FRs selected for this release */
export const PLANNING_EPIC_TINT_BG_NO_FR = 'rgba(180, 175, 195, 0.18)';
export const PLANNING_EPIC_BORDER_NO_FR = '#B8B3C8';
export const PLANNING_FR_TINT_BG = 'rgba(139, 198, 164, 0.16)';
export const PLANNING_FR_TINT_BG_ACTIVE = 'rgba(139, 198, 164, 0.26)';

/** Release timeline bands — neutral structural layer (not brand red). */
export const PLANNING_RELEASE_BAND_COLOR = 'rgba(232, 237, 242, 0.42)';
export const PLANNING_RELEASE_BAND_BORDER = '#C5CED8';

/** Gantt / tree row hover (lighter than selection). */
export const PLANNING_RELEASE_HOVER_BG = 'rgba(197, 206, 216, 0.35)';
export const PLANNING_EPIC_HOVER_BG = 'rgba(146, 135, 209, 0.24)';
export const PLANNING_FR_HOVER_BG = 'rgba(139, 198, 164, 0.28)';

export type PlanningRowKind = 'release' | 'epic' | 'fr';

export function planningRowHoverBg(kind: PlanningRowKind): string {
    if (kind === 'release') return PLANNING_RELEASE_HOVER_BG;
    if (kind === 'epic') return PLANNING_EPIC_HOVER_BG;
    return PLANNING_FR_HOVER_BG;
}

export function planningRowAccentColor(kind: PlanningRowKind): string {
    if (kind === 'release') return PLANNING_RELEASE_BAND_BORDER;
    if (kind === 'epic') return PLANNING_EPIC_COLOR;
    return PLANNING_FR_COLOR;
}

export function epicGroupHeaderStyle(): Record<string, string> {
    return {
        backgroundColor: PLANNING_EPIC_TINT_BG,
        borderColor: PLANNING_EPIC_BORDER,
    };
}

/** Budget / Capacity sidebar rows — aligned with planning epic row chrome */
export const PLANNING_TEAM_TINT_BG = 'rgba(107, 155, 209, 0.14)';
export const PLANNING_TEAM_BORDER = '#5A85B8';
export const PLANNING_RESOURCE_TINT_BG = 'rgba(123, 163, 196, 0.14)';
export const PLANNING_RESOURCE_BORDER = '#6891B0';

export function epicPlanningRowStyle(hasFeaturesInRelease = true): Record<string, string> {
    if (hasFeaturesInRelease) return epicGroupHeaderStyle();
    return {
        backgroundColor: PLANNING_EPIC_TINT_BG_NO_FR,
        borderColor: PLANNING_EPIC_BORDER_NO_FR,
    };
}

export function teamPlanningRowStyle(): Record<string, string> {
    return {
        backgroundColor: PLANNING_TEAM_TINT_BG,
        borderColor: PLANNING_TEAM_BORDER,
    };
}

export function resourcePlanningRowStyle(): Record<string, string> {
    return {
        backgroundColor: PLANNING_RESOURCE_TINT_BG,
        borderColor: PLANNING_RESOURCE_BORDER,
    };
}

export function budgetLaneRowStyle(): Record<string, string> {
    return {
        backgroundColor: PLANNING_RELEASE_BAND_COLOR,
        borderColor: PLANNING_RELEASE_BAND_BORDER,
    };
}

export function planningBoRowStyle(type?: PlanningItemType): Record<string, string> {
    if (type === 'issue') {
        return {
            backgroundColor: '#ffffff',
            borderColor: '#d1d5db',
        };
    }
    return {
        backgroundColor: PLANNING_FR_TINT_BG,
        borderColor: PLANNING_FR_BORDER,
    };
}
