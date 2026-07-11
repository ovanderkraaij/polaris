const { isEpicCreateEnabled } = require('./epicCreate');

/**
 * True when FR has no Epic link custom field (detached Portfolio intake).
 * Legacy mock rows with parentId only are excluded — production uses Epic link CF.
 * @param {{ tracker?: string, epicLinkId?: number|null, parentId?: number|null }} fr
 */
function isUnlinkedPortfolioFr(fr) {
    if (fr?.tracker !== 'featureRequest') return false;
    const epicLink = Number(fr.epicLinkId);
    if (Number.isFinite(epicLink) && epicLink > 0) return false;
    if (fr.parentId != null && fr.parentId !== '') return false;
    return true;
}

/**
 * @param {{ businessValue?: number|null, updatedOn?: string, id?: number }} a
 * @param {{ businessValue?: number|null, updatedOn?: string, id?: number }} b
 */
function compareUnlinkedFrs(a, b) {
    const bvA =
        a.businessValue != null && Number.isFinite(Number(a.businessValue))
            ? Number(a.businessValue)
            : -1;
    const bvB =
        b.businessValue != null && Number.isFinite(Number(b.businessValue))
            ? Number(b.businessValue)
            : -1;
    if (bvB !== bvA) return bvB - bvA;

    const tA = a.updatedOn ? Date.parse(String(a.updatedOn)) : 0;
    const tB = b.updatedOn ? Date.parse(String(b.updatedOn)) : 0;
    if (tB !== tA) return tB - tA;

    return Number(a.id || 0) - Number(b.id || 0);
}

/**
 * @param {import('./types').TrackerIssue[]} featureRequests
 */
function buildUnlinkedFeatureRequestRows(featureRequests) {
    return (featureRequests || [])
        .filter(isUnlinkedPortfolioFr)
        .map((fr) => {
            const subject = String(fr.subject || '').trim();
            const description = String(fr.description || '').trim();
            return {
                id: fr.id,
                subject,
                status: fr.status || '',
                businessValue: fr.businessValue ?? null,
                updatedOn: fr.updatedOn || null,
                descriptionPreview:
                    description.length > 160 ? `${description.slice(0, 157)}…` : description,
            };
        })
        .sort(compareUnlinkedFrs);
}

/**
 * @param {{ getUnlinkedPortfolioFeatureRequests?: () => Promise<{ featureRequests?: any[], projectId?: number, projectName?: string }>, getPortfolioEpicsAndFeatureRequests?: () => Promise<{ featureRequests?: any[], projectId?: number, projectName?: string }> }} tracker
 */
async function getUnlinkedPortfolioFeatureRequests(tracker) {
    let featureRequests = [];
    let projectId = null;
    let projectName = 'Portfolio';

    if (typeof tracker.getUnlinkedPortfolioFeatureRequests === 'function') {
        const data = await tracker.getUnlinkedPortfolioFeatureRequests();
        featureRequests = data.featureRequests || [];
        projectId = data.projectId ?? null;
        projectName = data.projectName || projectName;
    } else if (typeof tracker.getPortfolioEpicsAndFeatureRequests === 'function') {
        const data = await tracker.getPortfolioEpicsAndFeatureRequests();
        featureRequests = data.featureRequests || [];
        projectId = data.projectId ?? null;
        projectName = data.projectName || projectName;
    } else {
        const err = new Error('Tracker does not support portfolio feature requests');
        err.code = 'TRACKER_NOT_CONFIGURED';
        throw err;
    }

    const items = buildUnlinkedFeatureRequestRows(featureRequests || []);

    return {
        projectId: projectId ?? null,
        projectName: projectName ?? 'Portfolio',
        provider: tracker.provider,
        canLink: isEpicCreateEnabled(),
        featureRequests: items,
        meta: {
            total: items.length,
            generatedAt: new Date().toISOString(),
        },
    };
}

module.exports = {
    isUnlinkedPortfolioFr,
    compareUnlinkedFrs,
    buildUnlinkedFeatureRequestRows,
    getUnlinkedPortfolioFeatureRequests,
};
