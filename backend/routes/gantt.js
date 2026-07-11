const express = require('express');
const { getTracker } = require('../integrations/tracker');
const {
    buildReleaseBands,
    versionDueDateByTitle,
} = require('../integrations/tracker/ganttSchedule');
const { normalizeVersionName } = require('../integrations/tracker/easyredmine/milestones');

const router = express.Router();

const PORTFOLIO_PROJECT_ID = Number(process.env.REDMINE_PORTFOLIO_PROJECT_ID || 381);

router.post('/gantt/release-bands', async (req, res) => {
    try {
        const titles = Array.isArray(req.body?.releaseTitles)
            ? req.body.releaseTitles.map((t) => String(t || '').trim()).filter(Boolean)
            : [];

        if (!titles.length) {
            return res.status(400).json({ error: 'releaseTitles array is required' });
        }

        const tracker = getTracker();
        let dueDateByTitle = new Map();

        if (tracker.provider === 'easyredmine' && typeof tracker.ping === 'function') {
            try {
                const { createReadonlyRedmineClient } = require('../integrations/tracker/easyredmine/client');
                const client = createReadonlyRedmineClient();
                const raw = await versionDueDateByTitle(client, PORTFOLIO_PROJECT_ID);
                dueDateByTitle = raw;
            } catch (err) {
                console.warn('[gantt] Redmine version lookup failed:', err.message);
            }
        }

        const schedule = buildReleaseBands(titles, dueDateByTitle);

        const releases = schedule.releases.map((band, index) => ({
            index,
            title: band.title,
            startYear: band.start.year,
            startWeek: band.start.week,
            endYear: band.end.year,
            endWeek: band.end.week,
            weeks: band.weeks.map((w) => ({ year: w.year, week: w.week })),
            dueDate: dueDateByTitle.get(normalizeVersionName(band.title)) || null,
        }));

        return res.json({
            provider: tracker.provider,
            chartStartYear: schedule.chartStart.year,
            chartStartWeek: schedule.chartStart.week,
            chartEndYear: schedule.chartEnd.year,
            chartEndWeek: schedule.chartEnd.week,
            chartWeeks: schedule.chartWeeks.map((w) => ({
                year: w.year,
                week: w.week,
                label: `W${w.week}`,
            })),
            releases,
            fallbackBandWeeks: schedule.fallbackBandWeeks,
        });
    } catch (err) {
        console.error('[gantt]', err);
        return res.status(500).json({ error: err.message || 'Gantt schedule failed' });
    }
});

module.exports = router;
