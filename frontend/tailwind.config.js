/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Theme colours come from CSS variables in src/index.css.
        hologram: {
          cyan: 'var(--accent)',
          blue: 'var(--accent-2)',
        },
        stellar: {
          amber: 'var(--warning)',
          red: 'var(--danger)',
        },
        space: {
          black: 'var(--bg)',
          panel: 'var(--panel)',
        },
        base: 'var(--bg)',
        panel: 'var(--panel)',
        success: 'var(--success)',
        warning: 'var(--warning)',
        danger: 'var(--danger)',
      },
      boxShadow: {
        'hologram-glow': '0 0 10px rgba(var(--accent-rgb),0.25), 0 0 20px rgba(var(--accent-rgb),0.12)',
        'stellar-glow': '0 0 15px rgba(255,170,0,0.3), 0 0 30px rgba(255,170,0,0.1)',
      }
    },
  },
  plugins: [],
}
