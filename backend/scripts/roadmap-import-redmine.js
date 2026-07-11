#!/usr/bin/env node
/**
 * Import roadmap/sample/*.json → Easy Redmine Portfolio (Epic + child FRs).
 *
 * SAFETY:
 * - Default: DRY RUN (no POST).
 * - Writes require: REDMINE_ALLOW_WRITE=true, --write, --confirm-production
 * - Set REDMINE_READONLY=false only for this command (Polaris app can stay read-only).
 * - Never DELETE. Aborts if matching subject already exists in target project.
 * - Subjects/descriptions taken from JSON as-is (no [POLARIS POC] prefix).
 *
 * Usage (from backend/):
 *   npm run redmine:import-roadmap
 *   npm run redmine:import-roadmap -- --write --confirm-production
 */
const path = require('path');
const fs = require('fs');

require('dotenv-flow').config({ path: path.resolve(__dirname, '..'), silent: true });

const { createReadonlyRedmineClient, normalizeBaseUrl } = require('../integrations/tracker/easyredmine/client');
const {
    validateEpic,
    validateFeatureRequest,
} = require('../roadmap/roadmapCopy');
const { proseToRedmineHtml } = require('../roadmap/redmineDescription');
const {
    THEME_CF_ID,
    buildThemeCustomField,
    expectedThemeLabel,
} = require('../roadmap/redmineThemeField');

const ROADMAP_ROOT = path.resolve(__dirname, '../../roadmap/sample');
const PORTFOLIO_PROJECT_ID = Number(process.env.REDMINE_PORTFOLIO_PROJECT_ID || 381);
const TRACKER_EPIC = Number(process.env.REDMINE_TRACKER_EPIC_ID || 8);
const TRACKER_FR = Number(process.env.REDMINE_TRACKER_FR_ID || 10);
/** Easy Redmine: "new" = 2, "Backlog" = 13 — default intake status for roadmap imports */
const STATUS_NEW = Number(process.env.REDMINE_IMPORT_STATUS_ID || 2);

function parseArgs() {
    const epicIdx = process.argv.indexOf('--epic');
    return {
        write: process.argv.includes('--write'),
        confirm: process.argv.includes('--confirm-production'),
        root: ROADMAP_ROOT,
        epicSlug: epicIdx >= 0 ? process.argv[epicIdx + 1] : null,
    };
}

/** @param {{ epics: object[], featureRequests: object[] }} roadmap */
function filterByEpicSlug(roadmap, epicSlug) {
    if (!epicSlug) return roadmap;
    const epics = roadmap.epics.filter((e) => e.data.slug === epicSlug);
    const featureRequests = roadmap.featureRequests.filter(
        (fr) => fr.data.parentEpicSlug === epicSlug,
    );
    if (!epics.length) {
        throw new Error(`No epic with slug "${epicSlug}" in roadmap/sample/epics/`);
    }
    return { epics, featureRequests };
}

function assertWriteGates({ write, confirm }) {
    if (!write) return 'dry-run';
    const allow = (process.env.REDMINE_ALLOW_WRITE || '').toLowerCase();
    if (allow !== 'true' && allow !== 'yes' && allow !== '1') {
        throw new Error('Refusing write: set REDMINE_ALLOW_WRITE=true for this command only.');
    }
    if (!confirm) {
        throw new Error('Refusing write: pass --confirm-production after reviewing dry-run output.');
    }
    if (isReadonlyEnv()) {
        throw new Error('Refusing write: set REDMINE_READONLY=false for this command only.');
    }
    return 'write';
}

function isReadonlyEnv() {
    return (process.env.REDMINE_READONLY || 'true').toLowerCase() === 'true';
}

function loadJsonFiles(dir) {
    const epicsDir = path.join(dir, 'epics');
    const frDir = path.join(dir, 'feature-requests');
    const epics = fs
        .readdirSync(epicsDir)
        .filter((f) => f.endsWith('.json'))
        .map((f) => {
            const data = JSON.parse(fs.readFileSync(path.join(epicsDir, f), 'utf8'));
            return { file: f, data };
        });
    const featureRequests = fs
        .readdirSync(frDir)
        .filter((f) => f.endsWith('.json'))
        .map((f) => {
            const data = JSON.parse(fs.readFileSync(path.join(frDir, f), 'utf8'));
            return { file: f, data };
        });
    return { epics, featureRequests };
}

