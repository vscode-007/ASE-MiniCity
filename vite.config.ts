import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: false,
    // allow the Arena preview proxy host (and any local host) during development
    allowedHosts: true as unknown as string[],
    // proxy the autonomous simulation core (runs as a separate process)
    proxy: {
      '/api': { target: 'http://127.0.0.1:4180', changeOrigin: false },
    },
  },
})
