/** @type {import('tailwindcss').Config} */
module.exports = {
  presets: [require('@flickfusion/config/tailwind.preset')],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {},
  },
  plugins: [],
};
