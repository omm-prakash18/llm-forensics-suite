export const MAX_CHARS = 50000;
export const MIN_WORDS = 30;

export function countWords(text) {
  const t = (text || '').trim();
  return t ? t.split(/\s+/).length : 0;
}

// Per-sentence stylometric markers that mirror the backend feature extractor.
const MARKERS = [
  { id: 'em_dash', label: 'Em dash', test: (s) => /—|--/.test(s) },
  { id: 'hedge', label: 'Hedging phrase', test: (s) => /(it is worth noting|it's worth noting|importantly|notably|it's important to|it should be noted|one might argue)/i.test(s) },
  { id: 'markdown', label: 'Markdown', test: (s) => /\*\*[^*]+\*\*|^#{1,6}\s/m.test(s) },
  { id: 'list', label: 'List item', test: (s) => /^\s*([-*•]|\d+\.)\s/m.test(s) },
  { id: 'paren', label: 'Parenthetical', test: (s) => /\([^)]*\)/.test(s) },
  { id: 'summary', label: 'Summary phrase', test: (s) => /(in conclusion|to summarize|in summary|overall)/i.test(s) },
  { id: 'preamble', label: 'Filler opener', test: (s) => /^(here's|let's|sure|certainly|okay|here is|let me)\b/i.test(s.trim()) },
];

export const MARKER_LABELS = Object.fromEntries(MARKERS.map((m) => [m.id, m.label]));

/** Return the marker ids that fire for one sentence. */
export function sentenceMarkers(sentence) {
  return MARKERS.filter((m) => m.test(sentence || '')).map((m) => m.id);
}

/** Fallback sentence splitter (same rules as the backend's split_sentences). */
export function splitSentences(text) {
  if (!text) return [];
  return text
    .split(/(?<=[.!?])\s+(?=[^\sa-z0-9])|(?<=[。！？।])\s*|\n{2,}/u)
    .map((s) => (s || '').trim())
    .filter(Boolean);
}

/** Quote a value for CSV per RFC 4180. */
export function csvCell(value) {
  const s = value == null ? '' : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows, headers) {
  return [headers.join(','), ...rows.map((r) => headers.map((h) => csvCell(r[h])).join(','))].join('\r\n');
}

/** Trigger a browser download of a text blob. */
export function downloadText(filename, content, type = 'application/json') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
