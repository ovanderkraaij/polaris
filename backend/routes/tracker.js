const express = require('express');
const { getTracker } = require('../integrations/tracker');
const { getPortfolioBacklog } = require('../integrations/tracker/portfolioBacklog');
const { getUnlinkedPortfolioFeatureRequests } = require('../integrations/tracker/unlinkedFeatureRequests');
const initiativesRepo = require('../repos/initiativesRepo');
const {
    planningItemToLegacyBO,
    featureRequestToLegacyBO,
    epicToLegacyIssueFetch,
    issueToLegacyTicket,
    effortToLegacySpend,
    EFFORT_CACHE_VERSION,
    issueKey,
} = require('../integrations/tracker/mappers');
const {
    isEpicCreateEnabled,
    canCreateEpicRole,
    getRequestRole,
} = require('../integrations/tracker/epicCreate');
const config = require('../config/auth');
const { requireRole } = require('../lib/auth/enforce');

function isEffortCacheCurrent(timeSpent) {
    return Number(timeSpent?.meta?.effortCacheVersion) >= EFFORT_CACHE_VERSION;
}

const router = express.Router();

function parseEpicId(raw) {
    const n = Number(raw);
    return Number.isFinite(n) ? n : raw;
}

function handleTrackerError(res, err) {
    if (err?.code === 'TRACKER_NOT_CONFIGURED') {
        return res.status(503).json({ error: err.message, code: err.code });
    }
    if (err?.code === 'REDMINE_READONLY') {
        return res.status(403).json({ error: err.message, code: err.code });
    }
    console.error('[tracker]', err);
    return res.status(500).json({ error: err?.message || 'Tracker error' });
}

