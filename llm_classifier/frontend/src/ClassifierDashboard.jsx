import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Zap, Fingerprint, Activity, AlertCircle, RotateCcw, Copy, Download, Check, Info } from 'lucide-react';
import { api, errorMessage } from './lib/api';
import { MODELS, modelColor } from './lib/models';
import { countWords, MAX_CHARS, MIN_WORDS, sentenceMarkers, splitSentences, MARKER_LABELS, downloadText } from './lib/text';
import { pushHistory, setLastClassification } from './lib/storage';

const SAMPLES = [
  { label: 'GPT-4 style', text: "Here's a breakdown of quantum entanglement. It's worth noting that particles become correlated in ways that classical physics cannot explain. Importantly, this phenomenon underpins quantum computing. Let's break this down into three key points: 1. Superposition, 2. Entanglement, 3. Measurement. In summary, it's a fundamental aspect of the universe." },
  { label: 'Claude style', text: "The concept of entanglement is profoundly strange—one that challenges our intuition about the very nature of reality. When we consider how particles interact, we find ourselves in a discursive dance of states (sometimes called 'spooky action'). It is not merely a technical detail; it is an invitation to engage with the ambiguity of the quantum world, though we must tread carefully when defining these terms." },
  { label: 'Gemini style', text: "# Quantum Entanglement\n**Quantum Entanglement** occurs when particles are linked and share a single quantum state.\n- **Instantaneous Connection**: Measuring one particle affects the other regardless of distance.\n- **Non-locality**: Defies traditional space-time limits.\n### Key Takeaways\n1. Entanglement is real and experimentally verified.\n2. It enables quantum cryptography and teleportation protocols." },
  { label: 'LLaMA style', text: "So, quantum entanglement is basically when two particles get stuck together. You change one, the other one changes instantly, even if it's across the galaxy. It's pretty wild. No one really knows why it works that way, it just does. It's the main reason quantum computers are so much faster." },
  { label: 'Mistral style', text: "Quantum entanglement describes a correlation between particles whose joint state cannot be factored into independent states. Measurement of one subsystem constrains the outcome of the other. This property is exploited in quantum key distribution and in error-correcting codes. The effect does not permit faster-than-light signalling, since outcomes remain locally random." },
];

const STEPS = ['Extracting lexical signals', 'Analysing syntax', 'Scoring stylometric patterns', 'Consulting model'];

const ConfidenceGauge = ({ value, color }) => {
  const pct = Math.max(0, Math.min(1, Number(value) || 0));
  const r = 52;
  const arc = Math.PI * r;
  return (
    <svg viewBox="0 0 128 74" width="180" role="img" aria-label={`Confidence ${(pct * 100).toFixed(0)} percent`}>
      <path d="M 12 64 A 52 52 0 0 1 116 64" fill="none" stroke="rgba(255,253,242,0.1)" strokeWidth="10" strokeLinecap="round" />
      <motion.path
        d="M 12 64 A 52 52 0 0 1 116 64"
        fill="none"
        stroke={color}
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={arc}
        initial={{ strokeDashoffset: arc }}
        animate={{ strokeDashoffset: arc * (1 - pct) }}
        transition={{ duration: 0.8, ease: 'easeOut' }}
      />
      <text x="64" y="58" textAnchor="middle" fill="var(--cream)" fontSize="22" fontWeight="800">{(pct * 100).toFixed(0)}%</text>
      <text x="64" y="72" textAnchor="middle" fill="var(--text-secondary)" fontSize="8">confidence</text>
    </svg>
  );
};

