const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const mediaSource = fs.readFileSync('cms-vue-media/src/MediaApp.vue', 'utf8');
const editorialSource = fs.readFileSync('cms-react-editorial/src/EditorialApp.tsx', 'utf8');
const { coverImageAlt, normalizeCoverAlt, selectionCoverFields } = require('../cms-react-editorial/src/media-alt');

function extractBetween(text, start, end) {
  const s = text.indexOf(start);
  const e = text.indexOf(end, s + start.length);
  assert.notEqual(s, -1, `missing start: ${start}`);
  assert.notEqual(e, -1, `missing end: ${end}`);
  return text.slice(s, e);
}

function loadSelectionFlow() {
  let chunk = extractBetween(mediaSource, '    selectAsset(asset: Asset): void {', '    requestDelete(asset: Asset): void {')
    .trimEnd()
    .replace(/,\s*$/, '');
  chunk = chunk
    .replaceAll('    },\n    ', '    }\n    ')
    .replace('selectAsset(asset: Asset): void {', 'function selectAsset(asset) {')
    .replace('emitSelection(asset: Asset, altText: string, decorative: boolean): boolean {', 'function emitSelection(asset, altText, decorative) {')
    .replace('confirmAltTextSelection(): void {', 'function confirmAltTextSelection() {')
    .replace('cancelAltTextPrompt(): void {', 'function cancelAltTextPrompt() {')
    .replace('(item: Asset)', '(item)');
  return new Function('window', 'CustomEvent', 'localStorage', 'emitMediaEvent', `
    ${chunk}
    return { selectAsset, emitSelection, confirmAltTextSelection, cancelAltTextPrompt };
  `);
}

function createMediaVm(options = {}) {
  const stored = new Map();
  const events = [];
  const emitted = [];
  const notices = [];
  const localStorage = {
    getItem(key) { return stored.has(key) ? stored.get(key) : null; },
    setItem(key, value) {
      if (options.failStorage) throw new Error('Browser storage is unavailable or full.');
      stored.set(key, String(value));
    },
    removeItem(key) { stored.delete(key); }
  };
  class CustomEvent {
    constructor(type, eventOptions) {
      this.type = type;
      this.detail = eventOptions && eventOptions.detail;
    }
  }
  const window = { dispatchEvent(event) { events.push(event); return true; } };
  const emitMediaEvent = (name, asset) => emitted.push({ name, asset });
  const methods = loadSelectionFlow()(window, CustomEvent, localStorage, emitMediaEvent);
  const assets = options.assets || [];
  const state = {
    assets,
    selectedAsset: options.selectedAsset || null,
    draftAltText: '',
    altTextPrompt: null,
    altTextDraft: '',
    altTextDecorative: false,
    altTextError: '',
    canManageMedia: options.canManageMedia !== false,
    error: '',
    saveAssets() { return options.saveAssets ? options.saveAssets() : true; },
    notify(message) { notices.push(message); }
  };
  const context = Object.assign(state, methods);
  return { context, events, emitted, notices, stored };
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
    altText: '',
    tags: []
  }, overrides);
}

