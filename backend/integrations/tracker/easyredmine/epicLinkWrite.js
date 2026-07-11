const { isReadonlyMode } = require('./client');
const { resolveCustomFieldPayload } = require('./customFields');
const {
    listAllFeatureRequestIssues,
    resolveEpicLinkCustomFieldId,
    parseEpicLinkValue,
    resetRoadmapFrIndexCache,
    EPIC_LINK_CF_NAMES,
} = require('./roadmapFeatureRequests');
const { isEpicCreateEnabled } = require('../epicCreate');
const { isUnlinkedPortfolioFr } = require('../unlinkedFeatureRequests');

function extractCustomFieldValue(customFields, fieldId) {
    for (const cf of customFields || []) {
        if (Number(cf.id) === Number(fieldId)) {
            return cf.value;
        }
    }
    return null;
}

/**
 * List Portfolio FRs with empty Epic link CF (detached intake).
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 * @param {(issue: object) => object} mapIssue
 * @param {{ projectId: number, trackerFrId: number }} opts
 */
async function listUnlinkedPortfolioFeatureRequests(client, mapIssue, opts) {
    const epicLinkCfId = await resolveEpicLinkCustomFieldId(client);
    if (!epicLinkCfId) {
        return [];
    }

    const rawIssues = await listAllFeatureRequestIssues(
        client,
        opts.projectId,
        opts.trackerFrId
    );

    const rows = [];
    for (const issue of rawIssues) {
        const epicLinkRaw = extractCustomFieldValue(issue.custom_fields, epicLinkCfId);
        const epicLinkId = parseEpicLinkValue(epicLinkRaw);
        if (epicLinkId) continue;

        const parentId = issue.parent?.id ?? issue.parent_id ?? null;
        if (parentId != null && parentId !== '') continue;

        const mapped = mapIssue(issue);
        if (!isUnlinkedPortfolioFr({ ...mapped, epicLinkId: null, parentId: null })) {
            continue;
        }

        rows.push({
            ...mapped,
            epicLinkId: null,
            parentId: null,
        });
    }

    return rows;
}

/**
 * Portfolio FRs with Epic link CF pointing at epicId (detached model).
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 * @param {number|string} epicId
 * @param {(issue: object) => object} mapIssue
 * @param {{ projectId: number, trackerFrId: number }} opts
 */
async function listFeatureRequestsLinkedToEpic(client, epicId, mapIssue, opts) {
    const eid = Number(epicId);
    if (!Number.isFinite(eid)) return [];

    const epicLinkCfId = await resolveEpicLinkCustomFieldId(client);
    if (!epicLinkCfId) return [];

    const rawIssues = await listAllFeatureRequestIssues(
        client,
        opts.projectId,
        opts.trackerFrId
    );

    const rows = [];
    for (const issue of rawIssues) {
        const epicLinkRaw = extractCustomFieldValue(issue.custom_fields, epicLinkCfId);
        const epicLinkId = parseEpicLinkValue(epicLinkRaw);
        if (epicLinkId !== eid) continue;
        rows.push({
            ...mapIssue(issue),
            epicLinkId: eid,
            parentId: issue.parent?.id ?? issue.parent_id ?? null,
        });
    }
    return rows;
}

/**
 * Clear Epic link CF on FRs still pointing at a deleted (or removed) epic.
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 * @param {number|string} epicId
 * @param {(issue: object) => object} mapIssue
 * @param {{ projectId: number, trackerFrId: number }} opts
 */
