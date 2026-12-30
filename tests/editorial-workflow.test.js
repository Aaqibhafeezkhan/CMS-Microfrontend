const test = require('node:test');
const assert = require('node:assert/strict');
const {
  canPerformArticleTransition,
  isValidArticleTransition
} = require('../cms-react-editorial/src/article-workflow');

test('allows only the supported editorial lifecycle transitions', () => {
  const valid = [
    ['Draft', 'Review'],
    ['Review', 'Draft'],
    ['Review', 'Published'],
    ['Published', 'Draft'],
    ['Published', 'Archived'],
    ['Archived', 'Draft']
  ];
  valid.forEach(([current, target]) => {
    assert.equal(isValidArticleTransition(current, target), true, current + ' -> ' + target);
  });

  const invalid = [
    ['Draft', 'Published'],
    ['Draft', 'Archived'],
    ['Review', 'Archived'],
    ['Published', 'Review'],
    ['Archived', 'Published'],
    ['Archived', 'Review']
  ];
  invalid.forEach(([current, target]) => {
    assert.equal(isValidArticleTransition(current, target), false, current + ' -> ' + target);
  });
});

test('enforces role permissions independently of the UI', () => {
  const transitions = [
    ['Draft', 'Review'],
    ['Review', 'Draft'],
    ['Review', 'Published'],
    ['Published', 'Draft'],
    ['Published', 'Archived'],
    ['Archived', 'Draft']
  ];
  transitions.forEach(([current, target]) => {
    assert.equal(canPerformArticleTransition('Administrator', current, target), true);
    assert.equal(canPerformArticleTransition('Editor', current, target), true);
  });

  assert.equal(canPerformArticleTransition('Contributor', 'Draft', 'Review'), false);
  assert.equal(canPerformArticleTransition('Contributor', 'Review', 'Published'), false);
  assert.equal(canPerformArticleTransition('Contributor', 'Published', 'Archived'), false);
  assert.equal(canPerformArticleTransition('Contributor', 'Review', 'Draft'), true);
  assert.equal(canPerformArticleTransition('Unknown', 'Review', 'Draft'), false);
  assert.equal(canPerformArticleTransition('Contributor', 'Draft', 'Published'), false);
});

const { slugify, getSlugForTitleChange, createUniqueSlug } = require('../cms-react-editorial/src/article-slug');

test('generates non-empty slugs for Arabic, Devanagari, Cyrillic, and mixed-script titles', () => {
  assert.equal(slugify('مرحبا بالعالم'), 'مرحبا-بالعالم');
  assert.equal(slugify('नमस्ते दुनिया'), 'नमस्ते-दुनिया');
  assert.equal(slugify('Привет, мир!'), 'привет-мир');
  assert.equal(slugify('CMS منصة 管理 2026'), 'cms-منصة-管理-2026');
});

test('collapses punctuation and gives punctuation-only titles a stable fallback', () => {
  assert.equal(slugify('  Hello   —  world!!  '), 'hello-world');
  assert.equal(slugify('!!! ••• ---'), 'article');
  assert.equal(slugify('   '), 'article');
});

test('generates deterministic article-specific suffixes for colliding slugs', () => {
  const existing = [{ id: 'article-one', slug: 'مرحبا-بالعالم' }];
  assert.equal(createUniqueSlug('مرحبا بالعالم', existing, undefined, 'article-two'), 'مرحبا-بالعالم-ticletwo');
  assert.equal(createUniqueSlug('مرحبا بالعالم', existing, undefined, 'article-two'), 'مرحبا-بالعالم-ticletwo');
  assert.equal(
    createUniqueSlug('مرحبا بالعالم', [...existing, { id: 'another', slug: 'مرحبا-بالعالم-article' }], undefined, 'article-two'),
    'مرحبا-بالعالم-ticletwo-2'
  );
});

test('does not overwrite a manually edited slug when the title changes', () => {
  assert.equal(getSlugForTitleChange('नया शीर्षक', 'my-custom-path', true), 'my-custom-path');
  assert.equal(getSlugForTitleChange('नया शीर्षक', 'old-auto-slug', false), 'नया-शीर्षक');
});
