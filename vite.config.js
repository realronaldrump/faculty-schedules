import { accessEmulator } from './scripts/vite-access-emulator.js'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), loadEnv(mode, process.cwd()).VITE_USE_EMULATORS === 'true' && accessEmulator()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          const packagePath = id.split('node_modules/')[1] || ''
          const packageSegments = packagePath.split('/')
          const packageName = packageSegments[0].startsWith('@')
            ? `${packageSegments[0]}/${packageSegments[1]}`
            : packageSegments[0]
          if (packageName === 'firebase') {
            const firebaseService = packageSegments[1] || 'app'
            if (
              ['app', 'auth', 'firestore'].includes(
                firebaseService,
              )
            ) {
              return `firebase-${firebaseService}`
            }
            return 'firebase'
          }
          if (packageName.startsWith('@firebase/')) {
            return `vendor-${packageName.replace('@', '').replace('/', '-')}`
          }
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules/scheduler/')
          ) {
            return 'react-vendor'
          }
          if (id.includes('node_modules/lucide-react')) return 'icons'
          if (
            id.includes('node_modules/papaparse') ||
            id.includes('node_modules/jszip')
          ) {
            return 'data-tools'
          }
          if (
            id.includes('node_modules/react-window') ||
            id.includes('node_modules/react-virtualized-auto-sizer')
          ) {
            return 'virtualization'
          }
          return `vendor-${packageName.replace('@', '').replace('/', '-')}`
        },
      },
    },
  },
}))
