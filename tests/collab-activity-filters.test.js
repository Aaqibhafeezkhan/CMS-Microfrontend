const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const collabSource = fs.readFileSync('cms-svelte-collab/src/CollabApp.svelte', 'utf8');

function extractFunction(name) {
  const start = collabSource.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `missing function ${name}`);
  const braceStart = collabSource.indexOf('{', start);
  let depth = 0;
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let i = braceStart; i < collabSource.length; i++) {
    const ch = collabSource[i];
    const next = collabSource[i + 1];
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
      if (depth === 0) return collabSource.slice(start, i + 1);
    }
  }
  throw new Error(`unbalanced function ${name}`);
}

function loadHelpers() {
  const source = ['eventCategory', 'filterActivities', 'hasActiveActivityFilters', 'actorFilterChoices']
    .map(extractFunction)
    .join('\n');
  return new Function(`
    const FILTER_ALL = 'All';
    ${source}
    return { FILTER_ALL, eventCategory, filterActivities, hasActiveActivityFilters, actorFilterChoices };
  `)();
}

function loadClearFilters() {
  const source = extractFunction('clearActivityFilters');
  return new Function(`
    const FILTER_ALL = 'All';
    let activityArticle = 'article-1';
    let activityCategory = 'comment';
    let activityActor = 'Editor User';
    let activityType = 'comment:created';
    ${source}
    return {
      clearActivityFilters,
      snapshot() { return { article: activityArticle, category: activityCategory, actor: activityActor, type: activityType }; }
    };
  `)();
}

const ACTIVITIES = [
  { id: 'a1', type: 'article:created', articleId: 'article-1', actor: 'Maya Chen', timestamp: '2026-12-28T10:00:00.000Z', detail: 'Maya Chen created Launch notes' },
  { id: 'a2', type: 'media:uploaded', articleId: 'article-1', assetId: 'asset-1', actor: 'Editor User', timestamp: '2026-12-28T10:05:00.000Z', detail: 'Editor User uploaded hero.png' },
  { id: 'a3', type: 'comment:created', articleId: 'article-1', commentId: 'comment-1', actor: 'Maya Chen', timestamp: '2026-12-28T10:10:00.000Z', detail: 'Maya Chen added a comment to Launch notes' },
  { id: 'a4', type: 'auth:login', actor: 'Admin User', timestamp: '2026-12-28T10:15:00.000Z', detail: 'Admin User signed in' },
  { id: 'a5', type: 'comment:updated', articleId: 'article-2', commentId: 'comment-2', actor: 'Editor User', timestamp: '2026-12-28T10:20:00.000Z', detail: 'Editor User edited a comment in Release plan' },
  { id: 'a6', type: 'media:updated', articleId: 'article-2', assetId: 'asset-2', actor: 'Editor User', timestamp: '2026-12-28T10:25:00.000Z', detail: 'Editor User updated logo.svg' }
];

const ALL_FILTERS = { article: 'All', category: 'All', actor: 'All', type: 'All' };

test('activity categories cover the supported event prefixes and labels', () => {
  const { eventCategory } = loadHelpers();
  const block = collabSource.slice(collabSource.indexOf('const ACTIVITY_CATEGORIES'), collabSource.indexOf('];', collabSource.indexOf('const ACTIVITY_CATEGORIES')) + 2);
  const categories = Array.from(block.matchAll(/\{ id: '([^']+)', label: '([^']+)' \}/g), match => ({ id: match[1], label: match[2] }));
  assert.deepEqual(categories, [
    { id: 'article', label: 'Article events' },
    { id: 'media', label: 'Media events' },
    { id: 'comment', label: 'Comment events' },
    { id: 'auth', label: 'Auth events' }
  ]);
  for (const filter of ACTIVITIES) {
    const expected = filter.type.split(':')[0];
    assert.equal(eventCategory(filter.type), expected, filter.type);
    assert.ok(categories.some(category => category.id === expected), filter.type);
  }
  assert.equal(eventCategory('unscoped'), '');
  assert.equal(eventCategory(':broken'), '');
  assert.equal(eventCategory(null), '');
  assert.equal(eventCategory(undefined), '');
  assert.equal(eventCategory(42), '');
});

test('with no active filters every activity is returned unchanged in order', () => {
  const { filterActivities } = loadHelpers();
  for (const filters of [ALL_FILTERS, {}, null, undefined]) {
    const result = filterActivities(ACTIVITIES, filters);
    assert.notEqual(result, ACTIVITIES);
    assert.deepEqual(result.map(item => item.id), ['a1', 'a2', 'a3', 'a4', 'a5', 'a6']);
    result.forEach((item, index) => assert.equal(item, ACTIVITIES[index], 'event objects and payload stay intact'));
  }
});

