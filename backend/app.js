const express = require('express');
const path = require('path');
require('dotenv-flow').config({
    path: path.resolve(__dirname), // load .env* from /backend
    silent: true                   // don't spam logs if a file is missing
});

const config = require('./config/auth');
const oidcClient = require('./lib/auth/oidcClient');
const { createSessionMiddleware } = require('./lib/auth/sessionMiddleware');
const { createSocketRegistry } = require('./lib/auth/socketRegistry');
const { createRefreshCoordinator } = require('./lib/auth/refreshCoordinator');
const { requireSession, originCheck } = require('./lib/auth/enforce');
const { createHealthRouter } = require('./routes/health');
const { createAuthRouter } = require('./routes/auth');
const { createLoginRouter } = require('./routes/login');
const roadmapRoutes = require('./routes/roadmap');
const heartbeatRoutes = require('./routes/heartbeat');
const trackerRoutes = require('./routes/tracker');
const roadmapPublicRoutes = require('./routes/roadmapPublic');
const scenarioRoutes = require('./routes/scenarios');
const copyScenarios = require('./routes/copy');
const ganttQueryRoutes = require('./routes/ganttQueries');
const filtersRoute = require('./routes/filters');
const ganttRoutes = require('./routes/gantt');
const toolsRoutes = require('./routes/tools');
const collabRoutes = require('./routes/collab');
const app = express();

// One session parser + one socket registry, shared with the WS layer (index.js
// reads these off app.locals so WS-upgrade auth uses the SAME store/secret).
const sessionParser = createSessionMiddleware(config);
const socketRegistry = createSocketRegistry();
const refreshCoordinator = createRefreshCoordinator();
app.locals.config = config;
app.locals.sessionParser = sessionParser;
app.locals.socketRegistry = socketRegistry;
app.locals.refreshCoordinator = refreshCoordinator;

// Trust proxy MUST be configured before session + rate-limit so client IP and
// secure-cookie handling are correct behind the ALB. null hops => disabled (dev).
app.set('trust proxy', config.trustProxyHops == null ? false : config.trustProxyHops);

// CSRF/Origin guard for all unsafe /api methods (dormant in file/ldap mode).
// Mounted BEFORE the body parsers: it needs only headers, so a cross-origin or
// non-JSON write is rejected before we parse (and buffer) the request body.
app.use('/api', originCheck(config));

//Limit for images
app.use(express.json({ limit: '2mb' }));
// Allow urlencoded form data if needed (optional but common)
app.use(express.urlencoded({ extended: true }));

// Server-side session. Dormant in file/ldap mode: saveUninitialized:false means
// no cookie is issued until an identity (or pending OIDC flow) is written.
app.use(sessionParser);

// Serve static files like images from /public (public)
app.use('/public', express.static(path.join(__dirname, 'data/public')));

// --- Public API surface (no session gate) --------------------------------
app.use('/api', createHealthRouter({ config, oidcClient }));
app.use('/api', createAuthRouter({ config, oidcClient, socketRegistry, refreshCoordinator }));
app.use('/api', createLoginRouter({ config }));

// --- Everything below requires a session under enforcement (a pure ---------
// --- passthrough in file/ldap mode) ---------------------------------------
app.use('/api', requireSession(config, oidcClient, socketRegistry, refreshCoordinator));

// Static JSON data — gated (serves data/json).
app.use('/api/json', express.static(path.join(__dirname, 'data/json')));

app.use('/api', roadmapRoutes);
app.use('/api', heartbeatRoutes);
app.use('/api', trackerRoutes);
app.use('/api', roadmapPublicRoutes);
app.use('/api', scenarioRoutes);
app.use('/api', copyScenarios);
app.use('/api/', ganttQueryRoutes);
app.use('/api/', filtersRoute);
app.use('/api', ganttRoutes);
app.use('/api', toolsRoutes);
app.use('/api', collabRoutes);

module.exports = app;