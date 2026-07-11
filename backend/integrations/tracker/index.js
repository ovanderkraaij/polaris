const { createMockTracker } = require('./mock/adapter');
const { createEasyRedmineTracker } = require('./easyredmine');

/** @type {import('./mock/adapter').createMockTracker extends (...args: any) => infer R ? R : never} */
let _cached = null;

/**
 * @returns {ReturnType<typeof createMockTracker>}
 */
function getTracker() {
    if (_cached) return _cached;

    const provider = (process.env.TRACKER_PROVIDER || 'mock').toLowerCase().trim();

    switch (provider) {
        case 'mock':
            _cached = createMockTracker();
            break;
        case 'easyredmine':
        case 'redmine':
            _cached = createEasyRedmineTracker();
            break;
        default:
            throw new Error(
                `Unknown TRACKER_PROVIDER="${provider}". Use "mock" or "easyredmine".`
            );
    }

    return _cached;
}

/** Reset cached adapter (tests). */
function resetTracker() {
    _cached = null;
}

module.exports = {
    getTracker,
    resetTracker,
    createMockTracker,
    createEasyRedmineTracker,
};
