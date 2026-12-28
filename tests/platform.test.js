const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function createPlatform() {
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
  return { window, values };
}

test('publishes versioned events and rejects invalid payloads', () => {
  const { window } = createPlatform();
  let received;
  window.CMSPlatform.subscribe('article:updated', event => { received = event.detail; });
  assert.equal(window.CMSPlatform.publish('article:updated', { articleId: 'article-1', title: 'Updated' }), true);
  assert.equal(received.version, 2);
  assert.equal(received.articleId, 'article-1');
  assert.equal(window.CMSPlatform.publish('article:updated', { title: 'Missing identifier' }), false);
  assert.equal(window.CMSPlatform.publish('not-a-cms-event', {}), false);
});

test('reads and writes known storage keys without throwing on corrupt JSON', () => {
  const { window, values } = createPlatform();
  assert.equal(window.CMSPlatform.write('cms_articles', [{ id: 'article-1' }]), true);
  assert.equal(window.CMSPlatform.read('cms_articles', [])[0].id, 'article-1');
  values.set('cms_collaboration_comments', '{broken');
  assert.equal(Array.from(window.CMSPlatform.getSnapshot().comments).length, 0);
  assert.equal(window.CMSPlatform.write('unregistered-key', []), false);
});

test('accepts valid sessions and rejects expired or incomplete sessions', () => {
  const { window } = createPlatform();
  window.localStorage.setItem('cms_session', JSON.stringify({ user: { id: 'user-1', role: 'Administrator' }, expiresAt: Date.now() + 60000 }));
  assert.equal(window.CMSPlatform.getSession().user.id, 'user-1');
  window.localStorage.setItem('cms_session', JSON.stringify({ user: { id: 'user-1', role: 'Administrator' }, expiresAt: Date.now() - 1 }));
  assert.equal(window.CMSPlatform.getSession(), null);
  window.localStorage.setItem('cms_session', JSON.stringify({ user: {}, expiresAt: Date.now() + 60000 }));
  assert.equal(window.CMSPlatform.getSession(), null);
  window.localStorage.setItem('cms_session', JSON.stringify({ user: { id: 'user-1', role: 'Unknown' }, expiresAt: Date.now() + 60000 }));
  assert.equal(window.CMSPlatform.getSession(), null);
});


test('treats absent, malformed, and empty sessions as unauthenticated', () => {
  const { window, values } = createPlatform();
  assert.equal(window.CMSPlatform.getSession(), null);
  values.set('cms_session', '{broken');
  assert.equal(window.CMSPlatform.getSession(), null);
  values.set('cms_session', 'null');
  assert.equal(window.CMSPlatform.getSession(), null);
  values.set('cms_session', JSON.stringify({ user: { id: 'user-1' }, expiresAt: Date.now() + 60000 }));
  assert.equal(window.CMSPlatform.getSession(), null);
});

test('requires stable identifiers for every article, comment, and media event', () => {
  const { window } = createPlatform();
  [
    'article:created', 'article:updated', 'article:status_changed', 'article:published', 'article:deleted',
    'comment:created', 'comment:resolved',
    'media:uploaded', 'media:updated', 'media:selected', 'media:deleted'
  ].forEach(name => assert.equal(window.CMSPlatform.validateEvent(name, {}).valid, false, name));
  assert.equal(window.CMSPlatform.validateEvent('article:created', { articleId: 'article-1' }).valid, true);
  assert.equal(window.CMSPlatform.validateEvent('comment:resolved', { commentId: 'comment-1' }).valid, true);
  assert.equal(window.CMSPlatform.validateEvent('media:selected', { assetId: 'asset-1' }).valid, true);
});

test('normalizes directly dispatched MFE events before subscribers consume them', () => {
  const { window } = createPlatform();
  let received;
  window.CMSPlatform.subscribe('media:selected', event => { received = event.detail; });
  const detail = { assetId: 'asset-1', reference: 'media://asset-1' };
  window.dispatchEvent(new CustomEvent('media:selected', { detail }));
  assert.equal(received.version, 2);
  assert.equal(received.source, 'legacy-mfe');
  assert.equal(received.contractValid, true);
  assert.ok(received.occurredAt);
});

