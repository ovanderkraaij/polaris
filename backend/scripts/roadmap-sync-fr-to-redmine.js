#!/usr/bin/env node
/**
 * Update existing Portfolio FRs in Easy Redmine from roadmap/sample JSON
 * (subject + HTML description). Does not create issues.
 *
 * Usage:
 *   REDMINE_ALLOW_WRITE=true REDMINE_READONLY=false \
 *   node scripts/roadmap-sync-fr-to-redmine.js 11276:publish-storycentric-newsroom-to-digital.json \
 *                                              11277:digital-status-visible-from-newsroom-desk.json
 */
const path = require('path');
const fs = require('fs');
const { createReadonlyRedmineClient } = require('../integrations/tracker/easyredmine/client');
const { proseToRedmineHtml } = require('../roadmap/redmineDescription');

const ROADMAP_FR = path.join(__dirname, '..', '..', 'roadmap', 'sample', 'feature-requests');

function assertWrite() {
    if ((process.env.REDMINE_ALLOW_WRITE || '').toLowerCase() !== 'true') {
        throw new Error('Set REDMINE_ALLOW_WRITE=true');
    }
    if ((process.env.REDMINE_READONLY || 'true').toLowerCase() === 'true') {
        throw new Error('Set REDMINE_READONLY=false');
    }
}

function loadFr(basename) {
    const file = path.join(ROADMAP_FR, basename);
    const raw = fs.readFileSync(file, 'utf8');
    return JSON.parse(raw);
}

async function main() {
    const pairs = process.argv.slice(2);
    if (!pairs.length) {
        console.error(
            'Usage: node scripts/roadmap-sync-fr-to-redmine.js <issueId>:<json-filename> [...]'
        );
        process.exit(1);
    }

    assertWrite();
    const client = createReadonlyRedmineClient();

    for (const pair of pairs) {
        const [idRaw, file] = pair.split(':');
        const id = Number(idRaw);
        if (!Number.isFinite(id) || !file) {
            throw new Error(`Invalid pair: ${pair}`);
        }

        const fr = loadFr(file);
        const description = proseToRedmineHtml(fr.description || '');
        const fields = {
            subject: fr.subject,
            description,
        };

        console.log(`Updating #${id} ← ${file}`);
        console.log('  Subject:', fr.subject);
        await client.updateIssue(id, fields);
        console.log(`  ✓ #${id}`);
    }

    console.log('\nDone.');
}

main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
});
