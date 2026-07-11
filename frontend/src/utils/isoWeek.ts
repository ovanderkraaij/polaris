export type YearWeek = { year: number; week: number };

export function getISOWeek(date: Date): YearWeek {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
    return { year: d.getUTCFullYear(), week };
}

export function isoWeekToDate(yw: YearWeek): Date {
    const jan4 = new Date(Date.UTC(yw.year, 0, 4));
    const day = jan4.getUTCDay() || 7;
    const mondayWeek1 = new Date(jan4);
    mondayWeek1.setUTCDate(jan4.getUTCDate() - day + 1);
    const monday = new Date(mondayWeek1);
    monday.setUTCDate(mondayWeek1.getUTCDate() + (yw.week - 1) * 7);
    return monday;
}

/** Tuesday of an ISO week (Monday + 1). */
export function isoWeekTuesday(yw: YearWeek): Date {
    const tuesday = isoWeekToDate(yw);
    tuesday.setUTCDate(tuesday.getUTCDate() + 1);
    return tuesday;
}

export function formatIsoWeekTuesdayDate(
    yw: YearWeek,
    locale?: string | string[],
): string {
    return isoWeekTuesday(yw).toLocaleDateString(locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
    });
}

export function compareYearWeek(a: YearWeek, b: YearWeek): number {
    if (a.year !== b.year) return a.year - b.year;
    return a.week - b.week;
}

export function addWeeks(yw: YearWeek, weeks: number): YearWeek {
    const d = isoWeekToDate(yw);
    d.setUTCDate(d.getUTCDate() + weeks * 7);
    return getISOWeek(d);
}

export function weeksInRange(start: YearWeek, end: YearWeek): YearWeek[] {
    if (compareYearWeek(start, end) > 0) return [];
    const out: YearWeek[] = [];
    let cur = { ...start };
    for (let guard = 0; guard < 600; guard += 1) {
        out.push({ ...cur });
        if (compareYearWeek(cur, end) === 0) break;
        cur = addWeeks(cur, 1);
    }
    return out;
}

export function weekSpanInclusive(start: YearWeek, end: YearWeek): number {
    return weeksInRange(start, end).length || 1;
}

export function indexOfYearWeek(weeks: YearWeek[], yw: YearWeek): number {
    return weeks.findIndex((w) => w.year === yw.year && w.week === yw.week);
}

export function yearWeekKey(yw: YearWeek): string {
    return `${yw.year}-W${String(yw.week).padStart(2, '0')}`;
}

export function clampYearWeekToBand(
    yw: YearWeek,
    bandStart: YearWeek,
    bandEnd: YearWeek
): YearWeek {
    if (compareYearWeek(yw, bandStart) < 0) return { ...bandStart };
    if (compareYearWeek(yw, bandEnd) > 0) return { ...bandEnd };
    return { ...yw };
}
