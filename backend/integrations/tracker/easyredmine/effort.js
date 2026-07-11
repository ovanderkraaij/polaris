/**
 * Sum logged hours for a Redmine issue (paginated time_entries API).
 *
 * @param {{ listTimeEntries: (params: object) => Promise<{ time_entries?: object[], total_count?: number }> }} client
 * @param {number|string} issueId
 */
async function listAllTimeEntriesForIssue(client, issueId) {
    const all = [];
    let offset = 0;
    const limit = 100;

    while (true) {
        const data = await client.listTimeEntries({
            issue_id: issueId,
            limit,
            offset,
        });
        const batch = data?.time_entries || [];
        all.push(...batch);
        const total = data?.total_count ?? batch.length;
        offset += batch.length;
        if (!batch.length || offset >= total) break;
    }

    return all;
}

/**
 * @param {{ listTimeEntries: (params: object) => Promise<{ time_entries?: object[], total_count?: number }> }} client
 * @param {number|string} issueId
 */
async function sumHoursForIssue(client, issueId) {
    const entries = await listAllTimeEntriesForIssue(client, issueId);
    return entries.reduce((sum, entry) => sum + (Number(entry.hours) || 0), 0);
}

module.exports = { listAllTimeEntriesForIssue, sumHoursForIssue };