/** Tracker write capabilities for UI (e.g. Create Epic button). */
router.get('/tracker/capabilities', async (req, res) => {
    try {
        const tracker = getTracker();
        const canCreateEpic =
            isEpicCreateEnabled() && typeof tracker.createPortfolioEpic === 'function';
        return res.json({
            provider: tracker.provider,
            canCreateEpic,
        });
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

/** Read-only connectivity check (Easy Redmine GET /users/current.json). */
router.get('/tracker/ping', async (req, res) => {
    try {
        const tracker = getTracker();
        if (typeof tracker.ping !== 'function') {
            return res.json({
                ok: true,
                provider: tracker.provider,
                message: 'Local mock tracker — no remote API',
            });
        }
        const result = await tracker.ping();
        return res.json(result);
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

async function serveEpicEffort(req, res, epicId) {
    const key = issueKey(epicId);
    const preferCache = String(req.query.preferCache ?? '1') === '1';
    const refresh = String(req.query.refresh ?? '0') === '1';

    if (!refresh && preferCache) {
        const initiative = await initiativesRepo.findByKey(key);
        if (initiative?.timeSpent && isEffortCacheCurrent(initiative.timeSpent)) {
            const cached = initiative.timeSpent;
            return res.json({
                piKey: key,
                piSummary: initiative.trackerTitle || initiative.title || key,
                totalSeconds: cached.totalSeconds,
                spendSeconds: cached.buckets,
                included: cached.included,
                meta: {
                    ...cached.meta,
                    source: 'cache',
                    cachedAt: cached.meta?.finishedAt || Date.now(),
                },
            });
        }
    }

    const tracker = getTracker();
    const effort = await tracker.getEpicEffort(epicId);
    if (!effort) return res.status(404).json({ error: 'EPIC_NOT_FOUND' });

    const legacy = effortToLegacySpend(key, effort);
    await initiativesRepo.upsertTimeSpent(
        key,
        {
            totalSeconds: legacy.totalSeconds,
            buckets: legacy.spendSeconds,
            included: legacy.included,
            meta: legacy.meta,
        },
        { trackerTitle: legacy.piSummary, spent: legacy.totalSeconds }
    );

    return res.json({
        ...legacy,
        meta: { ...legacy.meta, source: 'computed', cachedAt: Date.now() },
    });
}

// ─── Portfolio backlog (EasyRedmine tab) ─────────────────────────────────────

router.get('/tracker/portfolio/backlog', async (req, res) => {
    try {
        const tracker = getTracker();
        const backlog = await getPortfolioBacklog(tracker);
        return res.json(backlog);
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

/** Portfolio FRs with empty Epic link CF (intake / not yet under an umbrella). */
router.get('/tracker/portfolio/unlinked-feature-requests', async (req, res) => {
    try {
        const tracker = getTracker();
        const data = await getUnlinkedPortfolioFeatureRequests(tracker);
        return res.json(data);
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

// ─── Epic & planning ─────────────────────────────────────────────────────────

/** Create Portfolio epic in Redmine (or mock), then optional themes/programs. */
router.post('/tracker/epics', requireRole(config, ['admin', 'pm', 'po']), async (req, res) => {
    try {
        // Under enforcement, requireRole above already guaranteed a session role
        // in the allowed set (401 unauth / 403 wrong role) — the spoofable
        // x-roadmap-role header is ignored. Dormant (file/ldap) keeps today's
        // header-based check unchanged.
        if (!config.enforcementActive()) {
            const role = getRequestRole(req);
            if (!canCreateEpicRole(role)) {
                return res.status(403).json({
                    error: 'FORBIDDEN',
                    message: 'PM or admin role required to create epics.',
                });
            }
        }

        const { title, description, themes, programs, featureRequestIds } = req.body || {};
        const subject = String(title || '').trim();
        const body = String(description || '').trim();
        if (!subject) return res.status(400).json({ error: 'MISSING_TITLE' });
        if (!body) return res.status(400).json({ error: 'MISSING_DESCRIPTION' });

        const tracker = getTracker();
        if (typeof tracker.createPortfolioEpic !== 'function') {
            return res.status(503).json({ error: 'NOT_SUPPORTED' });
        }

        const created = await tracker.createPortfolioEpic({
            title: subject,
            description: body,
        });
        if (!created.success) {
            const status =
                created.error === 'REDMINE_READONLY' || created.error === 'WRITE_NOT_ALLOWED'
                    ? 403
                    : 500;
            return res.status(status).json(created);
        }

        const epicId = created.id;
        const warnings = [];

        if (Array.isArray(themes) && themes.length && tracker.updateEpicThemes) {
            const r = await tracker.updateEpicThemes(epicId, themes);
            if (!r.success) warnings.push({ field: 'themes', error: r.error });
        }
        if (Array.isArray(programs) && programs.length && tracker.updateEpicPrograms) {
            const r = await tracker.updateEpicPrograms(epicId, programs);
            if (!r.success) warnings.push({ field: 'programs', error: r.error });
        }

        const frIds = Array.isArray(featureRequestIds)
            ? featureRequestIds.map(Number).filter(Number.isFinite)
            : [];

        let linkedFeatureRequestIds = [];
        if (frIds.length && typeof tracker.linkFeatureRequestsToEpic === 'function') {
            const linkResult = await tracker.linkFeatureRequestsToEpic(epicId, frIds);
            if (!linkResult.success) {
                return res.status(linkResult.error === 'REDMINE_READONLY' ? 403 : 500).json({
                    ...linkResult,
                    epicId,
                    message:
                        'Epic was created but linking feature requests failed. Link them manually in Redmine.',
                });
            }
            linkedFeatureRequestIds = linkResult.linked || [];
            if (linkResult.errors?.length) {
                warnings.push({
                    field: 'featureRequests',
                    error: 'PARTIAL_LINK',
                    details: linkResult.errors,
                });
            }
        }

        return res.status(201).json({
            success: true,
            id: epicId,
            epicId,
            linkedFeatureRequestIds,
            warnings,
        });
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

router.get('/tracker/epic/:id', async (req, res) => {
    try {
        const epicId = parseEpicId(req.params.id);
        const tracker = getTracker();
        const epic = await tracker.getEpic(epicId);
        if (!epic) {
            return res.status(404).json({
                error: 'EPIC_NOT_FOUND',
                message: 'Epic no longer exists in the tracker.',
            });
        }
        res.json(epic);
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

/** Add-to-roadmap fetch (legacy Jira issue shape) */
router.get('/tracker/issue/:key', async (req, res) => {
    try {
        const epicId = parseEpicId(req.params.key);
        const tracker = getTracker();
        const epic = await tracker.getEpic(epicId);
        if (!epic) {
            return res.status(422).json({
                key: req.params.key,
                allowed: false,
                error: 'UNSUPPORTED_ISSUETYPE',
                issuetype: 'unknown',
                message: 'Only Epic tickets can be added to the roadmap.',
            });
        }
        const featureRequests = await tracker.getFeatureRequestsForEpic(epicId);
        res.json(epicToLegacyIssueFetch(epic, epicId, featureRequests));
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

router.get('/tracker/epic/:id/planning-items', async (req, res) => {
    try {
        const epicId = parseEpicId(req.params.id);
        const includeExcludedFr = String(req.query.includeExcludedFr || '') === '1';
        const refresh = String(req.query.refresh || '') === '1';
        const tracker = getTracker();
        const items = await tracker.getPlanningItemsForEpic(epicId, { includeExcludedFr, refresh });
        res.json({
            epicId: Number(epicId),
            planningItems: items,
            legacy: items.map((item) => planningItemToLegacyBO(item, epicId)),
        });
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

router.get('/tracker/epic/:id/feature-requests', async (req, res) => {
    try {
        const epicId = parseEpicId(req.params.id);
        const tracker = getTracker();
        const frs = await tracker.getFeatureRequestsForEpic(epicId);
        res.json(frs.map((fr) => featureRequestToLegacyBO(fr, epicId)));
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

/** Clear Epic link CF on FRs still pointing at a deleted epic (returns them to intake). */
router.post('/tracker/epic/:id/unlink-feature-requests', async (req, res) => {
    try {
        const epicId = parseEpicId(req.params.id);
        const tracker = getTracker();
        if (typeof tracker.unlinkFeatureRequestsFromEpic !== 'function') {
            return res.status(503).json({ error: 'NOT_SUPPORTED' });
        }
        const result = await tracker.unlinkFeatureRequestsFromEpic(epicId);
        if (!result.success) {
            const status =
                result.error === 'REDMINE_READONLY' || result.error === 'WRITE_NOT_ALLOWED'
                    ? 403
                    : 500;
            return res.status(status).json(result);
        }
        return res.json(result);
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

/** Legacy alias */
router.get('/tracker/linked-business-objectives/:key', async (req, res) => {
    try {
        const epicId = parseEpicId(req.params.key);
        const tracker = getTracker();
        const frs = await tracker.getFeatureRequestsForEpic(epicId);
        res.json(frs.map((fr) => featureRequestToLegacyBO(fr, epicId)));
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

router.post('/tracker/epics/planning-items/bulk', async (req, res) => {
    try {
        const { epicIds } = req.body || {};
        if (!Array.isArray(epicIds) || epicIds.length === 0) {
            return res.status(400).json({ error: 'epicIds must be a non-empty array' });
        }
        const tracker = getTracker();
        const results = await tracker.bulkPlanningItems(epicIds.map(Number));
        res.json({ results });
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

/** Legacy bulk BO refresh */
router.post('/tracker/epics/feature-requests/bulk', async (req, res) => {
    try {
        const { issueKeys, epicIds } = req.body || {};
        const keys = epicIds || issueKeys;
        if (!Array.isArray(keys) || keys.length === 0) {
            return res.status(400).json({ error: 'issueKeys or epicIds required' });
        }
        const tracker = getTracker();
        const results = [];
        for (const key of keys) {
            const epicId = parseEpicId(key);
            const frs = await tracker.getFeatureRequestsForEpic(epicId);
            for (const fr of frs) {
                results.push({
                    ...featureRequestToLegacyBO(fr, epicId),
                    initiative: issueKey(epicId),
                });
            }
        }
        res.json({ results });
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

router.post('/tracker/bulk-business-objectives', async (req, res) => {
    try {
        const { issueKeys } = req.body || {};
        if (!Array.isArray(issueKeys) || issueKeys.length === 0) {
            return res.status(400).json({ error: 'issueKeys must be a non-empty array' });
        }
        const tracker = getTracker();
        const results = [];
        for (const key of issueKeys) {
            const epicId = parseEpicId(key);
            const frs = await tracker.getFeatureRequestsForEpic(epicId);
            for (const fr of frs) {
                results.push({
                    ...featureRequestToLegacyBO(fr, epicId),
                    initiative: issueKey(epicId),
                });
            }
        }
        res.json({ results });
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

// ─── Planning item mutations ─────────────────────────────────────────────────

router.patch('/tracker/planning-items/:type/:id/value', async (req, res) => {
    try {
        const { type, id } = req.params;
        const value = Number(req.body?.value);
        if (!['featureRequest', 'issue'].includes(type)) {
            return res.status(400).json({ error: 'type must be featureRequest or issue' });
        }
        if (!Number.isFinite(value)) {
            return res.status(400).json({ error: 'numeric value is required' });
        }
        const tracker = getTracker();
        const result = await tracker.updatePlanningItemValue(type, id, value);
        res.status(result.success ? 200 : 400).json(result);
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

router.post('/tracker/update-bo-value', async (req, res) => {
    try {
        const { issueKey, value } = req.body || {};
        if (issueKey == null || typeof value !== 'number') {
            return res.status(400).json({ error: 'issueKey and numeric value are required' });
        }
        const tracker = getTracker();
        const result = await tracker.updatePlanningItemValueByKey(issueKey, value);
        res.status(result.success ? 200 : 400).json(result);
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

router.post('/tracker/update-fr-story-points', async (req, res) => {
    try {
        const { issueKey, value } = req.body || {};
        if (issueKey == null || typeof value !== 'number') {
            return res.status(400).json({ error: 'issueKey and numeric value are required' });
        }
        const tracker = getTracker();
        if (typeof tracker.updatePlanningItemStoryPoints !== 'function') {
            return res.status(501).json({ error: 'Story points write not supported for this provider' });
        }
        const result = await tracker.updatePlanningItemStoryPoints(issueKey, value);
        res.status(result.success ? 200 : 400).json(result);
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

/** FR milestone (target version) from Polaris release column title. */
router.post('/tracker/update-fr-milestone', async (req, res) => {
    try {
        const { issueKey, releaseTitle } = req.body || {};
        if (issueKey == null || !String(releaseTitle || '').trim()) {
            return res.status(400).json({
                error: 'issueKey and releaseTitle are required',
            });
        }
        const tracker = getTracker();
        if (typeof tracker.updateFeatureRequestMilestone !== 'function') {
            return res.status(501).json({ error: 'FR milestone write not supported for this provider' });
        }
        const result = await tracker.updateFeatureRequestMilestone(issueKey, releaseTitle);
        res.status(result.success ? 200 : 400).json(result);
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

/** Epic commercial themes (Polaris → Redmine Theme CF). */
router.patch('/tracker/epic/:id/themes', async (req, res) => {
    try {
        const epicId = parseEpicId(req.params.id);
        const themes = Array.isArray(req.body?.themes)
            ? req.body.themes.map(String).filter(Boolean)
            : [];
        const tracker = getTracker();
        if (typeof tracker.updateEpicThemes !== 'function') {
            return res.status(501).json({ error: 'Epic theme write not supported for this provider' });
        }
        const result = await tracker.updateEpicThemes(epicId, themes);
        res.status(result.success ? 200 : 400).json(result);
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

/** Epic programs (roadmap program domains → Redmine Program CF). */
router.patch('/tracker/epic/:id/programs', async (req, res) => {
    try {
        const epicId = parseEpicId(req.params.id);
        const programs = Array.isArray(req.body?.programs)
            ? req.body.programs.map(String).filter(Boolean)
            : [];
        const tracker = getTracker();
        if (typeof tracker.updateEpicPrograms !== 'function') {
            return res.status(501).json({ error: 'Epic program write not supported for this provider' });
        }
        const result = await tracker.updateEpicPrograms(epicId, programs);
        res.status(result.success ? 200 : 400).json(result);
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

/** Epic market value total (Polaris calculator → Redmine Market value CF). */
router.patch('/tracker/epic/:id/market-value', async (req, res) => {
    try {
        const epicId = parseEpicId(req.params.id);
        const total = Number(req.body?.total);
        if (!Number.isFinite(total)) {
            return res.status(400).json({ error: 'numeric total is required' });
        }
        const tracker = getTracker();
        if (typeof tracker.updateEpicMarketValue !== 'function') {
            return res.status(501).json({ error: 'Epic market value write not supported for this provider' });
        }
        const result = await tracker.updateEpicMarketValue(epicId, total);
        res.status(result.success ? 200 : 400).json(result);
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

router.patch('/tracker/issues/:id/summary', async (req, res) => {
    try {
        const { summary } = req.body || {};
        const tracker = getTracker();
        const result = await tracker.updateIssueSummary(req.params.id, summary);
        res.status(result.success ? 200 : 400).json(result);
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

router.post('/tracker/update-summary', async (req, res) => {
    try {
        const { issueKey, summary } = req.body || {};
        const tracker = getTracker();
        const result = await tracker.updateIssueSummary(issueKey, summary);
        res.status(result.success ? 200 : 400).json(result);
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

// ─── Children & execution ────────────────────────────────────────────────────

router.get('/tracker/epic/:id/children', async (req, res) => {
    try {
        const epicId = parseEpicId(req.params.id);
        const tracker = getTracker();
        const issues = await tracker.getChildrenOfEpic(epicId);
        res.json(issues.map((i) => issueToLegacyTicket(i, epicId)));
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

router.get('/tracker/children/:key', async (req, res) => {
    try {
        const epicId = parseEpicId(req.params.key);
        const tracker = getTracker();
        const issues = await tracker.getChildrenOfEpic(epicId);
        res.json(issues.map((i) => issueToLegacyTicket(i, epicId)));
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

router.get('/tracker/epic/:id/execution-items', async (req, res) => {
    try {
        const epicId = parseEpicId(req.params.id);
        const tracker = getTracker();
        const items = await tracker.getExecutionItems(epicId);
        res.json(items.map((i) => issueToLegacyTicket(i, epicId)));
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

router.get('/tracker/reading-package/:epicId/epics', async (req, res) => {
    try {
        const epicId = parseEpicId(req.params.epicId);
        const tracker = getTracker();
        const items = await tracker.getExecutionItems(epicId);
        res.json(items.map((i) => issueToLegacyTicket(i, epicId)));
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

// ─── Effort ──────────────────────────────────────────────────────────────────

router.get('/tracker/epic/:id/effort', async (req, res) => {
    try {
        return await serveEpicEffort(req, res, parseEpicId(req.params.id));
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

router.get('/tracker/pi/:key/spend', async (req, res) => {
    try {
        return await serveEpicEffort(req, res, parseEpicId(req.params.key));
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

// ─── Labels, users, teams ────────────────────────────────────────────────────

router.post('/tracker/issues/labels/bulk', async (req, res) => {
    try {
        const { issueKeys } = req.body || {};
        if (!Array.isArray(issueKeys) || issueKeys.length === 0) {
            return res.status(400).json({ error: 'issueKeys must be a non-empty array' });
        }
        const tracker = getTracker();
        const results = await tracker.getBulkLabels(issueKeys);
        res.json({ results });
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

router.post('/tracker/bulk-issue-labels', async (req, res) => {
    try {
        const { issueKeys } = req.body || {};
        if (!Array.isArray(issueKeys) || issueKeys.length === 0) {
            return res.status(400).json({ error: 'issueKeys must be a non-empty array' });
        }
        const tracker = getTracker();
        const results = await tracker.getBulkLabels(issueKeys);
        res.json({ results });
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

router.get('/tracker/drivers', async (_req, res) => {
    res.json([]);
});

module.exports = router;
