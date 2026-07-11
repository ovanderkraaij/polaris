export type CollabOp =
    | { type: 'releases.update'; releases: unknown[] }
    | { type: 'resourcePlans.update'; resourcePlans: unknown[] }
    | { type: 'teams.update'; teams: unknown[] }
    | { type: 'resources.update'; resources: unknown[] }
    | { type: 'labels.update'; labels: { items: string[]; lastUpdate: string } }
    | { type: 'productManagers.update'; productManagers: unknown[] }
    | { type: 'bo.patch'; issueKey: string; patch: Record<string, unknown> }
    | { type: 'bo.upsert'; epicLink: string; bo: Record<string, unknown> }
    | { type: 'epic.patchShared'; epicLink: string; patch: Record<string, unknown> }
    | { type: 'initiative.patch'; initiativeId: string; patch: Record<string, unknown> }
    | { type: 'pi.replaceState'; releaseId: string; piPlanning: unknown }
    | { type: 'pi.assignFr'; releaseId?: string; frKey: string; teamId: string; weekIdx: number; sourceTeamId?: string }
    | { type: 'pi.setFrWeekRange'; releaseId?: string; frKey: string; teamId: string; startWeekIdx: number; endWeekIdx: number; clearWeekEffort?: boolean }
    | { type: 'pi.clearFr'; releaseId?: string; frKey: string; teamId: string }
    | { type: 'pi.setWeekEffort'; releaseId?: string; frKey: string; teamId: string; weekEffort: unknown }
    | { type: 'pi.addRisk'; releaseId?: string; id?: string; teamId: string; text?: string; roam?: unknown }
    | { type: 'pi.updateRisk'; releaseId?: string; id: string; text: string }
    | { type: 'pi.removeRisk'; releaseId?: string; id: string }
    | { type: 'pi.setRoam'; releaseId?: string; id: string; roam: unknown }
    | { type: 'pi.addObjective'; releaseId?: string; id?: string; teamId: string; kind?: string; text?: string }
    | { type: 'pi.updateObjective'; releaseId?: string; id: string; text: string }
    | { type: 'pi.removeObjective'; releaseId?: string; id: string }
    | { type: 'pi.setConfidence'; releaseId?: string; resourceId: string; vote: number }
    | { type: 'pi.unassignFr'; releaseId?: string; frKey: string }
    | { type: 'roadmap.cascadeUnassignFr'; releaseId?: string; frKey: string }
    | { type: 'roadmap.setFrSelection'; epicLink: string; issueKey: string; planningItemType?: string; targetReleaseId: string | null }
    | { type: 'roadmap.initiative.move'; initiativeId: string; toReleaseId: string }
    | { type: 'roadmap.release.replace'; releaseId: string; release: unknown }
    | { type: 'resourcePlan.patch'; planId: string; patch: Record<string, unknown> }
    | { type: 'collab.batch'; ops: CollabOp[] };

export type CollabPresence = {
    clientId?: string;
    username: string;
    tab?: string;
    releaseId?: string;
    teamId?: string;
    teamLabel?: string;
    focusFrKey?: string;
    /** PI pointer: 0–1 fraction within cursorSurface scroll content. */
    cursorX?: number;
    cursorY?: number;
    cursorSurface?: 'teams' | 'backlog';
    /** Epoch ms when cursorX/Y were last updated. */
    cursorAt?: number;
};

export type CollabAppliedOp = {
    type: 'op';
    rev: number;
    username?: string;
    op: CollabOp;
    ack?: boolean;
    clientSeq?: number;
};

export type CollabWelcome = {
    type: 'welcome';
    room: string;
    rev: number;
    state?: Record<string, unknown>;
    ops: Array<{ rev: number; username?: string; op: CollabOp }>;
    presence: CollabPresence[];
};
