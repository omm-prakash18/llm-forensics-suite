import { useEffect, useMemo } from 'react';

const COLORS = ['#8b5cf6', '#d946ef', '#3b82f6', '#09090b'];

function makePixels() {
  const columns = Math.ceil(window.innerWidth / 40);
  const rows = Math.ceil(window.innerHeight / 40);
  return Array.from({ length: columns * rows }, (_, i) => ({
    id: i,
    delay: Math.random() * 0.5,
    color: COLORS[Math.floor(Math.random() * COLORS.length)],
  }));
}

const PixelTransition = ({ isTransitioning, onTransitionComplete }) => {
  // Derived from props instead of being pushed into state from an effect.
  const pixels = useMemo(() => (isTransitioning ? makePixels() : []), [isTransitioning]);

  useEffect(() => {
    if (!isTransitioning) return undefined;
    const timer = setTimeout(() => onTransitionComplete?.(), 1200);
    return () => clearTimeout(timer); // no stale callback if unmounted mid-transition
  }, [isTransitioning, onTransitionComplete]);

  if (!isTransitioning) return null;

  return (
    <div
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, 40px)',
        gridAutoRows: '40px',
        pointerEvents: 'none',
      }}
    >
      {pixels.map((pixel) => (
        <div
          key={pixel.id}
          style={{
            background: pixel.color,
            animation: `pixelFade 0.8s cubic-bezier(0.19, 1, 0.22, 1) ${pixel.delay}s forwards`,
            opacity: 0,
          }}
        />
      ))}
      <style>{`
        @keyframes pixelFade {
          0% { opacity: 0; transform: scale(0) rotate(-10deg); }
          50% { opacity: 0.8; transform: scale(1.1) rotate(0deg); }
          100% { opacity: 0; transform: scale(0.9) rotate(10deg); }
        }
      `}</style>
    </div>
  );
};

export default PixelTransition;
