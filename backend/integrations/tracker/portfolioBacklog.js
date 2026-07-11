const { getRoadmapInventoryForPortfolio } = require('../../repos/roadmapInventory');
const { resolveEpicThemes } = require('./epicThemes');

/** Display labels for theme ASC (matches frontend constants/themes.ts). */
const THEME_SORT_LABEL = {
    'vehicle-platform': 'Vehicle platform',
    'in-cabin-experience': 'In-cabin experience',
    'customer-engagement': 'Customer engagement',
    'market-launch': 'Market launch',
};

/**
 * @param {string|undefined|null} raw ISO date from Redmine or mock
 * @returns {number} epoch ms; missing → 0 (sorts oldest last when DESC)
 */
function updatedOnMs(raw) {
    if (!raw) return 0;
    const t = Date.parse(String(raw));
    return Number.isFinite(t) ? t : 0;
}

/**
 * @param {{ updatedOn?: string, updated_on?: string, id?: number }} issue
 * @returns {string}
 */
function resolveUpdatedOn(issue) {
    if (issue.updatedOn) return String(issue.updatedOn);
    if (issue.updated_on) return String(issue.updated_on);
    const id = Number(issue.id) || 0;
    return new Date(Date.UTC(2026, 0, 15) + id * 3600_000).toISOString();
}

/**
 * Real change marker timestamp from tracker payload only.
 * Do not synthesize fallback dates here, otherwise every import looks "changed".
 * @param {{ updatedOn?: string, updated_on?: string }} issue
 * @returns {string}
 */
function resolveTrackerUpdatedOn(issue) {
    if (issue.updatedOn) return String(issue.updatedOn);
    if (issue.updated_on) return String(issue.updated_on);
    return '';
}

function equalsWithMissing(roadmapValue, trackerValue) {
    const a = String(roadmapValue || '').trim();
    const b = String(trackerValue || '').trim();
    if (!a || !b) return true;
    return a === b;
}

/** @param {string[]} themes */
function primaryThemeSortKey(themes) {
    if (!Array.isArray(themes) || themes.length === 0) return '\uffff';
    const labels = themes
        .map((t) => THEME_SORT_LABEL[t] || String(t))
        .sort((a, b) => a.localeCompare(b));
    return labels[0];
}

/**
 * @param {{ themes: string[], updatedOn: string }} a
 * @param {{ themes: string[], updatedOn: string }} b
 */
function compareEpics(a, b) {
    const themeCmp = primaryThemeSortKey(a.themes).localeCompare(
        primaryThemeSortKey(b.themes)
    );
    if (themeCmp !== 0) return themeCmp;
    return updatedOnMs(b.updatedOn) - updatedOnMs(a.updatedOn);
}

/**
 * @param {{ businessValue: number|null, updatedOn: string }} a
 * @param {{ businessValue: number|null, updatedOn: string }} b
 */
/** Epic id for grouping FRs: detached FRs use Epic link CF; legacy uses parentId. */
function resolveFrEpicLinkId(fr) {
    const epicLinkId = Number(fr.epicLinkId);
    if (Number.isFinite(epicLinkId) && epicLinkId > 0) {
        return String(Math.trunc(epicLinkId));
    }
    if (fr.parentId != null && fr.parentId !== '') {
        return String(fr.parentId);
    }
    return null;
}

function compareFeatureRequests(a, b) {
    const bvA = a.businessValue != null && Number.isFinite(Number(a.businessValue))
        ? Number(a.businessValue)
        : -1;
    const bvB = b.businessValue != null && Number.isFinite(Number(b.businessValue))
        ? Number(b.businessValue)
        : -1;
    if (bvB !== bvA) return bvB - bvA;
    return updatedOnMs(b.updatedOn) - updatedOnMs(a.updatedOn);
}

/**
 * @param {import('./types').TrackerIssue[]} epics
 * @param {import('./types').TrackerIssue[]} featureRequests
 * @param {{
 *   epicLinks: Set<string>,
 *   frKeysByEpic: Map<string, Set<string>>,
 *   themesByEpic: Map<string, string[]>,
 *   epicSignatureById: Map<string, string>,
 *   frSignatureByEpic: Map<string, Map<string, string>>,
 * }} inventory
 */
