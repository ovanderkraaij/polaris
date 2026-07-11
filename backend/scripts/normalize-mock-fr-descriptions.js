#!/usr/bin/env node
/**
 * Rewrite all mock featureRequest descriptions to the standard FR template.
 *
 * Usage (from backend/):
 *   node scripts/normalize-mock-fr-descriptions.js          # dry-run counts
 *   node scripts/normalize-mock-fr-descriptions.js --write  # update issues.json
 */
const fs = require('fs');
const path = require('path');
const {
    buildFrDescription,
    validateFrDescription,
} = require('../data/mock-redmine/fr-description');

const ISSUES_PATH = path.resolve(__dirname, '../data/mock-redmine/issues.json');

function main() {
    const write = process.argv.includes('--write');
    const issues = JSON.parse(fs.readFileSync(ISSUES_PATH, 'utf8'));
    const epicById = new Map(
        issues.filter((i) => i.tracker === 'epic').map((e) => [e.id, e])
    );

    let updated = 0;
    const failures = [];

    for (const issue of issues) {
        if (issue.tracker !== 'featureRequest') continue;

        const epic = epicById.get(issue.parentId) || null;
        const oneLiner = firstSentence(issue.description) || issue.subject;
        const description = buildFrDescription({
            id: issue.id,
            subject: issue.subject,
            oneLiner,
            epic,
            labels: issue.labels || [],
            businessValue: issue.businessValue,
            status: issue.status,
        });

        const check = validateFrDescription(description);
        if (!check.ok) {
            failures.push({ id: issue.id, missing: check.missing });
        }

        if (issue.description !== description) {
            issue.description = description;
            updated++;
        }
    }

    console.log(`Feature requests: ${issues.filter((i) => i.tracker === 'featureRequest').length}`);
    console.log(`Descriptions ${write ? 'written' : 'would update'}: ${updated}`);

    if (failures.length) {
        console.error('Validation failures:', failures);
        process.exit(1);
    }

    if (write) {
        fs.writeFileSync(ISSUES_PATH, `${JSON.stringify(issues, null, 2)}\n`, 'utf8');
        console.log('Updated', ISSUES_PATH);
    } else {
        console.log('Dry run — pass --write to save issues.json');
    }
}

function firstSentence(text) {
    if (!text) return '';
    const plain = String(text).replace(/\s+/g, ' ').trim();
    const cut = plain.split(/(?<=[.!?])\s+/)[0];
    return cut.length > 280 ? `${cut.slice(0, 277)}…` : cut;
}

main();
