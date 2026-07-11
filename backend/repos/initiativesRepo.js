// repos/initiativesRepo.js — effort cache keyed by Epic id (tracker link)
const fs = require('fs/promises');
const path = require('path');

const FILE = path.join(__dirname, '..', 'data/json', 'pi_effort_cache.json');

async function readFile() {
    try {
        const buf = await fs.readFile(FILE, 'utf8');
        return JSON.parse(buf);
    } catch {
        return { items: {} };
    }
}

async function writeFile(data) {
    await fs.mkdir(path.dirname(FILE), { recursive: true });
    await fs.writeFile(FILE, JSON.stringify(data, null, 2), 'utf8');
}

async function findByKey(key) {
    const db = await readFile();
    const row = db.items[key];
    if (!row) return null;
    const title = row.trackerTitle || row.jiraTitle || key;
    return {
        id: key,
        trackerTitle: title,
        jiraTitle: title,
        title,
        timeSpent: row.timeSpent || null,
        spent:
            typeof row.spent === 'number'
                ? row.spent
                : (row.timeSpent?.totalSeconds ?? 0),
    };
}

/**
 * @param {string} key Epic id string
 * @param {object} timeSpent
 * @param {{ trackerTitle?: string, jiraTitle?: string, spent?: number }} extras
 */
async function upsertTimeSpent(key, timeSpent, extras = {}) {
    const db = await readFile();
    if (!db.items[key]) db.items[key] = {};
    db.items[key].timeSpent = timeSpent;
    const title = extras.trackerTitle || extras.jiraTitle;
    if (title) {
        db.items[key].trackerTitle = title;
        db.items[key].jiraTitle = title;
    }
    if (typeof extras.spent === 'number') db.items[key].spent = extras.spent;
    await writeFile(db);
}

module.exports = { findByKey, upsertTimeSpent };
