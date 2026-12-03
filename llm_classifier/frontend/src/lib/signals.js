// Raw feature value at which the radar/scatter axis is "full" (100).
export const SCALE_MAP = {
  em_dash_rate: 5,
  bullet_density: 5,
  bold_header_density: 5,
  hedging_rate: 2,
  mean_sentence_length: 40,
  std_sentence_length: 20,
  oxford_comma_rate: 1,
  has_numbered_steps: 1,
  has_preamble: 1,
  parenthetical_rate: 3,
};

/** Map raw backend features (rates, ratios, flags) onto a 0-100 display scale. */
export function normalizeFeatures(raw = {}) {
  const out = {};
  for (const [id, scale] of Object.entries(SCALE_MAP)) {
    const v = Number(raw?.[id]);
    out[id] = Number.isFinite(v) ? Math.max(0, Math.min(100, (v / scale) * 100)) : 0;
  }
  return out;
}
