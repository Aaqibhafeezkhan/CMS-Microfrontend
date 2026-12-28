const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const collabSource = fs.readFileSync('cms-svelte-collab/src/CollabApp.svelte', 'utf8');
const mediaSource = fs.readFileSync('cms-vue-media/src/MediaApp.vue', 'utf8');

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

function loadAddActivity(formatEvent) {
  let fnSource = extractBetween(collabSource, '  function addActivity', '  function formatEvent').trim();
  fnSource = fnSource
    .replace('function addActivity(type: ActivityType, detail: Record<string, unknown>) {', 'function addActivity(type, detail) {')
    .replace('const activity: Activity = {', 'const activity = {')
    .replace(/ as string \| undefined/g, '')
    .replace(/ as string/g, '');
  return new Function('formatEvent', `
    let currentUser = { name: 'Admin User', role: 'Administrator' };
    let activities = [];
    let saved = [];
    let id = 0;
    function createId(prefix) { id += 1; return prefix + '-' + id; }
    function persistActivities(next) { saved = next; return true; }
    ${fnSource}
    return {
      add(type, detail) { addActivity(type, detail); },
      saved() { return saved; }
    };
  `)(formatEvent);
}

test('collaboration subscribes to media:updated and keeps stable assetId in activity records', () => {
  assert.match(collabSource, /'media:uploaded' \| 'media:updated' \| 'media:deleted'/);
  const eventTypesLine = collabSource.split('\n').find(line => line.includes('const EVENT_TYPES'));
  const eventTypes = Array.from(eventTypesLine.matchAll(/'([^']+)'/g), match => match[1]);
  assert.equal(eventTypes.filter(type => type === 'media:updated').length, 1);
  assert.ok(eventTypes.indexOf('media:uploaded') < eventTypes.indexOf('media:updated'));
  assert.ok(eventTypes.indexOf('media:updated') < eventTypes.indexOf('media:deleted'));
  assert.match(collabSource, /interface Activity \{[\s\S]*?assetId\?: string;[\s\S]*?\}/);
  assert.match(collabSource, /assetId: detail\.assetId as string \| undefined,/);
  assert.match(collabSource, /EVENT_TYPES\.forEach\(type => window\.addEventListener\(type, handleCmsEvent as EventListener\)\);/);
  assert.match(collabSource, /EVENT_TYPES\.forEach\(type => window\.removeEventListener\(type, handleCmsEvent as EventListener\)\);/);
  assert.match(collabSource, /actor: detail\.actor \|\| detail\.author \|\| detail\.uploader \|\| \(detail\.user && detail\.user\.name\) \|\|/);
  assert.match(collabSource, /if \(type === 'media:updated'\) return `\$\{actor\} updated \$\{detail\.name \|\| 'media'\}`;/);
});

test('media:updated formatting identifies the asset and actor', () => {
  const { formatEvent } = loadFormatEvent();
  assert.equal(formatEvent('media:updated', { actor: 'Editor User', name: 'hero.png', assetId: 'asset-1' }), 'Editor User updated hero.png');
  assert.equal(formatEvent('media:updated', { uploader: 'Maya Chen', name: 'banner.png' }), 'Maya Chen updated banner.png');
  assert.equal(formatEvent('media:updated', { name: 'banner.png' }), 'Admin User updated banner.png');
  assert.equal(formatEvent('media:updated', { actor: 'Editor User' }), 'Editor User updated media');
  assert.equal(formatEvent('media:uploaded', { actor: 'Editor User', name: 'hero.png' }), 'Editor User uploaded hero.png');
  assert.equal(formatEvent('media:deleted', { actor: 'Editor User', name: 'hero.png' }), 'Editor User deleted hero.png');
});

test('saved media activity keeps assetId and renders the update detail once', () => {
  const { formatEvent } = loadFormatEvent();
  const activity = loadAddActivity(formatEvent);
  activity.add('media:updated', {
    assetId: 'asset-9',
    name: 'hero.png',
    actor: 'Editor User',
    timestamp: '2026-12-28T00:00:00.000Z'
  });
  const saved = activity.saved();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].type, 'media:updated');
  assert.equal(saved[0].assetId, 'asset-9');
  assert.equal(saved[0].actor, 'Editor User');
  assert.equal(saved[0].detail, 'Editor User updated hero.png');
  assert.equal(saved[0].timestamp, '2026-12-28T00:00:00.000Z');
});

