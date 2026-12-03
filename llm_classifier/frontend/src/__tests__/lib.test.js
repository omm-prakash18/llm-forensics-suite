import { describe, it, expect } from 'vitest';
import { countWords, csvCell, toCsv, sentenceMarkers, splitSentences } from '../lib/text';
import { normalizeFeatures } from '../lib/signals';
import { readJsonArray, pushHistory, HISTORY_KEY } from '../lib/storage';
import { errorMessage } from '../lib/api';
import { modelColor } from '../lib/models';

describe('text utils', () => {
  it('counts words for empty, whitespace, emoji and non-English text', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('   \n\t')).toBe(0);
    expect(countWords('hello  world\nagain')).toBe(3);
    expect(countWords('🎉 party 🎉')).toBe(3);
    expect(countWords('नमस्ते दुनिया')).toBe(2);
  });

  it('escapes every CSV field (regression: topics with commas broke rows)', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a, b')).toBe('"a, b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell(null)).toBe('');
    expect(toCsv([{ a: 'x,y', b: 1 }], ['a', 'b'])).toBe('a,b\r\n"x,y",1');
  });

  it('detects per-sentence markers', () => {
    expect(sentenceMarkers('It is profound—truly.')).toContain('em_dash');
    expect(sentenceMarkers("It's worth noting this.")).toContain('hedge');
    expect(sentenceMarkers('**Bold** claim')).toContain('markdown');
    expect(sentenceMarkers('Plain sentence.')).toEqual([]);
  });

  it('splits sentences in several scripts', () => {
    expect(splitSentences('One. Two! e.g. three.')).toEqual(['One.', 'Two! e.g. three.']);
    expect(splitSentences('今天很好。我们走吧！')).toHaveLength(2);
    expect(splitSentences('')).toEqual([]);
  });
});

describe('normalizeFeatures', () => {
  it('scales raw backend features to 0-100 and clamps (regression: scatter pinned to edges)', () => {
    const n = normalizeFeatures({ em_dash_rate: 2.5, mean_sentence_length: 80, oxford_comma_rate: 0.5, has_preamble: 1 });
    expect(n.em_dash_rate).toBe(50);
    expect(n.mean_sentence_length).toBe(100);
    expect(n.oxford_comma_rate).toBe(50);
    expect(n.has_preamble).toBe(100);
    expect(n.bullet_density).toBe(0);
  });
  it('handles missing / bad input', () => {
    expect(normalizeFeatures(undefined).em_dash_rate).toBe(0);
    expect(normalizeFeatures({ em_dash_rate: 'NaN' }).em_dash_rate).toBe(0);
  });
});

describe('storage', () => {
  it('survives corrupt localStorage (regression: crashed Accuracy tab)', () => {
    localStorage.setItem(HISTORY_KEY, '{oops');
    expect(readJsonArray(HISTORY_KEY)).toEqual([]);
    localStorage.setItem(HISTORY_KEY, '{"a":1}');
    expect(readJsonArray(HISTORY_KEY)).toEqual([]);
  });
  it('caps history length', () => {
    for (let i = 0; i < 5; i++) pushHistory({ id: i }, 3);
    expect(readJsonArray(HISTORY_KEY).map((h) => h.id)).toEqual([4, 3, 2]);
  });
});

describe('api errorMessage', () => {
  it('prefers server detail, handles validation lists, timeouts and network errors', () => {
    expect(errorMessage({ response: { status: 400, data: { detail: 'Text is empty.' } } })).toBe('Text is empty.');
    expect(errorMessage({ response: { status: 422, data: { detail: [{ msg: 'too long' }] } } })).toBe('too long');
    expect(errorMessage({ code: 'ECONNABORTED' })).toMatch(/timed out/);
    expect(errorMessage({ code: 'ERR_NETWORK', request: {} })).toMatch(/Cannot reach the backend/);
    expect(errorMessage({ response: { status: 500, data: {} } })).toBe('Server error (500).');
  });
});

it('modelColor falls back for unknown labels (regression: crash on unexpected winner)', () => {
  expect(modelColor('Claude')).toBe('#d4b0ff');
  expect(modelColor('GPT-5')).toBe('#FFFDF2');
});
