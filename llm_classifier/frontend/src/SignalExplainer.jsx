import { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { Activity } from 'lucide-react';
import { api, errorMessage } from './lib/api';
import { modelColor } from './lib/models';
import { normalizeFeatures } from './lib/signals';
import { countWords } from './lib/text';
import { getLastClassification } from './lib/storage';

const SIGNALS = [
  { id: 'em_dash_rate', name: 'Em dash rate', desc: 'Claude uses ~4x more em dashes than any other model' },
  { id: 'bullet_density', name: 'Bullet density', desc: 'Gemini and GPT-4 heavily prefer list formatting' },
  { id: 'bold_header_density', name: 'Bold/header density', desc: "Gemini's strongest identifier: markdown formatting" },
  { id: 'hedging_rate', name: 'Hedging phrase rate', desc: 'Claude and GPT-4 hedge significantly more than LLaMA' },
  { id: 'mean_sentence_length', name: 'Mean sentence length', desc: 'Claude writes longer sentences on average' },
  { id: 'std_sentence_length', name: 'Sentence length variance', desc: 'High variance = Claude, Low variance = GPT-4' },
  { id: 'oxford_comma_rate', name: 'Oxford comma rate', desc: 'Claude and GPT-4 almost always use Oxford commas' },
  { id: 'has_numbered_steps', name: 'Numbered step usage', desc: 'GPT-4 structures answers as steps far more than others' },
  { id: 'has_preamble', name: 'Preamble presence', desc: 'How likely the model is to start with filler talk' },
  { id: 'parenthetical_rate', name: 'Parenthetical rate', desc: 'Claude uses parenthetical asides most frequently' }
];

const REF_VALUES = {
  'GPT-4': { em_dash_rate: 5, bullet_density: 75, bold_header_density: 60, hedging_rate: 70, mean_sentence_length: 65, std_sentence_length: 30, oxford_comma_rate: 75, has_numbered_steps: 80, has_preamble: 45, parenthetical_rate: 25 },
  'Claude': { em_dash_rate: 90, bullet_density: 15, bold_header_density: 20, hedging_rate: 85, mean_sentence_length: 80, std_sentence_length: 85, oxford_comma_rate: 90, has_numbered_steps: 10, has_preamble: 30, parenthetical_rate: 70 },
  'Gemini': { em_dash_rate: 10, bullet_density: 90, bold_header_density: 95, hedging_rate: 55, mean_sentence_length: 55, std_sentence_length: 40, oxford_comma_rate: 70, has_numbered_steps: 70, has_preamble: 50, parenthetical_rate: 20 },
  'LLaMA': { em_dash_rate: 8, bullet_density: 35, bold_header_density: 25, hedging_rate: 25, mean_sentence_length: 40, std_sentence_length: 45, oxford_comma_rate: 35, has_numbered_steps: 30, has_preamble: 15, parenthetical_rate: 15 },
  'Mistral': { em_dash_rate: 25, bullet_density: 45, bold_header_density: 35, hedging_rate: 40, mean_sentence_length: 58, std_sentence_length: 50, oxford_comma_rate: 60, has_numbered_steps: 40, has_preamble: 20, parenthetical_rate: 30 }
};

const DNA_CARDS = [
  { model: 'GPT-4', color: '#b8f5a0', phrase: "It's worth noting that we should break this down...", strong: ['Numbered steps', 'Hedging', 'Oxford commas'], confused: 'Claude (Shared formal tone)', score: 82 },
  { model: 'Claude', color: '#d4b0ff', phrase: "The journey through this topic is one of nuance\u2014and ambiguity.", strong: ['Em dashes', 'Sentence variance', 'Parentheticals'], confused: 'GPT-4 (Both highly formal)', score: 79 },
  { model: 'Gemini', color: '#94c7ff', phrase: "# Key Takeaways\n**Technical efficiency** is priority.", strong: ['Markdown Bold', 'Bullet points', 'Headers'], confused: 'GPT-4 (Shared structure)', score: 86 },
  { model: 'LLaMA', color: '#ffaa6b', phrase: "Look, quantum stuff is just about how particles interact.", strong: ['Directness', 'Casual register', 'Short sentences'], confused: 'Mistral (Both efficient)', score: 91 },
  { model: 'Mistral', color: '#ffe07a', phrase: "This technical implementation ensures optimal stability.", strong: ['Technical density', 'Conciseness', 'Precise wording'], confused: 'LLaMA (Shared efficiency)', score: 74 }
];

const RadarChart = ({ data, size = 300 }) => {
  const center = size / 2;
  const radius = size * 0.4;
  const angleStep = (Math.PI * 2) / SIGNALS.length;

  const getPoints = (values) => {
    return SIGNALS.map((s, i) => {
      const val = (values[s.id] || 0) / 100;
      const x = center + Math.cos(i * angleStep - Math.PI / 2) * radius * val;
      const y = center + Math.sin(i * angleStep - Math.PI / 2) * radius * val;
      return `${x},${y}`;
    }).join(' ');
  };

  return (
    <svg viewBox={`-40 -20 ${size + 80} ${size + 40}`} width="100%" style={{ maxWidth: size + 80, overflow: 'visible' }} role="img" aria-label={data ? 'Radar chart of your text against model baselines' : 'Radar chart of model baselines'}>
      {[0.2, 0.4, 0.6, 0.8, 1].map(r => (
        <circle key={r} cx={center} cy={center} r={radius * r} fill="none" stroke="rgba(255,253,242,0.06)" />
      ))}
      {SIGNALS.map((s, i) => (
        <line key={i} x1={center} y1={center} x2={center + Math.cos(i * angleStep - Math.PI / 2) * radius} y2={center + Math.sin(i * angleStep - Math.PI / 2) * radius} stroke="rgba(255,253,242,0.06)" />
      ))}
      {Object.entries(REF_VALUES).map(([m, values]) => (
        <polygon key={m} points={getPoints(values)} fill={modelColor(m)} fillOpacity="0.05" stroke={modelColor(m)} strokeWidth="1" strokeOpacity="0.2" />
      ))}
      {data && (
        <motion.polygon 
          initial={{ opacity: 0, scale: 0 }} 
          animate={{ opacity: 1, scale: 1 }} 
          points={getPoints(data)} 
          fill="rgba(255,255,255,0.2)" 
          stroke="#fff" 
          strokeWidth="2" 
        />
      )}
      {SIGNALS.map((s, i) => (
        <text key={i} x={center + Math.cos(i * angleStep - Math.PI / 2) * (radius + 20)} y={center + Math.sin(i * angleStep - Math.PI / 2) * (radius + 20)} fill="rgba(255,253,242,0.7)" fontSize="9" textAnchor="middle">
          {s.name}
        </text>
      ))}
    </svg>
  );
};

const SignalExplainer = () => {
  const [probeText, setProbeText] = useState('');
  const [probeResult, setProbeResult] = useState(null);
  const [probeError, setProbeError] = useState('');
  const [activeSignal, setActiveSignal] = useState(null);
  const [scatterX, setScatterX] = useState('em_dash_rate');
  const [scatterY, setScatterY] = useState('bullet_density');
  const [dataset, setDataset] = useState([]);
  const [latestAnalysis, setLatestAnalysis] = useState(getLastClassification);

  useEffect(() => {
    const fetchDataset = async () => {
      try {
        const resp = await api.get('/dataset', { timeout: 8000 });
        if (Array.isArray(resp.data)) setDataset(resp.data);
      } catch {
        // Backend offline: the explorer falls back to synthetic demo data.
      }
    };
    fetchDataset();

    const handleAnalysis = (e) => {
      setLatestAnalysis(e.detail);
    };
    window.addEventListener('llm_classification_complete', handleAnalysis);
    return () => window.removeEventListener('llm_classification_complete', handleAnalysis);
  }, []);

  const probeReady = countWords(probeText) >= 10;

  useEffect(() => {
    if (!probeReady) return undefined;
    let cancelled = false;
    const timeout = setTimeout(async () => {
      try {
        const featuresRes = await api.post('/features', { text: probeText }, { timeout: 8000 });
        if (cancelled) return;
        setProbeResult(normalizeFeatures(featuresRes.data));
        setProbeError('');
      } catch (err) {
        if (cancelled) return;
        setProbeResult(null);
        setProbeError(errorMessage(err));
      }
    }, 500);
    return () => { cancelled = true; clearTimeout(timeout); };
  }, [probeText, probeReady]);

  const shownProbe = probeReady ? probeResult : null;

  const syntheticPoints = useMemo(() => {
    const pts = [];
    Object.entries(REF_VALUES).forEach(([m, vals]) => {
      for (let i = 0; i < 50; i++) {
        pts.push({
          id: `${m}-${i}`,
          model_label: m,
          topic: 'Synthetic Data',
          features: Object.keys(vals).reduce((acc, k) => {
            acc[k] = vals[k] + (Math.random() * 30 - 15);
            return acc;
          }, {})
        });
      }
    });
    return pts;
  }, []);

  // Real samples carry raw backend features (rates, ratios), so they must be put on the
  // same 0-100 scale as the synthetic baselines before plotting.
  const displayData = useMemo(() => (
    dataset.length > 0
      ? dataset.map((d, i) => ({ ...d, id: d.id ?? i, features: normalizeFeatures(d.features) }))
      : syntheticPoints
  ), [dataset, syntheticPoints]);

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
      <div className="section-header">
        <h2>Signal Explainer</h2>
        <p>Explore the DNA of AI writing styles and the signals that distinguish them.</p>
      </div>

      <div className="layout-main-wide-side">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2.5rem', minWidth: 0 }}>
          <div className="glass-panel" style={{ padding: '2rem' }}>
            <h3 style={{ marginBottom: '1rem' }}>Signal Comparison Matrix</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1.5rem', fontSize: '0.75rem' }} aria-label="Legend">
              {Object.keys(REF_VALUES).map(m => (
                <span key={m} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: modelColor(m) }} aria-hidden="true" />{m}
                </span>
              ))}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              {SIGNALS.map(signal => (
                <div key={signal.id} onMouseEnter={() => setActiveSignal(signal.id)} onMouseLeave={() => setActiveSignal(null)} onFocus={() => setActiveSignal(signal.id)} onBlur={() => setActiveSignal(null)} tabIndex={0} aria-label={`${signal.name}: ${signal.desc}`}>
                  <div style={{ marginBottom: '0.6rem' }}>
                    <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{signal.name}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{signal.desc}</div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '0.75rem', height: '12px' }}>
                    {Object.entries(REF_VALUES).map(([model, values]) => (
                      <div key={model} title={`${model}: ${values[signal.id]}`} style={{ height: '100%', background: 'rgba(255,255,255,0.08)', borderRadius: '6px', overflow: 'hidden' }}>
                        <motion.div 
                          initial={{ width: 0 }} 
                          animate={{ width: `${values[signal.id]}%` }} 
                          transition={{ duration: 0.5 }}
                          style={{ height: '100%', background: modelColor(model), opacity: activeSignal && activeSignal !== signal.id ? 0.3 : 1 }} 
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-panel" style={{ padding: '2.5rem', textAlign: 'center' }}>
            <h3 style={{ marginBottom: '1.5rem' }}>Interactive Signal Probe</h3>
            <div className="layout-two">
              <div style={{ textAlign: 'left' }}>
                <label htmlFor="probe-input" style={{ display: 'block', color: 'var(--text-secondary)', marginBottom: '1rem', fontSize: '0.9rem' }}>Paste text to see its fingerprint (white outline) compared to the model baselines.</label>
                <textarea id="probe-input" className="glass-input" style={{ width: '100%', minHeight: '150px', marginBottom: '0.5rem' }} placeholder="Paste text here to probe (10+ words)..." value={probeText} maxLength={50000} onChange={e => setProbeText(e.target.value)} />
                <div style={{ fontSize: '0.75rem', color: probeError ? 'var(--accent-llama)' : 'var(--text-muted)' }} aria-live="polite">
                  {probeError && probeReady ? probeError : probeReady ? (shownProbe ? 'Fingerprint updated.' : 'Measuring...') : `${countWords(probeText)} / 10 words`}
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'center' }}>
                <RadarChart data={shownProbe} />
              </div>
            </div>
          </div>

          <div className="glass-panel" style={{ padding: '2rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '2rem' }}>
              <h3>Signal Correlation Explorer</h3>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <select aria-label="X axis signal" className="glass-input" style={{ fontSize: '0.75rem', width: 'auto', padding: '0.5rem 0.75rem' }} value={scatterX} onChange={e => setScatterX(e.target.value)}>
                  {SIGNALS.map(s => <option key={s.id} value={s.id}>X: {s.name}</option>)}
                </select>
                <select aria-label="Y axis signal" className="glass-input" style={{ fontSize: '0.75rem', width: 'auto', padding: '0.5rem 0.75rem' }} value={scatterY} onChange={e => setScatterY(e.target.value)}>
                  {SIGNALS.map(s => <option key={s.id} value={s.id}>Y: {s.name}</option>)}
                </select>
              </div>
            </div>
            <div style={{ height: '300px', background: 'rgba(255,253,242,0.02)', borderRadius: '8px', position: 'relative', overflow: 'hidden', border: '1px solid rgba(255,253,242,0.06)' }}>
              {displayData.map(d => (
                <motion.div 
                  key={d.id}
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                  style={{ 
                    position: 'absolute', 
                    width: '6px', height: '6px', borderRadius: '50%', 
                    background: modelColor(d.model_label),
                    left: `${Math.min(95, Math.max(5, (d.features[scatterX] || 0)))}%`,
                    bottom: `${Math.min(95, Math.max(5, (d.features[scatterY] || 0)))}%`,
                    boxShadow: `0 0 10px ${modelColor(d.model_label)}44`,
                    opacity: dataset.length === 0 ? 0.4 : 1
                  }}
                  title={`${d.model_label}: ${d.topic}`}
                />
              ))}
              {dataset.length === 0 && (
                <div style={{ position: 'absolute', top: '10px', right: '10px', fontSize: '0.7rem', color: 'var(--text-muted)', background: 'rgba(0,0,0,0.6)', padding: '0.2rem 0.5rem', borderRadius: '4px', border: '1px solid rgba(255,253,242,0.08)' }}>
                  Showing synthetic demo data
                </div>
              )}
            </div>
            <p style={{ marginTop: '1rem', fontSize: '0.75rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
              Why this matters: Patterns in {scatterX.replace(/_/g, ' ')} vs {scatterY.replace(/_/g, ' ')} help define model "clusters". Gemini typically clusters high on markdown signals.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minWidth: 0 }}>
          {DNA_CARDS.map(card => (
            <div key={card.model} className="glass-panel" style={{ padding: '1.5rem', borderLeft: `4px solid ${card.color}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <h3 style={{ color: card.color }}>{card.model}</h3>
                <div style={{ fontSize: '0.75rem', fontWeight: 800, background: 'rgba(255,255,255,0.05)', padding: '0.2rem 0.5rem', borderRadius: '4px' }}>
                  {card.score}% Distinctive
                </div>
              </div>
              <p style={{ fontStyle: 'italic', fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>"{card.phrase}"</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '1rem' }}>
                {card.strong.map(s => <span key={s} style={{ fontSize: '0.65rem', padding: '0.2rem 0.4rem', background: 'rgba(255,253,242,0.05)', border: '1px solid rgba(255,253,242,0.1)', borderRadius: '4px' }}>{s}</span>)}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                <strong>Most confused with:</strong> {card.confused}
              </div>
            </div>
          ))}
          
          <div className="glass-panel" style={{ padding: '1.5rem' }} aria-live="polite">
            <h4 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem', color: 'var(--accent-primary)' }}>
              <Activity size={16} /> Live Signal Feed
            </h4>
            {latestAnalysis ? (
              <div>
                <div style={{ fontSize: '0.85rem', fontWeight: 800, color: modelColor(latestAnalysis.winner), marginBottom: '0.5rem' }}>
                  Predicted: {latestAnalysis.winner}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                  {(latestAnalysis.top_signals || []).map(s => (
                    <span key={s} style={{ fontSize: '0.65rem', padding: '0.2rem 0.4rem', background: 'rgba(255,253,242,0.05)', border: '1px solid rgba(255,253,242,0.1)', borderRadius: '4px' }}>{s}</span>
                  ))}
                </div>
              </div>
            ) : (
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                Push signals from the Live Classifier in real-time to compare against baselines.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default SignalExplainer;
