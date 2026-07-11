#!/usr/bin/env node
/**
 * Validate roadmap/sample JSON (criteria + prose descriptions).
 * Usage: node scripts/roadmap-validate.js [path-to-file-or-dir]
 */
const fs = require('fs');
const path = require('path');
const {
    validateEpic,
    validateFeatureRequest,
} = require('../roadmap/roadmapCopy');

const DEFAULT_ROOT = path.resolve(__dirname, '../../roadmap/sample');

function collectJsonFiles(root) {
    const stat = fs.statSync(root);
    if (stat.isFile() && root.endsWith('.json')) return [root];
    const out = [];
    for (const name of fs.readdirSync(root)) {
        const full = path.join(root, name);
        const s = fs.statSync(full);
        if (s.isDirectory()) out.push(...collectJsonFiles(full));
        else if (name.endsWith('.json')) out.push(full);
    }
    return out;
}

function validateFile(filePath) {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const rel = path.relative(process.cwd(), filePath);
    const isFr = filePath.includes(`${path.sep}feature-requests${path.sep}`);
    const result = isFr ? validateFeatureRequest(raw) : validateEpic(raw);
    return { rel, ...result, kind: isFr ? 'feature-request' : 'epic' };
}

function main() {
    const root = process.argv[2]
        ? path.resolve(process.cwd(), process.argv[2])
        : DEFAULT_ROOT;

    if (!fs.existsSync(root)) {
        console.error('Not found:', root);
        process.exit(1);
    }

    const files = collectJsonFiles(root);
    if (!files.length) {
        console.log('No JSON files under', root);
        process.exit(0);
    }

    let failed = 0;
    for (const file of files) {
        const r = validateFile(file);
        if (r.ok) {
            const tag = r.kind === 'feature-request' && r.readyForReview ? ' · ready for review' : '';
            console.log(`✓ ${r.rel}${tag}`);
        } else {
            failed += 1;
            console.log(`✗ ${r.rel}`);
            for (const e of r.errors) console.log(`    - ${e}`);
        }
    }

    console.log(`\n${files.length} file(s), ${failed} failed`);
    process.exit(failed ? 1 : 0);
}

main();
