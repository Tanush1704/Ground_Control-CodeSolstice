import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

function validateCloudOrigin(value: string) {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('Set VITE_API_BASE_URL to the HTTPS origin of this branch’s Render API.')
  }
  const localHost = /^(?:localhost|.*\.localhost|127\..*|0\.0\.0\.0|\[::1\])$/i
  if (url.protocol !== 'https:' || localHost.test(url.hostname) || url.pathname !== '/' ||
      url.search || url.hash || url.username || url.password) {
    throw new Error('VITE_API_BASE_URL must be a deployed HTTPS origin without credentials, a path, or a query.')
  }
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, '.', '')
  if (command === 'build' && env.GROUNDCONTROL_CLOUD_BUILD === '1') {
    validateCloudOrigin(env.VITE_API_BASE_URL?.trim() ?? '')
  }

  const target = env.GROUNDCONTROL_DEV_API_URL?.trim() || 'http://127.0.0.1:8000'
  const proxy = {
    '^/api/account(?:/|$)': { target, changeOrigin: false },
    '/api': target,
  }
  return {
    plugins: [react(), tailwind()],
    optimizeDeps: { include: ['zustand', 'zustand/react/shallow'] },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('/three/build/three.core.js')) return 'three-core'
            if (id.includes('/three/build/three.module.js')) return 'three-renderer'
          },
        },
      },
    },
    server: {
      proxy,
      // Preserve Vite's defaults when extending the deny list.
      fs: { deny: ['.env', '.env.*', '*.{crt,pem,key}', '**/.git/**', '**/.groundcontrol/**', '**/*.{sqlite,sqlite3,db}*'] },
    },
    preview: { proxy },
  }
})
