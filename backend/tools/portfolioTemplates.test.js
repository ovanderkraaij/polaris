const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

const app = require('../app');

function request(method, path) {
    return new Promise((resolve, reject) => {
        const server = app.listen(0, () => {
            const { port } = server.address();
            const req = http.request(
                {
                    hostname: '127.0.0.1',
                    port,
                    method,
                    path,
                },
                (res) => {
                    const chunks = [];
                    res.on('data', (c) => chunks.push(c));
                    res.on('end', () => {
                        server.close();
                        resolve({
                            status: res.statusCode,
                            headers: res.headers,
                            body: Buffer.concat(chunks),
                        });
                    });
                }
            );
            req.on('error', (err) => {
                server.close();
                reject(err);
            });
            req.end();
        });
    });
}

describe('portfolio templates', () => {
    it('GET /api/tools/templates lists downloadable templates', async () => {
        const { status, body } = await request('GET', '/api/tools/templates');
        assert.equal(status, 200);
        const parsed = JSON.parse(body.toString('utf8'));
        assert.ok(Array.isArray(parsed.templates));
        assert.ok(parsed.templates.some((t) => t.id === 'pitch'));
        assert.match(parsed.templates[0].downloadPath, /^\/api\/tools\/templates\/.+\/download$/);
    });

    it('GET /api/tools/templates/:id/download serves the file', async () => {
        const { status, headers, body } = await request(
            'GET',
            '/api/tools/templates/pitch/download'
        );
        assert.equal(status, 200);
        assert.match(headers['content-disposition'], /attachment/);
        assert.ok(body.length > 1000);
        assert.equal(
            headers['content-type'],
            'application/vnd.openxmlformats-officedocument.presentationml.template'
        );
    });

    it('GET /api/tools/templates/business-case/download serves xlsx', async () => {
        const { status, headers, body } = await request(
            'GET',
            '/api/tools/templates/business-case/download'
        );
        assert.equal(status, 200);
        assert.match(headers['content-disposition'], /business-case\.xlsx/);
        assert.ok(body.length > 100);
        assert.equal(
            headers['content-type'],
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
    });

    it('GET /api/tools/templates/:id/download returns 404 for unknown id', async () => {
        const { status } = await request('GET', '/api/tools/templates/missing/download');
        assert.equal(status, 404);
    });
});
