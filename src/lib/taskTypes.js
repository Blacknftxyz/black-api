const TASK_TYPES = ['follow_x', 'like_x', 'comment_x', 'repost_x', 'visit_url', 'wallet_submission'];

const URL_REQUIRED_TYPES = new Set(['follow_x', 'like_x', 'comment_x', 'repost_x', 'visit_url']);

function isValidType(type) {
  return TASK_TYPES.includes(type);
}

function urlRequiredFor(type) {
  return URL_REQUIRED_TYPES.has(type);
}

function isValidUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

module.exports = { TASK_TYPES, isValidType, urlRequiredFor, isValidUrl };
