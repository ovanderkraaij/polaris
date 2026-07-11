const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { getISOWeek, addWeeks, weeksInRange, weekSpanInclusive } = require('./isoWeek');
const { buildReleaseBands } = require('./ganttSchedule');

describe('isoWeek', () => {
    it('getISOWeek returns ISO week for a date', () => {
        const yw = getISOWeek(new Date('2026-06-05'));
        assert.equal(yw.year, 2026);
        assert.ok(yw.week >= 1 && yw.week <= 53);
    });

    it('addWeeks crosses year boundary', () => {
        const start = { year: 2025, week: 52 };
        const next = addWeeks(start, 1);
        assert.equal(next.year, 2026);
        assert.equal(next.week, 1);
    });

    it('weeksInRange is inclusive', () => {
        const seq = weeksInRange({ year: 2026, week: 10 }, { year: 2026, week: 12 });
        assert.equal(seq.length, 3);
    });
});

describe('ganttSchedule/buildReleaseBands', () => {
    it('chains releases with next start week after previous end', () => {
        const due = new Map([
            ['2.7', '2026-08-09'],
            ['2.8', '2026-12-01'],
        ]);
        const bands = buildReleaseBands(['2.7', '2.8'], due, new Date('2026-06-05'));
        assert.equal(bands.releases.length, 2);
        const r0end = bands.releases[0].end;
        const r1start = bands.releases[1].start;
        const expectedStart = addWeeks(r0end, 1);
        assert.equal(r1start.year, expectedStart.year);
        assert.equal(r1start.week, expectedStart.week);
    });

    it('uses +10 week fallback when due date missing', () => {
        const bands = buildReleaseBands(['9.9'], new Map(), new Date('2026-06-05'));
        assert.equal(bands.releases.length, 1);
        assert.equal(
            weekSpanInclusive(bands.releases[0].start, bands.releases[0].end),
            10
        );
    });

    it('caps the last release band to 12 weeks when due date is farther out', () => {
        const due = new Map([['3.0', '2028-06-01']]);
        const bands = buildReleaseBands(['2.7', '3.0'], due, new Date('2026-06-05'));
        const last = bands.releases[bands.releases.length - 1];
        assert.equal(weekSpanInclusive(last.start, last.end), 12);
    });
});
