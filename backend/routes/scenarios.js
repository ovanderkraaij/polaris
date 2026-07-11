const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();

const SCENARIO_FILE = path.join(__dirname, '../data/json/scenario-names.json');

// GET scenario names
router.get('/scenario-names', (req, res) => {
    try {
        const data = fs.readFileSync(SCENARIO_FILE, 'utf8');
        res.json(JSON.parse(data));
    } catch (err) {
        console.error('Failed to read scenario names', err);
        res.status(500).json({ error: 'Failed to read scenario names' });
    }
});

// POST updated scenario names
router.post('/scenario-names', (req, res) => {
    try {
        const names = req.body;
        fs.writeFileSync(SCENARIO_FILE, JSON.stringify(names, null, 2), 'utf8');
        res.json({ success: true });
    } catch (err) {
        console.error('Failed to write scenario names', err);
        res.status(500).json({ error: 'Failed to save scenario names' });
    }
});

module.exports = router;