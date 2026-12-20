import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, CheckCircle2, Film, Laptop, Sparkles, Tv } from 'lucide-react';
import { FlickFusionLogo } from '../components/brand/FlickFusionLogo';

const SLIDES = [
  {
    id: 'cross-device',
    badge: 'Local & Cross-Device Streaming',
    title: 'Stream Your Personal Library Anywhere',
    description:
      'Share authorized folders from your Windows laptop to your phone over local Wi-Fi or authenticated relays—no forced cloud uploads.',
    icon: Laptop,
    highlights: ['Direct LAN HTTP Range & HLS', 'QR code device pairing', 'Automatic format transcoding'],
  },
  {
    id: 'watch-parties',
    badge: 'Synchronized Watch Parties',
    title: 'Watch Together in Real Time',
    description:
      'Host private or public rooms with server-authoritative playback sync, live reactions, persistent chat, and crystal-clear WebRTC voice channels.',
    icon: Tv,
    highlights: ['Millisecond drift correction', 'Private rooms & invite codes', 'Voice chat & emoji reactions'],
  },
  {
    id: 'ai-subtitles',
    badge: 'AI Cinema Companion',
    title: 'Subtitles, Translation & Spoiler Guard',
    description:
      'Generate accurate SRT/WebVTT subtitles locally with Faster-Whisper, translate across languages, and ask scene questions without spoilers.',
    icon: Sparkles,
    highlights: ['Multi-language subtitle translation', 'Semantic scene search', 'Timestamp-clamped AI answers'],
  },
] as const;

export function OnboardingPage() {
  const [step, setStep] = useState(0);
  const navigate = useNavigate();
  const current = SLIDES[step];
  const Icon = current.icon;

  const finishOnboarding = (target: '/register' | '/login' | '/') => {
    try {
      localStorage.setItem('ff_onboarding_done', '1');
    } catch {
      // ignore
    }
    navigate(target);
  };

  return (
    <div className="relative flex min-h-screen flex-col justify-between overflow-hidden bg-[#0B0D17] px-6 py-8 text-[#F8FAFC]">
      <div className="pointer-events-none absolute -top-40 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full bg-[#8B5CF6]/15 blur-3xl" />

      <header className="relative mx-auto flex w-full max-w-4xl items-center justify-between">
        <FlickFusionLogo size={38} showWordmark showTagline />
        <button
          type="button"
          onClick={() => finishOnboarding('/login')}
          className="rounded-xl px-3.5 py-2 text-xs font-semibold text-[#94A3B8] transition hover:bg-white/5 hover:text-[#F8FAFC]"
        >
          Skip to Sign In
        </button>
      </header>

      <main className="relative mx-auto my-auto w-full max-w-2xl py-10">
        <AnimatePresence mode="wait">
          <motion.div
            key={current.id}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -14 }}
            transition={{ duration: 0.25 }}
            className="ff-glass rounded-3xl p-8 shadow-card md:p-10"
          >
            <div className="inline-flex items-center gap-2 rounded-full bg-[#8B5CF6]/15 px-3 py-1 text-xs font-semibold text-[#A855F7] ring-1 ring-[#8B5CF6]/30">
              <Film className="h-3.5 w-3.5" />
              <span>{current.badge}</span>
            </div>

            <div className="mt-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#8B5CF6]/25 to-[#EC4899]/20 text-[#EC4899] ring-1 ring-white/10">
              <Icon className="h-7 w-7" />
            </div>

            <h1 className="mt-5 font-display text-2xl font-bold tracking-tight text-[#F8FAFC] md:text-3xl">
              {current.title}
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[#94A3B8] md:text-base">
              {current.description}
            </p>

            <ul className="mt-6 space-y-2.5">
              {current.highlights.map((item) => (
                <li key={item} className="flex items-center gap-2.5 text-sm text-[#F8FAFC]">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#22C55E]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </motion.div>
        </AnimatePresence>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            {SLIDES.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(idx)}
                aria-label={`Go to slide ${idx + 1}`}
                className={`h-2 rounded-full transition-all ${
                  idx === step ? 'w-8 bg-gradient-to-r from-[#8B5CF6] to-[#EC4899]' : 'w-2 bg-[#1C2033]'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-3">
            {step < SLIDES.length - 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => s + 1)}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-5 py-2.5 text-sm font-semibold text-white shadow-glow transition hover:opacity-95"
              >
                <span>Next</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-xl bg-[#1C2033] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] ring-1 ring-white/10 transition hover:ring-[#8B5CF6]"
                >
                  Sign In
                </Link>
                <button
                  type="button"
                  onClick={() => finishOnboarding('/register')}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-5 py-2.5 text-sm font-semibold text-white shadow-glow transition hover:opacity-95"
                >
                  <span>Create Account</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        </div>
      </main>

      <footer className="relative mx-auto flex w-full max-w-4xl items-center justify-between text-xs text-[#64748B]">
        <span>Personal & authorized media only</span>
        <Link to="/" className="text-[#94A3B8] hover:text-[#F8FAFC]">
          Explore Home Preview
        </Link>
      </footer>
    </div>
  );
}
