import type { EffortIncluded, SpendBuckets } from '@/classes/businessObjects';

export type EffortBucketKey = keyof SpendBuckets | 'nfr';

export type EffortDisplayMode = 'jira' | 'redmine';

export type EffortDetailSource =
    | { kind: 'single'; path: 'pi' }
    | { kind: 'list'; path: keyof EffortIncluded | 'featureRequests' }
    | { kind: 'children'; path: keyof NonNullable<EffortIncluded['children']> };

export interface EffortBucketDef {
    key: EffortBucketKey;
    label: string;
    icon: string;
    /** Show in summary table (Redmine hides several Jira-only rows). */
    showInTable: boolean;
    /** Keep visible in table even when zero (portfolio epic + FR). */
    alwaysShowInTable?: boolean;
    detail?: {
        title: string;
        source: EffortDetailSource;
        ticketType: string;
    };
}

const JIRA_BUCKETS: EffortBucketDef[] = [
    {
        key: 'pi',
        label: 'Product Initiative (own)',
        icon: 'product_initiative',
        showInTable: true,
        detail: { title: 'Product Initiative (own time)', source: { kind: 'single', path: 'pi' }, ticketType: 'Product Initiative' },
    },
    {
        key: 'initiatives',
        label: 'Initiatives (own)',
        icon: 'initiative',
        showInTable: true,
        detail: { title: 'Initiatives (own time)', source: { kind: 'list', path: 'initiatives' }, ticketType: 'Initiative' },
    },
    {
        key: 'epics',
        label: 'Epics (own)',
        icon: 'epic',
        showInTable: true,
        detail: { title: 'Epics (own time)', source: { kind: 'list', path: 'epics' }, ticketType: 'Epic' },
    },
    {
        key: 'improvements',
        label: 'Improvements',
        icon: 'improvement',
        showInTable: true,
        detail: { title: 'Improvements (Epic children)', source: { kind: 'children', path: 'improvements' }, ticketType: 'Improvement' },
    },
    { key: 'tasks', label: 'Tasks', icon: 'task', showInTable: true, detail: { title: 'Tasks (Epic children)', source: { kind: 'children', path: 'tasks' }, ticketType: 'Task' } },
    { key: 'bugs', label: 'Bugs', icon: 'bug', showInTable: true, detail: { title: 'Bugs (Epic children)', source: { kind: 'children', path: 'bugs' }, ticketType: 'Bug' } },
    { key: 'incidents', label: 'Incidents', icon: 'incident', showInTable: true, detail: { title: 'Incidents (Epic children)', source: { kind: 'children', path: 'incidents' }, ticketType: 'Incident' } },
    { key: 'stories', label: 'Stories', icon: 'story', showInTable: true, detail: { title: 'Stories (Epic children)', source: { kind: 'children', path: 'stories' }, ticketType: 'Story' } },
    {
        key: 'clarifications',
        label: 'Clarifications',
        icon: 'clarification',
        showInTable: true,
        detail: { title: 'Clarifications (Epic children)', source: { kind: 'children', path: 'clarifications' }, ticketType: 'Clarification' },
    },
    {
        key: 'specifications',
        label: 'Specifications',
        icon: 'specification',
        showInTable: true,
        detail: { title: 'Specifications (Epic children)', source: { kind: 'children', path: 'specifications' }, ticketType: 'Specification' },
    },
    {
        key: 'documentation',
        label: 'Documentation',
        icon: 'documentation',
        showInTable: true,
        detail: { title: 'Documentation (Epic children)', source: { kind: 'children', path: 'documentation' }, ticketType: 'Documentation' },
    },
    {
        key: 'nfr',
        label: 'New feature',
        icon: 'new_feature',
        showInTable: true,
        detail: { title: 'Feature requests (own time)', source: { kind: 'list', path: 'featureRequests' }, ticketType: 'Feature Request' },
    },
    { key: 'misc', label: 'Misc', icon: 'misc', showInTable: true, detail: { title: 'Other (Epic children)', source: { kind: 'children', path: 'misc' }, ticketType: 'Misc' } },
];

/** Easy Redmine portfolio: epic + FRs (+ execution child types when present). */
const REDMINE_BUCKETS: EffortBucketDef[] = [
    {
        key: 'pi',
        label: 'Epic (own)',
        icon: 'epic',
        showInTable: true,
        alwaysShowInTable: true,
        detail: { title: 'Epic (own time)', source: { kind: 'single', path: 'pi' }, ticketType: 'Epic' },
    },
    {
        key: 'nfr',
        label: 'Feature request',
        icon: 'new_feature',
        showInTable: true,
        alwaysShowInTable: true,
        detail: { title: 'Feature requests (own time)', source: { kind: 'list', path: 'featureRequests' }, ticketType: 'Feature Request' },
    },
    { key: 'tasks', label: 'Tasks', icon: 'task', showInTable: true, detail: { title: 'Tasks', source: { kind: 'children', path: 'tasks' }, ticketType: 'Task' } },
    { key: 'bugs', label: 'Bugs', icon: 'bug', showInTable: true, detail: { title: 'Bugs', source: { kind: 'children', path: 'bugs' }, ticketType: 'Bug' } },
    { key: 'incidents', label: 'Incidents', icon: 'incident', showInTable: true, detail: { title: 'Incidents', source: { kind: 'children', path: 'incidents' }, ticketType: 'Incident' } },
    { key: 'stories', label: 'Stories', icon: 'story', showInTable: true, detail: { title: 'Stories', source: { kind: 'children', path: 'stories' }, ticketType: 'Story' } },
    { key: 'misc', label: 'Misc', icon: 'misc', showInTable: true, detail: { title: 'Other', source: { kind: 'children', path: 'misc' }, ticketType: 'Misc' } },
];

export function getEffortDisplayMode(provider?: string | null): EffortDisplayMode {
    return provider === 'easyredmine' ? 'redmine' : 'jira';
}

export function getEffortBucketDefs(mode: EffortDisplayMode): EffortBucketDef[] {
    return mode === 'redmine' ? REDMINE_BUCKETS : JIRA_BUCKETS;
}

export function spendSecondsForBucket(
    buckets: Record<string, number | undefined>,
    key: EffortBucketKey
): number {
    return Number(buckets[key]) || 0;
}