test('filters combine by AND across category, actor, type and article', () => {
  const { filterActivities } = loadHelpers();
  const ids = filters => filterActivities(ACTIVITIES, { ...ALL_FILTERS, ...filters }).map(item => item.id);

  assert.deepEqual(ids({ category: 'comment' }), ['a3', 'a5']);
  assert.deepEqual(ids({ category: 'article' }), ['a1']);
  assert.deepEqual(ids({ category: 'media' }), ['a2', 'a6']);
  assert.deepEqual(ids({ category: 'auth' }), ['a4']);
  assert.deepEqual(ids({ actor: 'Maya Chen' }), ['a1', 'a3']);
  assert.deepEqual(ids({ type: 'comment:created' }), ['a3']);
  assert.deepEqual(ids({ article: 'article-2' }), ['a5', 'a6']);

  assert.deepEqual(ids({ category: 'comment', actor: 'Maya Chen' }), ['a3']);
  assert.deepEqual(ids({ category: 'media', actor: 'Editor User' }), ['a2', 'a6']);
  assert.deepEqual(ids({ category: 'comment', actor: 'Editor User' }), ['a5']);
  assert.deepEqual(ids({ article: 'article-2', actor: 'Editor User', type: 'comment:updated' }), ['a5']);
  assert.deepEqual(ids({ category: 'media', type: 'media:updated', actor: 'Editor User' }), ['a6']);
  assert.deepEqual(ids({ article: 'article-1', category: 'media', actor: 'Editor User' }), ['a2']);
  assert.deepEqual(ids({ category: 'article', type: 'media:uploaded' }), [], 'conflicting category and type match nothing');
  assert.deepEqual(ids({ category: 'auth', actor: 'Maya Chen' }), []);
  assert.deepEqual(ids({ article: 'article-9' }), []);
});

test('filtered results keep their full payload and metadata', () => {
  const { filterActivities } = loadHelpers();
  const [updated] = filterActivities(ACTIVITIES, { ...ALL_FILTERS, type: 'comment:updated' });
  assert.equal(updated, ACTIVITIES[4]);
  assert.deepEqual(updated, {
    id: 'a5',
    type: 'comment:updated',
    articleId: 'article-2',
    commentId: 'comment-2',
    actor: 'Editor User',
    timestamp: '2026-12-28T10:20:00.000Z',
    detail: 'Editor User edited a comment in Release plan'
  });
  const [media] = filterActivities(ACTIVITIES, { ...ALL_FILTERS, article: 'article-2', category: 'media' });
  assert.equal(media.assetId, 'asset-2');
  assert.equal(media.detail, 'Editor User updated logo.svg');
});

test('unknown actors and stale selections stay usable without throwing', () => {
  const { filterActivities, actorFilterChoices } = loadHelpers();

  assert.deepEqual(actorFilterChoices(ACTIVITIES, 'All'), ['Admin User', 'Editor User', 'Maya Chen']);
  assert.deepEqual(actorFilterChoices(ACTIVITIES, 'Removed Teammate'), ['Admin User', 'Editor User', 'Maya Chen', 'Removed Teammate']);
  assert.deepEqual(actorFilterChoices(ACTIVITIES, 'Maya Chen'), ['Admin User', 'Editor User', 'Maya Chen']);
  assert.deepEqual(actorFilterChoices([], 'Maya Chen'), ['Maya Chen']);
  assert.deepEqual(actorFilterChoices([], 'All'), []);
  assert.deepEqual(actorFilterChoices(null, 'All'), []);

  const original = ACTIVITIES.map(item => item.id);
  const choices = actorFilterChoices(ACTIVITIES, 'Removed Teammate');
  choices.push('Another');
  assert.deepEqual(ACTIVITIES.map(item => item.id), original, 'input list is never mutated');

  assert.deepEqual(filterActivities(ACTIVITIES, { ...ALL_FILTERS, actor: 'Removed Teammate' }), []);
  assert.deepEqual(filterActivities(ACTIVITIES, { ...ALL_FILTERS, category: 'unknown' }), []);
  const itemsWithJunk = [null, 'bad', { id: 'x', type: 'comment:created', actor: 'Maya Chen' }, ...ACTIVITIES];
  assert.deepEqual(filterActivities(itemsWithJunk, { ...ALL_FILTERS, actor: 'Maya Chen' }).map(item => item.id), ['x', 'a1', 'a3']);
});

