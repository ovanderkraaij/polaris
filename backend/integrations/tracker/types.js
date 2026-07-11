/**
 * Normalized Easy Redmine / Polaris tracker types.
 * Mock and real adapters must return these shapes.
 */

/** @typedef {'epic' | 'featureRequest' | 'issue'} TrackerKind */

/** @typedef {'featureRequest' | 'issue'} PlanningItemType */

/**
 * @typedef {object} TrackerIssue
 * @property {number} id
 * @property {TrackerKind} tracker
 * @property {string} subject
 * @property {string} [description]
 * @property {string} status
 * @property {number|null} [parentId]
 * @property {number} [businessValue]
 * @property {number} [storyPoints] Feature Request planning estimate (Redmine Story points CF)
 * @property {number} [marketValue] Epic planning total (mirrors Polaris marketValue.total)
 * @property {string[]} [tags] Redmine tags (Jira labels equivalent)
 * @property {string[]} [labels] @deprecated Same as tags — legacy alias
 * @property {string[]} [themes] roadmap commercial theme ids from Redmine Theme CF
 * @property {string} [priority]
 * @property {string} [updatedOn] ISO 8601 from Redmine updated_on
 */

/**
 * @typedef {object} IssueRelation
 * @property {number} fromId
 * @property {number} toId
 * @property {'implements' | 'relates' | 'duplicates'} type
 */

/**
 * @typedef {object} PlanningItem
 * @property {PlanningItemType} type
 * @property {number} id
 * @property {number} epicId
 * @property {string} title
 * @property {string} [description]
 * @property {number} businessValue
 * @property {number} [storyPoints]
 * @property {string} status
 * @property {string[]} [tags] Redmine tags (Jira labels equivalent)
 * @property {string[]} [labels] @deprecated Same as tags — legacy alias
 * @property {number} [linkedFeatureRequestId]
 * @property {number[]} [linkedIssueIds]
 */

/**
 * @typedef {object} EpicDetail
 * @property {number} id
 * @property {string} subject
 * @property {string} description
 * @property {string} status
 * @property {TrackerKind} tracker
 * @property {PlanningItem[]} planningItems
 * @property {TrackerIssue[]} featureRequests
 * @property {TrackerIssue[]} issues
 */

/**
 * @typedef {object} TimeEntry
 * @property {number} issueId
 * @property {number} hours
 */

const TRACKER_KIND = {
    EPIC: 'epic',
    FEATURE_REQUEST: 'featureRequest',
    ISSUE: 'issue',
};

const PLANNING_ITEM_TYPE = {
    FEATURE_REQUEST: 'featureRequest',
    ISSUE: 'issue',
};

/** Statuses that exclude an FR from the planning pool by default */
const FR_EXCLUDED_STATUSES = new Set(['rejected', 'duplicate', 'closed']);

module.exports = {
    TRACKER_KIND,
    PLANNING_ITEM_TYPE,
    FR_EXCLUDED_STATUSES,
};
