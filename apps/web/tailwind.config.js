/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        emerald: {
          950: '#042f22',
        },
        slate: {
          950: '#0a0f1a',
        },
      },
    },
  },
  plugins: [],
};
