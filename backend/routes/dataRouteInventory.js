// Canonical route-inventory control (test-backed). One representative real
// endpoint per DATA router that MUST sit behind requireSession. The tests assert
// the split both ways so it can't silently rot:
//   - OIDC mode  (enforcement.test.js): every entry → 401 unauthenticated.
//   - file mode  (dormancy.test.js):    every entry → never 401/403 (open today).
//
// Add an entry whenever a data router is added or moved. Public routes
// (GET /api/ health, /api/auth/*, /api/auth/config, /public static) are
// deliberately NOT listed — they must stay reachable.
module.exports = [
    { router: 'roadmap', method: 'GET', path: '/api/roadmaps/1' },
    { router: 'roadmapPublic', method: 'POST', path: '/api/save-public-roadmap', body: {} },
    { router: 'scenarios', method: 'GET', path: '/api/scenario-names' },
    { router: 'copy', method: 'POST', path: '/api/copy', body: {} },
    { router: 'gantt', method: 'POST', path: '/api/gantt/release-bands', body: {} },
    { router: 'ganttQueries', method: 'GET', path: '/api/ganttQueries' },
    { router: 'tools', method: 'GET', path: '/api/tools/features/criteria' },
    { router: 'heartbeat', method: 'GET', path: '/api/active-users' },
    { router: 'tracker', method: 'GET', path: '/api/tracker/capabilities' },
    { router: 'filters', method: 'GET', path: '/api/filters?scope=global' },
    { router: 'collab', method: 'GET', path: '/api/collab/meta' },
    { router: 'json-static', method: 'GET', path: '/api/json/scenario-names.json' },
];
