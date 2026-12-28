const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const mediaSource = fs.readFileSync('cms-vue-media/src/MediaApp.vue', 'utf8');
const editorialSource = fs.readFileSync('cms-react-editorial/src/EditorialApp.tsx', 'utf8');

function extractBetween(text, start, end) {
  const s = text.indexOf(start);
  const e = text.indexOf(end, s + start.length);
  assert.notEqual(s, -1, `missing start: ${start}`);
  assert.notEqual(e, -1, `missing end: ${end}`);
  return text.slice(s, e);
}

function loadReferenceHelpers() {
  let chunk = extractBetween(mediaSource, "const ARTICLES_KEY = 'cms_articles';", 'function createId()').trimEnd();
  chunk = chunk
    .replace('function readStoredArticles(storage: any = localStorage): any {', 'function readStoredArticles(storage = localStorage) {')
    .replace('function findArticleReferences(asset: Asset, storage: any = localStorage): any {', 'function findArticleReferences(asset, storage = localStorage) {')
    .replace('let raw: string | null;', 'let raw;')
    .replace('new Set<string>()', 'new Set()')
    .replaceAll('(item: any, index: number)', '(item, index)')
    .replaceAll('(item: any)', '(item)')
    .replaceAll('(article: any)', '(article)');
  assert.equal(/: any|: Asset|: number|: string|Set</.test(chunk), false, 'unexpected TypeScript syntax in extracted helpers:\n' + chunk);
  return new Function('localStorage', `${chunk}\nreturn { readStoredArticles, findArticleReferences };`);
}

function loadDeleteFlow() {
  let chunk = extractBetween(mediaSource, '    requestDelete(asset: Asset): void {', '    markPreviewError(id: string): void {').trimEnd();
  chunk = chunk
    .replaceAll('    },\n    ', '    }\n    ')
    .replace(/,\s*$/, '')
    .replace('requestDelete(asset: Asset): void {', 'function requestDelete(asset) {')
    .replace('cancelDelete(): void {', 'function cancelDelete() {')
    .replace('async deleteAsset(): Promise<void> {', 'async function deleteAsset() {')
    .replace('(item: Asset)', '(item)');
  assert.equal(/: Asset|: void|: Promise|: string|: boolean/.test(chunk), false, 'unexpected TypeScript syntax in extracted methods:\n' + chunk);
  const factory = new Function(
    'localStorage', 'findArticleReferences', 'mediaAssetId', 'removeMediaBlob', 'emitMediaEvent', 'URL',
    `${chunk}\nreturn { requestDelete, cancelDelete, deleteAsset };`
  );
  return factory;
}

function loadCanConfirmDelete() {
  const chunk = extractBetween(mediaSource, '    canConfirmDelete(): boolean {', '\n  },').trim();
  const fnSource = chunk.replace('canConfirmDelete(): boolean {', 'function () {');
  return new Function(`return (${fnSource});`)();
}

function asset(overrides = {}) {
  return Object.assign({
    id: 'asset-1',
    name: 'hero.png',
    url: 'media://asset-1',
    type: 'image/png',
    bytes: 2048,
    width: 1200,
    height: 800,
    uploadedAt: '2026-12-28T00:00:00.000Z',
    uploader: 'Editor User',
    altText: 'Hero image',
    tags: []
  }, overrides);
}

function article(overrides = {}) {
  return Object.assign({
    id: 'article-1',
    title: 'Building Scalable Microfrontends',
    coverMediaReference: 'media://asset-1'
  }, overrides);
}

