export const HISTORY_KEY = 'llm_forensics_history';

/** Read a JSON array from localStorage without ever throwing (corrupt data, private mode...). */
export function readJsonArray(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Prepend a history item, keeping at most `limit` entries; shrinks on quota errors. */
export function pushHistory(item, limit = 100) {
  let list = [item, ...readJsonArray(HISTORY_KEY)].slice(0, limit);
  while (list.length > 0 && !writeJson(HISTORY_KEY, list)) {
    list = list.slice(0, Math.floor(list.length * 0.8));
  }
  return list;
}

// Last classification result, shared between tabs (the Signal Explainer is unmounted
// while the Live Classifier runs, so a window event alone would be missed).
let lastClassification = null;
export const getLastClassification = () => lastClassification;
export function setLastClassification(result) {
  lastClassification = result;
  window.dispatchEvent(new CustomEvent('llm_classification_complete', { detail: result }));
}