function createPlatform() {
  const listeners = Object.create(null);
  const values = new Map();
  class CustomEvent {
    constructor(type, options) { this.type = type; this.detail = options && options.detail; }
  }
  const window = {
    CustomEvent,
    console: { warn() {}, error() {}, log() {} },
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

test('descriptive assets with alt text select directly and carry the trimmed alt text', () => {
  const { context, events, notices, stored } = createMediaVm();
  const hero = asset({ altText: '  Team reviewing the editorial dashboard  ' });

  context.selectAsset(hero);

  assert.equal(context.altTextPrompt, null);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'media:selected');
  assert.equal(events[0].detail.assetId, 'asset-1');
  assert.equal(events[0].detail.reference, 'media://asset-1');
  assert.equal(events[0].detail.altText, 'Team reviewing the editorial dashboard');
  assert.equal(events[0].detail.decorative, false);
  assert.equal(events[0].detail.source, 'cms-vue-media');
  assert.deepEqual(JSON.parse(stored.get('cms_media_selection')), events[0].detail);
  assert.deepEqual(notices, ['hero.png selected. Return to the editorial editor to apply it.']);
});

test('assets with empty or whitespace alt text open the prompt and do not emit a selection yet', () => {
  const { context, events, stored } = createMediaVm();
  const hero = asset({ altText: '   ' });

  context.selectAsset(hero);

  assert.equal(context.altTextPrompt, hero);
  assert.equal(context.altTextError, '');
  assert.equal(events.length, 0);
  assert.equal(stored.has('cms_media_selection'), false);

  // Confirming without alt text and without the decorative option keeps the prompt open.
  context.altTextDraft = '   ';
  context.confirmAltTextSelection();
  assert.equal(events.length, 0);
  assert.equal(context.altTextPrompt, hero);
  assert.equal(context.altTextError, 'Enter alt text or mark the image as decorative.');
});

test('confirming descriptive alt text saves metadata and emits one selection for editors', () => {
  const hero = asset();
  const { context, events, emitted, stored } = createMediaVm({ assets: [hero], selectedAsset: hero });

  context.selectAsset(hero);
  context.altTextDraft = '  Solar panels on a warehouse roof  ';
  context.confirmAltTextSelection();

  assert.equal(context.altTextPrompt, null);
  assert.equal(context.altTextDraft, '');
  assert.equal(context.altTextError, '');
  assert.equal(context.assets[0].altText, 'Solar panels on a warehouse roof');
  assert.equal(context.assets[0].decorative, false);
  assert.equal(context.selectedAsset.altText, 'Solar panels on a warehouse roof');
  assert.equal(context.draftAltText, 'Solar panels on a warehouse roof');
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].name, 'media:updated');
  assert.equal(emitted[0].asset.altText, 'Solar panels on a warehouse roof');
  assert.equal(events.length, 1);
  assert.equal(events[0].detail.altText, 'Solar panels on a warehouse roof');
  assert.equal(events[0].detail.decorative, false);
  assert.deepEqual(JSON.parse(stored.get('cms_media_selection')), events[0].detail);
});

test('guests can answer the prompt for one selection without changing saved metadata', () => {
  const hero = asset();
  const { context, events, emitted } = createMediaVm({ assets: [hero], canManageMedia: false });

  context.selectAsset(hero);
  context.altTextDraft = 'Warehouse roof';
  context.confirmAltTextSelection();

  assert.equal(context.assets[0].altText, '');
  assert.equal(emitted.length, 0);
  assert.equal(events.length, 1);
  assert.equal(events[0].detail.altText, 'Warehouse roof');
  assert.equal(events[0].detail.decorative, false);
});

test('failed metadata persistence keeps the prompt open and emits nothing', () => {
  const hero = asset();
  const { context, events, emitted } = createMediaVm({ assets: [hero], saveAssets: () => false, failStorage: true });

  context.selectAsset(hero);
  context.altTextDraft = 'Warehouse roof';
  context.confirmAltTextSelection();

  assert.equal(context.altTextPrompt, hero);
  assert.match(context.altTextError, /could not be saved/);
  assert.deepEqual(context.assets, [hero]);
  assert.equal(context.assets[0].altText, '');
  assert.equal(emitted.length, 0);
  assert.equal(events.length, 0);
});

test('selection storage failures surface an error and emit no selection event', () => {
  const hero = asset({ altText: 'Warehouse roof' });
  const { context, events } = createMediaVm({ failStorage: true });

  context.selectAsset(hero);

  assert.equal(events.length, 0);
  assert.equal(context.error, 'The media selection could not be shared with Editorial because browser storage is unavailable or full.');
});

