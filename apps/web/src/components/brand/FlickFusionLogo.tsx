import { useId } from 'react';
import { motion } from 'framer-motion';

interface FlickFusionLogoProps {
  size?: number;
  showWordmark?: boolean;
  showTagline?: boolean;
  animated?: boolean;
}

export function FlickFusionLogo({
  size = 40,
  showWordmark = true,
  showTagline = false,
  animated = false,
}: FlickFusionLogoProps) {
  const gradId = useId();

  return (
    <div className="inline-flex items-center gap-3 select-none">
      <motion.svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        initial={animated ? { scale: 0.85, opacity: 0 } : false}
        animate={animated ? { scale: 1, opacity: 1 } : false}
        transition={{ duration: 0.55, ease: 'easeOut' }}
        aria-label="FlickFusion logo"
      >
        <defs>
          <linearGradient id={gradId} x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#8B5CF6" />
            <stop offset="55%" stopColor="#A855F7" />
            <stop offset="100%" stopColor="#EC4899" />
          </linearGradient>
        </defs>

        {/* Rounded cinema frame */}
        <rect
          x="4"
          y="4"
          width="56"
          height="56"
          rx="16"
          fill="#131625"
          stroke={`url(#${gradId})`}
          strokeWidth="2.5"
        />

        {/* Minimal geometric F */}
        <motion.path
          d="M19 46V18H35"
          stroke={`url(#${gradId})`}
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={animated ? { pathLength: 0 } : false}
          animate={animated ? { pathLength: 1 } : false}
          transition={{ duration: 0.7, ease: 'easeInOut' }}
        />

        {/* Play triangle integrated as F crossbar */}
        <motion.path
          d="M20 31.5L34 31.5L26 25.5V37.5L34 31.5"
          fill={`url(#${gradId})`}
          stroke={`url(#${gradId})`}
          strokeWidth="2"
          strokeLinejoin="round"
          initial={animated ? { opacity: 0, x: -4 } : false}
          animate={animated ? { opacity: 1, x: 0 } : false}
          transition={{ delay: 0.25, duration: 0.45 }}
        />

        {/* Connection motif: synced signal arc + twin peer nodes */}
        <motion.path
          d="M39 22C44 25.5 46.5 30 46.5 34.5C46.5 39 44 43 39 46"
          stroke="#EC4899"
          strokeWidth="3"
          strokeLinecap="round"
          initial={animated ? { pathLength: 0 } : false}
          animate={animated ? { pathLength: 1 } : false}
          transition={{ delay: 0.35, duration: 0.55 }}
        />
        <circle cx="39" cy="22" r="3" fill="#8B5CF6" />
        <circle cx="39" cy="46" r="3" fill="#EC4899" />
      </motion.svg>

      {showWordmark && (
        <div className="flex flex-col leading-tight">
          <span className="font-display text-lg font-bold tracking-tight text-[#F8FAFC]">
            Flick
            <span className="bg-gradient-to-r from-[#8B5CF6] via-[#A855F7] to-[#EC4899] bg-clip-text text-transparent">
              Fusion
            </span>
          </span>
          {showTagline && (
            <span className="text-[11px] font-medium tracking-wide text-[#94A3B8]">
              Watch Together. Stay Connected.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