test('marks invalid native MFE events without silently accepting the contract', () => {
  const { window } = createPlatform();
  let received;
  window.CMSPlatform.subscribe('article:deleted', event => { received = event.detail; });
  const detail = { title: 'Missing id' };
  window.dispatchEvent(new CustomEvent('article:deleted', { detail }));
  assert.equal(received.contractValid, false);
  assert.match(received.contractError, /articleId|id/);
});

test('bridges legacy authentication events and unsubscribe removes listeners', () => {
  const { window } = createPlatform();
  let loginCount = 0;
  const unsubscribe = window.CMSPlatform.subscribe('auth:login', () => { loginCount += 1; });
  window.dispatchEvent(new CustomEvent('cms:auth:login', {
    detail: { authenticated: true, user: { id: 'user-1', role: 'Editor' } }
  }));
  assert.equal(loginCount, 1);
  unsubscribe();
  window.dispatchEvent(new CustomEvent('auth:login', {
    detail: { user: { id: 'user-2', role: 'Editor' } }
  }));
  assert.equal(loginCount, 1);
});

const indexHtml = fs.readFileSync('cms-root-orchestration/public/index.html', 'utf8');
const accessibilityCss = fs.readFileSync('cms-root-orchestration/public/accessibility.css', 'utf8');

function createShellHarness(initialPath = '/cms-root-orchestration/editorial') {
  const listeners = { window: Object.create(null), document: Object.create(null) };
  const elements = new Map();
  const values = new Map();
  const origin = 'https://example.test';
  let focused = null;
  const makeElement = ({ id = '', className = '', href = '' } = {}) => {
    const attrs = {};
    const classes = new Set(className.split(/\s+/).filter(Boolean));
    const element = {
      id,
      tagName: 'DIV',
      href,
      textContent: '',
      hidden: false,
      style: {},
      type: '',
      classList: {
        add(name) { classes.add(name); },
        remove(name) { classes.delete(name); },
        contains(name) { return classes.has(name); },
        toggle(name, force) {
          const next = force === undefined ? !classes.has(name) : Boolean(force);
          if (next) classes.add(name); else classes.delete(name);
          return next;
        }
      },
      setAttribute(name, value) { attrs[name] = String(value); },
      getAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null; },
      removeAttribute(name) { delete attrs[name]; },
      focus() { focused = element; },
      closest(selector) { return selector === 'a' && element.tagName === 'A' ? element : null; }
    };
    if (id) elements.set(id, element);
    return element;
  };
  makeElement({ id: 'app-shell', className: 'app-shell' });
  const sidebar = makeElement({ id: 'app-sidebar', className: 'sidebar' });
  const overlay = makeElement({ id: 'sidebar-overlay', className: 'sidebar-overlay' });
  makeElement({ id: 'landing-page', className: 'landing' });
  makeElement({ id: 'single-spa-container' });
  const mobileToggle = makeElement({ id: 'mobile-toggle', className: 'mobile-nav-toggle' });
  const sidebarToggle = makeElement({ id: 'sidebar-toggle', className: 'sidebar-toggle' });
  makeElement({ id: 'session-dot' });
  makeElement({ id: 'session-text' });
  const userName = makeElement({ className: 'user-name' });
  const userRole = makeElement({ className: 'user-role' });
  const recovery = makeElement({ id: 'cms-recovery-panel', className: 'cms-recovery-panel' });
  const navItems = ['auth', 'editorial', 'collab', 'media'].map(name => {
    const item = makeElement({ id: `nav-${name}`, className: 'nav-item', href: origin + `/cms-root-orchestration/${name}` });
    item.tagName = 'A';
    return item;
  });
  const location = { origin, pathname: initialPath, href: origin + initialPath };
  const history = {
    pushState(_state, _title, url) {
      const next = new URL(url, origin);
      location.href = next.href;
      location.pathname = next.pathname;
    }
  };
  const document = {
    getElementById(id) { return elements.get(id) || null; },
    querySelector(selector) {
      if (selector === '.user-name') return userName;
      if (selector === '.user-role') return userRole;
      return null;
    },
    querySelectorAll(selector) { return selector === '.nav-item' ? navItems : []; },
    addEventListener(type, handler) { (listeners.document[type] || (listeners.document[type] = [])).push(handler); }
  };
  const window = {
    addEventListener(type, handler) { (listeners.window[type] || (listeners.window[type] = [])).push(handler); },
    dispatchEvent(event) {
      (listeners.window[event.type] || []).slice().forEach(handler => handler(event));
      return true;
    }
  };
  const localStorage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); }
  };
  const context = { window, document, location, history, localStorage, URL, Date, JSON, Object, Array, String, Number, console };
  const inlineScript = [...indexHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map(match => match[1])
    .find(source => source.includes('// Navigation Utility'));
  assert.ok(inlineScript, 'shell navigation script should exist');
  vm.runInNewContext(inlineScript, context);
  return {
    context,
    window,
    location,
    navItems,
    sidebar,
    overlay,
    mobileToggle,
    sidebarToggle,
    recovery,
    getFocused: () => focused,
    dispatchDocument: (type, event) => (listeners.document[type] || []).slice().forEach(handler => handler(event))
  };
}

