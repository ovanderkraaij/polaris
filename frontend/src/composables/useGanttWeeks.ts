import type { FeatureRequest, Release } from '@/classes/businessObjects';
import {
    addWeeks,
    compareYearWeek,
    weekSpanInclusive,
    type YearWeek,
} from '@/utils/isoWeek';

export type GanttWeekRange = {
    ganttInYear?: number;
    ganttInWeek?: number;
    ganttOutYear?: number;
    ganttOutWeek?: number;
};

export type ReleaseBand = {
    title: string;
    start: YearWeek;
    end: YearWeek;
    weeks: YearWeek[];
};

export function getFrGanttRange(
    fr: GanttWeekRange,
    band: ReleaseBand
): { in: YearWeek; out: YearWeek } {
    const fallbackIn = band.start;
    const fallbackOut = band.end;
    const inn: YearWeek =
        fr.ganttInYear != null && fr.ganttInWeek != null
            ? { year: fr.ganttInYear, week: fr.ganttInWeek }
            : fallbackIn;
    const out: YearWeek =
        fr.ganttOutYear != null && fr.ganttOutWeek != null
            ? { year: fr.ganttOutYear, week: fr.ganttOutWeek }
            : fallbackOut;
    return { in: inn, out };
}

export function setFrGanttRange(fr: FeatureRequest, inn: YearWeek, out: YearWeek) {
    fr.ganttInYear = inn.year;
    fr.ganttInWeek = inn.week;
    fr.ganttOutYear = out.year;
    fr.ganttOutWeek = out.week;
}

/** Preserve week span when FR moves to a new release band. */
export function applyGanttWeeksOnReleaseMove(
    fr: FeatureRequest,
    oldBand: ReleaseBand | null,
    newBand: ReleaseBand
) {
    if (!oldBand) {
        setFrGanttRange(fr, newBand.start, newBand.end);
        return;
    }
    const prev = getFrGanttRange(fr, oldBand);
    const duration = weekSpanInclusive(prev.in, prev.out);
    const newIn = newBand.start;
    const newOut = addWeeks(newIn, duration - 1);
    const clampedOut =
        compareYearWeek(newOut, newBand.end) > 0 ? newBand.end : newOut;
    setFrGanttRange(fr, newIn, clampedOut);
}

export function findFrInReleases(
    issueKey: string,
    releases: Release[]
): { release: Release; fr: FeatureRequest; epicLink: string } | null {
    const key = String(issueKey);
    for (const release of releases) {
        for (const pi of release.initiatives || []) {
            const bos = pi.businessObjectives || [];
            const fr = bos.find((b) => String(b.issueKey) === key && b.deliveredInRelease);
            if (fr) {
                return {
                    release,
                    fr,
                    epicLink: String(pi.link || fr.initiativeLink || ''),
                };
            }
        }
    }
    return null;
}

export function patchFrGanttAcrossReleases(
    releases: Release[],
    issueKey: string,
    inn: YearWeek,
    out: YearWeek
) {
    const key = String(issueKey);
    for (const release of releases) {
        for (const pi of release.initiatives || []) {
            for (const bo of pi.businessObjectives || []) {
                if (String(bo.issueKey) === key) {
                    setFrGanttRange(bo, inn, out);
                }
            }
        }
    }
}