const SentenceHighlights = ({ sentences }) => {
  const analysed = useMemo(() => sentences.map((s) => ({ text: s, markers: sentenceMarkers(s) })), [sentences]);
  const markedCount = analysed.filter((s) => s.markers.length).length;
  return (
    <div className="glass-panel" style={{ padding: '1.5rem' }}>
      <h3 style={{ fontSize: '1rem', marginBottom: '0.35rem' }}>Sentence signals</h3>
      <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
        {markedCount} of {analysed.length} sentences contain a stylometric marker. Hover or focus a highlighted sentence to see which.
      </p>
      <div style={{ lineHeight: 1.9, fontSize: '0.92rem', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
        {analysed.map((s, i) => {
          const labels = s.markers.map((m) => MARKER_LABELS[m]).join(', ');
          return (
            <span key={i}>
              <span
                className={`sentence${s.markers.length ? ' marked' : ''}`}
                title={labels || undefined}
                tabIndex={s.markers.length ? 0 : undefined}
                aria-label={labels ? `${s.text} (markers: ${labels})` : undefined}
              >
                {s.text}
              </span>{' '}
            </span>
          );
        })}
      </div>
    </div>
  );
};

const ClassifierDashboard = () => {
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const abortRef = useRef(null);
  const resultRef = useRef(null);

  const wordCount = countWords(text);
  const tooShort = wordCount < MIN_WORDS;

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    if (!loading) return undefined;
    const id = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 700);
    return () => clearInterval(id);
  }, [loading]);

  const handleClassify = async () => {
    if (loading || tooShort) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setStep(0);
    setResult(null);
    setError('');

    try {
      const res = await api.post('/classify', { text }, { signal: controller.signal });
      const data = res.data;
      setResult(data);
      pushHistory({
        id: Date.now(),
        timestamp: new Date().toISOString(),
        text_preview: text.substring(0, 80),
        winner: data.winner,
        confidence: data.confidence,
        correct: null,
      });
      setLastClassification(data);
      requestAnimationFrame(() => resultRef.current?.focus());
    } catch (err) {
      if (err?.code !== 'ERR_CANCELED') setError(errorMessage(err));
    } finally {
      if (abortRef.current === controller) setLoading(false);
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      handleClassify();
    }
  };

  const summaryText = result
    ? [
        `Likely source: ${result.winner} (${(result.confidence * 100).toFixed(0)}% confidence)${result.is_fallback ? ' [rule-based fallback]' : ''}`,
        'Scores: ' + Object.entries(result.scores || {}).map(([m, s]) => `${m} ${(s * 100).toFixed(1)}%`).join(', '),
        result.top_signals?.length ? `Key signals: ${result.top_signals.join('; ')}` : '',
        result.reasoning ? `Reasoning: ${result.reasoning}` : '',
      ].filter(Boolean).join('\n')
    : '';

  const copyResult = async () => {
    try {
      await navigator.clipboard.writeText(summaryText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError('Could not copy to the clipboard. Use Export instead.');
    }
  };

  const exportResult = () => {
    downloadText(`llm_forensics_result_${Date.now()}.json`, JSON.stringify({ text, result }, null, 2));
  };

  const sentences = result ? (Array.isArray(result.sentences) && result.sentences.length ? result.sentences : splitSentences(text)) : [];
  const scores = result?.scores ? Object.entries(result.scores).sort((a, b) => b[1] - a[1]) : [];

  return (
    <div style={{ maxWidth: '1100px', margin: '0 auto' }}>
      <div className="section-header">
        <h2>Live Classifier</h2>
        <p>Paste any text to identify its stylometric fingerprint.</p>
      </div>

      <div className="layout-main-side">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minWidth: 0 }}>
          <div className="glass-panel" style={{ padding: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', marginBottom: '1rem' }}>
              <div>
                <div id="samples-label" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.4rem' }}>Try a sample</div>
                <div className="sample-row" role="group" aria-labelledby="samples-label">
                  {SAMPLES.map((s) => (
                    <button key={s.label} type="button" className="glass-button small" onClick={() => { setText(s.text); setError(''); }}>
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                className="glass-button icon"
                aria-label="Clear text and result"
                title="Clear"
                disabled={!text && !result}
                onClick={() => { setText(''); setResult(null); setError(''); }}
              >
                <RotateCcw size={14} aria-hidden="true" />
              </button>
            </div>

            <label htmlFor="classify-input" className="sr-only">Text to analyse</label>
            <textarea
              id="classify-input"
              className="glass-input"
              style={{ minHeight: '280px', resize: 'vertical' }}
              placeholder={`Paste text here (at least ${MIN_WORDS} words)...`}
              value={text}
              maxLength={MAX_CHARS}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
              aria-describedby="classify-count"
            />

            <div className="input-footer">
              <div id="classify-count" style={{ fontSize: '0.85rem', color: tooShort && text ? 'var(--accent-llama)' : 'var(--text-secondary)' }} aria-live="polite">
                {wordCount} {wordCount === 1 ? 'word' : 'words'} · {text.length.toLocaleString()} / {MAX_CHARS.toLocaleString()} chars
                {tooShort && text && ` · ${MIN_WORDS - wordCount} more ${MIN_WORDS - wordCount === 1 ? 'word' : 'words'} needed`}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <span className="kbd-hint" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }} aria-hidden="true"><kbd>Ctrl</kbd> + <kbd>Enter</kbd></span>
                <button type="button" className="glass-button primary" onClick={handleClassify} disabled={loading || tooShort} aria-keyshortcuts="Control+Enter">
                  {loading ? <Activity size={18} className="animate-spin" aria-hidden="true" /> : <Zap size={18} aria-hidden="true" />}
                  {loading ? 'Analysing...' : 'Analyse signature'}
                </button>
              </div>
            </div>
          </div>

          <AnimatePresence>
            {error && (
              <motion.div role="alert" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="glass-panel" style={{ borderColor: 'rgba(255,170,107,0.5)', padding: '1rem', color: 'var(--accent-llama)', display: 'flex', gap: '0.75rem', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <span style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}><AlertCircle size={18} aria-hidden="true" /> {error}</span>
                {!tooShort && <button type="button" className="glass-button small" onClick={handleClassify}>Retry</button>}
              </motion.div>
            )}
          </AnimatePresence>

          {result && sentences.length > 0 && <SentenceHighlights sentences={sentences} />}
        </div>

        <div style={{ minWidth: 0 }}>
          <div className="glass-panel" style={{ padding: '1.5rem', minHeight: '400px' }} aria-busy={loading}>
            {!loading && !result && (
              <div style={{ textAlign: 'center', color: 'var(--text-muted)', marginTop: '90px' }}>
                <Fingerprint size={64} style={{ marginBottom: '1rem', opacity: 0.6 }} aria-hidden="true" />
                <p>Awaiting text for analysis...</p>
                <p style={{ fontSize: '0.8rem', marginTop: '0.5rem' }}>Pick a sample above to try it out.</p>
              </div>
            )}

            {loading && (
              <div style={{ marginTop: '90px' }} role="status" aria-live="polite">
                <div style={{ textAlign: 'center', marginBottom: '1.25rem' }}>
                  <RotateCcw size={32} className="animate-spin" color="var(--accent-primary)" aria-hidden="true" />
                </div>
                <p style={{ fontWeight: 500, textAlign: 'center', marginBottom: '1rem' }}>{STEPS[step]}...</p>
                <div className="progress-track" aria-hidden="true">
                  <div className="progress-bar" style={{ width: `${((step + 1) / STEPS.length) * 90}%` }} />
                </div>
                <ol style={{ listStyle: 'none', marginTop: '1rem', fontSize: '0.78rem' }}>
                  {STEPS.map((s, i) => (
                    <li key={s} style={{ color: i < step ? 'var(--accent-gpt)' : i === step ? 'var(--cream)' : 'var(--text-muted)', padding: '0.15rem 0' }}>
                      {i < step ? '✓' : i === step ? '›' : '·'} {s}
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {result && !loading && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} ref={resultRef} tabIndex={-1} aria-label="Classification result" style={{ outline: 'none' }}>
                <div style={{ textAlign: 'center', marginBottom: '1rem' }}>
                  <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>Likely source</div>
                  <h3 style={{ color: modelColor(result.winner), fontSize: '2.6rem', margin: 0 }}>{result.winner}</h3>
                  <ConfidenceGauge value={result.confidence} color={modelColor(result.winner)} />
                  {result.is_fallback && (
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', display: 'flex', gap: '0.35rem', alignItems: 'center', justifyContent: 'center' }}>
                      <Info size={12} aria-hidden="true" /> Rule-based estimate (LLM not configured)
                    </div>
                  )}
                </div>

                {result.confidence < 0.5 && (
                  <div style={{ background: 'rgba(255, 224, 122, 0.08)', border: '1px solid rgba(255, 224, 122, 0.3)', padding: '0.75rem', borderRadius: '8px', marginBottom: '1.25rem', fontSize: '0.78rem', color: 'var(--accent-mistral)', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                    <AlertCircle size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
                    Low confidence: the text may be too short or genuinely ambiguous.
                  </div>
                )}

                <ul style={{ listStyle: 'none', marginBottom: '1.5rem' }} aria-label="Scores by model">
                  {scores.map(([model, score]) => (
                    <li key={model} style={{ marginBottom: '0.7rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', marginBottom: '0.25rem' }}>
                        <span>{model}</span>
                        <span>{(score * 100).toFixed(1)}%</span>
                      </div>
                      <div style={{ height: '6px', background: 'rgba(255,253,242,0.08)', borderRadius: '3px', overflow: 'hidden' }}>
                        <motion.div initial={{ width: 0 }} animate={{ width: `${score * 100}%` }} transition={{ duration: 0.6 }} style={{ height: '100%', background: modelColor(model) }} />
                      </div>
                    </li>
                  ))}
                </ul>

                {result.top_signals?.length > 0 && (
                  <div style={{ marginBottom: '1.25rem' }}>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.6rem' }}>Key signals</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                      {result.top_signals.map((s) => <span key={s} className="chip">{s}</span>)}
                    </div>
                  </div>
                )}

                {result.reasoning && (
                  <p style={{ padding: '0.75rem', background: 'rgba(255,253,242,0.04)', border: '1px solid var(--border)', borderRadius: '10px', fontSize: '0.85rem', lineHeight: 1.5, marginBottom: '1rem' }}>
                    {result.reasoning}
                  </p>
                )}

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button type="button" className="glass-button small" onClick={copyResult}>
                    {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                    {copied ? 'Copied' : 'Copy summary'}
                  </button>
                  <button type="button" className="glass-button small" onClick={exportResult}>
                    <Download size={14} aria-hidden="true" /> Export JSON
                  </button>
                </div>
              </motion.div>
            )}
          </div>
          <p style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.75rem', lineHeight: 1.5 }}>
            Attribution covers {MODELS.join(', ')}. Results are probabilistic; do not use them as sole evidence.
          </p>
        </div>
      </div>
    </div>
  );
};

export default ClassifierDashboard;
