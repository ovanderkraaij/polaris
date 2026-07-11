import type { Release } from '@/classes/businessObjects';

function parseFrKey(frKey: string) {
    const parts = String(frKey).split('::');
    if (parts.length >= 3) {
        return {
            epicLink: parts[0],
            type: parts[1],
            id: parts.slice(2).join('::'),
        };
    }
    return { epicLink: parts[0] || '', id: parts[1] || '' };
}

/** FR is in PI scope when deliveredInRelease on R0 (matches getUniqueBOsForRelease planning mode). */
export function frKeyInPiScope(release: Release | undefined, frKey: string): boolean {
    if (!release) return false;
    const { epicLink, id } = parseFrKey(frKey);
    if (!epicLink || !id) return false;

    for (const pi of release.initiatives || []) {
        if ((pi as { _mirrorShell?: boolean })._mirrorShell) continue;
        if (String(pi.link) !== String(epicLink)) continue;
        for (const bo of pi.businessObjectives || []) {
            if (String(bo.issueKey) === String(id) && bo.deliveredInRelease === true) {
                return true;
            }
        }
    }
    return false;
}

/** Drop sprint assignments for FRs no longer in R0 Prioritized. */
export function cascadePiAfterReleasesUpdate(release: Release | undefined): void {
    if (!release?.piPlanning?.sprintByFr) return;
    const keys = Object.keys(release.piPlanning.sprintByFr);
    for (const frKey of keys) {
        if (!frKeyInPiScope(release, frKey)) {
            delete release.piPlanning.sprintByFr[frKey];
        }
    }
}
