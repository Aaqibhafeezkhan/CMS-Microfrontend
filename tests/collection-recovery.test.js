const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const platformSource = fs.readFileSync('cms-root-orchestration/public/platform.js', 'utf8');
const dashboardSource = fs.readFileSync('cms-root-orchestration/public/dashboard.js', 'utf8');

function createPlatform(options = {}) {
  const listeners = Object.create(null);
  const values = new Map();
  let storageEvents = [];
  class CustomEvent {
    constructor(type, detailOptions) { this.type = type; this.detail = detailOptions && detailOptions.detail; }
  }
  const window = {
    CustomEvent,
    console,
    localStorage: {
      getItem(key) {
        if (options.failReadKey && key === options.failReadKey) throw new Error('storage blocked');
        return values.has(key) ? values.get(key) : null;
      },
      setItem(key, value) {
        if (options.failWriteKey && key === options.failWriteKey) throw new Error('quota exceeded');
        values.set(key, String(value));
      },
      removeItem(key) { values.delete(key); }
    },
    addEventListener(type, handler) { (listeners[type] || (listeners[type] = [])).push(handler); },
    removeEventListener(type, handler) { listeners[type] = (listeners[type] || []).filter(item => item !== handler); },
    dispatchEvent(event) {
      if (event.type === 'cms:storage:error') storageEvents.push(event.detail);
      (listeners[event.type] || []).slice().forEach(handler => handler(event));
      return true;
    }
  };
  vm.runInNewContext(platformSource, { window, CustomEvent, Date, Object, Array, String, Number, JSON });
  return { window, values, getStorageEvents: () => storageEvents };
}

function createNode(tag, document) {
  const listeners = {};
  const element = {
    tagName: String(tag).toUpperCase(),
    className: '',
    id: '',
    href: '',
    type: '',
    textContent: '',
    children: [],
    appendChild(child) { this.children.push(child); return child; },
    replaceChildren(...kids) { this.children = kids; },
    setAttribute(name, value) { this[name] = value; },
    addEventListener(type, handler) { (listeners[type] || (listeners[type] = [])).push(handler); },
    click() { (listeners.click || []).forEach(handler => handler({ target: element })); }
  };
  document.all.push(element);
  return element;
}

function createDashboardHarness(options = {}) {
  const listeners = Object.create(null);
  const values = new Map();
  class CustomEvent {
    constructor(type, detailOptions) { this.type = type; this.detail = detailOptions && detailOptions.detail; }
  }
  const document = {
    readyState: 'complete',
    all: [],
    createElement(tag) { return createNode(tag, document); },
    getElementById(id) {
      if (id === 'landing-page') return landing;
      return document.all.find(node => node.id === id) || null;
    },
    addEventListener() {}
  };
  const landing = createNode('div', document);
  landing.id = 'landing-page';
  const window = {
    CustomEvent,
    console,
    document,
    location: { pathname: '/cms-root-orchestration/' },
    localStorage: {
      getItem(key) {
        if (options.failReadKey && key === options.failReadKey) throw new Error('storage blocked');
        return values.has(key) ? values.get(key) : null;
      },
      setItem(key, value) { values.set(key, String(value)); },
      removeItem(key) { values.delete(key); }
    },
    addEventListener(type, handler) { (listeners[type] || (listeners[type] = [])).push(handler); },
    removeEventListener() {},
    dispatchEvent(event) { (listeners[event.type] || []).slice().forEach(handler => handler(event)); return true; }
  };
  Object.keys(options.initial || {}).forEach(key => values.set(key, options.initial[key]));
  const context = { window, document, localStorage: window.localStorage, CustomEvent, Date, Object, Array, String, Number, JSON };
  vm.runInNewContext(platformSource, context);
  vm.runInNewContext(dashboardSource, context);
  return { window, values };
}

function walk(node, found = []) {
  found.push(node);
  (node.children || []).forEach(child => walk(child, found));
  return found;
}

