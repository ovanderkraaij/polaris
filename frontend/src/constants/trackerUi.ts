/** User-visible labels that depend on tracker provider (mock/jira vs easyredmine). */

/** Product name shown in the UI (Easy Redmine rebrand). */
export const TRACKER_PRODUCT_DISPLAY_NAME = 'Easy 8';

export function isRedmineProvider(provider: string | null | undefined): boolean {
    return provider === 'easyredmine';
}

export interface TrackerUiLabels {
    issueHeading: string;
    statusHeading: string;
    noIssueLabel: string;
    issueTypeAlt: string;
    planFilterLabel: string;
    kanbanFilterLabel: string;
    portfolioTab: string;
    portfolioHeading: string;
    tagsHeading: string;
    noTagsText: string;
    tagsFilterTitle: string;
    refreshTagsTitle: string;
}

const REDMINE_LABELS: TrackerUiLabels = {
    issueHeading: `${TRACKER_PRODUCT_DISPLAY_NAME} issue`,
    statusHeading: `${TRACKER_PRODUCT_DISPLAY_NAME} status`,
    noIssueLabel: 'No issue #',
    issueTypeAlt: 'Tracker type',
    planFilterLabel: 'Plan field set',
    kanbanFilterLabel: 'Kanban field set',
    portfolioTab: TRACKER_PRODUCT_DISPLAY_NAME,
    portfolioHeading: `${TRACKER_PRODUCT_DISPLAY_NAME} — Portfolio`,
    tagsHeading: 'Tags',
    noTagsText: 'No tags',
    tagsFilterTitle: 'Tags',
    refreshTagsTitle: `Refresh tags from ${TRACKER_PRODUCT_DISPLAY_NAME}`,
};

const JIRA_LABELS: TrackerUiLabels = {
    issueHeading: 'Jira ticket',
    statusHeading: 'Jira status',
    noIssueLabel: 'No Jira ticket',
    issueTypeAlt: 'Jira type',
    planFilterLabel: 'Jira plan available',
    kanbanFilterLabel: 'Kanban board available',
    portfolioTab: 'EasyRedmine',
    portfolioHeading: 'Easy Redmine — Portfolio',
    tagsHeading: 'Labels',
    noTagsText: 'No labels',
    tagsFilterTitle: 'Labels',
    refreshTagsTitle: 'Refresh labels from Jira',
};

export function getTrackerUiLabels(provider: string | null | undefined): TrackerUiLabels {
    return isRedmineProvider(provider) ? REDMINE_LABELS : JIRA_LABELS;
}
