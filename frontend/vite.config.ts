import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import electron from 'vite-plugin-electron'

// https://vite.dev/config/
export default defineConfig({
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three-core', test: /node_modules[\\/]three[\\/]/, maxSize: 450_000 },
          ],
        },
      },
    },
  },
  // The backend only accepts this address (CORS), so fail loudly instead of moving to another port.
  server: { port: 5173, strictPort: true },
  plugins: [
    react(),
    electron({
      entry: 'electron/main.ts',
    })
  ],
})
