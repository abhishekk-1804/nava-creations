import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './lib/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          burgundy: '#4A1525',
          wine: '#4A1525',
          maroon: '#5C1D38',
          deepMaroon: '#3D1022',
          gold: '#C5A059',
          darkGold: '#7A5813',
          lightGold: '#E2C98F',
          ivory: '#FDFBF7',
          cream: '#F7F4EC',
          sand: '#EAE4D7',
          charcoal: '#1C1917',
        },
      },
      fontFamily: {
        serif: ['Georgia', 'Cambria', '"Times New Roman"', 'Times', 'serif'],
        sans: ['system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'],
      },
      borderRadius: {
        control: 'var(--nava-radius-control)',
        card: 'var(--nava-radius-card)',
      },
      boxShadow: {
        card: 'var(--nava-shadow-card)',
        elevated: 'var(--nava-shadow-elevated)',
      },
      transitionDuration: {
        fast: '180ms',
      },
    },
  },
  plugins: [],
};

export default config;
