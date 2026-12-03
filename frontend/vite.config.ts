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
  plugins: [
    react(),
    electron({
      entry: 'electron/main.ts',
    })
  ],
})
