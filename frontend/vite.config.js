import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // 🟢 Allows testing on your mobile phone via local IP
    host: true, 
    port: 5173,
    // 🟢 Ensures headers don't block Google Identity Services
    headers: {
      "Referrer-Policy": "no-referrer-when-downgrade",
      "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    },
  },
  preview: {
    // 🟢 Match settings for production previews
    host: true,
    port: 5173,
    headers: {
      "Referrer-Policy": "no-referrer-when-downgrade",
      "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    },
  },
  build: {
    // 🟢 Optimization for deployment: split heavy third-party bundles for faster initial FCP
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('fluid-player')) return 'player-vendor';
          if (id.includes('@tma.js')) return 'tma-vendor';
          if (id.includes('lucide-react') || id.includes('react-icons')) return 'icons-vendor';
          if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('scheduler')) return 'react-vendor';
        }
      }
    }
  }
})