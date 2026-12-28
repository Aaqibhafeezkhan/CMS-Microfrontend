const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const source = fs.readFileSync('cms-svelte-collab/src/CollabApp.svelte', 'utf8');
const GUEST = { authenticated: false, name: 'Guest', role: null };

function extractFunction(name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `missing function ${name}`);
  const braceStart = source.indexOf('{', start);
  let depth = 0;
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let i = braceStart; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];
    if (lineComment) {
      if (ch === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (ch === '*' && next === '/') { blockComment = false; i++; }
      continue;
    }
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && next === '/') { lineComment = true; i++; continue; }
    if (ch === '/' && next === '*') { blockComment = true; i++; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`unbalanced function ${name}`);
}

function loadReadSession() {
  const fn = extractFunction('readSession').replace('function readSession(): Session {', 'function readSession() {');
  return new Function('localStorage', 'SESSION_KEY', 'ROLES', 'Date', `return (${fn});`);
}

function readSessionWith(value, now = Date.now()) {
  const storage = typeof value === 'function' ? { getItem: value } : { getItem: key => (key === 'cms_session' ? value : null) };
  return loadReadSession()(storage, 'cms_session', ['Administrator', 'Editor', 'Contributor'], { now: () => now })();
}

function readJsonWith(session, now) {
  return readSessionWith(JSON.stringify(session), now);
}

function createCanModerate() {
  const fn = extractFunction('canModerate').replace('function canModerate(comment?: Comment) {', 'function canModerate(comment) {');
  return new Function(`let currentUser = { authenticated: false, name: 'Guest', role: null };\n${fn}\nreturn { setUser(user) { currentUser = user; }, canModerate };`)();
}

function createApplySessionEvent() {
  const fn = extractFunction('applySessionEvent').replace('function applySessionEvent(type: ActivityType): boolean {', 'function applySessionEvent(type) {');
  return new Function(`
    let currentUser = { authenticated: true, name: 'Editor User', role: 'Editor' };
    let editingId = 'comment-1';
    let editingBody = 'draft';
    let mentionOpen = true;
    let mentionQuery = 'ma';
    let timerCleared = 0;
    let syncCalls = 0;
    function clearExpiryTimer() { timerCleared += 1; }
    function syncSession() { syncCalls += 1; currentUser = { authenticated: true, name: 'Admin User', role: 'Administrator' }; }
    ${fn}
    return {
      applySessionEvent,
      snapshot() { return { currentUser, editingId, editingBody, mentionOpen, mentionQuery, timerCleared, syncCalls }; }
    };
  `)();
}

test('missing or unreadable sessions become a guest', () => {
  assert.deepEqual(readSessionWith(null), GUEST);
  assert.deepEqual(readSessionWith(''), GUEST);
  assert.deepEqual(readSessionWith(() => { throw new Error('storage blocked'); }), GUEST);
});

test('malformed sessions are rejected instead of falling back to Contributor', () => {
  const now = 1000000;
  const valid = { user: { id: 'user-1', name: 'Ada', role: 'Editor' }, expiresAt: now + 60000 };
  const cases = [
    '{broken',
    'null',
    '[]',
    '"Editor"',
    JSON.stringify({ ...valid, user: null }),
    JSON.stringify({ ...valid, user: [] }),
    JSON.stringify({ ...valid, user: { ...valid.user, id: '' } }),
    JSON.stringify({ ...valid, user: { ...valid.user, id: '   ' } }),
    JSON.stringify({ ...valid, user: { ...valid.user, id: 42 } }),
    JSON.stringify({ ...valid, user: { ...valid.user, role: 'Owner' } }),
    JSON.stringify({ ...valid, user: { id: 'user-1', name: 'Ada' } }),
    JSON.stringify({ ...valid, expiresAt: undefined }),
    JSON.stringify({ ...valid, expiresAt: 'soon' }),
    JSON.stringify({ ...valid, expiresAt: null }),
    JSON.stringify({ role: 'Administrator', name: 'Mallory' }),
  ];
  for (const raw of cases) assert.deepEqual(readSessionWith(raw, now), GUEST, raw);
});

test('expired sessions become a guest while future expiry is accepted', () => {
  const now = 1000000;
  const session = { user: { id: 'user-1', name: 'Ada', role: 'Editor' }, issuedAt: now - 1000, expiresAt: now - 1 };
  assert.deepEqual(readJsonWith(session, now), GUEST);
  session.expiresAt = now;
  assert.deepEqual(readJsonWith(session, now), GUEST);
  session.expiresAt = now + 1;
  assert.deepEqual(readJsonWith(session, now), { authenticated: true, name: 'Ada', role: 'Editor' });
  session.expiresAt = String(now + 1000);
  assert.deepEqual(readJsonWith(session, now), { authenticated: true, name: 'Ada', role: 'Editor' });
});

