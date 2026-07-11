const fs = require('fs');
const path = require('path');
const { validateFrDescription } = require('../../../data/mock-redmine/fr-description');

const DATA_DIR = path.resolve(__dirname, '../../../data/mock-redmine');
const STRICT_FR_DESCRIPTIONS =
    (process.env.MOCK_STRICT_FR_DESCRIPTIONS || '').toLowerCase() === 'true';

/**
 * In-memory mock Redmine store loaded from JSON seed files.
 */
class MockRedmineRepository {
    /**
     * @param {{ issues?: import('../types').TrackerIssue[], relations?: import('../types').IssueRelation[], timeEntries?: import('../types').TimeEntry[] }} [initial]
     */
    constructor(initial) {
        if (initial) {
            this.issues = structuredClone(initial.issues || []);
            this.relations = structuredClone(initial.relations || []);
            this.timeEntries = structuredClone(initial.timeEntries || []);
        } else {
            this.reloadFromDisk();
        }
    }

    reloadFromDisk() {
        this.issues = loadJson('issues.json');
        this.relations = loadJson('relations.json');
        this.timeEntries = loadJson('time-entries.json');
        assertSeedFeatureRequestDescriptions(this.issues);
    }

    /** @param {number|string} id */
    findById(id) {
        const n = Number(id);
        return this.issues.find((i) => i.id === n) || null;
    }

    /** @param {number|string} epicId */
    childrenOf(epicId) {
        const n = Number(epicId);
        return this.issues.filter((i) => i.parentId === n);
    }

    /** @param {import('../types').TrackerKind} tracker */
    findByTracker(tracker) {
        return this.issues.filter((i) => i.tracker === tracker);
    }

    /** Relations where fromId matches */
    relationsFrom(fromId) {
        const n = Number(fromId);
        return this.relations.filter((r) => r.fromId === n);
    }

    /** Relations where toId matches */
    relationsTo(toId) {
        const n = Number(toId);
        return this.relations.filter((r) => r.toId === n);
    }

    /**
     * FR/featureRequest ids under epic that implement an issue (toId).
     * @param {number} epicId
     * @returns {Map<number, number>} frId -> issueId
     */
    implementationMapForEpic(epicId) {
        const epicChildren = this.childrenOf(epicId);
        const frIds = new Set(
            epicChildren.filter((i) => i.tracker === 'featureRequest').map((i) => i.id)
        );
        const map = new Map();
        for (const rel of this.relations) {
            if (rel.type !== 'implements') continue;
            if (!frIds.has(rel.fromId)) continue;
            map.set(rel.fromId, rel.toId);
        }
        return map;
    }

    /** @param {number} issueId */
    timeHoursForIssue(issueId) {
        const n = Number(issueId);
        return this.timeEntries
            .filter((t) => t.issueId === n)
            .reduce((sum, t) => sum + (Number(t.hours) || 0), 0);
    }

    /**
     * @param {number} id
     * @param {Partial<import('../types').TrackerIssue>} patch
     */
    updateIssue(id, patch) {
        const n = Number(id);
        const idx = this.issues.findIndex((i) => i.id === n);
        if (idx === -1) return null;
        this.issues[idx] = { ...this.issues[idx], ...patch };
        return this.issues[idx];
    }

    /** @returns {number} */
    nextIssueId() {
        const max = this.issues.reduce((m, i) => Math.max(m, Number(i.id) || 0), 0);
        return max + 1;
    }

    /**
     * @param {import('../types').TrackerIssue} issue
     * @returns {import('../types').TrackerIssue}
     */
    addIssue(issue) {
        this.issues.push(issue);
        return issue;
    }

    /**
     * Reset to seed files (for tests).
     */
    reset() {
        this.reloadFromDisk();
    }
}

function loadJson(filename) {
    const filePath = path.join(DATA_DIR, filename);
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
}

/** @param {import('../types').TrackerIssue[]} issues */
function assertSeedFeatureRequestDescriptions(issues) {
    const problems = [];
    for (const issue of issues) {
        if (issue.tracker !== 'featureRequest') continue;
        const { ok, missing } = validateFrDescription(issue.description || '');
        if (!ok) {
            problems.push({ id: issue.id, subject: issue.subject, missing });
        }
    }
    if (!problems.length) return;

    const msg = `Mock feature requests missing required description sections: ${problems
        .map((p) => `#${p.id} (${p.missing.join(', ')})`)
        .join('; ')}. Run: npm run mock:normalize-fr-descriptions -- --write`;

    if (STRICT_FR_DESCRIPTIONS) {
        throw new Error(msg);
    }
    console.warn(`[mock-redmine] ${msg}`);
}

/** Singleton for app runtime */
let _defaultRepo = null;

function getDefaultRepository() {
    if (!_defaultRepo) {
        _defaultRepo = new MockRedmineRepository();
    }
    return _defaultRepo;
}

/** @param {MockRedmineRepository} repo */
function setDefaultRepository(repo) {
    _defaultRepo = repo;
}

module.exports = {
    MockRedmineRepository,
    getDefaultRepository,
    setDefaultRepository,
    DATA_DIR,
};
