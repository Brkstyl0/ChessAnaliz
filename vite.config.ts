import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Çok çekirdekli Stockfish (SharedArrayBuffer) için cross-origin isolation başlıkları.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  base: './',
  plugins: [react()],
  server: { port: 5173, headers: isolation },
  preview: { port: 4173, headers: isolation },
});
