import { useCallback, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { LayoutDashboard, Database, Fingerprint, Target } from 'lucide-react';
import CurveLoops from './CurveLoops';
import PixelTransition from './PixelTransition';
import ClassifierDashboard from './ClassifierDashboard';
import DatasetBuilder from './DatasetBuilder';
import SignalExplainer from './SignalExplainer';
import AccuracyBoard from './AccuracyBoard';

const TABS = [
  { id: 'live', label: 'Live Classifier', short: 'Classify', Icon: LayoutDashboard },
  { id: 'dataset', label: 'Dataset Builder', short: 'Dataset', Icon: Database },
  { id: 'signals', label: 'Signal Explainer', short: 'Signals', Icon: Fingerprint },
  { id: 'accuracy', label: 'Accuracy Board', short: 'Accuracy', Icon: Target },
];

function App() {
  const [activeTab, setActiveTab] = useState('live');
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [nextTab, setNextTab] = useState(null);
  const reduceMotion = useReducedMotion();

  const handleTabChange = (tab) => {
    if (tab === activeTab || isTransitioning) return;
    if (reduceMotion) {
      setActiveTab(tab);
      return;
    }
    setNextTab(tab);
    setIsTransitioning(true);
  };

  const onTransitionComplete = useCallback(() => {
    setActiveTab((current) => nextTab ?? current);
    setIsTransitioning(false);
  }, [nextTab]);

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      {!reduceMotion && <CurveLoops />}
      <PixelTransition isTransitioning={isTransitioning} onTransitionComplete={onTransitionComplete} />

      <div style={{ position: 'relative', zIndex: 1, minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        <header className="app-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
            <div style={{ borderRadius: '12px', overflow: 'hidden', background: '#0a0e17', boxShadow: '0 0 30px rgba(148, 199, 255, 0.2)', display: 'flex' }}>
              <img
                className="brand-logo"
                src="/logo.png"
                alt=""
                width="56"
                height="56"
                style={{ height: '56px', width: '56px', objectFit: 'cover', objectPosition: 'center 15%' }}
              />
            </div>
            <div>
              <h1 className="text-gradient brand-title" style={{ fontSize: '1.6rem', fontWeight: 800, letterSpacing: '-0.5px', marginBottom: '-4px' }}>
                LLM Forensics
              </h1>
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '1px' }}>
                Stylometric Intelligence
              </span>
            </div>
          </div>

          <nav className="app-nav" aria-label="Main sections">
            {TABS.map(({ id, label, short, Icon }) => (
              <button
                key={id}
                type="button"
                className="nav-button"
                aria-current={activeTab === id ? 'page' : undefined}
                onClick={() => handleTabChange(id)}
                title={label}
              >
                <Icon size={18} aria-hidden="true" />
                <span className="nav-label-long">{label}</span>
                <span className="nav-label-short">{short}</span>
              </button>
            ))}
          </nav>
        </header>

        <main id="main" className="app-main" tabIndex={-1}>
          <AnimatePresence mode="wait">
            {!isTransitioning && (
              <motion.div
                key={activeTab}
                initial={reduceMotion ? false : { opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -20 }}
                transition={{ duration: 0.3 }}
              >
                {activeTab === 'live' && <ClassifierDashboard />}
                {activeTab === 'dataset' && <DatasetBuilder />}
                {activeTab === 'signals' && <SignalExplainer />}
                {activeTab === 'accuracy' && <AccuracyBoard />}
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>
    </>
  );
}

export default App;
