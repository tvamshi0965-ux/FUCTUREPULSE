/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef4ff', 100: '#dfe9ff', 200: '#c5d7fe', 300: '#a1bcfc',
          400: '#7b97f8', 500: '#5b72f2', 600: '#454ee6', 700: '#373dcb',
          800: '#2f34a4', 900: '#2d3182', 950: '#1b1d4e',
        },
        surface: {
          50: '#f8fafc', 100: '#f1f5f9', 200: '#e2e8f0',
          800: '#1e293b', 900: '#0f172a', 950: '#020617',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
      backdropBlur: { xs: '2px' },
    },
  },
  plugins: [],
};