function buildPortfolioBacklogRows(epics, featureRequests, inventory) {
    const epicSignatureById = inventory.epicSignatureById || new Map();
    const frSignatureByEpic = inventory.frSignatureByEpic || new Map();
    const frByEpic = new Map();
    for (const fr of featureRequests) {
        const epicLinkId = resolveFrEpicLinkId(fr);
        if (!epicLinkId) continue;
        if (!frByEpic.has(epicLinkId)) frByEpic.set(epicLinkId, []);
        frByEpic.get(epicLinkId).push(fr);
    }

    const rows = [];

    for (const epic of epics) {
        const epicId = String(epic.id);
        const roadmapFrKeys = inventory.frKeysByEpic.get(epicId) || new Set();
        const roadmapFrSignature = frSignatureByEpic.get(epicId) || new Map();
        const epicOnRoadmap = inventory.epicLinks.has(epicId);
        const trackerEpicSignature = {
            subject: String(epic.subject || '').trim(),
            description: String(epic.description || '').trim(),
            status: String(epic.status || '').trim().toLowerCase(),
            updatedOn: resolveTrackerUpdatedOn(epic),
        };
        const roadmapEpicSignatureRaw = epicSignatureById.get(epicId);
        const roadmapEpicSignature = roadmapEpicSignatureRaw ? JSON.parse(roadmapEpicSignatureRaw) : null;
        const epicChanged =
            epicOnRoadmap &&
            roadmapEpicSignature != null &&
            (
                roadmapEpicSignature.subject !== trackerEpicSignature.subject ||
                roadmapEpicSignature.description !== trackerEpicSignature.description ||
                !equalsWithMissing(roadmapEpicSignature.status, trackerEpicSignature.status) ||
                !equalsWithMissing(roadmapEpicSignature.updatedOn, trackerEpicSignature.updatedOn)
            );

        const children = (frByEpic.get(epicId) || []).slice();

        const featureRequestRows = children
            .map((fr) => {
                const frId = String(fr.id);
                const onRoadmap = roadmapFrKeys.has(frId);
                const description = String(fr.description || '').trim();
                const trackerFrSignature = {
                    subject: String(fr.subject || '').trim(),
                    description,
                    status: String(fr.status || '').trim().toLowerCase(),
                    businessValue: Number(fr.businessValue || 0),
                    updatedOn: resolveTrackerUpdatedOn(fr),
                };
                const roadmapFrSigRaw = roadmapFrSignature.get(frId);
                const roadmapFrSig = roadmapFrSigRaw ? JSON.parse(roadmapFrSigRaw) : null;
                const changed =
                    onRoadmap &&
                    roadmapFrSig != null &&
                    (
                        roadmapFrSig.subject !== trackerFrSignature.subject ||
                        roadmapFrSig.description !== trackerFrSignature.description ||
                        Number(roadmapFrSig.businessValue || 0) !== Number(trackerFrSignature.businessValue || 0) ||
                        !equalsWithMissing(roadmapFrSig.status, trackerFrSignature.status) ||
                        !equalsWithMissing(roadmapFrSig.updatedOn, trackerFrSignature.updatedOn)
                    );
                return {
                    id: fr.id,
                    subject: fr.subject || '',
                    description,
                    descriptionPreview:
                        description.length > 160
                            ? `${description.slice(0, 157)}…`
                            : description,
                    status: fr.status || '',
                    businessValue: fr.businessValue ?? null,
                    updatedOn: resolveUpdatedOn(fr),
                    onRoadmap,
                    changed,
                };
            })
            .sort(compareFeatureRequests);

        const newFeatureRequestCount = featureRequestRows.filter((fr) => !fr.onRoadmap).length;
        const changedFeatureRequestCount = featureRequestRows.filter((fr) => fr.changed).length;
        const hasNewFeatureRequests = epicOnRoadmap && newFeatureRequestCount > 0;
        const hasChangedFeatureRequests = epicOnRoadmap && changedFeatureRequestCount > 0;
        const hasChanges = epicOnRoadmap && (epicChanged || hasChangedFeatureRequests);
        const importable = !epicOnRoadmap || hasNewFeatureRequests || hasChanges;

        if (!importable) continue;

        const themes = resolveEpicThemes(
            epicId,
            epic,
            inventory.themesByEpic?.get(epicId)
        );

        rows.push({
            id: epic.id,
            subject: epic.subject || '',
            status: epic.status || '',
            labels: epic.tags || epic.labels || [],
            themes,
            updatedOn: resolveUpdatedOn(epic),
            onRoadmap: epicOnRoadmap,
            hasNewFeatureRequests,
            newFeatureRequestCount,
            hasChanges,
            epicChanged,
            changedFeatureRequestCount,
            importable: true,
            importMode: epicOnRoadmap ? 'reimport' : 'initial',
            featureRequests: featureRequestRows,
        });
    }

    rows.sort(compareEpics);
    return rows;
}

/**
 * @param {{ getPortfolioEpicsAndFeatureRequests: () => Promise<{ epics: any[], featureRequests: any[] }> }} tracker
 */
async function getPortfolioBacklog(tracker) {
    if (typeof tracker.getPortfolioEpicsAndFeatureRequests !== 'function') {
        const err = new Error('Tracker does not support portfolio backlog');
        err.code = 'TRACKER_NOT_CONFIGURED';
        throw err;
    }

    const inventory = getRoadmapInventoryForPortfolio();
    const { epics, featureRequests, projectId, projectName } =
        await tracker.getPortfolioEpicsAndFeatureRequests();

    const epicsList = buildPortfolioBacklogRows(epics, featureRequests, inventory);

    return {
        projectId: projectId ?? null,
        projectName: projectName ?? 'Portfolio',
        provider: tracker.provider,
        roadmapEpicCount: inventory.epicLinks.size,
        epics: epicsList,
        meta: {
            totalEpicsInPortfolio: epics.length,
            listedEpics: epicsList.length,
            generatedAt: new Date().toISOString(),
        },
    };
}

module.exports = {
    buildPortfolioBacklogRows,
    resolveFrEpicLinkId,
    getPortfolioBacklog,
    compareEpics,
    compareFeatureRequests,
    primaryThemeSortKey,
    resolveUpdatedOn,
};