test('empty activity lists and malformed input never break filtering', () => {
  const { filterActivities, hasActiveActivityFilters } = loadHelpers();
  assert.deepEqual(filterActivities([], ALL_FILTERS), []);
  assert.deepEqual(filterActivities([], { ...ALL_FILTERS, actor: 'Maya Chen' }), []);
  assert.deepEqual(filterActivities(null, { ...ALL_FILTERS, category: 'comment' }), []);
  assert.deepEqual(filterActivities(undefined, {}), []);
  assert.equal(hasActiveActivityFilters(ALL_FILTERS), false);
  assert.equal(hasActiveActivityFilters({}), false);
  assert.equal(hasActiveActivityFilters(null), false);
});

test('filter state knows when any filter is active', () => {
  const { hasActiveActivityFilters } = loadHelpers();
  assert.equal(hasActiveActivityFilters({ ...ALL_FILTERS, article: 'article-1' }), true);
  assert.equal(hasActiveActivityFilters({ ...ALL_FILTERS, category: 'comment' }), true);
  assert.equal(hasActiveActivityFilters({ ...ALL_FILTERS, actor: 'Maya Chen' }), true);
  assert.equal(hasActiveActivityFilters({ ...ALL_FILTERS, type: 'auth:login' }), true);
});

test('clear-all resets every activity filter back to All', () => {
  const { clearActivityFilters, snapshot } = loadClearFilters();
  assert.deepEqual(snapshot(), { article: 'article-1', category: 'comment', actor: 'Editor User', type: 'comment:created' });
  clearActivityFilters();
  assert.deepEqual(snapshot(), { article: 'All', category: 'All', actor: 'All', type: 'All' });
});

test('collaboration template wires category, type, actor and article filters with a clear-all control', () => {
  assert.match(collabSource, /\$: activityFilters = \{ article: activityArticle, category: activityCategory, actor: activityActor, type: activityType \};/);
  assert.match(collabSource, /\$: filteredActivities = filterActivities\(activities, activityFilters\);/);
  assert.match(collabSource, /\$: activityActors = actorFilterChoices\(activities, activityActor\);/);
  assert.match(collabSource, /\$: activityFiltersActive = hasActiveActivityFilters\(activityFilters\);/);

  const filtersBlock = collabSource.slice(collabSource.indexOf('<div class="filters"'), collabSource.indexOf('<div class="feed">'));
  assert.match(filtersBlock, /role="group" aria-label="Filter activity"/);
  assert.match(filtersBlock, /<select bind:value=\{activityCategory\} aria-label="Filter by event category">/);
  assert.match(filtersBlock, /<select bind:value=\{activityArticle\} aria-label="Filter by article">/);
  assert.match(filtersBlock, /<select bind:value=\{activityActor\} aria-label="Filter by actor"><option value=\{FILTER_ALL\}>All actors<\/option>\{#each activityActors as actor\}/);
  assert.match(filtersBlock, /<select bind:value=\{activityType\} aria-label="Filter by event type">/);
  assert.match(filtersBlock, /\{#each ACTIVITY_CATEGORIES as category\}<option value=\{category\.id\}>\{category\.label\}<\/option>\{\/each\}/);
  assert.match(filtersBlock, /<button type="button" class="clear-filters" on:click=\{clearActivityFilters\} disabled=\{!activityFiltersActive\}>Clear filters<\/button>/);
});

test('activity feed keeps the unchanged event rendering and shows separate empty states', () => {
  const feedStart = collabSource.indexOf('<div class="feed">');
  const feedBlock = collabSource.slice(feedStart, collabSource.indexOf('</aside>', feedStart));
  assert.ok(feedBlock.includes('{#each filteredActivities as item}'));
  assert.ok(feedBlock.includes('<div class="feed-item"><span class="event-dot"></span><div><strong>{item.detail}</strong><small>{item.actor} · {formatTime(item.timestamp)}</small><label>{typeLabel(item.type)}</label></div></div>'));
  assert.match(feedBlock, /<strong>No activity yet<\/strong><span>Events from Editorial, Auth, Media, and Collaboration will appear here\.<\/span>/);
  assert.match(feedBlock, /<strong>No matching activity<\/strong><span>No events match the current filters\. Use Clear filters to show all \{activities\.length\} event\{activities\.length === 1 \? '' : 's'\}\.<\/span>/);
  assert.ok(feedBlock.indexOf('No activity yet') < feedBlock.indexOf('No matching activity'));
  assert.match(collabSource, /class="filters-summary" role="status" aria-live="polite"/);
  assert.match(collabSource, /\.filters \.clear-filters \{/);
  assert.match(collabSource, /\.filters \.clear-filters:disabled \{/);
});