function validateRoadmap({ epics, featureRequests }) {
    const errors = [];
    const epicSlugs = new Set();
    for (const { file, data } of epics) {
        const r = validateEpic(data);
        if (!r.ok) errors.push(`epics/${file}: ${r.errors.join('; ')}`);
        if (data.slug) epicSlugs.add(data.slug);
    }
    for (const { file, data } of featureRequests) {
        const r = validateFeatureRequest(data);
        if (!r.ok) errors.push(`feature-requests/${file}: ${r.errors.join('; ')}`);
        if (data.parentEpicSlug && !epicSlugs.has(data.parentEpicSlug)) {
            errors.push(`feature-requests/${file}: unknown parentEpicSlug ${data.parentEpicSlug}`);
        }
    }
    if (errors.length) {
        throw new Error(`Roadmap validation failed:\n  ${errors.join('\n  ')}`);
    }
}

async function verifyTargetProject(client) {
    const data = await client.getProject(PORTFOLIO_PROJECT_ID, ['trackers']);
    const project = data?.project;
    if (!project) throw new Error(`Project ${PORTFOLIO_PROJECT_ID} not found`);

    const trackers = project.trackers || [];
    const epicT = trackers.find((t) => t.id === TRACKER_EPIC || /epic/i.test(t.name || ''));
    const frT = trackers.find((t) => t.id === TRACKER_FR || /feature request/i.test(t.name || ''));

    if (!epicT) throw new Error(`Epic tracker (id ${TRACKER_EPIC}) not on project ${project.name}`);
    if (!frT) throw new Error(`Feature Request tracker (id ${TRACKER_FR}) not on project ${project.name}`);

    return { project, epicTrackerId: epicT.id, frTrackerId: frT.id };
}

async function findByExactSubject(client, subject) {
    const data = await client.listIssues({
        project_id: PORTFOLIO_PROJECT_ID,
        subject,
        limit: 5,
    });
    const issues = data?.issues || [];
    return issues.filter((i) => (i.subject || '').trim() === subject.trim());
}

/**
 * @param {import('../integrations/tracker/easyredmine/client').createReadonlyRedmineClient} client
 */
async function loadThemeFieldDef(client) {
    const data = await client.listCustomFields();
    const field = (data?.custom_fields || []).find(
        (f) => f.id === THEME_CF_ID || (f.name || '').toLowerCase() === 'theme',
    );
    if (!field) {
        throw new Error(`Theme custom field (id ${THEME_CF_ID}) not found in Redmine`);
    }
    const onEpic = (field.trackers || []).some(
        (t) => t.id === TRACKER_EPIC || /epic/i.test(t.name || ''),
    );
    if (!onEpic) {
        throw new Error('Theme custom field is not enabled for Epic tracker');
    }
    return field;
}

function attachEpicTheme(plan, themeFieldDef, roadmapThemeId) {
    const cf = buildThemeCustomField(themeFieldDef, roadmapThemeId);
    if (!cf) {
        const label = expectedThemeLabel(roadmapThemeId);
        const available = (themeFieldDef.possible_values || [])
            .map((pv) => pv.label)
            .join(', ');
        throw new Error(
            `Epic "${plan.subject}": roadmap.theme "${roadmapThemeId}" (${label}) is not in Redmine Theme values. ` +
                `Add "${label}" in Administration → Custom fields → Theme. Available: ${available}`,
        );
    }
    const match = (themeFieldDef.possible_values || []).find(
        (pv) => String(pv.value) === cf.value[0],
    );
    plan.themeLabel = match?.label || roadmapThemeId;
    plan.payload.custom_fields = [cf];
}

function buildPlans({ epics, featureRequests }, projectMeta, themeFieldDef) {
    const epicBySlug = new Map();
    const plans = [];

    for (const { file, data } of epics) {
        const subject = data.subject.trim();
        const plan = {
            kind: 'epic',
            file,
            slug: data.slug,
            subject,
            roadmapTheme: data.roadmap?.theme,
            payload: {
                project_id: PORTFOLIO_PROJECT_ID,
                tracker_id: projectMeta.epicTrackerId,
                subject,
                description: proseToRedmineHtml(data.description.trim()),
                status_id: STATUS_NEW,
            },
        };
        if (data.roadmap?.theme) {
            attachEpicTheme(plan, themeFieldDef, data.roadmap.theme);
        }
        epicBySlug.set(data.slug, plan);
        plans.push(plan);
    }

    for (const { file, data } of featureRequests) {
        const subject = data.subject.trim();
        const parent = epicBySlug.get(data.parentEpicSlug);
        if (!parent) {
            throw new Error(`feature-requests/${file}: parent epic ${data.parentEpicSlug} missing`);
        }
        plans.push({
            kind: 'featureRequest',
            file,
            slug: data.slug,
            parentEpicSlug: data.parentEpicSlug,
            subject,
            parentPlan: parent,
            payload: {
                project_id: PORTFOLIO_PROJECT_ID,
                tracker_id: projectMeta.frTrackerId,
                subject,
                description: proseToRedmineHtml(data.description.trim()),
                status_id: STATUS_NEW,
            },
        });
    }

    return plans;
}

