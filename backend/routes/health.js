const express = require('express');
const { getTracker } = require('../integrations/tracker');
const { isEpicCreateEnabled } = require('../integrations/tracker/epicCreate');

// OIDC cutover preflight signal (no secrets): disabled when not the active
// provider, ready once discovery has succeeded, degraded while enabled but not
// yet ready (discovery pending/failed).
function oidcHealth(config, oidcClient) {
    if (!config.isOidcEnabled()) return 'disabled';
    return oidcClient && oidcClient.oidcReady() ? 'ready' : 'degraded';
}

/**
 * GET /api/ health, mounted under /api.
 * @param {object} deps.config      frozen auth config
 * @param {object} deps.oidcClient  the oidcClient wrapper (or a fake)
 */
function createHealthRouter({ config, oidcClient }) {
    const router = express.Router();

    router.get('/', (req, res) => {
        let tracker = { provider: process.env.TRACKER_PROVIDER || 'mock' };
        try {
            const t = getTracker();
            tracker = {
                provider: t.provider,
                canCreateEpic:
                    isEpicCreateEnabled() && typeof t.createPortfolioEpic === 'function',
            };
        } catch (e) {
            tracker = { provider: tracker.provider, error: e.message };
        }

        res.json({
            message: 'Backend is up',
            env: process.env.NODE_ENV || 'unknown',
            tracker,
            oidc: oidcHealth(config, oidcClient),
        });
    });

    return router;
}

module.exports = { createHealthRouter, oidcHealth };