function createMediaVm(options = {}) {
  const stored = new Map(Object.entries(options.storage || {}));
  const events = [];
  const removedBlobs = [];
  const revoked = [];
  const notices = [];
  const localStorage = {
    getItem(key) {
      if (key === 'cms_articles' && options.throwArticles) throw new Error('storage unavailable');
      return stored.has(key) ? stored.get(key) : null;
    },
    setItem(key, value) {
      if (options.failAssets && key === 'cms_assets') throw new Error('Browser storage is unavailable or full.');
      stored.set(key, String(value));
    },
    removeItem(key) { stored.delete(key); }
  };
  const { findArticleReferences } = loadReferenceHelpers()(localStorage);
  const methods = loadDeleteFlow()(
    localStorage,
    findArticleReferences,
    reference => (reference.startsWith('media://') ? reference.slice(8) : null),
    async id => {
      removedBlobs.push(id);
      if (options.failBlobRemoval) throw new Error('IndexedDB unavailable');
    },
    (name, deletedAsset) => events.push({ name, asset: deletedAsset }),
    { revokeObjectURL(url) { revoked.push(url); } }
  );
  const assets = (options.assets || [asset()]).map(item => ({ ...item }));
  const state = {
    assets,
    previewUrls: Object.assign({}, options.previewUrls || {}),
    selectedAsset: options.selectedAsset || null,
    deleteReferences: [],
    deleteReferencesUnreadable: false,
    confirmDeleteReferencesAcknowledged: false,
    confirmDelete: null,
    canManageMedia: options.canManageMedia !== false,
    error: '',
    saveAssets() {
      if (options.failAssets) return false;
      localStorage.setItem('cms_assets', JSON.stringify(this.assets));
      return true;
    },
    notify(message) { notices.push(message); },
    $delete(obj, key) { delete obj[key]; }
  };
  const context = Object.assign(state, methods);
  const canConfirmDelete = loadCanConfirmDelete();
  Object.defineProperty(context, 'canConfirmDelete', { get() { return canConfirmDelete.call(context); } });
  return { context, stored, events, removedBlobs, revoked, notices };
}

test('an unreferenced asset is deleted directly without an acknowledgement', async () => {
  const articles = [article({ id: 'article-9', title: 'Other story', coverMediaReference: 'media://asset-9' })];
  const vm = createMediaVm({
    storage: { cms_articles: JSON.stringify(articles) },
    selectedAsset: asset(),
    previewUrls: { 'asset-1': 'blob:hero' }
  });

  vm.context.requestDelete(asset());
  assert.deepEqual(vm.context.deleteReferences, []);
  assert.equal(vm.context.deleteReferencesUnreadable, false);
  assert.equal(vm.context.confirmDelete.id, 'asset-1');
  assert.equal(vm.context.canConfirmDelete, true);

  await vm.context.deleteAsset();
  assert.deepEqual(vm.context.assets, []);
  assert.deepEqual(JSON.parse(vm.stored.get('cms_assets')), []);
  assert.deepEqual(vm.removedBlobs, ['asset-1']);
  assert.deepEqual(vm.revoked, ['blob:hero']);
  assert.equal(vm.events.length, 1);
  assert.equal(vm.events[0].name, 'media:deleted');
  assert.equal(vm.events[0].asset.id, 'asset-1');
  assert.equal(vm.context.confirmDelete, null);
  assert.equal(vm.context.deleteReferences.length, 0);
  assert.equal(vm.context.selectedAsset, null);
  assert.deepEqual(vm.notices, ['Asset deleted.']);
});

test('a referenced asset lists affected articles and requires explicit acknowledgement', async () => {
  const articles = [
    article({ id: 'article-1', title: 'Building Scalable Microfrontends', coverMediaReference: 'media://asset-1' }),
    article({ id: 'article-2', title: 'Unrelated story', coverMediaReference: 'media://asset-2' })
  ];
  const vm = createMediaVm({ storage: { cms_articles: JSON.stringify(articles) } });

  vm.context.requestDelete(asset());
  assert.deepEqual(vm.context.deleteReferences, [{ id: 'article-1', title: 'Building Scalable Microfrontends' }]);
  assert.equal(vm.context.deleteReferencesUnreadable, false);
  assert.equal(vm.context.confirmDeleteReferencesAcknowledged, false);
  assert.equal(vm.context.canConfirmDelete, false);

  // Calling delete before confirming the warning changes nothing.
  await vm.context.deleteAsset();
  assert.match(vm.context.error, /Confirm that the articles referencing this asset/);
  assert.deepEqual(vm.context.assets.map(item => item.id), ['asset-1']);
  assert.equal(vm.stored.has('cms_assets'), false);
  assert.deepEqual(vm.removedBlobs, []);
  assert.equal(vm.events.length, 0);
  assert.equal(vm.context.confirmDelete.id, 'asset-1');

  vm.context.confirmDeleteReferencesAcknowledged = true;
  assert.equal(vm.context.canConfirmDelete, true);
  await vm.context.deleteAsset();
  assert.deepEqual(vm.context.assets, []);
  assert.deepEqual(vm.removedBlobs, ['asset-1']);
  assert.equal(vm.events.length, 1);
  assert.equal(vm.events[0].name, 'media:deleted');
  assert.equal(vm.context.confirmDelete, null);
  assert.equal(vm.context.confirmDeleteReferencesAcknowledged, false);
  assert.equal(vm.context.error, '');
});

