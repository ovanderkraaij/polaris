const { normalizeVersionName, ensureVersionIndex } = require('./easyredmine/milestones');
const {
    getISOWeek,
    addWeeks,
    weeksInRange,
    compareYearWeek,
} = require('./isoWeek');

const FALLBACK_BAND_WEEKS = 10;
/** Last release column is capped at this many weeks (inclusive). */
const LAST_RELEASE_MAX_WEEKS = 12;

/**
 * @param {Map<string, number>} versionByName normalized name -> id
 * @param {import('./easyredmine/client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 * @param {number} projectId
 */
async function versionDueDateByTitle(client, projectId) {
    const index = await ensureVersionIndex(client, projectId);
    const versions = await client.listProjectVersions(projectId);
    const byName = new Map();
    for (const v of versions) {
        const name = normalizeVersionName(v.name);
        if (name && v.due_date) {
            byName.set(name, String(v.due_date));
        }
    }
    return byName;
}

/**
 * Build contiguous release bands from ordered release titles.
 * @param {string[]} releaseTitles roadmap release column titles in order
 * @param {Map<string, string>} dueDateByTitle normalized title -> YYYY-MM-DD
 * @param {Date} [now]
 */
function buildReleaseBands(releaseTitles, dueDateByTitle, now = new Date()) {
    const today = getISOWeek(now);
    /** @type {Array<{ title: string, start: import('./isoWeek').YearWeek, end: import('./isoWeek').YearWeek, weeks: import('./isoWeek').YearWeek[] }>} */
    const bands = [];

    let prevEnd = null;

    for (let i = 0; i < releaseTitles.length; i++) {
        const title = String(releaseTitles[i] || '').trim();
        const key = normalizeVersionName(title);

        const start =
            i === 0 ? today : addWeeks(/** @type {import('./isoWeek').YearWeek} */ (prevEnd), 1);

        let end;
        const dueStr = key ? dueDateByTitle.get(key) : null;
        if (dueStr) {
            end = getISOWeek(new Date(dueStr));
        } else {
            end = addWeeks(start, FALLBACK_BAND_WEEKS - 1);
        }

        if (compareYearWeek(end, start) < 0) {
            end = addWeeks(start, FALLBACK_BAND_WEEKS - 1);
        }

        if (i === releaseTitles.length - 1) {
            const maxEnd = addWeeks(start, LAST_RELEASE_MAX_WEEKS - 1);
            if (compareYearWeek(end, maxEnd) > 0) {
                end = maxEnd;
            }
        }

        bands.push({
            title,
            start,
            end,
            weeks: weeksInRange(start, end),
        });
        prevEnd = end;
    }

    let chartStart = today;
    let chartEnd = today;
    if (bands.length) {
        chartStart = bands[0].start;
        chartEnd = bands[bands.length - 1].end;
    }

    return {
        chartStart,
        chartEnd,
        chartWeeks: weeksInRange(chartStart, chartEnd),
        releases: bands,
        fallbackBandWeeks: FALLBACK_BAND_WEEKS,
        lastReleaseMaxWeeks: LAST_RELEASE_MAX_WEEKS,
    };
}

module.exports = {
    buildReleaseBands,
    versionDueDateByTitle,
    FALLBACK_BAND_WEEKS,
    LAST_RELEASE_MAX_WEEKS,
};
