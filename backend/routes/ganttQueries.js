const express = require('express');
const fs = require('fs').promises;
const path = require('path');

const router = express.Router();
const filePath = path.join(__dirname, '../data/json/globalGanttQueries.json');

async function readQueries() {
    try {
        const data = await fs.readFile(filePath, 'utf-8');
        return JSON.parse(data);
    } catch (err) {
        return [];
    }
}

async function writeQueries(queries) {
    await fs.writeFile(filePath, JSON.stringify(queries, null, 2), 'utf-8');
}

// GET /api/ganttQueries
router.get('/ganttQueries', async (_req, res) => {
    const queries = await readQueries();
    res.json(queries);
});

// POST /api/ganttQueries
router.post('/ganttQueries', async (req, res) => {
    const newQuery = req.body;
    if (!newQuery || !newQuery.name) {
        return res.status(400).json({ error: 'Missing query name' });
    }

    const queries = await readQueries();
    const index = queries.findIndex(q => q.name === newQuery.name);
    if (index !== -1) {
        queries[index] = newQuery;
    } else {
        queries.push(newQuery);
    }
    await writeQueries(queries);
    res.json({ success: true });
});

// DELETE /api/ganttQueries/:name
router.delete('/ganttQueries/:name', async (req, res) => {
    const name = req.params.name;
    const queries = await readQueries();
    const filtered = queries.filter(q => q.name !== name);
    if (filtered.length === queries.length) {
        return res.status(404).json({ error: 'Query not found' });
    }
    await writeQueries(filtered);
    res.json({ success: true });
});

module.exports = router;