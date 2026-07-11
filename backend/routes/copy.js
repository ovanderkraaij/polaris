const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();

router.post('/copy', (req, res) => {
    const { source, target } = req.body;

    const sourcePath = path.join(__dirname, '../data/json', `${source}.json`);
    const targetPath = path.join(__dirname, '../data/json', `${target}.json`);

    try {
        if (!fs.existsSync(sourcePath)) {
            console.error("❌ Source file not found:", sourcePath);
            return res.status(404).json({ error: 'Source not found' });
        }

        const data = fs.readFileSync(sourcePath);
        fs.writeFileSync(targetPath, data);

        console.log(`✅ Copied ${source}.json → ${target}.json`);
        res.json({ success: true });

    } catch (err) {
        console.error('❌ Copy failed:', err); // ← this line is crucial
        res.status(500).json({ error: 'Copy failed' });
    }
});

module.exports = router;