const fs = require('fs');
const path = require('path');
const { countPlacedEpicsInRoadmapState } = require('../repos/roadmapInventory');

const ROADMAPS_PATH = path.join(__dirname, '../data/json/roadmaps.json');
const BACKUP_PATH = `${ROADMAPS_PATH}.bak`;

function loadSnapshotFromDisk() {
    if (!fs.existsSync(ROADMAPS_PATH)) {
        return {
            releases: [],
            resourcePlans: [],
            teams: [],
            resources: [],
            productManagers: [],
            labels: { items: [], lastUpdate: new Date(0).toISOString() },
        };
    }
    const raw = fs.readFileSync(ROADMAPS_PATH, 'utf8');
    return JSON.parse(raw);
}

function saveSnapshotToDisk(state) {
    const incomingPlaced = countPlacedEpicsInRoadmapState(state);
    if (fs.existsSync(ROADMAPS_PATH)) {
        try {
            const existing = JSON.parse(fs.readFileSync(ROADMAPS_PATH, 'utf8'));
            const existingPlaced = countPlacedEpicsInRoadmapState(existing);
            if (existingPlaced > 0 && incomingPlaced === 0) {
                console.warn(
                    `[collab] Refused snapshot save: would wipe ${existingPlaced} placed epic(s) from roadmaps.json`,
                );
                return false;
            }
        } catch {
            /* proceed if existing file is unreadable */
        }
    }

    fs.mkdirSync(path.dirname(ROADMAPS_PATH), { recursive: true });
    if (fs.existsSync(ROADMAPS_PATH)) {
        fs.copyFileSync(ROADMAPS_PATH, BACKUP_PATH);
    }
    fs.writeFileSync(ROADMAPS_PATH, JSON.stringify(state, null, 2), 'utf8');
    return true;
}

function cloneState(state) {
    return JSON.parse(JSON.stringify(state));
}

module.exports = {
    ROADMAPS_PATH,
    loadSnapshotFromDisk,
    saveSnapshotToDisk,
    cloneState,
};
