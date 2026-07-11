const fs = require('fs');
const path = require('path');

const ROADMAPS_FILE = path.join(__dirname, '../data/json/roadmaps.json');

/**
 * Real roadmap placement (matches importEpicFromTracker / Easy Redmine re-import).
 * Mirror shells and undelivered copies do not count as "on the roadmap".
 * @param {object} pi
 */
function countsTowardRoadmapInventory(pi) {
    if (!pi) return false;
    const epicLink = String(pi.link || '').trim();
    if (!epicLink || pi.candidate) return false;
    if (pi._mirrorShell) return false;
    if (pi.deliveredInRelease !== true) return false;
    return true;
}

/**
 * Build Epic / FR inventory snapshot from roadmap document data.
 * @param {{ releases?: object[] }} data
 */
function buildRoadmapInventoryFromData(data) {
    const epicLinks = new Set();
    const frKeysByEpic = new Map();
    const themesByEpic = new Map();
    const epicSignatureById = new Map();
    const frSignatureByEpic = new Map();

    for (const release of data?.releases || []) {
        for (const pi of release.initiatives || []) {
            if (!countsTowardRoadmapInventory(pi)) continue;

            const epicLink = String(pi.link || '').trim();
            epicLinks.add(epicLink);
            if (!frKeysByEpic.has(epicLink)) {
                frKeysByEpic.set(epicLink, new Set());
            }
            const frSet = frKeysByEpic.get(epicLink);
            if (!frSignatureByEpic.has(epicLink)) {
                frSignatureByEpic.set(epicLink, new Map());
            }
            const frSignatureMap = frSignatureByEpic.get(epicLink);

            const epicSignature = JSON.stringify({
                subject: String(pi.trackerTitle || pi.title || '').trim(),
                description: String(pi.description || '').trim(),
                status: String(pi.trackerStatus || pi.jiraStatus || '').trim().toLowerCase(),
                updatedOn: String(pi.trackerUpdatedOn || '').trim(),
            });
            epicSignatureById.set(epicLink, epicSignature);

            for (const bo of pi.businessObjectives || []) {
                if (!bo?.issueKey) continue;
                const frId = String(bo.issueKey);
                frSet.add(frId);
                frSignatureMap.set(
                    frId,
                    JSON.stringify({
                        subject: String(bo.summary || '').trim(),
                        description: String(bo.description || '').trim(),
                        status: String(bo.status || '').trim().toLowerCase(),
                        businessValue: Number(bo.marketValue || 0),
                        updatedOn: String(bo.updatedOn || '').trim(),
                    }),
                );
            }
            for (const item of pi.planningItems || []) {
                if (item?.id != null) frSet.add(String(item.id));
            }

            const piThemes = Array.isArray(pi.themes)
                ? pi.themes.map((t) => (typeof t === 'string' ? t : t?.value || '')).filter(Boolean)
                : [];
            if (piThemes.length) {
                const existing = themesByEpic.get(epicLink) || [];
                themesByEpic.set(epicLink, [...new Set([...existing, ...piThemes])]);
            }
        }
    }

    return { epicLinks, frKeysByEpic, themesByEpic, epicSignatureById, frSignatureByEpic };
}

/**
 * Snapshot of Epic / FR ids already represented on the roadmap roadmaps (on-disk file).
 */
function getRoadmapInventory() {
    const raw = fs.readFileSync(ROADMAPS_FILE, 'utf8');
    return buildRoadmapInventoryFromData(JSON.parse(raw));
}

/**
 * Prefer live collab room state when available (authoritative for logged-in sessions).
 */
function getRoadmapInventoryForPortfolio() {
    try {
        const { getRoom } = require('../collab/room');
        const room = getRoom();
        if (room?.state?.releases) {
            return buildRoadmapInventoryFromData(room.state);
        }
    } catch {
        /* fall back to file */
    }
    return getRoadmapInventory();
}

/** Count epics placed on the roadmap (non-mirror, delivered). */
function countPlacedEpicsInRoadmapState(data) {
    let n = 0;
    for (const release of data?.releases || []) {
        for (const pi of release.initiatives || []) {
            if (countsTowardRoadmapInventory(pi)) n += 1;
        }
    }
    return n;
}

module.exports = {
    getRoadmapInventory,
    getRoadmapInventoryForPortfolio,
    buildRoadmapInventoryFromData,
    ROADMAPS_FILE,
    countsTowardRoadmapInventory,
    countPlacedEpicsInRoadmapState,
};
