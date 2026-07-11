const fs = require('fs');
const path = require('path');

const TEMPLATES_DIR = path.join(__dirname, '../data/templates');
const MANIFEST_PATH = path.join(TEMPLATES_DIR, 'manifest.json');

const MIME_BY_EXTENSION = {
    '.potx': 'application/vnd.openxmlformats-officedocument.presentationml.template',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

function loadManifestEntries() {
    const raw = fs.readFileSync(MANIFEST_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    const rows = Array.isArray(parsed) ? parsed : parsed.templates;
    if (!Array.isArray(rows)) {
        throw new Error('INVALID_MANIFEST');
    }
    return rows;
}

function listPortfolioTemplates() {
    return loadManifestEntries().map((entry) => ({
        id: entry.id,
        name: entry.name,
        description: entry.description,
        format: entry.format,
        extension: entry.extension,
        downloadPath: `/api/tools/templates/${entry.id}/download`,
    }));
}

function resolvePortfolioTemplate(id) {
    const entry = loadManifestEntries().find((row) => row.id === id);
    if (!entry?.filename) return null;

    const filePath = path.resolve(TEMPLATES_DIR, entry.filename);
    const relative = path.relative(TEMPLATES_DIR, filePath);
    if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
    if (!fs.existsSync(filePath)) return null;

    const ext = path.extname(entry.filename).toLowerCase();
    const mimeType = MIME_BY_EXTENSION[ext] || 'application/octet-stream';
    const downloadName = `${entry.id}${entry.extension || ext}`;

    return { entry, filePath, mimeType, downloadName };
}

module.exports = {
    listPortfolioTemplates,
    resolvePortfolioTemplate,
};
