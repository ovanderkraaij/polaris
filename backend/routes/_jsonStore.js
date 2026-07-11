// routes/_jsonStore.js
const fs = require('fs/promises');
const path = require('path');

async function ensureDir(dir) {
    await fs.mkdir(dir, { recursive: true });
}

async function readJson(file, fallback) {
    try {
        const raw = await fs.readFile(file, 'utf8');
        return JSON.parse(raw);
    } catch (e) {
        if (e.code === 'ENOENT') return fallback;
        // If a temp/partial write sneaks in, fall back instead of 500
        if (e.name === 'SyntaxError') return fallback;
        throw e;
    }
}

async function writeJson(file, data) {
    await ensureDir(path.dirname(file));
    // naive atomic-ish write
    const tmp = file + '.tmp';
    await fs.writeFile(tmp, JSON.stringify(data, null, 2));
    await fs.rename(tmp, file);
}

module.exports = { ensureDir, readJson, writeJson };