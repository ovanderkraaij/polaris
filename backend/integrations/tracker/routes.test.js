const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

process.env.TRACKER_PROVIDER = 'mock';

const app = require('../../app');

/** @param {import('http').IncomingMessage} res */
async function readJson(res) {
    const chunks = [];
    for await (const c of res) chunks.push(c);
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function request(method, path, options = {}) {
    const { body, headers = {} } = options;
    return new Promise((resolve, reject) => {
        const server = app.listen(0, () => {
            const { port } = server.address();
            const req = http.request(
                {
                    hostname: '127.0.0.1',
                    port,
                    path,
                    method,
                    headers: {
                        ...(body ? { 'Content-Type': 'application/json' } : {}),
                        ...headers,
                    },
                },
                async (res) => {
                    server.close();
                    try {
                        const parsed = await readJson(res);
                        resolve({ status: res.statusCode, body: parsed });
                    } catch (e) {
                        server.close();
                        reject(e);
                    }
                }
            );
            req.on('error', (e) => {
                server.close();
                reject(e);
            });
            if (body) req.write(JSON.stringify(body));
            req.end();
        });
    });
}

describe('tracker API routes (mock)', () => {
    it('GET /api/tracker/issue/801 returns Epic legacy shape', async () => {
        const { status, body } = await request('GET', '/api/tracker/issue/801');
        assert.equal(status, 200);
        assert.equal(body.key, '801');
        assert.equal(body.issuetype, 'Epic');
        assert.ok(Array.isArray(body.businessObjectives));
    });

    it('GET /api/tracker/epic/802/planning-items returns portfolio FRs', async () => {
        const { status, body } = await request('GET', '/api/tracker/epic/802/planning-items');
        assert.equal(status, 200);
        const ids = body.planningItems.map((p) => p.id);
        assert.ok(ids.includes(8021));
        assert.ok(ids.includes(8022));
        assert.equal(ids.length, 2);
    });

    it('GET /api/tracker/pi/801/spend returns zero effort without time entries', async () => {
        const { status, body } = await request('GET', '/api/tracker/pi/801/spend');
        assert.equal(status, 200);
        assert.equal(body.piKey, '801');
        assert.equal(body.totalSeconds, 0);
    });

    it('GET /api/tracker/issue/803 includes themes from mock epic mapping', async () => {
        const { status, body } = await request('GET', '/api/tracker/issue/803');
        assert.equal(status, 200);
        assert.ok(Array.isArray(body.themes) && body.themes.length > 0);
        assert.ok(body.themes.includes('customer-engagement'));
    });

    it('GET /api/ health includes tracker mock', async () => {
        const { status, body } = await request('GET', '/api/');
        assert.equal(status, 200);
        assert.equal(body.tracker.provider, 'mock');
        assert.equal(body.tracker.canCreateEpic, true);
    });

    it('GET /api/tracker/capabilities reports canCreateEpic for mock', async () => {
        const { status, body } = await request('GET', '/api/tracker/capabilities');
        assert.equal(status, 200);
        assert.equal(body.provider, 'mock');
        assert.equal(body.canCreateEpic, true);
    });

    it('POST /api/tracker/epics creates mock epic and returns id', async () => {
        const { status, body } = await request('POST', '/api/tracker/epics', {
            headers: { 'x-roadmap-role': 'admin' },
            body: {
                title: 'Test create epic',
                description: 'Created by route test',
                themes: ['in-cabin-experience'],
                programs: ['infotainment'],
            },
        });
        assert.equal(status, 201);
        assert.equal(body.success, true);
        assert.ok(Number(body.id) > 0);

        const fetch = await request('GET', `/api/tracker/issue/${body.id}`);
        assert.equal(fetch.status, 200);
        assert.equal(fetch.body.summary, 'Test create epic');
        assert.equal(fetch.body.issuetype, 'Epic');
    });

    it('POST /api/tracker/epics rejects non-PM roles', async () => {
        const { status, body } = await request('POST', '/api/tracker/epics', {
            headers: { 'x-roadmap-role': 'other' },
            body: { title: 'X', description: 'Y' },
        });
        assert.equal(status, 403);
        assert.equal(body.error, 'FORBIDDEN');
    });

    it('GET /api/tracker/portfolio/unlinked-feature-requests lists intake FRs', async () => {
        const { status, body } = await request(
            'GET',
            '/api/tracker/portfolio/unlinked-feature-requests'
        );
        assert.equal(status, 200);
        assert.ok(Array.isArray(body.featureRequests));
        const ids = body.featureRequests.map((fr) => fr.id);
        assert.ok(ids.includes(9001));
        assert.ok(ids.includes(9002));
        assert.equal(body.meta.total, body.featureRequests.length);
    });

    it('POST /api/tracker/epic/:id/unlink-feature-requests clears stale Epic link', async () => {
        const created = await request('POST', '/api/tracker/epics', {
            headers: { 'x-roadmap-role': 'admin' },
            body: {
                title: 'Epic to unlink test',
                description: 'Temporary epic for unlink test',
                featureRequestIds: [9002],
            },
        });
        assert.equal(created.status, 201);
        const epicId = created.body.id;

        const unlink = await request(
            'POST',
            `/api/tracker/epic/${epicId}/unlink-feature-requests`
        );
        assert.equal(unlink.status, 200);
        assert.deepEqual(unlink.body.unlinked, [9002]);

        const intake = await request(
            'GET',
            '/api/tracker/portfolio/unlinked-feature-requests'
        );
        assert.ok(intake.body.featureRequests.some((fr) => fr.id === 9002));
    });

    it('POST /api/tracker/epics links selected unlinked FRs via Epic link', async () => {
        const { status, body } = await request('POST', '/api/tracker/epics', {
            headers: { 'x-roadmap-role': 'admin' },
            body: {
                title: 'Intake umbrella epic',
                description: 'Covers stakeholder intake FRs',
                featureRequestIds: [9001],
            },
        });
        assert.equal(status, 201);
        assert.deepEqual(body.linkedFeatureRequestIds, [9001]);

        const epicFetch = await request('GET', `/api/tracker/issue/${body.id}`);
        assert.equal(epicFetch.status, 200);
        const boIds = epicFetch.body.businessObjectives.map((bo) => Number(bo.issueKey));
        assert.ok(boIds.includes(9001));

        const unlinked = await request(
            'GET',
            '/api/tracker/portfolio/unlinked-feature-requests'
        );
        const remaining = unlinked.body.featureRequests.map((fr) => fr.id);
        assert.ok(!remaining.includes(9001));
        assert.ok(remaining.includes(9002));
    });

    it('GET /api/tracker/portfolio/backlog lists importable epics', async () => {
        const { status, body } = await request('GET', '/api/tracker/portfolio/backlog');
        assert.equal(status, 200);
        assert.equal(body.provider, 'mock');
        assert.ok(Array.isArray(body.epics));
        const epic803 = body.epics.find((e) => e.id === 803);
        assert.ok(epic803, 'epic 803 should be listed when not on the roadmap');
        assert.equal(epic803.importMode, 'initial');
        assert.ok(Array.isArray(epic803.themes) && epic803.themes.length > 0);
        assert.ok(body.meta.listedEpics >= 1);
    });

    it('GET /api/tools/features/criteria returns template metadata', async () => {
        const { status, body } = await request('GET', '/api/tools/features/criteria');
        assert.equal(status, 200);
        assert.equal(body.maxInputChars, 12000);
        assert.ok(Array.isArray(body.sectionMarkers));
    });

    it('POST /api/tools/features/submit creates unlinked FR when valid', async () => {
        const { FR_HTML_TEMPLATE_EXAMPLE } = require('./featureRequestTemplate');
        const html = FR_HTML_TEMPLATE_EXAMPLE.replace(/…/g, 'Filled for submit test.');
        const { status, body } = await request('POST', '/api/tools/features/submit', {
            body: {
                subject: 'Tools test feature request',
                descriptionHtml: html,
            },
        });
        assert.equal(status, 201);
        assert.ok(body.id);
        assert.equal(body.epicLinked, false);
    });

    it('POST /api/tools/features/submit allows incomplete description with warnings', async () => {
        const { status, body } = await request('POST', '/api/tools/features/submit', {
            body: { subject: 'Incomplete', descriptionHtml: '<p>Too short</p>' },
        });
        assert.equal(status, 201);
        assert.ok(body.id);
        assert.equal(body.qualityOk, false);
        assert.ok(Array.isArray(body.warnings) && body.warnings.length > 0);
    });

    it('POST /api/tools/features/submit rejects empty subject', async () => {
        const { status, body } = await request('POST', '/api/tools/features/submit', {
            body: { subject: '', descriptionHtml: '<p>Some text</p>' },
        });
        assert.equal(status, 400);
        assert.equal(body.error, 'MISSING_SUBJECT');
    });
});
