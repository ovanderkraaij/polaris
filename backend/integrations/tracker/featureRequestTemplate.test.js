const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    validateFrDescriptionHtml,
    validateFeatureRequestSubmit,
    FR_HTML_TEMPLATE_EXAMPLE,
} = require('./featureRequestTemplate');

const VALID_HTML = FR_HTML_TEMPLATE_EXAMPLE.replace(/…/g, 'Example content for testing purposes.');

describe('validateFrDescriptionHtml', () => {
    it('accepts complete HTML template', () => {
        const r = validateFrDescriptionHtml(VALID_HTML);
        assert.equal(r.ok, true);
        assert.equal(r.missing.length, 0);
    });

    it('rejects missing Evidence section', () => {
        const html = VALID_HTML.replace(/<strong>Evidence<\/strong>[\s\S]*/, '');
        const r = validateFrDescriptionHtml(html);
        assert.equal(r.ok, false);
    });

    it('rejects placeholder Evidence content', () => {
        const html = VALID_HTML.replace(
            /<p><strong>Evidence<\/strong><\/p>[\s\S]*$/,
            '<p><strong>Evidence</strong></p><p>TBD — to be provided later.</p>'
        );
        const r = validateFrDescriptionHtml(html);
        assert.equal(r.ok, false);
        assert.ok(r.errors.some((e) => /evidence/i.test(e)));
    });
});

describe('validateFeatureRequestSubmit', () => {
    it('requires subject and valid description', () => {
        const ok = validateFeatureRequestSubmit({
            subject: 'Test FR',
            descriptionHtml: VALID_HTML,
        });
        assert.equal(ok.ok, true);

        const bad = validateFeatureRequestSubmit({ subject: '', descriptionHtml: VALID_HTML });
        assert.equal(bad.ok, false);
    });
});
