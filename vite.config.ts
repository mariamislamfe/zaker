import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Libraries go in their own files. Their names only change when a library is updated, so
// after a deploy returning students download just the pages that changed.
function libraryChunk(id: string): string | undefined {
  // shared helpers must not end up inside the charts file, or every page would load it
  if (id.includes('vite/preload-helper') || id.includes('commonjsHelpers')) return 'react'
  if (!id.includes('node_modules')) return undefined
  if (/node_modules\/(react|react-dom|scheduler|react-router|react-router-dom|@remix-run\/router)\//.test(id)) return 'react'
  if (id.includes('node_modules/@supabase/')) return 'supabase'
  if (id.includes('node_modules/lucide-react/')) return 'icons'
  if (id.includes('node_modules/date-fns/')) return 'dates'
  if (/node_modules\/(recharts|recharts-scale|victory-vendor|d3-[a-z]+|lodash|react-smooth|decimal\.js-light)\//.test(id)) return 'charts'
  return undefined
}

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': '/src',
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: libraryChunk,
        experimentalMinChunkSize: 10_000,
      },
    },
  },
})
