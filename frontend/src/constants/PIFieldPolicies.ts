/** Read-only values synced from Easy Redmine (tracker). */
export const TRACKER_IMMUTABLE_KEYS = [
    "type","title","trackerTitle","trackerStatus","trackerType",
    "jiraTitle","jiraStatus","jiraType","description",
    "domains","link","kanban","plan","assignee",
    "productManagers","labels","labelsFetched",
    "tickets","ticketsFetched","linkedBOs"
] as const;

/** @deprecated Use TRACKER_IMMUTABLE_KEYS */
export const JIRA_IMMUTABLE_KEYS = TRACKER_IMMUTABLE_KEYS;

/** Values that must be identical for a PI across all releases. */
export const SHARED_KEYS = [
    "marketValue", "candidate", "themes", "drivers", "teams",
    "budgetId", "budgetIndex", "pitch", "bc", "domains",
    "budget", "spent", "status", "statusIndex",
    "dependencies", "dependency_visible",
] as const;

/** Values that are allowed to differ per release. */
export const RELEASE_LOCAL_KEYS = [
    "resources", "remaining", "effort", "bFrontEnd", "bBackEnd",
    "deliveredInRelease", "hideOnRoadmap",
] as const;

/** Use this when creating mirror shells (copy Jira + shared keys). */
export const IMMUTABLE_KEYS_FOR_MIRROR = [
    ...TRACKER_IMMUTABLE_KEYS,
    ...SHARED_KEYS,
] as const;

export function isJiraImmutable(k: string): k is typeof JIRA_IMMUTABLE_KEYS[number] {
    return (JIRA_IMMUTABLE_KEYS as readonly string[]).includes(k);
}
export function isSharedAcrossReleases(k: string): k is typeof SHARED_KEYS[number] {
    return (SHARED_KEYS as readonly string[]).includes(k);
}
export function isReleaseLocal(k: string): k is typeof RELEASE_LOCAL_KEYS[number] {
    return (RELEASE_LOCAL_KEYS as readonly string[]).includes(k);
}

/** Only keep keys that are shared, with safe cloning for objects/arrays. */
export function pickSharedPatch(patch: Record<string, any>) {
    const out: Record<string, any> = {};
    for (const k of SHARED_KEYS as readonly string[]) {
        if (patch[k] === undefined) continue;
        const v = patch[k];
        out[k] =
            v && typeof v === "object"
                ? JSON.parse(JSON.stringify(v))
                : Array.isArray(v) ? [...v] : v;
    }
    return out;
}
