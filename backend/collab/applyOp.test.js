const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { applyOp } = require('../collab/applyOp');

describe('collab applyOp', () => {
    it('preserves piPlanning on releases.update', () => {
        const state = {
            releases: [
                { id: 'r0', title: 'R0', initiatives: [], piPlanning: { sprintByFr: { a: [] }, risks: [], objectives: [], confidenceByResource: {} } },
                { id: 'r1', title: 'R1', initiatives: [] },
            ],
            resourcePlans: [],
            teams: [],
            resources: [],
            productManagers: [],
            labels: { items: [], lastUpdate: new Date(0).toISOString() },
        };
        applyOp(state, {
            type: 'releases.update',
            releases: [
                { id: 'r0', title: 'R0 updated', initiatives: [] },
                { id: 'r1', title: 'R1', initiatives: [] },
            ],
        });
        assert.equal(state.releases[0].title, 'R0 updated');
        assert.ok(state.releases[0].piPlanning);
        assert.ok(state.releases[0].piPlanning.sprintByFr);
    });

    it('pi.replaceState replaces pi blob only', () => {
        const state = {
            releases: [{ id: 'r0', initiatives: [], piPlanning: { sprintByFr: {}, risks: [], objectives: [], confidenceByResource: {} } }],
            resourcePlans: [],
            teams: [],
            resources: [],
            productManagers: [],
            labels: { items: [], lastUpdate: new Date(0).toISOString() },
        };
        applyOp(state, {
            type: 'pi.replaceState',
            releaseId: 'r0',
            piPlanning: {
                sprintByFr: { fr1: [{ teamId: 't1', startWeekIdx: 1, endWeekIdx: 1 }] },
                risks: [],
                objectives: [],
                confidenceByResource: {},
            },
        });
        assert.ok(state.releases[0].piPlanning.sprintByFr.fr1);
    });

    it('pi.assignFr places FR on sprint board', () => {
        const state = {
            releases: [{ id: 'r0', initiatives: [], piPlanning: { sprintByFr: {}, risks: [], objectives: [], confidenceByResource: {} } }],
            resourcePlans: [],
            teams: [],
            resources: [],
            productManagers: [],
            labels: { items: [], lastUpdate: new Date(0).toISOString() },
        };
        applyOp(state, {
            type: 'pi.assignFr',
            releaseId: 'r0',
            frKey: 'epic:fr:99',
            teamId: 'team-a',
            weekIdx: 2,
        });
        assert.ok(state.releases[0].piPlanning.sprintByFr['epic:fr:99']);
    });

    it('releases.update cascades PI unassign when FR leaves R0 priorities', () => {
        const frKey = '100::featureRequest::42';
        const state = {
            releases: [{
                id: 'r0',
                initiatives: [{
                    link: '100',
                    id: 'pi1',
                    businessObjectives: [{ issueKey: '42', deliveredInRelease: true }],
                }],
                piPlanning: {
                    sprintByFr: { [frKey]: [{ teamId: 't1', startWeekIdx: 0, endWeekIdx: 0 }] },
                    risks: [],
                    objectives: [],
                    confidenceByResource: {},
                },
            }],
            resourcePlans: [],
            teams: [],
            resources: [],
            productManagers: [],
            labels: { items: [], lastUpdate: new Date(0).toISOString() },
        };
        applyOp(state, {
            type: 'releases.update',
            releases: [{
                id: 'r0',
                initiatives: [{
                    link: '100',
                    id: 'pi1',
                    businessObjectives: [{ issueKey: '42', deliveredInRelease: false }],
                }],
            }],
        });
        assert.equal(state.releases[0].piPlanning.sprintByFr[frKey], undefined);
    });

    it('roadmap.setFrSelection moves FR to target release', () => {
        const state = {
            releases: [
                {
                    id: 'r0',
                    initiatives: [{
                        link: '100',
                        id: 'pi1',
                        businessObjectives: [{ issueKey: '42', deliveredInRelease: false }],
                    }],
                },
                { id: 'r1', initiatives: [] },
            ],
            resourcePlans: [],
            teams: [],
            resources: [],
            productManagers: [],
            labels: { items: [], lastUpdate: new Date(0).toISOString() },
        };
        applyOp(state, {
            type: 'roadmap.setFrSelection',
            epicLink: '100',
            issueKey: '42',
            planningItemType: 'featureRequest',
            targetReleaseId: 'r1',
        });
        const r1pi = state.releases[1].initiatives.find((i) => i.link === '100');
        assert.ok(r1pi);
        const bo = r1pi.businessObjectives.find((b) => b.issueKey === '42');
        assert.equal(bo.deliveredInRelease, true);
    });

    it('collab.batch applies multiple ops', () => {
        const state = {
            releases: [{ id: 'r0', initiatives: [], piPlanning: { sprintByFr: {}, risks: [], objectives: [], confidenceByResource: {} } }],
            resourcePlans: [],
            teams: [],
            resources: [],
            productManagers: [],
            labels: { items: [], lastUpdate: new Date(0).toISOString() },
        };
        applyOp(state, {
            type: 'collab.batch',
            ops: [
                { type: 'pi.addRisk', id: 'r1', teamId: 't1', text: 'x' },
                { type: 'pi.setConfidence', resourceId: 'res1', vote: 3 },
            ],
        });
        assert.equal(state.releases[0].piPlanning.risks.length, 1);
        assert.equal(state.releases[0].piPlanning.confidenceByResource.res1, 3);
    });

    it('resourcePlan.patch realigns PI weeks when plan window shifts', () => {
        const frKey = '100::featureRequest::42';
        const state = {
            releases: [{
                id: 'r0',
                initiatives: [],
                piPlanning: {
                    sprintByFr: {
                        [frKey]: [{ teamId: 't1', startWeekIdx: 2, endWeekIdx: 3 }],
                    },
                    risks: [],
                    objectives: [],
                    confidenceByResource: {},
                },
            }],
            resourcePlans: [{
                id: 'plan1',
                releaseId: 'r0',
                year: 2025,
                firstweek: 10,
                weeks: 6,
                teams: [],
            }],
            teams: [],
            resources: [],
            productManagers: [],
            labels: { items: [], lastUpdate: new Date(0).toISOString() },
        };
        applyOp(state, {
            type: 'resourcePlan.patch',
            planId: 'plan1',
            patch: { firstweek: 8 },
        });
        const a = state.releases[0].piPlanning.sprintByFr[frKey][0];
        assert.equal(a.startWeekIdx, 4);
        assert.equal(a.endWeekIdx, 5);
    });

    it('roadmap.release.replace preserves placed initiatives when incoming clears them', () => {
        const state = {
            releases: [{
                id: 'r0',
                title: '2.7',
                initiatives: [{
                    id: 'pi1',
                    link: '11264',
                    deliveredInRelease: true,
                    businessObjectives: [{ issueKey: '11263' }],
                }],
            }],
            resourcePlans: [],
            teams: [],
            resources: [],
            productManagers: [],
            labels: { items: [], lastUpdate: new Date(0).toISOString() },
        };
        applyOp(state, {
            type: 'roadmap.release.replace',
            releaseId: 'r0',
            release: { id: 'r0', title: '2.7', initiatives: [], milestones: [] },
        });
        assert.equal(state.releases[0].initiatives.length, 1);
        assert.equal(state.releases[0].initiatives[0].link, '11264');
    });

    it('bo.upsert adds FR to all epic copies then setFrSelection can place it', () => {
        const state = {
            releases: [
                {
                    id: 'r27',
                    title: '2.7',
                    initiatives: [{
                        link: '11270',
                        id: 'pi1',
                        deliveredInRelease: true,
                        businessObjectives: [{ issueKey: '11271', deliveredInRelease: true }],
                    }],
                },
                {
                    id: 'r28',
                    title: '2.8',
                    initiatives: [{
                        link: '11270',
                        id: 'pi2',
                        deliveredInRelease: true,
                        businessObjectives: [{ issueKey: '11271', deliveredInRelease: false }],
                    }],
                },
            ],
            resourcePlans: [],
            teams: [],
            resources: [],
            productManagers: [],
            labels: { items: [], lastUpdate: new Date(0).toISOString() },
        };
        applyOp(state, {
            type: 'bo.upsert',
            epicLink: '11270',
            bo: {
                issueKey: '11422',
                summary: 'New FR',
                fixedVersionName: '2.7',
                planningItemType: 'featureRequest',
                deliveredInRelease: false,
                showOnRoadmap: false,
            },
        });
        const r27 = state.releases[0].initiatives[0].businessObjectives;
        const r28 = state.releases[1].initiatives[0].businessObjectives;
        assert.equal(r27.length, 2);
        assert.equal(r28.length, 2);
        assert.ok(r27.some((b) => b.issueKey === '11422'));
        applyOp(state, {
            type: 'roadmap.setFrSelection',
            epicLink: '11270',
            issueKey: '11422',
            planningItemType: 'featureRequest',
            targetReleaseId: 'r27',
        });
        const placed = state.releases[0].initiatives[0].businessObjectives
            .find((b) => b.issueKey === '11422');
        assert.equal(placed.deliveredInRelease, true);
    });
});