test('media events include the current actor with a stable assetId', () => {
  let fnSource = extractBetween(mediaSource, 'function emitMediaEvent', '\nexport default').trim();
  fnSource = fnSource.replace('function emitMediaEvent(name: string, asset: Asset): void {', 'function emitMediaEvent(name, asset) {');
  const events = [];
  const emitMediaEvent = new Function('window', 'CustomEvent', 'getUploader', `return (${fnSource});`)(
    { dispatchEvent(event) { events.push(event); } },
    class CustomEvent { constructor(type, options) { this.type = type; this.detail = options.detail; } },
    () => 'Editor User'
  );
  emitMediaEvent('media:updated', { id: 'asset-1', name: 'hero.png', url: 'media://asset-1', uploader: 'Admin' });
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'media:updated');
  assert.equal(events[0].detail.assetId, 'asset-1');
  assert.equal(events[0].detail.name, 'hero.png');
  assert.equal(events[0].detail.actor, 'Editor User');
  assert.equal(events[0].detail.uploader, 'Admin');
});

function loadSaveMetadata() {
  let method = extractBetween(mediaSource, '    saveMetadata(): void {', '    copyReference(): void {').trim();
  method = method.replace(/,\s*$/, '');
  method = method
    .replace('saveMetadata(): void {', 'function saveMetadata() {')
    .replace(/:string/g, '')
    .replace(/:Asset/g, '');
  return new Function('emitMediaEvent', `return (${method});`);
}

test('saveMetadata emits one media:updated event only after successful persistence', () => {
  const createSaveMetadata = loadSaveMetadata();
  const emitted = [];
  const notices = [];
  const saveMetadata = createSaveMetadata((name, asset) => emitted.push({ name, asset }));
  const original = { id: 'asset-1', name: 'hero.png', altText: 'Old alt', tags: ['old'] };
  const ctx = {
    selectedAsset: original,
    draftAltText: 'New alt',
    draftTags: 'Hero, hero, Banner ',
    canManageMedia: true,
    assets: [original],
    error: '',
    saveAssets() { return true; },
    notify(message) { notices.push(message); }
  };
  saveMetadata.call(ctx);
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].name, 'media:updated');
  assert.equal(emitted[0].asset.id, 'asset-1');
  assert.equal(emitted[0].asset.altText, 'New alt');
  assert.deepEqual(Array.from(emitted[0].asset.tags), ['hero', 'banner']);
  assert.deepEqual(notices, ['Asset metadata saved.']);

  const emittedOnFailure = [];
  const failingSave = createSaveMetadata((name, asset) => emittedOnFailure.push({ name, asset }));
  const failingOriginal = { id: 'asset-2', name: 'broken.png', altText: 'Old alt', tags: [] };
  const failingCtx = {
    selectedAsset: failingOriginal,
    draftAltText: 'Should not save',
    draftTags: 'none',
    canManageMedia: true,
    assets: [failingOriginal],
    error: '',
    saveAssets() { return false; },
    notify() { throw new Error('should not notify on failure'); }
  };
  failingSave.call(failingCtx);
  assert.equal(emittedOnFailure.length, 0);
  assert.equal(failingCtx.assets[0], failingOriginal);
  assert.equal(failingCtx.assets[0].altText, 'Old alt');

  const guestCtx = {
    selectedAsset: original,
    draftAltText: 'No permission',
    draftTags: 'none',
    canManageMedia: false,
    assets: [original],
    error: '',
    saveAssets() { throw new Error('should not persist without permission'); },
    notify() { throw new Error('should not notify without permission'); }
  };
  saveMetadata.call(guestCtx);
  assert.equal(emitted.length, 1);
  assert.match(guestCtx.error, /Only Editors and Administrators/);
});

test('platform contract validates media:updated with a stable assetId', () => {
  const listeners = Object.create(null);
  const values = new Map();
  class CustomEvent {
    constructor(type, options) { this.type = type; this.detail = options && options.detail; }
  }
  const window = {
    CustomEvent,
    console,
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
  assert.equal(window.CMSPlatform.validateEvent('media:updated', { assetId: 'asset-1', name: 'hero.png', actor: 'Editor User' }).valid, true);
  assert.equal(window.CMSPlatform.validateEvent('media:updated', { assetId: '   ' }).valid, false);
  assert.equal(window.CMSPlatform.validateEvent('media:updated', {}).valid, false);
  let received;
  window.CMSPlatform.subscribe('media:updated', event => { received = event.detail; });
  const result = window.CMSPlatform.publish('media:updated', { assetId: 'asset-1', name: 'hero.png', actor: 'Editor User', source: 'cms-vue-media' });
  assert.equal(result, true);
  assert.equal(received.version, 2);
  assert.equal(received.assetId, 'asset-1');
  assert.equal(received.actor, 'Editor User');
});
