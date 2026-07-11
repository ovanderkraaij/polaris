const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');

const { MockRedmineRepository } = require('./repository');
const { getPlanningItemsForEpic } = require('./planning');
const { createMockTracker } = require('./adapter');
const { resetTracker, getTracker } = require('../index');
const {
    validateFrDescription,
    referenceDescriptionImportExport,
} = require('../../../data/mock-redmine/fr-description');

const SEED_DIR = path.resolve(__dirname, '../../../data/mock-redmine');

function loadSeed() {
    const read = (f) => JSON.parse(fs.readFileSync(path.join(SEED_DIR, f), 'utf8'));
    return {
        issues: read('issues.json'),
        relations: read('relations.json'),
        timeEntries: read('time-entries.json'),
    };
}

/** Minimal in-memory epic for FR/Issue dedupe rules (not tied to product seed). */
function planningRulesFixture() {
    return {
        issues: [
            { id: 900, tracker: 'epic', subject: 'Fixture epic', status: 'open', parentId: null },
            { id: 9001, tracker: 'featureRequest', subject: 'Open FR', status: 'new', parentId: 900, businessValue: 5 },
            { id: 9002, tracker: 'featureRequest', subject: 'Implemented FR', status: 'approved', parentId: 900, businessValue: 9 },
            { id: 9003, tracker: 'featureRequest', subject: 'Rejected FR', status: 'rejected', parentId: 900, businessValue: 1 },
            { id: 9004, tracker: 'issue', subject: 'Implements 9002', status: 'in_progress', parentId: 900, businessValue: 9 },
            { id: 9005, tracker: 'issue', subject: 'Direct issue', status: 'new', parentId: 900, businessValue: 7 },
        ],
        relations: [{ fromId: 9002, toId: 9004, type: 'implements' }],
        timeEntries: [],
    };
}

describe('getPlanningItemsForEpic', () => {
    /** @type {MockRedmineRepository} */
    let repo;

    beforeEach(() => {
        repo = new MockRedmineRepository(loadSeed());
    });

    it('returns empty for unknown or non-epic id', () => {
        assert.deepEqual(getPlanningItemsForEpic(repo, 999), []);
        assert.deepEqual(getPlanningItemsForEpic(repo, 7101), []);
    });

    it('Epic 801 includes connected platform FRs', () => {
        const items = getPlanningItemsForEpic(repo, 801);
        const frIds = items.filter((i) => i.type === 'featureRequest').map((i) => i.id);
        assert.ok(frIds.includes(8011));
        assert.equal(frIds.length, 2);
    });

    it('Epic 802 includes portfolio FRs', () => {
        const items = getPlanningItemsForEpic(repo, 802);
        const frIds = items.filter((i) => i.type === 'featureRequest').map((i) => i.id);
        assert.ok(frIds.includes(8021));
        assert.ok(frIds.includes(8022));
        assert.equal(frIds.length, 2);
    });

    it('sorts by business value descending on Epic 802', () => {
        const items = getPlanningItemsForEpic(repo, 802);
        for (let i = 1; i < items.length; i++) {
            assert.ok(items[i - 1].businessValue >= items[i].businessValue);
        }
    });

    describe('FR/Issue dedupe rules (fixture)', () => {
        beforeEach(() => {
            repo = new MockRedmineRepository(planningRulesFixture());
        });

        it('hides FR when Issue implements it — shows Issue only', () => {
            const items = getPlanningItemsForEpic(repo, 900);
            assert.equal(items.find((i) => i.id === 9002 && i.type === 'featureRequest'), undefined);
            const issue = items.find((i) => i.id === 9004 && i.type === 'issue');
            assert.ok(issue);
            assert.equal(issue.linkedFeatureRequestId, 9002);
        });

        it('includes direct Issue without feature request', () => {
            const items = getPlanningItemsForEpic(repo, 900);
            const direct = items.find((i) => i.id === 9005 && i.type === 'issue');
            assert.ok(direct);
            assert.equal(direct.linkedFeatureRequestId, undefined);
        });

        it('excludes rejected FR by default', () => {
            const items = getPlanningItemsForEpic(repo, 900);
            assert.equal(items.find((i) => i.id === 9003), undefined);
        });

        it('can include rejected FRs when includeExcludedFr is true', () => {
            const items = getPlanningItemsForEpic(repo, 900, { includeExcludedFr: true });
            assert.ok(items.find((i) => i.id === 9003));
        });
    });
});

describe('createMockTracker', () => {
    beforeEach(() => {
        resetTracker();
        process.env.TRACKER_PROVIDER = 'mock';
    });

    it('getTracker returns mock provider', () => {
        const t = getTracker();
        assert.equal(t.provider, 'mock');
    });

    it('getEpic returns planning items for Epic 802', async () => {
        const t = createMockTracker(new MockRedmineRepository(loadSeed()));
        const epic = await t.getEpic(802);
        assert.ok(epic);
        assert.equal(epic.id, 802);
        assert.match(epic.subject, /In-car experience/);
        assert.equal(epic.planningItems.length, 2);
    });

    it('updatePlanningItemValue updates FR', async () => {
        const t = createMockTracker(new MockRedmineRepository(loadSeed()));
        const r1 = await t.updatePlanningItemValue('featureRequest', 8021, 5);
        assert.equal(r1.success, true);
        const items = await t.getPlanningItemsForEpic(802);
        assert.equal(items.find((i) => i.id === 8021).businessValue, 5);
    });

    it('updatePlanningItemStoryPoints updates FR only', async () => {
        const repo = new MockRedmineRepository(loadSeed());
        const t = createMockTracker(repo);
        const ok = await t.updatePlanningItemStoryPoints(8021, 8);
        assert.equal(ok.success, true);
        assert.equal(repo.findById(8021).storyPoints, 8);
    });

    it('getPlanningItemsForEpic includes storyPoints on FR rows', async () => {
        const repo = new MockRedmineRepository(loadSeed());
        const t = createMockTracker(repo);
        await t.updatePlanningItemStoryPoints(8021, 13);
        const items = await t.getPlanningItemsForEpic(802, { refresh: true });
        const fr = items.find((i) => i.id === 8021);
        assert.equal(fr?.storyPoints, 13);
    });

    it('getEpicEffort returns zero when no time entries', async () => {
        const t = createMockTracker(new MockRedmineRepository(loadSeed()));
        const effort = await t.getEpicEffort(801);
        assert.ok(effort);
        assert.equal(effort.totalHours, 0);
        assert.equal(effort.byIssue.length, 0);
    });

    it('seed feature requests use standard description sections', () => {
        const { issues } = loadSeed();
        const frs = issues.filter((i) => i.tracker === 'featureRequest');
        assert.ok(frs.length > 0);
        for (const fr of frs) {
            const check = validateFrDescription(fr.description || '');
            assert.equal(
                check.ok,
                true,
                `FR #${fr.id} missing: ${check.missing.join(', ')}`
            );
        }
        const reference = issues.find((i) => i.id === 8011);
        assert.ok(reference);
        assert.equal(reference.description, referenceDescriptionImportExport());
    });
});

describe('easyredmine stub', () => {
    it('throws TRACKER_NOT_CONFIGURED', async () => {
        const { createEasyRedmineTracker } = require('../easyredmine');
        const t = createEasyRedmineTracker();
        await assert.rejects(() => t.getEpic(1), /TRACKER_NOT_CONFIGURED|not configured/i);
    });
});
