import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // The app calls /api/...; Vite passes those requests on to the API server
    // (npm run server), so the browser only ever talks to one address.
    // API_URL points it at a server on another address.
    proxy: {
      '/api': process.env.API_URL || 'http://localhost:3001',
    },
  },
})
