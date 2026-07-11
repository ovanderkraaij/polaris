#!/usr/bin/env node
/**
 * Rebuild roadmaps.json from live Portfolio epics + FRs (recovery after accidental empty save).
 *
 * Usage (from backend/):
 *   NODE_ENV=development node scripts/rebuild-roadmaps-from-redmine.js --write
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

require('dotenv-flow').config({ path: path.resolve(__dirname, '..'), silent: true });

const { getTracker } = require('../integrations/tracker');
const { featureRequestToLegacyBO } = require('../integrations/tracker/mappers');

const ROADMAPS_PATH = path.resolve(__dirname, '../data/json/roadmaps.json');
const SEED_SHELL = path.resolve(__dirname, '../data/json/roadmaps.seed-with-epic-104.json');

function frToStoredRow(fr, epicId, epicTitle) {
    const bo = featureRequestToLegacyBO(fr, epicId);
    const id = bo.issueKey;
    return {
        issueKey: id,
        id,
        releaseId: '',
        deliveredInRelease: false,
        showOnRoadmap: false,
        rTitle: bo.summary,
        rSummary: bo.summary,
        summary: bo.summary,
        description: bo.description || bo.summary,
        marketValue: bo.marketValue,
        bFrontEnd: 0,
        bBackEnd: 0,
        themes: [],
        drivers: [],
        planningItemType: 'featureRequest',
        initiativeLink: String(epicId),
        initiativeTitle: epicTitle,
    };
}

async function buildInitiative(tracker, epicId) {
    const epic = await tracker.getEpic(epicId);
    if (!epic) return null;

    const frs = await tracker.getFeatureRequestsForEpic(epicId);
    const title = epic.subject || String(epicId);
    const link = String(epicId);
    const businessObjectives = frs.map((fr) => frToStoredRow(fr, link, title));
    const planningItems = frs.map((fr) => ({
        type: 'featureRequest',
        id: fr.id,
        epicId: Number(epicId),
        title: fr.subject,
        businessValue: Number(fr.businessValue) || 0,
        status: fr.status || '',
    }));

    return {
        createdAt: new Date().toISOString(),
        id: crypto.randomUUID(),
        type: 'initiative',
        title,
        trackerTitle: title,
        trackerStatus: epic.status || 'new',
        trackerType: 'Epic',
        jiraTitle: title,
        jiraStatus: epic.status || 'new',
        jiraType: 'Epic',
        link,
        candidate: false,
        description: epic.description || '',
        marketValue: {},
        domains: [],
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
        teams: [],
        themes: Array.isArray(epic.themes) ? [...epic.themes] : [],
        revenue: 0,
        commercial: false,
        pitch: '',
        bc: '',
        dependency_visible: false,
        dependencies: [],
        businessObjectives,
        businessObjectivesFetched: true,
        tickets: [],
        ticketsFetched: true,
        linkedBOs: [],
        deliveredInRelease: true,
        tags: epic.tags || epic.labels || [],
        labels: epic.tags || epic.labels || [],
        labelsFetched: false,
        drives: [],
        trackerUpdatedOn: epic.updatedOn || null,
        planningItems,
        planningItemsFetched: true,
    };
}

async function main() {
    const write = process.argv.includes('--write');
    const tracker = getTracker();

    const shell = JSON.parse(fs.readFileSync(SEED_SHELL, 'utf8'));
    const data = {
        releases: (shell.releases || []).map((r) => ({
            ...r,
            initiatives: [],
        })),
        resources: shell.resources || [],
        teams: shell.teams || [],
        resourcePlans: shell.resourcePlans || [],
        productManagers: shell.productManagers || [],
        labels: shell.labels || { items: [], lastUpdate: new Date(0).toISOString() },
    };

    const portfolio = await tracker.getPortfolioEpicsAndFeatureRequests();
    const release27 = data.releases.find((r) => r.title === '2.7') || data.releases[0];
    if (!release27) {
        throw new Error('No release column in seed shell');
    }

    for (const epic of portfolio.epics) {
        const initiative = await buildInitiative(tracker, epic.id);
        if (initiative) {
            release27.initiatives.push(initiative);
            console.log(
                `  Epic ${epic.id}: ${initiative.title} (${initiative.businessObjectives.length} FRs)`
            );
        }
    }

    console.log(
        `\nBuilt ${release27.initiatives.length} epics in release "${release27.title}" (${data.releases.length} release columns).`
    );

    if (!write) {
        console.log('\nDry run — pass --write to save', ROADMAPS_PATH);
        return;
    }

    if (fs.existsSync(ROADMAPS_PATH)) {
        fs.copyFileSync(ROADMAPS_PATH, `${ROADMAPS_PATH}.wiped-${Date.now()}.json`);
    }
    fs.writeFileSync(ROADMAPS_PATH, JSON.stringify(data, null, 2), 'utf8');
    console.log('Wrote', ROADMAPS_PATH);
}

main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
});
