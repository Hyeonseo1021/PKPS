/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        hologram: {
          cyan: '#00e5ff',
          blue: '#0088ff',
        },
        stellar: {
          amber: '#ffaa00',
          red: '#ff0033',
        },
        space: {
          black: '#010103',
          panel: '#050508',
        }
      },
      boxShadow: {
        'hologram-glow': '0 0 10px rgba(0,229,255,0.3), 0 0 20px rgba(0,229,255,0.2)',
        'stellar-glow': '0 0 15px rgba(255,170,0,0.3), 0 0 30px rgba(255,170,0,0.1)',
      }
    },
  },
  plugins: [],
}
