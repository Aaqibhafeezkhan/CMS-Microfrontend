(function (root) {
  'use strict';
  if (root.CMSPlatform) return;
  var EVENT_NAMES = [
    'auth:login','auth:logout','article:created','article:updated','article:status_changed',
    'article:published','article:deleted','comment:created','comment:updated','comment:resolved','comment:deleted',
    'media:uploaded','media:updated','media:selected','media:deleted'
  ];
  var STORAGE_KEYS = {
    session: 'cms_session',
    users: 'cms_users',
    articles: 'cms_articles',
    comments: 'cms_collaboration_comments',
    activity: 'cms_collaboration_activity',
    media: 'cms_assets',
    schema: 'cms_platform_schema'
  };
  var COLLECTION_NAMES = ['articles', 'comments', 'activity', 'media'];
  var COLLECTION_STATUS = Object.freeze({
    ok: 'ok',
    missing: 'missing',
    malformed: 'malformed',
    nonArray: 'non-array',
    unavailable: 'unavailable',
    invalid: 'invalid'
  });
  var RECOVERY_BACKUP_SUFFIX = ':recovery-backup';
  var acknowledgedRecovery = {};
  var VERSION = 2;
  var legacyNames = {
    'cms:auth:login': 'auth:login',
    'cms:auth:logout': 'auth:logout',
    'cms:auth:expired': 'auth:logout',
    'cms:auth:unauthorized': 'auth:logout'
  };
  function isRecord(value) { return !!value && typeof value === 'object' && !Array.isArray(value); }
  function hasIdentifier(detail, names) {
    return names.some(function (name) {
      return typeof detail[name] === 'string' && detail[name].trim().length > 0;
    });
  }
  function validateEvent(name, detail) {
    if (EVENT_NAMES.indexOf(name) < 0) return { valid: false, reason: 'Unknown CMS event: ' + name };
    if (!isRecord(detail)) return { valid: false, reason: 'Event detail must be an object.' };
    if (name.indexOf('article:') === 0 && !hasIdentifier(detail, ['articleId', 'id'])) {
      return { valid: false, reason: 'Article events require a non-empty articleId or id.' };
    }
    if (name.indexOf('comment:') === 0 && !hasIdentifier(detail, ['commentId', 'id'])) {
      return { valid: false, reason: 'Comment events require a non-empty commentId or id.' };
    }
    if ((name === 'comment:updated' || name === 'comment:deleted') && (!hasIdentifier(detail, ['commentId']) || !hasIdentifier(detail, ['articleId']))) {
      return { valid: false, reason: 'Comment update and delete events require non-empty commentId and articleId.' };
    }
    if (name.indexOf('media:') === 0 && !hasIdentifier(detail, ['assetId', 'id'])) {
      return { valid: false, reason: 'Media events require a non-empty assetId or id.' };
    }
    if (name === 'media:selected') {
      if (detail.altText !== undefined && typeof detail.altText !== 'string') {
        return { valid: false, reason: 'media:selected altText must be a string when provided.' };
      }
      if (detail.decorative !== undefined && typeof detail.decorative !== 'boolean') {
        return { valid: false, reason: 'media:selected decorative must be a boolean when provided.' };
      }
    }
    if (name === 'article:status_changed' && detail.status === 'Draft' && detail.previousStatus === 'Review') {
      if (typeof detail.decisionNote !== 'string' || !detail.decisionNote.trim()) {
        return { valid: false, reason: 'Returning an article from Review to Draft requires a non-empty decisionNote.' };
      }
    }
    if (name === 'auth:login' && (!isRecord(detail.user) || typeof detail.user.id !== 'string' || !detail.user.id.trim())) {
      return { valid: false, reason: 'Login events require a user with a stable id.' };
    }
    return { valid: true };
  }
  function publish(name, detail) {
    var validation = validateEvent(name, detail || {});
    if (!validation.valid) {
      if (root.console && root.console.warn) root.console.warn('[CMSPlatform] ' + validation.reason);
      return false;
    }
    var payload = Object.assign({ version: VERSION, occurredAt: new Date().toISOString(), source: 'cms-platform' }, detail || {});
    root.dispatchEvent(new root.CustomEvent(name, { detail: payload }));
    return true;
  }
  function notifyStorageError(message) {
    if (typeof root.dispatchEvent !== 'function') return;
    try {
      root.dispatchEvent(new root.CustomEvent('cms:storage:error', { detail: { message: message } }));
    } catch (error) {
      if (root.console && root.console.warn) root.console.warn('[CMSPlatform] ' + message);
    }
  }
  function safeRead(key, fallback) {
    try {
      var raw = root.localStorage.getItem(key);
      if (raw === null) return fallback;
      return JSON.parse(raw);
    } catch (error) {
      return fallback;
    }
  }
  function safeWrite(key, value) {
    try {
      root.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      notifyStorageError('Browser storage is unavailable or full. Existing data has not been intentionally replaced.');
      return false;
    }
  }
  function read(key, fallback) { return safeRead(key, fallback); }
  function write(key, value) {
    if (!Object.keys(STORAGE_KEYS).some(function (name) { return STORAGE_KEYS[name] === key; })) return false;
    return safeWrite(key, value);
  }
  function isCollectionKey(key) {
    return COLLECTION_NAMES.some(function (name) { return STORAGE_KEYS[name] === key; });
  }
  function inspectCollection(key) {
    if (!isCollectionKey(key)) {
      return { key: key, status: COLLECTION_STATUS.invalid, value: [], raw: null, message: 'Unknown collection key.' };
    }
    var raw;
    try {
      raw = root.localStorage.getItem(key);
    } catch (error) {
      return {
        key: key,
        status: COLLECTION_STATUS.unavailable,
        value: [],
        raw: null,
        message: 'Browser storage could not be read. Check that this site may store data, then reload. Saved data was not changed.'
      };
    }
    if (raw === null) {
      return { key: key, status: COLLECTION_STATUS.missing, value: [], raw: null, message: 'No saved data yet.' };
    }
    var parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      return {
        key: key,
        status: COLLECTION_STATUS.malformed,
        value: [],
        raw: raw,
        message: 'Saved data is not valid JSON. The original text is kept until you choose a recovery action.'
      };
    }
    if (!Array.isArray(parsed)) {
      return {
        key: key,
        status: COLLECTION_STATUS.nonArray,
        value: [],
        raw: raw,
        message: 'Saved data is not a list. The original value is kept until you choose a recovery action.'
      };
    }
    return { key: key, status: COLLECTION_STATUS.ok, value: parsed, raw: raw, message: '' };
  }
  function initializeCollection(key, seed) {
    var state = inspectCollection(key);
    if (state.status === COLLECTION_STATUS.missing) {
      safeWrite(key, seed);
      return seed;
    }
    return state.status === COLLECTION_STATUS.ok ? state.value : [];
  }
  function getRecoveryState() {
    var entries = [];
    COLLECTION_NAMES.forEach(function (name) {
      var key = STORAGE_KEYS[name];
      var state = inspectCollection(key);
      if (state.status === COLLECTION_STATUS.ok || state.status === COLLECTION_STATUS.missing || state.status === COLLECTION_STATUS.invalid) return;
      if (acknowledgedRecovery[key]) return;
      entries.push({ key: key, collection: name, status: state.status, raw: state.raw, message: state.message });
    });
    return entries;
  }
  function recoverCollection(key, action) {
    if (!isCollectionKey(key)) return { ok: false, reason: 'Unknown collection key.' };
    var state = inspectCollection(key);
    if (action === 'keep') {
      if (state.status === COLLECTION_STATUS.ok || state.status === COLLECTION_STATUS.missing) {
        return { ok: false, reason: 'No recovery is needed for this collection.' };
      }
      acknowledgedRecovery[key] = true;
      return { ok: true, status: state.status };
    }
    if (action !== 'backup-and-reset' && action !== 'reset') return { ok: false, reason: 'Unknown recovery action.' };
    if (state.status !== COLLECTION_STATUS.malformed && state.status !== COLLECTION_STATUS.nonArray) {
      return {
        ok: false,
        reason: state.status === COLLECTION_STATUS.unavailable
          ? 'Browser storage is unavailable, so this collection cannot be reset.'
          : 'Saved data is readable and was not changed.'
      };
    }
    if (action === 'backup-and-reset') {
      try {
        root.localStorage.setItem(key + RECOVERY_BACKUP_SUFFIX, state.raw);
      } catch (error) {
        notifyStorageError('Browser storage is unavailable or full, so a backup could not be saved. The original data was not changed.');
        return { ok: false, reason: 'Could not save a backup of the original data.' };
      }
    }
    if (!safeWrite(key, [])) return { ok: false, reason: 'Browser storage is unavailable or full, so this collection could not be reset.' };
    delete acknowledgedRecovery[key];
    return { ok: true, status: COLLECTION_STATUS.ok };
  }
  function getSnapshot() {
    return {
      session: getSession(),
      articles: initializeCollection(STORAGE_KEYS.articles, []),
      comments: initializeCollection(STORAGE_KEYS.comments, []),
      activity: initializeCollection(STORAGE_KEYS.activity, []),
      media: initializeCollection(STORAGE_KEYS.media, []),
      recovery: getRecoveryState()
    };
  }
  function getSession() {
    var session = read(STORAGE_KEYS.session, null);
    var expiresAt = session && Number(session.expiresAt);
    var validRole = session && session.user && ['Administrator', 'Editor', 'Contributor'].indexOf(session.user.role) >= 0;
    if (!isRecord(session) || !isRecord(session.user) || typeof session.user.id !== 'string' || !session.user.id.trim() || !validRole || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null;
    return session;
  }
  function normalizeNativeEvent(event) {
    if (!event || EVENT_NAMES.indexOf(event.type) < 0) return;
    var detail = event.detail;
    if (!isRecord(detail)) {
      if (root.console && root.console.warn) root.console.warn('[CMSPlatform] ' + event.type + ' has no object payload.');
      return;
    }
    var validation = validateEvent(event.type, detail);
    try {
      if (typeof detail.version !== 'number') detail.version = VERSION;
      if (typeof detail.occurredAt !== 'string' || !detail.occurredAt) detail.occurredAt = new Date().toISOString();
      if (typeof detail.source !== 'string' || !detail.source) detail.source = 'legacy-mfe';
      detail.contractValid = validation.valid;
      if (!validation.valid) detail.contractError = validation.reason;
    } catch (error) {
      if (root.console && root.console.warn) root.console.warn('[CMSPlatform] Could not annotate ' + event.type + ' payload.');
    }
    if (!validation.valid && root.console && root.console.warn) {
      root.console.warn('[CMSPlatform] ' + event.type + ': ' + validation.reason);
    }
  }
  EVENT_NAMES.forEach(function (name) {
    root.addEventListener(name, normalizeNativeEvent);
  });
  function subscribe(name, handler) {
    root.addEventListener(name, handler);
    return function () { root.removeEventListener(name, handler); };
  }
  Object.keys(legacyNames).forEach(function (legacy) {
    root.addEventListener(legacy, function (event) {
      var detail = event && event.detail ? event.detail : {};
      var user = detail.user || null;
      publish(legacyNames[legacy], { user: user, authenticated: !!detail.authenticated, reason: detail.reason || legacy });
    });
  });
  root.CMSPlatform = Object.freeze({
    version: VERSION,
    events: Object.freeze(EVENT_NAMES.slice()),
    storageKeys: Object.freeze(STORAGE_KEYS),
    collectionStatus: COLLECTION_STATUS,
    validateEvent: validateEvent,
    publish: publish,
    subscribe: subscribe,
    read: read,
    write: write,
    getSession: getSession,
    initializeCollection: initializeCollection,
    inspectCollection: inspectCollection,
    getRecoveryState: getRecoveryState,
    recoverCollection: recoverCollection,
    getSnapshot: getSnapshot
  });
  safeWrite(STORAGE_KEYS.schema, { version: VERSION, initializedAt: new Date().toISOString() });
})(window);
