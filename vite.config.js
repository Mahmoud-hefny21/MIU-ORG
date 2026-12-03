import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const { PORT = '3001' } = loadEnv(mode, process.cwd(), 'PORT');
  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      headers: { 'Referrer-Policy': 'no-referrer-when-downgrade' },
      proxy: { '/api': 'http://127.0.0.1:' + PORT },
    },
  };
});