function byClass(root, className) {
  return walk(root).filter(node => String(node.className || '').split(/\s+/).includes(className));
}

test('exposes distinct collection states and keeps empty initialization for missing keys only', () => {
  const { window, values } = createPlatform();
  const validArticles = JSON.stringify([{ id: 'article-1', status: 'Draft' }]);
  values.set('cms_articles', validArticles);
  values.set('cms_collaboration_comments', '{broken');
  values.set('cms_assets', '{"not":"a list"}');

  const platform = window.CMSPlatform;
  assert.equal(platform.inspectCollection('cms_collaboration_activity').status, 'missing');
  assert.equal(platform.inspectCollection('cms_articles').status, 'ok');
  assert.equal(platform.inspectCollection('cms_collaboration_comments').status, 'malformed');
  assert.equal(platform.inspectCollection('cms_collaboration_comments').raw, '{broken');
  assert.equal(platform.inspectCollection('cms_assets').status, 'non-array');
  assert.equal(platform.inspectCollection('cms_assets').raw, '{"not":"a list"}');
  assert.equal(platform.inspectCollection('unknown_key').status, 'invalid');

  const snapshot = platform.getSnapshot();
  assert.equal(snapshot.articles.length, 1);
  assert.equal(snapshot.comments.length, 0);
  assert.equal(snapshot.media.length, 0);
  assert.equal(values.get('cms_articles'), validArticles);
  assert.equal(values.get('cms_collaboration_comments'), '{broken');
  assert.equal(values.get('cms_assets'), '{"not":"a list"}');
  assert.equal(values.get('cms_collaboration_activity'), '[]');
  assert.equal(platform.inspectCollection('cms_collaboration_activity').status, 'ok');

  const recovery = platform.getRecoveryState();
  assert.deepEqual(Array.from(recovery, entry => [entry.key, entry.status]), [
    ['cms_collaboration_comments', 'malformed'],
    ['cms_assets', 'non-array']
  ]);
  assert.equal(recovery[0].raw, '{broken');
  assert.equal(snapshot.recovery.length, 2);
});

test('reports storage access failures separately from malformed data', () => {
  const { window, values } = createPlatform({ failReadKey: 'cms_assets' });
  const platform = window.CMSPlatform;
  values.set('cms_collaboration_comments', '{broken');
  const state = platform.inspectCollection('cms_assets');
  assert.equal(state.status, 'unavailable');
  assert.equal(state.raw, null);
  assert.equal(platform.initializeCollection('cms_assets', []).length, 0);
  const recovery = platform.getRecoveryState();
  assert.deepEqual(Array.from(recovery, entry => [entry.key, entry.status]), [
    ['cms_collaboration_comments', 'malformed'],
    ['cms_assets', 'unavailable']
  ]);
  assert.equal(platform.recoverCollection('cms_assets', 'backup-and-reset').ok, false);
  assert.equal(platform.recoverCollection('cms_assets', 'reset').ok, false);
});