test('marking an image decorative selects it with altText empty and decorative true', () => {
  const hero = asset({ altText: ' ' });
  const { context, events, emitted } = createMediaVm({ assets: [hero], selectedAsset: hero });

  context.selectAsset(hero);
  context.altTextDraft = 'This draft text is ignored';
  context.altTextDecorative = true;
  context.confirmAltTextSelection();

  assert.equal(context.altTextPrompt, null);
  assert.equal(context.altTextDecorative, false);
  assert.equal(context.assets[0].altText, '');
  assert.equal(context.assets[0].decorative, true);
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].asset.decorative, true);
  assert.equal(events.length, 1);
  assert.equal(events[0].detail.altText, '');
  assert.equal(events[0].detail.decorative, true);

  // An asset already marked as decorative selects without a prompt, even with empty alt text.
  const { context: second, events: secondEvents } = createMediaVm();
  second.selectAsset(asset({ decorative: true, altText: '' }));
  assert.equal(second.altTextPrompt, null);
  assert.equal(secondEvents.length, 1);
  assert.equal(secondEvents[0].detail.decorative, true);
  assert.equal(secondEvents[0].detail.altText, '');
});

test('cancelling the prompt clears the draft without selecting or saving', () => {
  const hero = asset();
  const { context, events, emitted, stored } = createMediaVm({ assets: [hero] });

  context.selectAsset(hero);
  context.altTextDraft = 'Unsaved description';
  context.altTextDecorative = true;
  context.altTextError = 'Enter alt text or mark the image as decorative.';
  context.cancelAltTextPrompt();

  assert.equal(context.altTextPrompt, null);
  assert.equal(context.altTextDraft, '');
  assert.equal(context.altTextDecorative, false);
  assert.equal(context.altTextError, '');
  assert.equal(context.assets[0].altText, '');
  assert.equal(emitted.length, 0);
  assert.equal(events.length, 0);
  assert.equal(stored.has('cms_media_selection'), false);
});

test('media library template and asset normalization support the alt text prompt and decorative metadata', () => {
  assert.match(mediaSource, /<div v-if="altTextPrompt" class="modal-backdrop"><div class="confirm-dialog alt-text-dialog" role="dialog" aria-modal="true" aria-labelledby="alt-text-title" aria-describedby="alt-text-help">/);
  assert.match(mediaSource, /<h3 id="alt-text-title">Add alt text for \{\{ altTextPrompt\.name \}\}<\/h3>/);
  assert.match(mediaSource, /<form class="metadata-form" @submit\.prevent="confirmAltTextSelection">/);
  assert.match(mediaSource, /<input v-model\.trim="altTextDraft" maxlength="180" placeholder="Describe the image" :disabled="altTextDecorative">/);
  assert.match(mediaSource, /<input v-model="altTextDecorative" type="checkbox"> Mark as decorative/);
  assert.match(mediaSource, /<p v-if="altTextError" class="field-error" role="alert">\{\{ altTextError \}\}<\/p>/);
  assert.match(mediaSource, /<button class="secondary" type="button" @click="cancelAltTextPrompt">Cancel<\/button><button class="primary" type="submit">Use asset<\/button>/);
  assert.match(mediaSource, /interface Asset \{[^}]*altText: string; decorative\?: boolean; tags: string\[\];/);
  assert.match(mediaSource, /altText: raw\.altText \|\| '', decorative: raw\.decorative === true, tags:/);
  assert.match(mediaSource, /altText: asset\.altText, decorative: asset\.decorative === true, source: 'cms-vue-media'/);
  assert.match(mediaSource, /altTextPrompt: null as Asset \| null, altTextDraft: '', altTextDecorative: false, altTextError: '',/);
});

