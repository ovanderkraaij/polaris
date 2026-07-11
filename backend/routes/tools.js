const express = require('express');
const { getTracker } = require('../integrations/tracker');
const { isEpicCreateEnabled } = require('../integrations/tracker/epicCreate');
const {
    listPortfolioTemplates,
    resolvePortfolioTemplate,
} = require('../tools/portfolioTemplates');
const {
    MAX_FEATURE_REQUEST_INPUT_CHARS,
    FR_CRITERIA_KEYS,
    FR_HTML_SECTION_MARKERS,
    FR_HTML_TEMPLATE_EXAMPLE,
    validateFrDescriptionHtml,
    validateFeatureRequestSubmit,
} = require('../integrations/tracker/featureRequestTemplate');
const { analyzeFeatureRequestDraft } = require('../integrations/tracker/featureRequestAi');

const router = express.Router();

function handleTrackerError(res, err) {
    if (err?.code === 'TRACKER_NOT_CONFIGURED') {
        return res.status(503).json({ error: err.message, code: err.code });
    }
    if (err?.code === 'REDMINE_READONLY') {
        return res.status(403).json({ error: err.message, code: err.code });
    }
    console.error('[tools]', err);
    return res.status(500).json({ error: err?.message || 'Tracker error' });
}

router.get('/tools/features/criteria', (_req, res) => {
    res.json({
        maxInputChars: MAX_FEATURE_REQUEST_INPUT_CHARS,
        criteriaKeys: FR_CRITERIA_KEYS,
        sectionMarkers: FR_HTML_SECTION_MARKERS,
        templateExample: FR_HTML_TEMPLATE_EXAMPLE,
    });
});

router.get('/tools/features/epics', async (_req, res) => {
    try {
        const tracker = getTracker();
        if (typeof tracker.getPortfolioEpicsAndFeatureRequests !== 'function') {
            return res.status(503).json({ error: 'NOT_SUPPORTED' });
        }
        const { epics } = await tracker.getPortfolioEpicsAndFeatureRequests();
        const rows = (epics || [])
            .map((e) => ({
                id: Number(e.id),
                subject: String(e.subject || e.id),
            }))
            .filter((e) => Number.isFinite(e.id))
            .sort((a, b) => a.subject.localeCompare(b.subject));
        res.json({ epics: rows });
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

router.post('/tools/features/validate', (req, res) => {
    const { subject, descriptionHtml } = req.body || {};
    const result = validateFeatureRequestSubmit({ subject, descriptionHtml });
    res.json(result);
});

router.post('/tools/features/analyze', async (req, res) => {
    try {
        const rawText = String(req.body?.rawText || '');
        if (rawText.length > MAX_FEATURE_REQUEST_INPUT_CHARS) {
            return res.status(400).json({
                error: 'INPUT_TOO_LONG',
                maxChars: MAX_FEATURE_REQUEST_INPUT_CHARS,
            });
        }
        const result = await analyzeFeatureRequestDraft(rawText);
        if (!result.success) {
            const status = result.error === 'INPUT_TOO_LONG' ? 400 : 400;
            return res.status(status).json(result);
        }
        res.json(result);
    } catch (err) {
        if (err.code === 'OPENAI_NOT_CONFIGURED') {
            return res.status(503).json({ error: err.code, message: err.message });
        }
        if (
            err.code === 'OPENAI_ERROR' ||
            err.code === 'OPENAI_PARSE_ERROR' ||
            err.code === 'OPENAI_TIMEOUT' ||
            err.code === 'OPENAI_EMPTY_RESPONSE'
        ) {
            return res.status(502).json({
                error: err.code,
                message: err.message,
            });
        }
        console.error('[tools/features/analyze]', err);
        res.status(500).json({ error: 'ANALYZE_FAILED', message: err.message });
    }
});

router.post('/tools/features/submit', async (req, res) => {
    try {
        if (!isEpicCreateEnabled()) {
            return res.status(403).json({ error: 'WRITE_NOT_ALLOWED' });
        }

        const { subject, descriptionHtml, epicId } = req.body || {};
        const title = String(subject || '').trim();
        const body = String(descriptionHtml || '').trim();
        if (!title) {
            return res.status(400).json({ error: 'MISSING_SUBJECT', message: 'Subject is required.' });
        }
        if (!body) {
            return res.status(400).json({
                error: 'MISSING_DESCRIPTION',
                message: 'Description is required.',
            });
        }

        const validation = validateFeatureRequestSubmit({ subject: title, descriptionHtml: body });

        const tracker = getTracker();
        if (typeof tracker.createPortfolioFeatureRequest !== 'function') {
            return res.status(503).json({ error: 'NOT_SUPPORTED' });
        }

        const epicLinkId =
            epicId != null && String(epicId).trim() !== ''
                ? Number(epicId)
                : null;
        if (epicLinkId != null && !Number.isFinite(epicLinkId)) {
            return res.status(400).json({ error: 'INVALID_EPIC_ID' });
        }

        const created = await tracker.createPortfolioFeatureRequest({
            subject: title,
            descriptionHtml: body,
            epicId: epicLinkId,
        });

        if (!created.success) {
            const status =
                created.error === 'REDMINE_READONLY' || created.error === 'WRITE_NOT_ALLOWED'
                    ? 403
                    : created.error === 'EPIC_NOT_FOUND' || created.error === 'NOT_EPIC'
                      ? 422
                      : 500;
            return res.status(status).json(created);
        }

        return res.status(201).json({
            success: true,
            id: created.id,
            epicLinked: !!epicLinkId,
            redmineUrl: created.redmineUrl || null,
            warnings: validation.ok ? [] : validation.errors,
            qualityOk: validation.ok,
        });
    } catch (err) {
        return handleTrackerError(res, err);
    }
});

router.get('/tools/templates', (_req, res) => {
    try {
        res.json({ templates: listPortfolioTemplates() });
    } catch (err) {
        console.error('[tools/templates]', err);
        res.status(500).json({ error: 'TEMPLATES_UNAVAILABLE' });
    }
});

router.get('/tools/templates/:id/download', (req, res) => {
    try {
        const resolved = resolvePortfolioTemplate(String(req.params.id || ''));
        if (!resolved) {
            return res.status(404).json({ error: 'TEMPLATE_NOT_FOUND' });
        }
        res.setHeader('Content-Type', resolved.mimeType);
        res.setHeader(
            'Content-Disposition',
            `attachment; filename="${resolved.downloadName}"`
        );
        res.sendFile(resolved.filePath);
    } catch (err) {
        console.error('[tools/templates/download]', err);
        res.status(500).json({ error: 'DOWNLOAD_FAILED' });
    }
});

module.exports = router;
