#!/usr/bin/env node
/**
 * Build fictional demo roadmaps.json (default: automotive sample under roadmap/sample/).
 * Usage: node backend/scripts/build-generic-roadmaps-seed.js
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'backend/data/json/roadmaps.json');

/** Demo catalog — 2 epics × 2 FRs on one release. */
const EPIC_IDS = {
    'connected-ev-platform': 801,
    'incar-experience-refresh': 802,
};

const FR_IDS = {
    'fleet-battery-health-dashboard': 8011,
    'scheduled-ota-firmware-updates': 8012,
    'voice-control-climate-navigation': 8021,
    'wireless-smartphone-mirroring': 8022,
};

const RELEASE_TITLE = '2026.1';

/** @param {string} text */
function proseToHtml(text) {
    if (!text || typeof text !== 'string') return '';
    return text
        .split(/\n\n+/)
        .map((block) => block.trim())
        .filter(Boolean)
        .map((block) => {
            const inner = block
                .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
                .replace(/\*([^*]+)\*/g, '<strong>$1</strong>');
            return `<p>${inner}</p>`;
        })
        .join('');
}

/** @param {string} rel */
function readJson(rel) {
    return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
}

/** @param {object} fr @param {number} epicId @param {string} epicTitle */
function makeBusinessObjective(fr, epicId, epicTitle) {
    const id = String(fr._id);
    return {
        issueKey: id,
        id,
        releaseId: '',
        deliveredInRelease: false,
        showOnRoadmap: true,
        rTitle: fr.subject,
        rSummary: fr.subject,
        summary: fr.subject,
        description: proseToHtml(fr.description),
        marketValue: Number(fr.businessValue || 0),
        storyPoints: 0,
        bFrontEnd: 0,
        bBackEnd: 0,
        themes: [],
        drivers: [],
        planningItemType: 'featureRequest',
        initiativeLink: String(epicId),
        initiativeTitle: epicTitle,
        fixedVersionName: RELEASE_TITLE,
    };
}

/** @param {object} fr @param {number} epicId */
function makePlanningItem(fr, epicId) {
    return {
        type: 'featureRequest',
        id: fr._id,
        epicId,
        title: fr.subject,
        businessValue: Number(fr.businessValue || 0),
        storyPoints: 0,
        status: fr.status || 'new',
    };
}

/** @param {object} epic @param {object[]} frs */
function makeInitiative(epic, frs) {
    const epicId = epic._id;
    const title = epic.subject;
    const now = new Date().toISOString();
    return {
        createdAt: now,
        id: crypto.randomUUID(),
        type: 'initiative',
        title,
        trackerTitle: title,
        trackerStatus: 'new',
        trackerType: 'Epic',
        jiraTitle: title,
        jiraStatus: 'new',
        jiraType: 'Epic',
        link: String(epicId),
        candidate: false,
        description: proseToHtml(epic.description),
        marketValue: {
            total: frs.reduce((sum, fr) => sum + Number(fr.businessValue || 0), 0) * 10,
            breakdown: {
                evidence_importance: 3,
                product_impact: 3,
                organization_importance: 3,
                buying: 1,
                using: 1,
                vision: 1,
                competition: 1,
                strategic_pin_override: 0,
            },
        },
        domains: epic.roadmap?.program ? [epic.roadmap.program] : [],
        status: 0,
        statusIndex: 0,
        kanban: '',
        plan: '',
        assignee: '',
        resources: [],
        drivers: [],
        productManagers: [],
        budget: 0,
        budgetId: '',
        budgetIndex: 0,
        spent: 0,
        remaining: 0,
        effort: 0,
        bFrontEnd: 0,
        bBackEnd: 0,
        teams: ['vehicle-platform'],
        themes: epic.roadmap?.theme ? [epic.roadmap.theme] : [],
        revenue: 0,
        commercial: false,
        pitch: '',
        bc: '',
        dependency_visible: false,
        dependencies: [],
        businessObjectives: frs.map((fr) => makeBusinessObjective(fr, epicId, title)),
        businessObjectivesFetched: true,
        tickets: [],
        ticketsFetched: true,
        linkedBOs: [],
        deliveredInRelease: true,
        tags: epic.labels || [],
        labels: epic.labels || [],
        labelsFetched: true,
        drives: [],
        trackerUpdatedOn: now,
        planningItems: frs.map((fr) => makePlanningItem(fr, epicId)),
        planningItemsFetched: true,
    };
}

/** @param {string} slug */
function loadEpic(slug) {
    const epic = readJson(`roadmap/sample/epics/${slug}.json`);
    epic._id = EPIC_IDS[slug];
    return epic;
}

/** @param {string} slug */
function loadFr(slug) {
    const fr = readJson(`roadmap/sample/feature-requests/${slug}.json`);
    fr._id = FR_IDS[slug];
    return fr;
}

function main() {
    const epicEv = loadEpic('connected-ev-platform');
    const frEv1 = loadFr('fleet-battery-health-dashboard');
    const frEv2 = loadFr('scheduled-ota-firmware-updates');

    const epicCabin = loadEpic('incar-experience-refresh');
    const frCabin1 = loadFr('voice-control-climate-navigation');
    const frCabin2 = loadFr('wireless-smartphone-mirroring');

    const data = {
        releases: [
            {
                id: 'demo-release-automotive',
                title: RELEASE_TITLE,
                initiatives: [
                    makeInitiative(epicEv, [frEv1, frEv2]),
                    makeInitiative(epicCabin, [frCabin1, frCabin2]),
                ],
            },
        ],
        productManagers: ['RIYA', 'MARC'],
        labels: {
            items: [],
            lastUpdate: '1970-01-01T00:00:00.000Z',
        },
    };

    fs.writeFileSync(OUT, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
    console.log('Wrote', path.relative(ROOT, OUT));
    console.log(
        '  releases:',
        data.releases.length,
        '| epics:',
        data.releases.reduce((n, r) => n + r.initiatives.length, 0),
    );
}

main();
