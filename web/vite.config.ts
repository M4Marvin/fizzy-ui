import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    // Proxy the API during dev so `npm run dev` works standalone.
    // Override the backend with VITE_API_TARGET (e.g. a local mock).
    proxy: {
      '/api': {
        target: process.env.VITE_API_TARGET ?? 'https://todo.m4marvin.com',
        changeOrigin: true,
      },
    },
  },
})
