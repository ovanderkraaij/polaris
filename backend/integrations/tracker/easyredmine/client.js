const axios = require('axios');
const https = require('https');

const READONLY_ERROR =
    'Redmine client is read-only. Set REDMINE_READONLY=false to allow writes (not recommended for initial testing).';

function normalizeBaseUrl(raw) {
    if (!raw || typeof raw !== 'string') {
        throw new Error('REDMINE_URL is not set');
    }
    return raw.trim().replace(/\/+$/, '');
}

function isReadonlyMode() {
    const v = (process.env.REDMINE_READONLY ?? 'true').toLowerCase().trim();
    return v !== 'false' && v !== '0' && v !== 'no';
}

/**
 * Minimal Easy Redmine / Redmine REST client — GET only when REDMINE_READONLY is true (default).
 */
function createReadonlyRedmineClient(options = {}) {
    const baseUrl = normalizeBaseUrl(options.baseUrl || process.env.REDMINE_URL);
    const apiKey = options.apiKey || process.env.REDMINE_API_KEY;
    if (!apiKey) {
        throw new Error('REDMINE_API_KEY is not set');
    }

    const insecure =
        options.insecureSsl === true ||
        (process.env.REDMINE_INSECURE_SSL || '').toLowerCase() === 'true';

    const httpsAgent = insecure
        ? new https.Agent({ rejectUnauthorized: false })
        : undefined;

    const http = axios.create({
        baseURL: baseUrl,
        timeout: Number(process.env.REDMINE_TIMEOUT_MS || 20000),
        httpsAgent,
        headers: {
            Accept: 'application/json',
            'X-Redmine-API-Key': apiKey,
        },
        validateStatus: () => true,
    });

    /** @param {string} path e.g. /users/current.json */
    async function get(path, params) {
        const res = await http.get(path, { params });
        if (res.status >= 200 && res.status < 300) {
            return res.data;
        }
        const detail =
            typeof res.data === 'string'
                ? res.data.slice(0, 200)
                : JSON.stringify(res.data || {}).slice(0, 200);
        const err = new Error(
            `Redmine GET ${path} failed: HTTP ${res.status} — ${detail}`
        );
        err.status = res.status;
        err.body = res.data;
        throw err;
    }

    function assertWritable() {
        if (isReadonlyMode()) {
            const err = new Error(READONLY_ERROR);
            err.code = 'REDMINE_READONLY';
            throw err;
        }
    }

    return {
        baseUrl,
        isReadonly: isReadonlyMode(),

        async ping() {
            const data = await get('/users/current.json');
            const user = data?.user || {};
            return {
                ok: true,
                baseUrl,
                readonly: isReadonlyMode(),
                user: {
                    id: user.id,
                    login: user.login,
                    mail: user.mail,
                    firstname: user.firstname,
                    lastname: user.lastname,
                },
            };
        },

        getCurrentUser: () => get('/users/current.json'),

        getIssue: (id, include) =>
            get(`/issues/${id}.json`, include ? { include: include.join(',') } : undefined),

        listIssues: (params) => get('/issues.json', params),

        listTimeEntries: (params) => get('/time_entries.json', params),

        listProjects: (params) => get('/projects.json', params),

        listCustomFields: () => get('/custom_fields.json'),

        /** Low-level GET for optional plugin routes (e.g. redmine_tags). */
        requestGet: (path, params) => get(path, params),

        getProject: (id, include) =>
            get(`/projects/${id}.json`, include ? { include: include.join(',') } : undefined),

        listProjectVersions: (projectId) =>
            get(`/projects/${projectId}/versions.json`).then((data) => data?.versions || []),

        /**
         * Create issue (POST). Blocked unless REDMINE_READONLY=false.
         * @param {object} issueFields Redmine issue attributes
         */
        async createIssue(issueFields) {
            assertWritable();
            const res = await http.post(
                '/issues.json',
                { issue: issueFields },
                { headers: { 'Content-Type': 'application/json' } }
            );
            if (res.status >= 200 && res.status < 300) {
                return res.data;
            }
            const detail =
                typeof res.data === 'string'
                    ? res.data.slice(0, 300)
                    : JSON.stringify(res.data || {}).slice(0, 300);
            const err = new Error(`Redmine POST /issues.json failed: HTTP ${res.status} — ${detail}`);
            err.status = res.status;
            err.body = res.data;
            throw err;
        },

        /**
         * Update issue (PUT). Blocked unless REDMINE_READONLY=false.
         * @param {number|string} id
         * @param {object} issueFields
         */
        async updateIssue(id, issueFields) {
            assertWritable();
            const res = await http.put(
                `/issues/${id}.json`,
                { issue: issueFields },
                { headers: { 'Content-Type': 'application/json' } }
            );
            if (res.status >= 200 && res.status < 300) {
                return res.data;
            }
            const detail =
                typeof res.data === 'string'
                    ? res.data.slice(0, 300)
                    : JSON.stringify(res.data || {}).slice(0, 300);
            const err = new Error(
                `Redmine PUT /issues/${id}.json failed: HTTP ${res.status} — ${detail}`
            );
            err.status = res.status;
            err.body = res.data;
            throw err;
        },

        /** Intentionally not implemented — no delete on the roadmap integration. */
        async post() {
            assertWritable();
            throw new Error('Use createIssue() instead');
        },

        async put() {
            assertWritable();
            throw new Error('Use updateIssue() instead');
        },

        async del() {
            assertWritable();
            throw new Error('DELETE not implemented');
        },
    };
}

module.exports = {
    createReadonlyRedmineClient,
    isReadonlyMode,
    normalizeBaseUrl,
};
