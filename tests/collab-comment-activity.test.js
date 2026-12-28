const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const collabSource = fs.readFileSync('cms-svelte-collab/src/CollabApp.svelte', 'utf8');
const dashboardSource = fs.readFileSync('cms-root-orchestration/public/dashboard.js', 'utf8');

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

function extractBetween(text, start, end) {
  const s = text.indexOf(start);
  const e = text.indexOf(end, s + start.length);
  assert.notEqual(s, -1, `missing start: ${start}`);
  assert.notEqual(e, -1, `missing end: ${end}`);
  return text.slice(s, e);
}

function loadFormatEvent() {
  let fnSource = extractBetween(collabSource, '  function formatEvent', '  function handleCmsEvent').trim();
  fnSource = fnSource.replace('function formatEvent(type: ActivityType, detail: Record<string, unknown>) {', 'function formatEvent(type, detail) {');
  return new Function(`
    let currentUser = { name: 'Admin User', role: 'Administrator' };
    ${fnSource}
    return { formatEvent, setUser(user) { currentUser = user; } };
  `)();
}

function loadMutations(initial) {
  const saveSource = extractBetween(collabSource, '  function saveEdit', '  function deleteComment').trim()
    .replace('function saveEdit(comment: Comment) {', 'function saveEdit(comment) {');
  const deleteSource = extractBetween(collabSource, '  function deleteComment', '  function toggleResolved').trim()
    .replace('function deleteComment(comment: Comment) {', 'function deleteComment(comment) {');
  return new Function('initial', `
    let comments = initial.comments;
    let editingId = initial.editingId || '';
    let editingBody = initial.editingBody || '';
    let allow = initial.allow !== false;
    let persistOK = initial.persistOK !== false;
    const currentUser = { name: initial.actor || 'Editor User', role: 'Editor', authenticated: true };
    const emitted = [];
    function ensureActiveSession() { return true; }
    function canModerate(comment) { return allow && Boolean(comment); }
    function persistComments(next) { if (!persistOK) return false; comments = next; return true; }
    function extractMentions(text) { return Array.from(new Set((text.match(/@[A-Za-z][A-Za-z0-9._-]*/g) || []).map(value => value.slice(1)))); }
    function emit(type, detail) { emitted.push({ type, detail }); }
    ${saveSource}
    ${deleteSource}
    return {
      save(comment, body) { editingId = comment.id; editingBody = body; saveEdit(comment); },
      remove(comment) { deleteComment(comment); },
      setPersist(ok) { persistOK = ok; },
      setAllow(ok) { allow = ok; },
      comments() { return comments; },
      editing() { return { editingId, editingBody }; },
      emitted() { return emitted; }
    };
  `)(initial);
}

test('platform contract registers comment edit/delete events and requires commentId and articleId', () => {
  const { window } = createPlatform();
  assert.ok(window.CMSPlatform.events.includes('comment:updated'));
  assert.ok(window.CMSPlatform.events.includes('comment:deleted'));
  assert.equal(window.CMSPlatform.validateEvent('comment:updated', {commentId: 'comment-1', articleId: 'article-1'}).valid, true);
  assert.equal(window.CMSPlatform.validateEvent('comment:deleted', {commentId: 'comment-1', articleId: 'article-1'}).valid, true);
  assert.equal(window.CMSPlatform.validateEvent('comment:updated', {id: 'comment-1', articleId: 'article-1'}).valid, false);
  assert.equal(window.CMSPlatform.validateEvent('comment:updated', {commentId: 'comment-1'}).valid, false);
  assert.equal(window.CMSPlatform.validateEvent('comment:deleted', {commentId: 'comment-1', articleId: '  '}).valid, false);
  assert.equal(window.CMSPlatform.validateEvent('comment:created', {commentId: 'comment-1'}).valid, true);
  assert.equal(window.CMSPlatform.validateEvent('comment:resolved', {commentId: 'comment-1'}).valid, true);
  let published;
  window.CMSPlatform.subscribe('comment:updated', event => { published = event.detail; });
  assert.equal(window.CMSPlatform.publish('comment:updated', {commentId: 'comment-1', articleId: 'article-1', actor: 'Editor User'}), true);
  assert.equal(published.version, 2);
  assert.equal(published.commentId, 'comment-1');
  assert.equal(published.articleId, 'article-1');
  assert.equal(window.CMSPlatform.publish('comment:deleted', {commentId: 'comment-1'}), false);
  let nativeDelete;
  window.CMSPlatform.subscribe('comment:deleted', event => { nativeDelete = event.detail; });
  window.dispatchEvent(new CustomEvent('comment:deleted', {detail: {commentId: 'comment-2', articleId: 'article-2'}}));
  assert.equal(nativeDelete.version, 2);
  assert.equal(nativeDelete.source, 'legacy-mfe');
  assert.equal(nativeDelete.contractValid, true);
  assert.ok(nativeDelete.occurredAt);
  let invalidNative;
  window.CMSPlatform.subscribe('comment:updated', event => { if (event.detail && event.detail.id) invalidNative = event.detail; });
  window.dispatchEvent(new CustomEvent('comment:updated', {detail: {id: 'comment-2', articleId: 'article-2'}}));
  assert.equal(invalidNative.contractValid, false);
  assert.match(invalidNative.contractError, /commentId/);
});

