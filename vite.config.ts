import { defineConfig } from 'vite';
const iso = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };
export default defineConfig({
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  server: { headers: iso },
  preview: { headers: iso },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
});