test('media:selected contract accepts legacy payloads and validates altText and decorative types', () => {
  const { window } = createPlatform();
  const platform = window.CMSPlatform;

  // Legacy payloads without the new metadata stay valid.
  assert.equal(platform.validateEvent('media:selected', { assetId: 'asset-1' }).valid, true);
  assert.equal(platform.validateEvent('media:selected', { assetId: 'asset-1', altText: '' }).valid, true);
  assert.equal(platform.validateEvent('media:selected', { assetId: 'asset-1', altText: 'Hero', decorative: false }).valid, true);
  assert.equal(platform.validateEvent('media:selected', { assetId: 'asset-1', altText: '', decorative: true }).valid, true);

  const wrongAlt = platform.validateEvent('media:selected', { assetId: 'asset-1', altText: 42 });
  assert.equal(wrongAlt.valid, false);
  assert.match(wrongAlt.reason, /altText must be a string/);
  const wrongDecorative = platform.validateEvent('media:selected', { assetId: 'asset-1', decorative: 'yes' });
  assert.equal(wrongDecorative.valid, false);
  assert.match(wrongDecorative.reason, /decorative must be a boolean/);
  assert.equal(platform.validateEvent('media:selected', { assetId: 'asset-1', altText: null }).valid, false);

  let received;
  platform.subscribe('media:selected', event => { received = event.detail; });
  assert.equal(platform.publish('media:selected', { assetId: 'asset-1', reference: 'media://asset-1', altText: 'Hero', decorative: false }), true);
  assert.equal(received.version, 2);
  assert.equal(received.altText, 'Hero');
  assert.equal(received.decorative, false);
  assert.equal(platform.publish('media:selected', { assetId: 'asset-1', decorative: 'yes' }), false);

  // Directly dispatched MFE events with invalid metadata are marked invalid.
  assert.equal(platform.validateEvent('media:uploaded', { assetId: 'asset-1', altText: '' }).valid, true);
  window.dispatchEvent(new window.CustomEvent('media:selected', { detail: { assetId: 'asset-2', altText: 7 } }));
  window.dispatchEvent(new window.CustomEvent('media:selected', { detail: { assetId: 'asset-3', altText: 'Legacy payload' } }));
  assert.equal(received.assetId, 'asset-3');
  assert.equal(received.contractValid, true);
});

test('editorial converts selection payloads and legacy articles into cover alt metadata', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(selectionCoverFields({ altText: '  Hero image  ', decorative: false }))), { coverMediaAlt: 'Hero image', coverMediaDecorative: false });
  assert.deepEqual(JSON.parse(JSON.stringify(selectionCoverFields({ altText: '', decorative: true }))), { coverMediaAlt: '', coverMediaDecorative: true });
  assert.deepEqual(JSON.parse(JSON.stringify(selectionCoverFields({ altText: 'Ignored', decorative: true }))), { coverMediaAlt: '', coverMediaDecorative: true });
  assert.deepEqual(JSON.parse(JSON.stringify(selectionCoverFields({ altText: '   ' }))), { coverMediaAlt: '', coverMediaDecorative: false });
  // Legacy selections without altText or decorative keep working.
  assert.deepEqual(JSON.parse(JSON.stringify(selectionCoverFields({ assetId: 'asset-1', reference: 'media://asset-1' }))), { coverMediaAlt: '', coverMediaDecorative: false });
  assert.deepEqual(JSON.parse(JSON.stringify(selectionCoverFields(null))), { coverMediaAlt: '', coverMediaDecorative: false });

  assert.deepEqual(JSON.parse(JSON.stringify(normalizeCoverAlt({ coverMediaAlt: '  Stored alt  ', coverMediaDecorative: false }))), { coverMediaAlt: 'Stored alt', coverMediaDecorative: false });
  assert.deepEqual(JSON.parse(JSON.stringify(normalizeCoverAlt({ coverMediaAlt: 'Stored alt', coverMediaDecorative: true }))), { coverMediaAlt: 'Stored alt', coverMediaDecorative: true });
  // Legacy articles without alt metadata normalize to empty, non-decorative fields.
  assert.deepEqual(JSON.parse(JSON.stringify(normalizeCoverAlt({ title: 'Legacy', coverMediaReference: 'media://asset-1' }))), { coverMediaAlt: '', coverMediaDecorative: false });
  assert.deepEqual(JSON.parse(JSON.stringify(normalizeCoverAlt({ coverMediaAlt: 12, coverMediaDecorative: 'true' }))), { coverMediaAlt: '', coverMediaDecorative: false });
  assert.deepEqual(JSON.parse(JSON.stringify(normalizeCoverAlt(undefined))), { coverMediaAlt: '', coverMediaDecorative: false });
});