test('does not overwrite unreadable data until an explicit recovery action is chosen', () => {
  const { window, values } = createPlatform();
  const platform = window.CMSPlatform;
  values.set('cms_articles', JSON.stringify([{ id: 'article-1' }]));
  values.set('cms_collaboration_comments', '{broken');
  values.set('cms_assets', '{"not":"a list"}');

  platform.initializeCollection('cms_collaboration_comments', []);
  platform.initializeCollection('cms_collaboration_comments', []);
  platform.getSnapshot();
  assert.equal(values.get('cms_collaboration_comments'), '{broken');
  assert.equal(values.get('cms_assets'), '{"not":"a list"}');

  assert.equal(platform.recoverCollection('cms_articles', 'backup-and-reset').ok, false);
  assert.equal(values.get('cms_articles'), JSON.stringify([{ id: 'article-1' }]));
  assert.equal(platform.recoverCollection('cms_articles', 'keep').ok, false);
  assert.equal(platform.recoverCollection('cms_collaboration_comments', 'unknown').ok, false);
  assert.equal(platform.recoverCollection('unknown_key', 'reset').ok, false);
  assert.equal(values.get('cms_collaboration_comments'), '{broken');

  const keep = platform.recoverCollection('cms_collaboration_comments', 'keep');
  assert.equal(keep.ok, true);
  assert.equal(keep.status, 'malformed');
  assert.equal(values.get('cms_collaboration_comments'), '{broken');
  assert.deepEqual(Array.from(platform.getRecoveryState(), entry => entry.key), ['cms_assets']);

  const backup = platform.recoverCollection('cms_assets', 'backup-and-reset');
  assert.equal(backup.ok, true);
  assert.equal(values.get('cms_assets'), '[]');
  assert.equal(values.get('cms_assets:recovery-backup'), '{"not":"a list"}');
  assert.equal(platform.getRecoveryState().length, 0);

  values.set('cms_collaboration_activity', '[not json');
  const reset = platform.recoverCollection('cms_collaboration_activity', 'reset');
  assert.equal(reset.ok, true);
  assert.equal(values.get('cms_collaboration_activity'), '[]');
});

test('keeps the original data and reports an error when a recovery backup cannot be saved', () => {
  const { window, values, getStorageEvents } = createPlatform({ failWriteKey: 'cms_collaboration_comments:recovery-backup' });
  values.set('cms_collaboration_comments', '{broken');
  const result = window.CMSPlatform.recoverCollection('cms_collaboration_comments', 'backup-and-reset');
  assert.equal(result.ok, false);
  assert.equal(values.get('cms_collaboration_comments'), '{broken');
  assert.ok(getStorageEvents().some(detail => /backup could not be saved/i.test(detail.message)));
});

test('dashboard renders a recovery notice and recovers only after a button is clicked', () => {
  const malformed = '[{"id":"article-1"';
  const nonArray = '{"not":"a list"}';
  const validComments = JSON.stringify([{ id: 'comment-1', body: 'Keep me' }]);
  const harness = createDashboardHarness({
    initial: {
      cms_articles: malformed,
      cms_assets: nonArray,
      cms_collaboration_comments: validComments
    }
  });
  const dashboard = harness.window.document.getElementById('cms-dashboard');
  assert.ok(dashboard);
  const notices = byClass(dashboard, 'cms-recovery-notice');
  assert.equal(notices.length, 1);
  const rows = byClass(notices[0], 'cms-recovery-row');
  assert.equal(rows.length, 2);
  assert.match(walk(rows[0])[1].textContent, /Articles \(malformed\)/);
  assert.match(walk(rows[1])[1].textContent, /Media assets \(non-array\)/);
  assert.equal(harness.values.get('cms_articles'), malformed);
  assert.equal(harness.values.get('cms_assets'), nonArray);
  assert.equal(harness.values.get('cms_articles:recovery-backup'), undefined);
  assert.equal(harness.values.get('cms_collaboration_comments'), validComments);

  const mediaRow = byClass(dashboard, 'cms-recovery-row')[1];
  const keepButton = walk(mediaRow).find(node => node.textContent === 'Keep data');
  keepButton.click();
  assert.equal(harness.values.get('cms_assets'), nonArray);
  assert.equal(byClass(dashboard, 'cms-recovery-row').length, 1);

  const articleRow = byClass(dashboard, 'cms-recovery-row')[0];
  const backupButton = walk(articleRow).find(node => node.textContent === 'Back up and reset');
  backupButton.click();
  assert.equal(harness.values.get('cms_articles'), '[]');
  assert.equal(harness.values.get('cms_articles:recovery-backup'), malformed);
  assert.equal(harness.values.get('cms_collaboration_comments'), validComments);
  assert.equal(byClass(dashboard, 'cms-recovery-notice').length, 0);
});
