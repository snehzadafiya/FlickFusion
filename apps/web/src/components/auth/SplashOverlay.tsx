import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { FlickFusionLogo } from '../brand/FlickFusionLogo';

export function SplashOverlay() {
  const [visible, setVisible] = useState(() => {
    try {
      return sessionStorage.getItem('ff_splash_seen') !== '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => {
      try {
        sessionStorage.setItem('ff_splash_seen', '1');
      } catch {
        // ignore
      }
      setVisible(false);
    }, 1450);
    return () => window.clearTimeout(timer);
  }, [visible]);

  const dismiss = () => {
    try {
      sessionStorage.setItem('ff_splash_seen', '1');
    } catch {
      // ignore
    }
    setVisible(false);
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35 }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0B0D17] px-6"
        >
          <div className="pointer-events-none absolute h-72 w-72 rounded-full bg-[#8B5CF6]/15 blur-3xl" />
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="relative flex flex-col items-center gap-4 text-center"
          >
            <FlickFusionLogo size={72} showWordmark={false} animated />
            <div>
              <h1 className="font-display text-3xl font-bold tracking-tight text-[#F8FAFC]">
                Flick
                <span className="bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] bg-clip-text text-transparent">
                  Fusion
                </span>
              </h1>
              <p className="mt-1 text-sm text-[#94A3B8]">Watch Together. Stay Connected.</p>
            </div>
            <button
              type="button"
              onClick={dismiss}
              className="mt-4 rounded-lg px-3 py-1.5 text-xs font-medium text-[#94A3B8] transition hover:bg-white/5 hover:text-[#F8FAFC]"
            >
              Skip intro
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
