const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const source = fs.readFileSync('cms-vue-media/src/MediaApp.vue', 'utf8');

function extractBetween(text, start, end) {
  const s = text.indexOf(start);
  const e = text.indexOf(end, s);
  assert.notEqual(s, -1, `missing start: ${start}`);
  assert.notEqual(e, -1, `missing end: ${end}`);
  return text.slice(s, e);
}

test('details panel shows download action only for local media assets', () => {
  assert.match(source, /v-if="canDownloadSelectedAsset"[^>]*@click="downloadAsset"[^>]*>\s*Download\s*<\/button>/);
  assert.match(source, /canDownloadSelectedAsset\(\): boolean \{ return Boolean\(this\.selectedAsset && mediaAssetId\(this\.selectedAsset\.url\)\); \}/);
});

test('download preparation preserves the file and defers object URL revocation', async () => {
  // Extract the real downloadAsset method and run it against a mocked browser.
  const start = '    async downloadAsset()';
  const end = '    selectAsset(asset: Asset): void {';
  // method may be typed; fall back to typed signature
  let method = extractBetween(source, '    async downloadAsset()', end).trimEnd();
  // strip TS annotations for vm execution
  method = method
    .replace('async downloadAsset(): Promise<void> {', 'async function downloadAsset() {')
    .replace(/: string \| null/g, '')
    .replace(/: Blob \| null/g, '')
    .replace(/,\s*$/, '');

  const clicks = [];
  const revoked = [];
  const scheduledRevocations = [];
  const created = [];
  const appended = [];
  const removed = [];
  const notices = [];
  const errors = [];
  const blob = { type: 'image/png', size: 3, name: 'photo.png' };

  const sandbox = {
    mediaAssetId(reference) { return reference.startsWith('media://') ? reference.slice(8) : null; },
    async readMediaBlob(id) { sandbox.__readId = id; return blob; },
    URL: {
      createObjectURL(b) { created.push(b); return 'blob:mock-url'; },
      revokeObjectURL(u) { revoked.push(u); }
    },
    setTimeout(callback, delay) { scheduledRevocations.push({ callback, delay }); return scheduledRevocations.length; },
    document: {
      body: {
        appendChild(el) { appended.push(el); },
        removeChild(el) { removed.push(el); }
      },
      createElement(tag) {
        return {
          tagName: tag.toUpperCase(),
          href: '',
          download: '',
          click() { clicks.push({ href: this.href, download: this.download, tag: this.tagName }); }
        };
      }
    },
    Blob: class Blob {
      constructor(parts, opts) { this.parts = parts; this.type = (opts && opts.type) || ''; }
    }
  };

  // eslint-disable-next-line no-new-func
  const fn = new Function(
    'mediaAssetId', 'readMediaBlob', 'URL', 'document', 'Blob', 'setTimeout',
    `return (${method.replace(/^async function downloadAsset/, 'async function')});`
  )(sandbox.mediaAssetId, sandbox.readMediaBlob, sandbox.URL, sandbox.document, sandbox.Blob, sandbox.setTimeout);

  const ctx = {
    selectedAsset: { id: 'a1', name: 'photo.png', url: 'media://asset-1', type: 'image/png' },
    error: '',
    notify(msg) { notices.push(msg); }
  };

  await fn.call(ctx);

  assert.equal(sandbox.__readId, 'asset-1');
  assert.equal(created.length, 1);
  assert.equal(created[0], blob); // original blob (already typed) used directly
  assert.deepEqual(clicks, [{ href: 'blob:mock-url', download: 'photo.png', tag: 'A' }]);
  assert.equal(appended.length, 1);
  assert.equal(removed.length, 1);
  assert.deepEqual(revoked, []);
  assert.equal(scheduledRevocations.length, 1);
  assert.equal(scheduledRevocations[0].delay, 1000);
  scheduledRevocations[0].callback();
  assert.deepEqual(revoked, ['blob:mock-url']);
  assert.deepEqual(notices, ['Download started for photo.png.']);
  assert.equal(ctx.error, '');
});

test('download shows a useful error when the original blob is missing', async () => {
  const end = '    selectAsset(asset: Asset): void {';
  let method = extractBetween(source, '    async downloadAsset()', end).trimEnd();
  method = method
    .replace('async downloadAsset(): Promise<void> {', 'async function downloadAsset() {')
    .replace(/: string \| null/g, '')
    .replace(/: Blob \| null/g, '')
    .replace(/,\s*$/, '');

  const revoked = [];
  const created = [];
  const clicks = [];

  const sandbox = {
    mediaAssetId(reference) { return reference.startsWith('media://') ? reference.slice(8) : null; },
    async readMediaBlob() { return null; },
    URL: {
      createObjectURL(b) { created.push(b); return 'blob:mock-url'; },
      revokeObjectURL(u) { revoked.push(u); }
    },
    document: {
      body: { appendChild() {}, removeChild() {} },
      createElement() { return { click() { clicks.push(true); } }; }
    },
    Blob: class Blob { constructor(parts, opts) { this.parts = parts; this.type = (opts && opts.type) || ''; } }
  };

  const fn = new Function(
    'mediaAssetId', 'readMediaBlob', 'URL', 'document', 'Blob',
    `return (${method.replace(/^async function downloadAsset/, 'async function')});`
  )(sandbox.mediaAssetId, sandbox.readMediaBlob, sandbox.URL, sandbox.document, sandbox.Blob);

  const ctx = {
    selectedAsset: { id: 'a1', name: 'missing.png', url: 'media://asset-missing', type: 'image/png' },
    error: '',
    notify() { throw new Error('should not notify on failure'); }
  };

  await fn.call(ctx);

  assert.equal(ctx.error, 'The original file for missing.png is missing from browser media storage.');
  assert.equal(created.length, 0);
  assert.equal(clicks.length, 0);
  assert.deepEqual(revoked, []);
});

test('download surfaces IndexedDB unavailable errors', async () => {
  const end = '    selectAsset(asset: Asset): void {';
  let method = extractBetween(source, '    async downloadAsset()', end).trimEnd();
  method = method
    .replace('async downloadAsset(): Promise<void> {', 'async function downloadAsset() {')
    .replace(/: string \| null/g, '')
    .replace(/: Blob \| null/g, '')
    .replace(/,\s*$/, '');

  const sandbox = {
    mediaAssetId(reference) { return reference.startsWith('media://') ? reference.slice(8) : null; },
    async readMediaBlob() { throw new Error('IndexedDB is unavailable in this browser.'); },
    URL: { createObjectURL() { return 'blob:x'; }, revokeObjectURL() {} },
    document: { body: { appendChild() {}, removeChild() {} }, createElement() { return { click() {} }; } },
    Blob: class Blob { constructor() {} }
  };

  const fn = new Function(
    'mediaAssetId', 'readMediaBlob', 'URL', 'document', 'Blob',
    `return (${method.replace(/^async function downloadAsset/, 'async function')});`
  )(sandbox.mediaAssetId, sandbox.readMediaBlob, sandbox.URL, sandbox.document, sandbox.Blob);

  const ctx = {
    selectedAsset: { id: 'a1', name: 'photo.png', url: 'media://asset-1', type: 'image/png' },
    error: '',
    notify() { throw new Error('should not notify'); }
  };

  await fn.call(ctx);
  assert.equal(ctx.error, 'IndexedDB is unavailable in this browser.');
});