test('shell navigation exposes the active route and updates it on navigation', () => {
  assert.match(indexHtml, /<nav class="sidebar-nav" aria-label="Modules">/);
  assert.match(indexHtml, /id="mobile-toggle"[^>]*aria-controls="app-sidebar"[^>]*aria-expanded="false"/);
  assert.match(accessibilityCss, /:focus-visible\{outline:/);
  assert.match(accessibilityCss, /\.nav-item\[aria-current="page"\]/);

  const shell = createShellHarness('/cms-root-orchestration/editorial');
  const currentRoutes = () => shell.navItems
    .filter(item => item.getAttribute('aria-current') === 'page')
    .map(item => item.id);
  assert.deepEqual(currentRoutes(), ['nav-editorial']);
  assert.equal(shell.navItems[1].classList.contains('active'), true);
  assert.equal(shell.navItems[0].classList.contains('active'), false);

  shell.recovery.hidden = false;
  const click = { target: shell.navItems[3], prevented: false, preventDefault() { this.prevented = true; } };
  shell.dispatchDocument('click', click);
  assert.equal(click.prevented, true);
  assert.equal(shell.location.pathname, '/cms-root-orchestration/media');
  assert.deepEqual(currentRoutes(), ['nav-media']);
  assert.equal(shell.recovery.hidden, true);

  shell.location.pathname = '/cms-root-orchestration/collab';
  shell.recovery.hidden = false;
  shell.window.dispatchEvent({ type: 'single-spa:routing-event' });
  assert.deepEqual(currentRoutes(), ['nav-collab']);
  assert.equal(shell.recovery.hidden, true);
});

test('mobile navigation closes with Escape and returns focus to its toggle', () => {
  const shell = createShellHarness('/cms-root-orchestration/');
  assert.equal(shell.mobileToggle.getAttribute('aria-expanded'), 'false');
  shell.context.toggleMobileMenu();
  assert.equal(shell.sidebar.classList.contains('open'), true);
  assert.equal(shell.overlay.classList.contains('active'), true);
  assert.equal(shell.mobileToggle.getAttribute('aria-expanded'), 'true');
  assert.equal(shell.mobileToggle.getAttribute('aria-label'), 'Close navigation menu');

  shell.dispatchDocument('keydown', { key: 'Escape' });
  assert.equal(shell.sidebar.classList.contains('open'), false);
  assert.equal(shell.overlay.classList.contains('active'), false);
  assert.equal(shell.mobileToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(shell.mobileToggle.getAttribute('aria-label'), 'Open navigation menu');
  assert.equal(shell.getFocused(), shell.mobileToggle);

  shell.context.toggleSidebar();
  assert.equal(shell.sidebarToggle.getAttribute('aria-expanded'), 'false');
  shell.context.toggleSidebar();
  assert.equal(shell.sidebarToggle.getAttribute('aria-expanded'), 'true');
});
