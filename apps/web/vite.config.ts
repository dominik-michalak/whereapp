import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiTarget = `http://${process.env.API_HOST ?? '127.0.0.1'}:${process.env.API_PORT ?? '3001'}`;

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': apiTarget },
  },
  worker: { format: 'es' },
  optimizeDeps: { include: ['@techstark/opencv-js'] },
});