test('collaboration subscribes to comment updates and deletions and renders safe descriptions', () => {
  assert.match(collabSource, /'comment:created' \| 'comment:updated' \| 'comment:resolved' \| 'comment:deleted'/);
  const eventTypesLine = collabSource.split('\n').find(line => line.includes('const EVENT_TYPES'));
  const eventTypes = Array.from(eventTypesLine.matchAll(/'([^']+)'/g), match => match[1]);
  for (const type of ['comment:created', 'comment:updated', 'comment:resolved', 'comment:deleted']) {
    assert.equal(eventTypes.filter(item => item === type).length, 1, type);
  }
  assert.match(collabSource, /interface Activity \{[\s\S]*?commentId\?: string;[\s\S]*?\}/);
  assert.match(collabSource, /commentId: detail\.commentId as string \| undefined,/);
  assert.match(collabSource, /EVENT_TYPES\.forEach\(type => window\.addEventListener\(type, handleCmsEvent as EventListener\)\);/);
  assert.match(collabSource, /EVENT_TYPES\.forEach\(type => window\.removeEventListener\(type, handleCmsEvent as EventListener\)\);/);
  const { formatEvent } = loadFormatEvent();
  assert.equal(formatEvent('comment:updated', {actor: 'Editor User', articleTitle: 'Launch notes'}), 'Editor User edited a comment in Launch notes');
  assert.equal(formatEvent('comment:deleted', {actor: 'Editor User', articleTitle: 'Launch notes'}), 'Editor User deleted a comment in Launch notes');
  assert.equal(formatEvent('comment:updated', {actor: 'Editor User'}), 'Editor User edited a comment in an article');
  assert.equal(formatEvent('comment:deleted', {}), 'Admin User deleted a comment in an article');
});

test('saveEdit emits one safe comment:updated event only after persistence succeeds', () => {
  const comment = {id: 'comment-1', articleId: 'article-1', articleTitle: 'Launch notes', body: 'Original private body', resolved: false, author: 'Editor User', mentions: []};
  const mutations = loadMutations({comments: [comment]});
  mutations.save(comment, 'Edited private body @Maya');
  const updated = mutations.comments();
  assert.equal(updated.length, 1);
  assert.equal(updated[0].body, 'Edited private body @Maya');
  assert.deepEqual(Array.from(updated[0].mentions), ['Maya']);
  assert.ok(updated[0].updatedAt);
  assert.deepEqual(mutations.editing(), {editingId: '', editingBody: ''});
  const events = mutations.emitted();
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'comment:updated');
  const detail = events[0].detail;
  assert.equal(detail.commentId, 'comment-1');
  assert.equal(detail.articleId, 'article-1');
  assert.equal(detail.articleTitle, 'Launch notes');
  assert.equal(detail.actor, 'Editor User');
  assert.equal(detail.updatedAt, updated[0].updatedAt);
  assert.equal(Object.prototype.hasOwnProperty.call(detail, 'body'), false);
  assert.equal(JSON.stringify(detail).includes('private body'), false);
  assert.equal(JSON.stringify(detail).includes('Maya'), false);
  assert.equal(Object.keys(detail).sort().join(','), 'actor,articleId,articleTitle,commentId,updatedAt');

  const failed = loadMutations({comments: [comment], persistOK: false});
  failed.save(comment, 'Should not publish');
  assert.equal(failed.emitted().length, 0);
  assert.equal(failed.comments()[0].body, 'Original private body');
  assert.deepEqual(failed.editing(), {editingId: 'comment-1', editingBody: 'Should not publish'});

  const blocked = loadMutations({comments: [comment], allow: false});
  blocked.save(comment, 'Should not publish');
  assert.equal(blocked.emitted().length, 0);
  assert.equal(blocked.comments()[0].body, 'Original private body');

  const empty = loadMutations({comments: [comment]});
  empty.save(comment, '   ');
  assert.equal(empty.emitted().length, 0);
  assert.equal(empty.comments()[0].body, 'Original private body');
});

test('deleteComment emits one safe comment:deleted event only after persistence succeeds', () => {
  const comment = {id: 'comment-2', articleId: 'article-2', articleTitle: 'Release plan', body: 'Secret discussion text', resolved: false, author: 'Editor User', mentions: []};
  const mutations = loadMutations({comments: [comment]});
  mutations.remove(comment);
  assert.equal(mutations.comments().length, 0);
  const events = mutations.emitted();
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'comment:deleted');
  const detail = events[0].detail;
  assert.equal(detail.commentId, 'comment-2');
  assert.equal(detail.articleId, 'article-2');
  assert.equal(detail.articleTitle, 'Release plan');
  assert.equal(detail.actor, 'Editor User');
  assert.equal(Object.prototype.hasOwnProperty.call(detail, 'body'), false);
  assert.equal(JSON.stringify(detail).includes('Secret discussion text'), false);
  assert.equal(Object.keys(detail).sort().join(','), 'actor,articleId,articleTitle,commentId');

  const failed = loadMutations({comments: [comment], persistOK: false});
  failed.remove(comment);
  assert.equal(failed.emitted().length, 0);
  assert.equal(failed.comments().length, 1);
  assert.equal(failed.comments()[0].id, 'comment-2');

  const blocked = loadMutations({comments: [comment], allow: false});
  blocked.remove(comment);
  assert.equal(blocked.emitted().length, 0);
  assert.equal(blocked.comments().length, 1);
});

test('root dashboard subscribes to comment edit and delete events and renders activity details', () => {
  const listenerLine = dashboardSource.split('\n').find(line => line.includes("window.addEventListener(name,render)"));
  assert.ok(listenerLine);
  for (const name of ['comment:created', 'comment:updated', 'comment:resolved', 'comment:deleted']) {
    assert.ok(listenerLine.includes(`'${name}'`), name);
  }
  assert.match(dashboardSource, /item\.detail\|\|item\.message\|\|item\.title\|\|item\.type/);
});