test('valid sessions preserve identity and every supported role', () => {
  const now = 5000000;
  for (const role of ['Administrator', 'Editor', 'Contributor']) {
    const session = { user: { id: 'user-1', name: ` ${role} User `, role }, issuedAt: now, expiresAt: now + 60000 };
    assert.deepEqual(readJsonWith(session, now), { authenticated: true, name: `${role} User`, role });
  }
  const byEmail = { user: { id: '  user-2  ', email: ' person@example.com ', role: 'Contributor' }, expiresAt: now + 60000 };
  assert.deepEqual(readJsonWith(byEmail, now), { authenticated: true, name: 'person@example.com', role: 'Contributor' });
  const unnamed = { user: { id: 'user-3', role: 'Contributor' }, expiresAt: now + 60000 };
  assert.deepEqual(readJsonWith(unnamed, now), { authenticated: true, name: 'Current User', role: 'Contributor' });
});

test('canModerate rejects guests and preserves valid role permissions', () => {
  const { setUser, canModerate } = createCanModerate();
  assert.equal(canModerate({ author: 'Guest' }), false);
  setUser({ authenticated: true, name: 'Admin User', role: 'Administrator' });
  assert.equal(canModerate({ author: 'Someone' }), true);
  setUser({ authenticated: true, name: 'Editor User', role: 'Editor' });
  assert.equal(canModerate({ author: 'Someone' }), true);
  setUser({ authenticated: true, name: 'Contributor User', role: 'Contributor' });
  assert.equal(canModerate({ author: 'Contributor User' }), true);
  assert.equal(canModerate({ author: 'Someone' }), false);
  assert.equal(canModerate(undefined), false);
  setUser({ authenticated: false, name: 'Contributor User', role: null });
  assert.equal(canModerate({ author: 'Contributor User' }), false);
});

test('logout clears session state and login re-checks the stored session', () => {
  const logout = createApplySessionEvent();
  assert.equal(logout.applySessionEvent('auth:logout'), true);
  assert.deepEqual(logout.snapshot(), {
    currentUser: GUEST,
    editingId: '',
    editingBody: '',
    mentionOpen: false,
    mentionQuery: '',
    timerCleared: 1,
    syncCalls: 0,
  });
  const login = createApplySessionEvent();
  assert.equal(login.applySessionEvent('auth:login'), true);
  assert.deepEqual(login.snapshot(), {
    currentUser: { authenticated: true, name: 'Admin User', role: 'Administrator' },
    editingId: 'comment-1',
    editingBody: 'draft',
    mentionOpen: true,
    mentionQuery: 'ma',
    timerCleared: 0,
    syncCalls: 1,
  });
  const other = createApplySessionEvent();
  assert.equal(other.applySessionEvent('article:created'), false);
  assert.equal(other.snapshot().syncCalls, 0);
});

test('workspace starts as guest, disables composer, guards mutations, and listens for session changes', () => {
  assert.match(source, /let currentUser: Session = \{ authenticated: false, name: 'Guest', role: null \};/);
  assert.doesNotMatch(source, /let currentUser: Session = \{ name: 'Admin User', role: 'Administrator' \};/);
  assert.match(source, /<small>\{currentUser\.authenticated \? currentUser\.role : 'Not signed in'\}<\/small>/);
  assert.match(source, /<textarea[^>]*disabled=\{!currentUser\.authenticated\}/);
  assert.match(source, /<button on:click=\{addComment\} disabled=\{!currentUser\.authenticated \|\| !newComment\.trim\(\)\}>Post comment<\/button>/);
  assert.match(source, /\{#if editingId === comment\.id && currentUser\.authenticated && canModerate\(comment\)\}/);
  for (const name of ['addComment', 'startEdit', 'saveEdit', 'deleteComment', 'toggleResolved']) {
    const body = extractFunction(name);
    assert.match(body, /ensureActiveSession\(\)/, name);
    assert.match(body, /currentUser\.authenticated/, name);
  }
  const eventHandler = extractFunction('handleCmsEvent');
  assert.match(eventHandler, /if \(type\.startsWith\('auth:'\)\) applySessionEvent\(type\);/);
  const storageHandler = extractFunction('handleStorage');
  assert.match(storageHandler, /if \(event\.key === SESSION_KEY \|\| event\.key === null\) syncSession\(\);/);
  assert.match(source, /window\.addEventListener\('storage', handleStorage\)/);
  assert.match(source, /EVENT_TYPES\.forEach\(type => window\.addEventListener\(type, handleCmsEvent as EventListener\)\)/);
  assert.match(source, /const EVENT_TYPES: ActivityType\[\] = \[[^\]]*'auth:login', 'auth:logout'/);
  assert.match(source, /return \(\) => \{\s*clearExpiryTimer\(\);/);
});