test('multiple references, missing titles and malformed article entries are reported safely', () => {
  const articles = [
    article({ id: 'article-1', title: 'First article', coverMediaReference: 'media://asset-1' }),
    article({ id: 'article-2', title: '   ', coverMediaReference: '  media://asset-1  ' }),
    { title: 'No id article', coverMediaReference: 'media://asset-1' },
    article({ id: 'article-3', title: 'Third article', coverMediaReference: 'media://asset-1-extra' })
  ];
  const vm = createMediaVm({ storage: { cms_articles: JSON.stringify(articles) } });

  vm.context.requestDelete(asset());
  assert.deepEqual(vm.context.deleteReferences, [
    { id: 'article-1', title: 'First article' },
    { id: 'article-2', title: 'Untitled article' },
    { id: 'article-migrated-3', title: 'No id article' }
  ]);
  assert.equal(vm.context.deleteReferencesUnreadable, false);
  assert.equal(vm.context.canConfirmDelete, false);
});

test('references match the stable media reference or the asset URL', () => {
  const external = asset({ id: 'asset-web', url: 'https://cdn.example.com/hero.png' });
  const migrated = asset({ id: 'legacy-7', url: 'https://cdn.example.com/old.png' });
  const articles = [
    article({ id: 'article-1', coverMediaReference: 'https://cdn.example.com/hero.png' }),
    article({ id: 'article-2', coverMediaReference: 'media://legacy-7' })
  ];
  const vm = createMediaVm({ storage: { cms_articles: JSON.stringify(articles) } });

  vm.context.requestDelete(external);
  assert.deepEqual(vm.context.deleteReferences.map(item => item.id), ['article-1']);
  vm.context.requestDelete(migrated);
  assert.deepEqual(vm.context.deleteReferences.map(item => item.id), ['article-2']);
  vm.context.requestDelete(asset());
  assert.deepEqual(vm.context.deleteReferences, []);
});

test('cancelling the confirmation leaves assets, storage and media blobs unchanged', async () => {
  const vm = createMediaVm({
    storage: { cms_articles: JSON.stringify([article()]) },
    previewUrls: { 'asset-1': 'blob:hero' }
  });

  vm.context.requestDelete(asset());
  vm.context.confirmDeleteReferencesAcknowledged = true;
  assert.equal(vm.context.canConfirmDelete, true);

  vm.context.cancelDelete();
  assert.equal(vm.context.confirmDelete, null);
  assert.deepEqual(vm.context.deleteReferences, []);
  assert.equal(vm.context.deleteReferencesUnreadable, false);
  assert.equal(vm.context.confirmDeleteReferencesAcknowledged, false);
  assert.equal(vm.context.canConfirmDelete, false);

  await vm.context.deleteAsset();
  assert.deepEqual(vm.context.assets.map(item => item.id), ['asset-1']);
  assert.equal(vm.stored.has('cms_assets'), false);
  assert.deepEqual(vm.removedBlobs, []);
  assert.deepEqual(vm.revoked, []);
  assert.equal(vm.events.length, 0);
  assert.deepEqual(vm.notices, []);
});

test('a missing cms_articles key is treated as an empty stored collection', async () => {
  const vm = createMediaVm();
  vm.context.requestDelete(asset());
  assert.deepEqual(vm.context.deleteReferences, []);
  assert.equal(vm.context.deleteReferencesUnreadable, false);
  assert.equal(vm.context.canConfirmDelete, true);
  await vm.context.deleteAsset();
  assert.deepEqual(vm.context.assets, []);
  assert.deepEqual(vm.removedBlobs, ['asset-1']);
  assert.equal(vm.events.length, 1);
});

