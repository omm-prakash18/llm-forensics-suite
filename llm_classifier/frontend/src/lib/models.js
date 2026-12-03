export const MODELS = ['GPT-4', 'Claude', 'Gemini', 'LLaMA', 'Mistral'];

export const MODEL_COLORS = {
  'GPT-4': '#b8f5a0',
  Claude: '#d4b0ff',
  Gemini: '#94c7ff',
  LLaMA: '#ffaa6b',
  Mistral: '#ffe07a',
};

/** Colour for a model label, with a neutral fallback for unknown labels. */
export const modelColor = (name) => MODEL_COLORS[name] || '#FFFDF2';