test('editorial cover images use descriptive alt text, empty alt for decorative images and legacy fallback', () => {
  assert.equal(coverImageAlt({ coverMediaAlt: 'Team at work', coverMediaDecorative: false }, 'Article title'), 'Team at work');
  assert.equal(coverImageAlt({ coverMediaAlt: '', coverMediaDecorative: true }, 'Article title'), '');
  assert.equal(coverImageAlt({ coverMediaAlt: 'Ignored', coverMediaDecorative: true }, 'Article title'), '');
  // Legacy articles or manually entered URLs without alt metadata keep the fallback text.
  assert.equal(coverImageAlt({ coverMediaAlt: '', coverMediaDecorative: false }, 'Article title'), 'Article title');
  assert.equal(coverImageAlt(undefined, 'Selected cover preview'), 'Selected cover preview');
  assert.equal(coverImageAlt({ coverMediaAlt: '   ' }, ''), '');
});

test('editorial component wires alt metadata through selection, storage, preview and legacy fallback', () => {
  assert.match(editorialSource, /import \{ coverImageAlt, normalizeCoverAlt, selectionCoverFields \} from '\.\/media-alt';/);
  assert.match(editorialSource, /interface Article \{[\s\S]*?coverMediaReference: string;\n  coverMediaAlt: string;\n  coverMediaDecorative: boolean;[\s\S]*?\}/);
  assert.match(editorialSource, /interface EditorState \{[\s\S]*?coverMediaReference: string;\n  coverMediaAlt: string;\n  coverMediaDecorative: boolean;[\s\S]*?\}/);
  assert.match(editorialSource, /coverMediaReference: '',\n  coverMediaAlt: '',\n  coverMediaDecorative: false,/);
  // Legacy stored articles normalize missing fields; selections and editor state copy the metadata.
  assert.match(editorialSource, /coverMediaReference: raw\.coverMediaReference \|\| '',\n    \.\.\.normalizeCoverAlt\(raw\),/);
  assert.match(editorialSource, /setEditor\(current=>\(\{\.\.\.current,coverMediaReference:selection\.reference,\.\.\.selectionCoverFields\(selection\)\}\)\);/);
  assert.match(editorialSource, /const selected = pendingMediaSelection\?\.reference \? \{ \.\.\.next, coverMediaReference: pendingMediaSelection\.reference, \.\.\.selectionCoverFields\(pendingMediaSelection\) \} : next;/);
  assert.match(editorialSource, /coverMediaReference: article\.coverMediaReference,\n    \.\.\.normalizeCoverAlt\(article\),/);
  // Saved articles persist the alt text and decorative state; decorative covers never keep alt text.
  const savedAltFields = editorialSource.match(/coverMediaReference: editor\.coverMediaReference\.trim\(\),\n        coverMediaAlt: editor\.coverMediaDecorative \? '' : editor\.coverMediaAlt\.trim\(\),\n        coverMediaDecorative: editor\.coverMediaDecorative,/g) || [];
  assert.equal(savedAltFields.length, 2);
  // Preview uses alt text with the article title as legacy fallback and hides decorative covers from assistive tech.
  assert.match(editorialSource, /alt=\{coverImageAlt\(activeArticle, activeArticle\.title\)\} aria-hidden=\{activeArticle\.coverMediaDecorative \|\| undefined\}/);
  // Editor preview uses the selected alt text with the existing fallback label.
  assert.match(editorialSource, /<img src=\{coverMediaPreview\} alt=\{coverImageAlt\(editor, 'Selected cover preview'\)\} aria-hidden=\{editor\.coverMediaDecorative \|\| undefined\}/);
  // Manually typing a reference clears the previous asset's alt metadata.
  assert.match(editorialSource, /onChange=\{event => setEditor\(\{ \.\.\.editor, coverMediaReference: event\.target\.value, coverMediaAlt: '', coverMediaDecorative: false \}\)\} placeholder="Choose an asset or paste an image URL"/);
  // Previewing unsaved editor changes carries the alt metadata too.
  assert.match(editorialSource, /coverMediaReference: editor\.coverMediaReference, coverMediaAlt: editor\.coverMediaAlt, coverMediaDecorative: editor\.coverMediaDecorative \} \}\) : setError\('Save the draft before previewing it\.'\)/);
});
