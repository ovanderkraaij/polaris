const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();

const PUBLIC_DIR = path.join(__dirname, '../data/public/');

// Ensure the public images directory exists
if (!fs.existsSync(PUBLIC_DIR)) {
    fs.mkdirSync(PUBLIC_DIR, { recursive: true });
}

router.post('/save-public-roadmap', (req, res) => {
    const { image, filename } = req.body;

    if (!image || !filename) {
        return res.status(400).json({ error: 'Image and filename are required.' });
    }

    // Strip off the data URI header (e.g., "data:image/png;base64,...")
    const base64Data = image.replace(/^data:image\/\w+;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');
    const outputPath = path.join(PUBLIC_DIR, filename);

    fs.writeFile(outputPath, buffer, err => {
        if (err) {
            console.error('❌ Failed to write image:', err);
            return res.status(500).json({ error: 'Failed to save image.' });
        }
        console.log('✅ Image saved to', outputPath);
        res.json({ success: true, path: `/data/public/${filename}` });
    });
});

module.exports = router;