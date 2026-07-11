const express = require('express');
const fs = require('fs');
const path = require('path');

const router = express.Router();

/** Count epics placed on the roadmap (non-mirror, delivered). */
function countPlacedEpics(roadmapData) {
    let n = 0;
    for (const release of roadmapData?.releases || []) {
        for (const pi of release.initiatives || []) {
            if (!pi?.link || pi.candidate || pi._mirrorShell) continue;
            if (pi.deliveredInRelease === true) n += 1;
        }
    }
    return n;
}

router.post('/save', (req, res) => {
    const { version, data } = req.body;

    console.log("📨 Incoming save for:", version);
    console.log("📦 Data keys:", Object.keys(data || {}));

    if (!version || !data) {
        return res.status(400).json({ error: 'Missing version or data' });
    }

    const filePath = path.join(__dirname, '../data/json', `${version}.json`);
    console.log("📁 Target path:", filePath);

    try {
        const incomingEpics = countPlacedEpics(data);
        if (fs.existsSync(filePath)) {
            let existingEpics = 0;
            try {
                const existing = JSON.parse(fs.readFileSync(filePath, 'utf8'));
                existingEpics = countPlacedEpics(existing);
            } catch {
                /* ignore parse errors */
            }
            if (existingEpics > 0 && incomingEpics === 0) {
                console.warn(
                    `🛑 Refused save: would wipe ${existingEpics} placed epic(s) from ${version}.json`
                );
                return res.status(409).json({
                    error: 'REFUSE_EMPTY_ROADMAP_SAVE',
                    message:
                        'Save rejected because it would remove all epics from the roadmap. Reload the page and try again.',
                    existingEpics,
                    incomingEpics,
                });
            }
        }

        fs.mkdirSync(path.dirname(filePath), { recursive: true }); // <- ensure folder exists
        if (fs.existsSync(filePath)) {
            const backupPath = `${filePath}.bak`;
            fs.copyFileSync(filePath, backupPath);
        }
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
        console.log("✅ File written:", filePath);
        res.json({ success: true, savedAs: `${version}.json` });
    } catch (err) {
        console.error("❌ Error writing file:", err);
        res.status(500).json({ error: 'Failed to save file' });
    }
});


router.get('/roadmaps/:version', (req, res) => {
    const filePath = path.join(__dirname, '../data/json', `${req.params.version}.json`);

    if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: 'Version not found' });
    }

    res.sendFile(filePath, (err) => {
        if (err) {
            console.error(`❌ Failed to send file ${filePath}:`, err);
            res.status(500).json({ error: 'Failed to load roadmap data' });
        }
    });
});

module.exports = router;