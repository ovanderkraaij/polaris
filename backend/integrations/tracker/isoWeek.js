/**
 * ISO 8601 week calendar (Monday = start of week).
 */

/** @typedef {{ year: number, week: number }} YearWeek */

/**
 * @param {Date} date
 * @returns {YearWeek}
 */
function getISOWeek(date) {
    const d = new Date(
        Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
    );
    d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
    return { year: d.getUTCFullYear(), week };
}

/**
 * Monday of the given ISO week.
 * @param {YearWeek} yw
 */
function isoWeekToDate(yw) {
    const jan4 = new Date(Date.UTC(yw.year, 0, 4));
    const day = jan4.getUTCDay() || 7;
    const mondayWeek1 = new Date(jan4);
    mondayWeek1.setUTCDate(jan4.getUTCDate() - day + 1);
    const monday = new Date(mondayWeek1);
    monday.setUTCDate(mondayWeek1.getUTCDate() + (yw.week - 1) * 7);
    return monday;
}

/**
 * @param {YearWeek} a
 * @param {YearWeek} b
 * @returns {number} negative if a < b
 */
function compareYearWeek(a, b) {
    if (a.year !== b.year) return a.year - b.year;
    return a.week - b.week;
}

/**
 * @param {YearWeek} yw
 * @param {number} weeks positive = forward
 * @returns {YearWeek}
 */
function addWeeks(yw, weeks) {
    const d = isoWeekToDate(yw);
    d.setUTCDate(d.getUTCDate() + weeks * 7);
    return getISOWeek(d);
}

/**
 * Inclusive week sequence from start to end.
 * @param {YearWeek} start
 * @param {YearWeek} end
 * @returns {YearWeek[]}
 */
function weeksInRange(start, end) {
    if (compareYearWeek(start, end) > 0) return [];
    const out = [];
    let cur = { ...start };
    for (let guard = 0; guard < 600; guard += 1) {
        out.push({ ...cur });
        if (compareYearWeek(cur, end) === 0) break;
        cur = addWeeks(cur, 1);
    }
    return out;
}

/**
 * @param {YearWeek[]} weeks
 * @param {YearWeek} yw
 * @returns {number} -1 if not found
 */
function indexOfYearWeek(weeks, yw) {
    return weeks.findIndex(
        (w) => w.year === yw.year && w.week === yw.week
    );
}

/**
 * Week span length (inclusive).
 * @param {YearWeek} start
 * @param {YearWeek} end
 */
function weekSpanInclusive(start, end) {
    const seq = weeksInRange(start, end);
    return seq.length || 1;
}

module.exports = {
    getISOWeek,
    isoWeekToDate,
    compareYearWeek,
    addWeeks,
    weeksInRange,
    indexOfYearWeek,
    weekSpanInclusive,
};
