const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {
  validateDecisionNote,
  isReturnForChanges,
  canPerformArticleTransition
} = require('../cms-react-editorial/src/article-workflow');

const collabSource = fs.readFileSync('cms-svelte-collab/src/CollabApp.svelte', 'utf8');
const editorialSource = fs.readFileSync('cms-react-editorial/src/EditorialApp.tsx', 'utf8');

function createPlatform() {
  const listeners = Object.create(null);
  const values = new Map();
  class CustomEvent {
    constructor(type, options) { this.type = type; this.detail = options && options.detail; }
  }
  const window = {
    CustomEvent,
    console: { warn() {} },
    localStorage: {
      getItem(key) { return values.has(key) ? values.get(key) : null; },
      setItem(key, value) { values.set(key, String(value)); },
      removeItem(key) { values.delete(key); }
    },
    addEventListener(type, handler) { (listeners[type] || (listeners[type] = [])).push(handler); },
    removeEventListener(type, handler) { listeners[type] = (listeners[type] || []).filter(item => item !== handler); },
    dispatchEvent(event) { (listeners[event.type] || []).slice().forEach(handler => handler(event)); return true; }
  };
  vm.runInNewContext(fs.readFileSync('cms-root-orchestration/public/platform.js', 'utf8'), {
    window, CustomEvent, Date, Object, Array, String, Number, JSON
  });
  return { window };
}

function loadFormatEvent() {
  const start = collabSource.indexOf('  function formatEvent');
  const end = collabSource.indexOf('  function handleCmsEvent');
  assert.notEqual(start, -1, 'missing formatEvent');
  assert.notEqual(end, -1, 'missing handleCmsEvent');
  let fnSource = collabSource.slice(start, end).trim();
  fnSource = fnSource.replace('function formatEvent(type: ActivityType, detail: Record<string, unknown>) {', 'function formatEvent(type, detail) {');
  return new Function(`
    let currentUser = { name: 'Admin User', role: 'Administrator' };
    ${fnSource}
    return formatEvent;
  `)();
}

test('returning an article from Review to Draft requires a non-empty decision note', () => {
  assert.equal(isReturnForChanges('Review', 'Draft'), true);
  assert.equal(isReturnForChanges('Draft', 'Review'), false);
  assert.equal(isReturnForChanges('Review', 'Published'), false);

  const accepted = validateDecisionNote('Review', 'Draft', '  Add sources for the cost claim.  ');
  assert.equal(accepted.valid, true);
  assert.equal(accepted.note, 'Add sources for the cost claim.');

  for (const value of ['', '   ', '\n\t ', null, undefined, 42, {}, []]) {
    const result = validateDecisionNote('Review', 'Draft', value);
    assert.equal(result.valid, false, `should reject ${JSON.stringify(value)}`);
    assert.match(result.reason, /decision note/i);
  }
  assert.equal(validateDecisionNote('Review', 'Draft', 'x'.repeat(500)).valid, true);
  assert.equal(validateDecisionNote('Review', 'Draft', 'x'.repeat(501)).valid, false);

  for (const [current, target] of [['Review', 'Published'], ['Draft', 'Review'], ['Published', 'Draft'], ['Published', 'Archived'], ['Archived', 'Draft']]) {
    const result = validateDecisionNote(current, target, undefined);
    assert.equal(result.valid, true, `${current} -> ${target}`);
    assert.equal(result.note, '');
  }

  assert.equal(canPerformArticleTransition('Editor', 'Review', 'Draft'), true);
  assert.equal(canPerformArticleTransition('Contributor', 'Review', 'Draft'), true);
});

test('platform contract requires a decision note on Review to Draft status events', () => {
  const { window } = createPlatform();
  const base = { articleId: 'article-1', status: 'Draft', previousStatus: 'Review' };
  assert.equal(window.CMSPlatform.validateEvent('article:status_changed', base).valid, false);
  assert.equal(window.CMSPlatform.validateEvent('article:status_changed', { ...base, decisionNote: '   ' }).valid, false);
  assert.equal(window.CMSPlatform.validateEvent('article:status_changed', { ...base, decisionNote: 'Needs sources' }).valid, true);
  assert.equal(window.CMSPlatform.validateEvent('article:status_changed', { articleId: 'article-1', status: 'Published', previousStatus: 'Review' }).valid, true);
  assert.equal(window.CMSPlatform.validateEvent('article:status_changed', { articleId: 'article-1', status: 'Draft' }).valid, true);

  let received;
  window.CMSPlatform.subscribe('article:status_changed', event => { received = event.detail; });
  assert.equal(window.CMSPlatform.publish('article:status_changed', { ...base }), false);
  assert.equal(window.CMSPlatform.publish('article:status_changed', { ...base, decisionNote: 'Needs sources', actor: 'Editor User', updatedAt: '2027-01-02T00:00:00.000Z' }), true);
  assert.equal(received.articleId, 'article-1');
  assert.equal(received.decisionNote, 'Needs sources');
  assert.equal(received.actor, 'Editor User');
  assert.ok(received.occurredAt);
});

test('collaboration activity records and displays the reviewer decision note safely', () => {
  const formatEvent = loadFormatEvent();
  const note = 'Add <img src=x onerror=alert(1)> sources';
  assert.equal(
    formatEvent('article:status_changed', { actor: 'Editor User', articleTitle: 'Launch notes', status: 'Draft', previousStatus: 'Review', decisionNote: note }),
    `Editor User returned Launch notes for changes: ${note}`
  );
  assert.equal(
    formatEvent('article:status_changed', { actor: 'Editor User', articleTitle: 'Launch notes', status: 'Draft', previousStatus: 'Review', decisionNote: '   ' }),
    'Editor User changed Launch notes status to Draft'
  );
  assert.equal(
    formatEvent('article:status_changed', { actor: 'Editor User', articleTitle: 'Launch notes', status: 'Published', previousStatus: 'Review' }),
    'Editor User changed Launch notes status to Published'
  );

  assert.match(collabSource, /decisionNote: detail\.decisionNote\.trim\(\)/);
  const feedLine = collabSource.split('\n').find(line => line.includes('{item.detail}'));
  assert.ok(feedLine, 'feed renders item.detail');
  assert.equal(feedLine.includes('{@html'), false);
  assert.equal(collabSource.includes('{@html'), false);
});

test('editorial UI asks for the note on return and keeps it in article history', () => {
  assert.match(editorialSource, /validateDecisionNote/);
  assert.match(editorialSource, /const note = validateDecisionNote\(current, target, decisionNote\);/);
  assert.match(editorialSource, /note\.valid/);
  assert.match(editorialSource, /Returned to Draft with decision note: \$\{note\.note\}/);
  assert.match(editorialSource, /emitArticleEvent\('status', updated, current, note\.note \|\| undefined\)/);
  assert.match(editorialSource, /decisionNote \? \{ decisionNote \} : \{\}/);
  assert.match(editorialSource, /aria-label="Decision note"/);
  assert.match(editorialSource, /ReturnForChanges articleId=\{article\.id\}/);
  assert.match(editorialSource, /\{revision\.summary\}/);
  const historyLine = editorialSource.split('\n').find(line => line.includes('{revision.summary}'));
  assert.ok(historyLine);
  assert.equal(historyLine.includes('dangerouslySetInnerHTML'), false);
  assert.equal(historyLine.includes('{@html'), false);
});
