/** Shared Tailwind CSS preset aligned with FlickFusion design tokens */
module.exports = {
  theme: {
    extend: {
      colors: {
        ff: {
          bg: '#0B0D17',
          surface: '#131625',
          card: '#1C2033',
          elevated: '#232842',
          purple: '#8B5CF6',
          violet: '#A855F7',
          pink: '#EC4899',
          text: '#F8FAFC',
          muted: '#94A3B8',
          subtle: '#64748B',
          success: '#22C55E',
          warning: '#F59E0B',
          error: '#EF4444',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['Poppins', 'Inter', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        glow: '0 0 32px rgba(139, 92, 246, 0.25)',
        card: '0 16px 40px rgba(3, 5, 14, 0.45)',
      },
    },
  },
};
