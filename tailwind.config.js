/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: {
          950: '#0a0c0e',
          900: '#101316',
          850: '#14181c',
          800: '#191e23',
          700: '#22282e',
          600: '#2c333a',
        },
        teal: {
          accent: '#3fb6a8',
          dim: '#2a857c',
        },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'Helvetica', 'Arial', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