test('malformed or unreadable cms_articles blocks deletion without any mutation', async () => {
  const malformedValues = [
    '{broken json',
    '{"id":"article-1"}',
    'null',
    '"text"',
    JSON.stringify([null]),
    JSON.stringify(['not an article']),
    JSON.stringify([article({ coverMediaReference: 42 })])
  ];

  for (const malformed of malformedValues) {
    const vm = createMediaVm({ storage: { cms_articles: malformed }, previewUrls: { 'asset-1': 'blob:hero' } });
    vm.context.requestDelete(asset());
    assert.deepEqual(vm.context.deleteReferences, [], malformed);
    assert.equal(vm.context.deleteReferencesUnreadable, true, malformed);
    assert.equal(vm.context.canConfirmDelete, false, malformed);
    await vm.context.deleteAsset();
    assert.deepEqual(vm.context.assets.map(item => item.id), ['asset-1'], malformed);
    assert.equal(vm.stored.has('cms_assets'), false, malformed);
    assert.deepEqual(vm.removedBlobs, [], malformed);
    assert.deepEqual(vm.revoked, [], malformed);
    assert.equal(vm.events.length, 0, malformed);
    assert.equal(vm.context.confirmDelete.id, 'asset-1', malformed);
  }

  const throwing = createMediaVm({ throwArticles: true });
  throwing.context.requestDelete(asset());
  assert.equal(throwing.context.deleteReferencesUnreadable, true);
  assert.equal(throwing.context.canConfirmDelete, false);
  await throwing.context.deleteAsset();
  assert.deepEqual(throwing.context.assets.map(item => item.id), ['asset-1']);
  assert.deepEqual(throwing.removedBlobs, []);
  assert.equal(throwing.events.length, 0);
});

test('deletion rechecks article references and requires acknowledgement for a changed list', async () => {
  const vm = createMediaVm({ storage: { cms_articles: '[]' } });
  vm.context.requestDelete(asset());
  assert.deepEqual(vm.context.deleteReferences, []);

  vm.stored.set('cms_articles', JSON.stringify([article()]));
  await vm.context.deleteAsset();

  assert.deepEqual(vm.context.deleteReferences, [{ id: 'article-1', title: 'Building Scalable Microfrontends' }]);
  assert.equal(vm.context.confirmDeleteReferencesAcknowledged, false);
  assert.match(vm.context.error, /references changed/);
  assert.deepEqual(vm.context.assets.map(item => item.id), ['asset-1']);
  assert.deepEqual(vm.removedBlobs, []);
  assert.equal(vm.events.length, 0);

  vm.context.confirmDeleteReferencesAcknowledged = true;
  await vm.context.deleteAsset();
  assert.deepEqual(vm.context.assets, []);
  assert.deepEqual(vm.removedBlobs, ['asset-1']);
  assert.equal(vm.events.length, 1);
});

test('only media managers can open or complete deletion, and storage failures roll back', async () => {
  const guest = createMediaVm({ canManageMedia: false });
  guest.context.requestDelete(asset());
  assert.equal(guest.context.confirmDelete, null);
  assert.match(guest.context.error, /Only Editors and Administrators can delete media/);

  const blocked = createMediaVm({ storage: { cms_articles: JSON.stringify([article()]) } });
  blocked.context.requestDelete(asset());
  blocked.context.confirmDeleteReferencesAcknowledged = true;
  blocked.context.canManageMedia = false;
  await blocked.context.deleteAsset();
  assert.match(blocked.context.error, /Only Editors and Administrators can delete media/);
  assert.equal(blocked.context.confirmDelete, null);
  assert.deepEqual(blocked.context.assets.map(item => item.id), ['asset-1']);
  assert.deepEqual(blocked.removedBlobs, []);

  const failedSave = createMediaVm({ failAssets: true });
  failedSave.context.requestDelete(asset());
  await failedSave.context.deleteAsset();
  assert.deepEqual(failedSave.context.assets.map(item => item.id), ['asset-1']);
  assert.equal(failedSave.context.confirmDelete.id, 'asset-1');
  assert.deepEqual(failedSave.removedBlobs, []);
  assert.equal(failedSave.events.length, 0);

  const failedBlob = createMediaVm({ failBlobRemoval: true });
  failedBlob.context.requestDelete(asset());
  await failedBlob.context.deleteAsset();
  assert.deepEqual(failedBlob.context.assets.map(item => item.id), ['asset-1']);
  assert.equal(failedBlob.context.error, 'The asset could not be removed from media storage.');
  assert.equal(failedBlob.context.confirmDelete.id, 'asset-1');
  assert.equal(failedBlob.events.length, 0);
});