async function unlinkFeatureRequestsFromEpicOnRedmine(client, epicId, mapIssue, opts) {
    if (!isEpicCreateEnabled()) {
        return { success: false, error: 'WRITE_NOT_ALLOWED' };
    }
    if (isReadonlyMode()) {
        return { success: false, error: 'REDMINE_READONLY' };
    }

    const linked = await listFeatureRequestsLinkedToEpic(client, epicId, mapIssue, opts);
    const ids = linked.map((fr) => Number(fr.id)).filter(Number.isFinite);
    if (!ids.length) {
        return { success: true, unlinked: [] };
    }

    const unlinked = [];
    const errors = [];

    for (const frId of ids) {
        try {
            const fields = await resolveCustomFieldPayload(client, {
                envId: process.env.REDMINE_CF_EPIC_LINK_ID,
                names: EPIC_LINK_CF_NAMES,
                value: '',
                tracker: 'featureRequest',
            });
            await client.updateIssue(frId, { custom_fields: fields });
            unlinked.push(frId);
        } catch (err) {
            errors.push({ id: frId, error: err.message || 'UPDATE_FAILED' });
        }
    }

    if (unlinked.length) {
        resetRoadmapFrIndexCache();
    }

    if (!unlinked.length && errors.length) {
        return { success: false, error: 'UNLINK_FAILED', errors };
    }

    return {
        success: true,
        unlinked,
        errors: errors.length ? errors : undefined,
    };
}

/**
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 * @param {number|string} epicId
 * @param {Array<number|string>} frIds
 * @param {(issue: object) => object} mapIssue
 * @param {{ projectId: number, trackerFrId: number }} opts
 */
async function linkFeatureRequestsToEpicOnRedmine(client, epicId, frIds, mapIssue, opts) {
    if (!isEpicCreateEnabled()) {
        return { success: false, error: 'WRITE_NOT_ALLOWED' };
    }
    if (isReadonlyMode()) {
        return { success: false, error: 'REDMINE_READONLY' };
    }

    const eid = Number(epicId);
    if (!Number.isFinite(eid)) {
        return { success: false, error: 'INVALID_EPIC_ID' };
    }

    const epicData = await client.getIssue(eid);
    const epicIssue = epicData?.issue;
    if (!epicIssue) {
        return { success: false, error: 'EPIC_NOT_FOUND' };
    }
    const epicMapped = mapIssue(epicIssue);
    if (epicMapped.tracker !== 'epic') {
        return { success: false, error: 'NOT_EPIC' };
    }

    const epicLinkCfId = await resolveEpicLinkCustomFieldId(client);
    if (!epicLinkCfId) {
        return { success: false, error: 'EPIC_LINK_CF_NOT_FOUND' };
    }

    const unlinked = await listUnlinkedPortfolioFeatureRequests(client, mapIssue, opts);
    const unlinkedIds = new Set(unlinked.map((fr) => Number(fr.id)));

    const ids = [...new Set((frIds || []).map((id) => Number(id)).filter(Number.isFinite))];
    if (!ids.length) {
        return { success: true, linked: [] };
    }

    const linked = [];
    const errors = [];

    for (const frId of ids) {
        if (!unlinkedIds.has(frId)) {
            errors.push({ id: frId, error: 'NOT_UNLINKED' });
            continue;
        }

        try {
            const fields = await resolveCustomFieldPayload(client, {
                envId: process.env.REDMINE_CF_EPIC_LINK_ID,
                names: EPIC_LINK_CF_NAMES,
                value: String(eid),
                tracker: 'featureRequest',
            });
            await client.updateIssue(frId, { custom_fields: fields });
            linked.push(frId);
        } catch (err) {
            errors.push({ id: frId, error: err.message || 'UPDATE_FAILED' });
        }
    }

    if (linked.length) {
        resetRoadmapFrIndexCache();
    }

    if (!linked.length && errors.length) {
        return { success: false, error: 'LINK_FAILED', errors };
    }

    return {
        success: true,
        linked,
        errors: errors.length ? errors : undefined,
    };
}

module.exports = {
    listUnlinkedPortfolioFeatureRequests,
    listFeatureRequestsLinkedToEpic,
    linkFeatureRequestsToEpicOnRedmine,
    unlinkFeatureRequestsFromEpicOnRedmine,
};
