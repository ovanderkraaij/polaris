const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { parseSecret } = require('./sessionMiddleware');

describe('sessionMiddleware.parseSecret', () => {
    it('parses a JSON array string into a secret array (signing-key rotation)', () => {
        assert.deepEqual(parseSecret('["new","old"]'), ['new', 'old']);
    });

    it('passes a plain string through unchanged', () => {
        assert.equal(parseSecret('plain-secret'), 'plain-secret');
    });

    it('returns malformed array-like input as-is (fail safe)', () => {
        assert.equal(parseSecret('[bad'), '[bad');
    });

    it('ignores a non-string-element array and returns the raw string', () => {
        assert.equal(parseSecret('[1,2]'), '[1,2]');
    });

    it('leaves non-string input untouched', () => {
        assert.equal(parseSecret(undefined), undefined);
    });
});