async function checkDuplicates(client, plans) {
    const conflicts = [];
    for (const plan of plans) {
        const found = await findByExactSubject(client, plan.subject);
        if (found.length) {
            conflicts.push({ plan, issues: found });
        }
    }
    return conflicts;
}

async function main() {
    const args = parseArgs();
    const mode = args.write ? assertWriteGates(args) : 'dry-run';

    if (!process.env.REDMINE_URL || !process.env.REDMINE_API_KEY) {
        throw new Error('Set REDMINE_URL and REDMINE_API_KEY in backend/.env.development.local');
    }

    let roadmap = loadJsonFiles(args.root);
    roadmap = filterByEpicSlug(roadmap, args.epicSlug);
    validateRoadmap(roadmap);

    const client = createReadonlyRedmineClient();
    const ping = await client.ping();
    const { project, epicTrackerId, frTrackerId } = await verifyTargetProject(client);
    const themeFieldDef = await loadThemeFieldDef(client);
    const plans = buildPlans(roadmap, { epicTrackerId, frTrackerId }, themeFieldDef);
    const conflicts = await checkDuplicates(client, plans);

    console.log('═'.repeat(60));
    console.log('roadmap/sample → Easy Redmine (Portfolio)');
    console.log('Mode:', mode.toUpperCase());
    console.log('Host:', normalizeBaseUrl(process.env.REDMINE_URL));
    console.log('User:', ping.user.login, `(id ${ping.user.id})`);
    console.log('Project:', project.name, `(id ${project.id})`);
    console.log('Tickets to import:', plans.length);
    console.log('═'.repeat(60));

    if (conflicts.length) {
        console.log('\n⚠️  Duplicate subject(s) — import aborted (no writes):');
        for (const { plan, issues } of conflicts) {
            console.log(`  [${plan.kind}] "${plan.subject}"`);
            for (const i of issues) {
                console.log(`    already exists: #${i.id} (${i.tracker?.name || 'issue'})`);
            }
        }
        if (mode === 'write') {
            process.exit(1);
        }
        console.log('\nResolve duplicates in Redmine or rename subjects in JSON, then retry.');
        return;
    }

    for (const plan of plans) {
        console.log(`\n--- ${plan.kind}: ${plan.file} ---`);
        console.log('Subject:', plan.subject);
        if (plan.kind === 'epic' && plan.themeLabel) {
            console.log('Theme:', plan.themeLabel, `(roadmap.theme: ${plan.roadmapTheme})`);
        }
        if (plan.kind === 'featureRequest') {
            console.log('Parent epic slug:', plan.parentEpicSlug, '→', plan.parentPlan.subject);
        }
        console.log('Payload:', JSON.stringify(plan.payload, null, 2));
    }

    if (mode === 'dry-run') {
        console.log('\n✓ Dry run complete — no changes made.');
        console.log('\nTo create in Easy Redmine (you run this after review):');
        console.log(
            '  REDMINE_ALLOW_WRITE=true REDMINE_READONLY=false \\'
        );
        console.log(
            '  node scripts/roadmap-import-redmine.js --write --confirm-production'
        );
        return;
    }

    const epicIdBySlug = new Map();

    for (const plan of plans) {
        if (plan.kind !== 'epic') continue;
        console.log(`\nCreating epic: ${plan.subject}…`);
        const res = await client.createIssue(plan.payload);
        const id = res?.issue?.id;
        if (!id) throw new Error('Epic create returned no id');
        epicIdBySlug.set(plan.slug, id);
        console.log(`  ✓ Epic #${id}`);
    }

    for (const plan of plans) {
        if (plan.kind !== 'featureRequest') continue;
        const epicId = epicIdBySlug.get(plan.parentEpicSlug);
        if (!epicId) throw new Error(`Missing epic id for slug ${plan.parentEpicSlug}`);
        const payload = { ...plan.payload, parent_issue_id: epicId };
        console.log(`Creating FR: ${plan.subject} (under #${epicId})…`);
        const res = await client.createIssue(payload);
        const id = res?.issue?.id;
        if (!id) throw new Error('FR create returned no id');
        console.log(`  ✓ FR #${id}`);
    }

    const base = normalizeBaseUrl(process.env.REDMINE_URL);
    console.log('\n✓ Import complete. Review in Easy Redmine:');
    for (const [slug, id] of epicIdBySlug) {
        console.log(`  ${slug}: ${base}/issues/${id}`);
    }
    console.log('\nPolaris mock data and roadmaps.json were not modified.');
}

main().catch((err) => {
    console.error('\nFAILED:', err.message);
    process.exit(1);
});