test('the delete confirmation UI renders affected articles, acknowledgement and fail-closed warning', () => {
  assert.match(mediaSource, /v-if="deleteReferences\\.length" class="delete-references">/);
  assert.match(mediaSource, /v-for="article in deleteReferences" :key="article\\.id"><strong>\\{\\{ article\\.title \\}\\}<\\/strong> <code>\\{\\{ article\\.id \\}\\}<\\/code><\\/li>/);
  assert.match(mediaSource, /<input v-model="confirmDeleteReferencesAcknowledged" type="checkbox">/);
  assert.match(mediaSource, /@click="cancelDelete">Cancel<\\/button>/);
  assert.match(mediaSource, /:disabled="!canConfirmDelete" @click="deleteAsset"/);
  assert.match(mediaSource, /v-else-if="deleteReferencesUnreadable" class="delete-warning" role="alert">Saved articles could not be checked for references to this asset/);
  assert.match(mediaSource, /canConfirmDelete\\(\\): boolean \\{ return Boolean\\(this\\.confirmDelete\\) && !this\\.deleteReferencesUnreadable/);
});
test('Editorial renders a missing-cover fallback in preview and editor when the local blob is gone', () => {
  assert.match(editorialSource, /setCoverMediaMissing\\(true\\)/);
  assert.match(editorialSource, /coverMediaMissing \\? <div className="cover-missing" role="status">Cover image is no longer available/);
  assert.match(editorialSource, /coverMediaMissing && editor\\.coverMediaReference\\.trim\\(\\) \\? <span className="cover-missing" role="status">Cover image is no longer available/);
});
function loadCoverPreviewEffect() {
  const body = extractBetween(
    editorialSource,
    "useEffect(()=>{let objectUrl='';",
    ',[editor.coverMediaReference,view,activeArticle?.coverMediaReference]);'
  ).replace('useEffect(', '');
  return new Function(
    'view', 'activeArticle', 'editor', 'mediaId', 'readMediaBlob', 'URL',
    'setCoverMediaPreview', 'setCoverMediaMissing',
    `return (${body});`
  );
}

test('Editorial marks a deleted or unreadable local cover as missing, and keeps valid covers', async () => {
  const flush = () => new Promise(resolve => setImmediate(resolve));
  const makeEffect = loadCoverPreviewEffect();
  const setup = (editorReference, readMediaBlob, previewView = 'editor') => {
    const state = { preview: null, missing: null };
    const created = [];
    const revoked = [];
    const effect = makeEffect(
      previewView,
      null,
      { coverMediaReference: editorReference },
      reference => (reference.startsWith('media://') ? reference.slice(8) : null),
      readMediaBlob,
      {
        createObjectURL() { const url = 'blob:cover-' + created.length; created.push(url); return url; },
        revokeObjectURL(url) { revoked.push(url); }
      },
      value => { state.preview = value; },
      value => { state.missing = value; }
    );
    const cleanup = effect();
    return { state, cleanup, revoked };
  };

  const missing = setup('media://asset-1', async () => null);
  await flush();
  assert.equal(missing.state.preview, '');
  assert.equal(missing.state.missing, true);

  const rejected = setup('media://asset-1', async () => { throw new Error('IndexedDB unavailable'); });
  await flush();
  assert.equal(rejected.state.preview, '');
  assert.equal(rejected.state.missing, true);

  const present = setup('media://asset-1', async () => ({ type: 'image/png' }));
  await flush();
  assert.equal(present.state.preview, 'blob:cover-0');
  assert.equal(present.state.missing, false);
  present.cleanup();
  assert.deepEqual(present.revoked, ['blob:cover-0']);

  const external = setup('https://cdn.example.com/hero.png', async () => null);
  assert.equal(external.state.preview, 'https://cdn.example.com/hero.png');
  assert.equal(external.state.missing, false);
  assert.equal(external.cleanup, undefined);

  const empty = setup('', async () => null);
  assert.equal(empty.state.preview, '');
  assert.equal(empty.state.missing, false);
});
