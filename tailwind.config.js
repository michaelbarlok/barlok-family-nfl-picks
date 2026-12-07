/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './pages/**/*.{js,ts,jsx,tsx}',
    './components/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        surface: {
          DEFAULT: '#0B1120',
          50: '#0F172A',
          100: '#131C31',
          200: '#1A2540',
          300: '#1E293B',
        },
        glass: {
          DEFAULT: 'rgba(255,255,255,0.04)',
          hover: 'rgba(255,255,255,0.07)',
          active: 'rgba(255,255,255,0.10)',
          border: 'rgba(255,255,255,0.08)',
        },
        accent: {
          DEFAULT: '#3B82F6',
          glow: 'rgba(59,130,246,0.15)',
        },
        // Playoff Fantasy's color: Pantone 151 C orange (#FF8200) at 500.
        fantasy: {
          50: '#FFF4E5',
          100: '#FFE6C7',
          200: '#FFCC8F',
          300: '#FFB057',
          400: '#FF9A2E',
          500: '#FF8200',
          600: '#DB6F00',
          700: '#B35A00',
          800: '#8A4600',
          900: '#5C2F00',
          950: '#3A1D00',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
      },
      animation: {
        'shimmer': 'shimmer 2s ease-in-out infinite',
        'fade-in': 'fadeIn 0.3s ease-out',
        'slide-up': 'slideUp 0.3s ease-out',
        'toast-in': 'toastIn 0.4s ease-out',
        'toast-out': 'toastOut 0.3s ease-in forwards',
        'pulse-glow': 'pulseGlow 2s ease-in-out infinite',
        'pick-pop': 'pickPop 0.35s cubic-bezier(0.34, 1.56, 0.64, 1)',
        'check-in': 'checkIn 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)',
        // Bowl Home's "finish your picks" button: a gold ring that swells and fades.
        'bowl-nudge': 'bowlNudge 1.8s ease-out infinite',
        // Playoff Fantasy's "you're on the clock": the same ring, in its orange.
        'fantasy-nudge': 'fantasyNudge 1.8s ease-out infinite',
      },
      keyframes: {
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        fadeIn: {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        slideUp: {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        toastIn: {
          from: { opacity: '0', transform: 'translateY(16px) scale(0.95)' },
          to: { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        toastOut: {
          from: { opacity: '1', transform: 'translateY(0) scale(1)' },
          to: { opacity: '0', transform: 'translateY(16px) scale(0.95)' },
        },
        pulseGlow: {
          '0%, 100%': { opacity: '0.6' },
          '50%': { opacity: '1' },
        },
        pickPop: {
          '0%': { transform: 'scale(1)' },
          '40%': { transform: 'scale(1.04)' },
          '100%': { transform: 'scale(1)' },
        },
        checkIn: {
          '0%': { opacity: '0', transform: 'scale(0) rotate(-45deg)' },
          '100%': { opacity: '1', transform: 'scale(1) rotate(0deg)' },
        },
        bowlNudge: {
          '0%': { boxShadow: '0 0 0 0 rgba(234, 179, 8, 0.6)' },
          '70%': { boxShadow: '0 0 0 12px rgba(234, 179, 8, 0)' },
          '100%': { boxShadow: '0 0 0 0 rgba(234, 179, 8, 0)' },
        },
        fantasyNudge: {
          '0%': { boxShadow: '0 0 0 0 rgba(255, 130, 0, 0.6)' },
          '70%': { boxShadow: '0 0 0 12px rgba(255, 130, 0, 0)' },
          '100%': { boxShadow: '0 0 0 0 rgba(255, 130, 0, 0)' },
        },
      },
    },
  },
  plugins: [],
}
