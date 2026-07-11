const express = require('express');
const router = express.Router();

const activeUsers = new Map();

router.post('/heartbeat', (req, res) => {
    const { username } = req.body;

    if (username) {
        activeUsers.set(username, Date.now());
        console.log(`[HEARTBEAT] ${username} @ ${new Date().toISOString()}`);
    } else {
        console.warn('[HEARTBEAT] Missing username in request body');
    }

    res.json({ success: true });
});

router.get('/active-users', (req, res) => {
    const cutoff = Date.now() - 60 * 1000;
    const online = Array.from(activeUsers.entries())
        .filter(([_, lastSeen]) => lastSeen > cutoff)
        .map(([username]) => username);

    console.log(`[ACTIVE USERS] Returned: ${online.join(', ')}`);
    res.json({ online });
});

module.exports = router;