const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const source = readFileSync(join(__dirname, '../static/js/book-fragment.js'), 'utf8');
const fragment = runInNewContext(source + '\nbookFragment');

test('published anchors take precedence, including a primed line and verse zero', () => {
    assert.equal(fragment('c1p16′', 1, 16, 'ILLU-WOH-1C.I:16p'), '#c1p16′');
    assert.equal(fragment('', 1, 0), '#c1p0');
    assert.equal(fragment(null, null, null, 'GEN-WOH-1:26'), '#c1p26');
});

test('Bifrost references outside chapter and verse notation preserve column and punctuation', () => {
    assert.equal(fragment(null, 1, 12, 'APPU-WOH-1.1A.II:12'), '#APPU-WOH-1.1A.II%3A12');
    assert.equal(fragment('', null, null, 'THOM-42'), '#THOM-42');
    assert.equal(fragment('', null, null, "ETANA-WOH-SBH:r.10'"), '#ETANA-WOH-SBH%3Ar.10%27');
});

test('a missing or invalid address never produces a broken hash or a second URL', () => {
    assert.equal(fragment(null, null, null), '');
    assert.equal(fragment('#unrelated', -1, 'x', '/notes?view=all'), '');
    assert.equal(fragment('c3p7#x', 3, 7, 'invalid ref'), '#c3p7');
});
