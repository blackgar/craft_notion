import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' lets the same build run on GitHub Pages, Electron and Capacitor.
export default defineConfig({ base: './', plugins: [react()], server: { port: 5183 } })
