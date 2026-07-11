/** Whether Portfolio epic creation is enabled for the current tracker config. */
function isEpicCreateEnabled() {
    const provider = (process.env.TRACKER_PROVIDER || 'mock').toLowerCase().trim();
    if (provider === 'mock') return true;
    return (process.env.REDMINE_ALLOW_WRITE || '').toLowerCase() === 'true';
}

/** Roles allowed to create epics (mirrors Planning menu bar visibility). */
function canCreateEpicRole(role) {
    const r = String(role || '').toLowerCase().trim();
    return ['admin', 'pm', 'po', 'product'].includes(r);
}

function getRequestRole(req) {
    return String(req.headers['x-roadmap-role'] || '').trim();
}

/** Wrap plain text as a single Redmine HTML paragraph. */
function wrapEpicDescription(text) {
    const escaped = String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\r\n/g, '\n')
        .replace(/\n/g, '<br/>');
    return `<p>${escaped}</p>`;
}

module.exports = {
    isEpicCreateEnabled,
    canCreateEpicRole,
    getRequestRole,
    wrapEpicDescription,
};
