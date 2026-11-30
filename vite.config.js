import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // Long-lived vendor chunks: 3D, charts and Firebase change far less often than app code.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (/[\\/](three|@react-three|three-stdlib|camera-controls|maath|troika)/.test(id)) return 'vendor-3d'
          if (/[\\/](recharts|d3-|victory-vendor|@reduxjs|immer|reselect)/.test(id)) return 'vendor-charts'
          if (/[\\/](@firebase|firebase)[\\/]/.test(id)) return 'vendor-firebase'
          return undefined
        },
      },
    },
  },
})
