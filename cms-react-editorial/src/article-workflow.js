const transitions = Object.freeze({
  Draft: Object.freeze(['Review']),
  Review: Object.freeze(['Draft', 'Published']),
  Published: Object.freeze(['Draft', 'Archived']),
  Archived: Object.freeze(['Draft'])
});

function permissionForTarget(target) {
  if (target === 'Review') return 'review';
  if (target === 'Published') return 'publish';
  if (target === 'Archived') return 'archive';
  return 'edit';
}

function roleCanPerform(role, permission) {
  if (role === 'Administrator' || role === 'Editor') return true;
  return role === 'Contributor' && permission === 'edit';
}

function isValidArticleTransition(current, target) {
  return Boolean(transitions[current] && transitions[current].includes(target));
}

function canPerformArticleTransition(role, current, target) {
  return isValidArticleTransition(current, target) && roleCanPerform(role, permissionForTarget(target));
}

const DECISION_NOTE_MAX_LENGTH = 500;

function isReturnForChanges(current, target) {
  return current === 'Review' && target === 'Draft';
}

function validateDecisionNote(current, target, note) {
  if (!isReturnForChanges(current, target)) return { valid: true, note: '' };
  const normalized = typeof note === 'string' ? note.trim() : '';
  if (!normalized) {
    return { valid: false, note: '', reason: 'A decision note is required when returning an article for changes.' };
  }
  if (normalized.length > DECISION_NOTE_MAX_LENGTH) {
    return { valid: false, note: '', reason: `A decision note must be ${DECISION_NOTE_MAX_LENGTH} characters or fewer.` };
  }
  return { valid: true, note: normalized };
}

exports.isValidArticleTransition = isValidArticleTransition;
exports.canPerformArticleTransition = canPerformArticleTransition;
exports.isReturnForChanges = isReturnForChanges;
exports.validateDecisionNote = validateDecisionNote;
exports.DECISION_NOTE_MAX_LENGTH = DECISION_NOTE_MAX_LENGTH;
