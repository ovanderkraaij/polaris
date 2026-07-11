#!/usr/bin/env node
/**
 * Read-only Easy Redmine connectivity check.
 *
 * Usage (from backend/):
 *   REDMINE_URL=https://your-host REDMINE_API_KEY=... node scripts/redmine-ping.js
 *   REDMINE_URL=... REDMINE_API_KEY=... node scripts/redmine-ping.js --issue 8150
 *
 * Optional:
 *   REDMINE_INSECURE_SSL=true   — dev only, skip TLS verify
 *   REDMINE_READONLY=true        — default; no writes
 */
const path = require('path');
require('dotenv-flow').config({ path: path.resolve(__dirname, '..'), silent: true });

const { createReadonlyRedmineClient } = require('../integrations/tracker/easyredmine/client');

async function main() {
    const issueArg = process.argv.includes('--issue')
        ? process.argv[process.argv.indexOf('--issue') + 1]
        : null;

    const client = createReadonlyRedmineClient();
    console.log('Connecting (read-only) to', client.baseUrl);

    const ping = await client.ping();
    console.log('OK — authenticated as', ping.user.login || ping.user.mail, `(id ${ping.user.id})`);

    if (issueArg) {
        const id = Number(issueArg);
        console.log(`\nFetching issue ${id} (GET only)...`);
        const data = await client.getIssue(id, ['children']);
        const issue = data?.issue || {};
        console.log({
            id: issue.id,
            subject: issue.subject,
            tracker: issue.tracker?.name,
            status: issue.status?.name,
            parent: issue.parent?.id,
            spent_hours: issue.spent_hours,
            total_spent_hours: issue.total_spent_hours,
            children: (issue.children || []).length,
        });
    }

    console.log('\nRead-only mode:', client.isReadonly ? 'ON (no POST/PUT/DELETE)' : 'OFF');
}

main().catch((err) => {
    console.error('FAILED:', err.message);
    if (err.status) console.error('HTTP status:', err.status);
    process.exit(1);
});
