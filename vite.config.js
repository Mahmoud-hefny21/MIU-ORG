import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { ServerResponse } from 'node:http';

function pwaWorker() {
  return {
    name: 'miu-pwa-worker',
    apply: 'build',
    async generateBundle(_options, bundle) {
      const [worker, offline] = await Promise.all([
        readFile(new URL('./src/app-worker.js', import.meta.url), 'utf8'),
        readFile(new URL('./public/offline.html', import.meta.url), 'utf8'),
      ]);
      const revision = createHash('sha256').update(Object.keys(bundle).sort().join('\n')).update(offline).update(worker).digest('hex').slice(0, 16);
      this.emitFile({ type: 'asset', fileName: 'app-worker.js', source: worker.replace('__BUILD_REVISION__', revision) });
    },
  };
}

export default defineConfig(({ mode }) => {
  const { PORT = '3001' } = loadEnv(mode, process.cwd(), 'PORT');
  return {
    plugins: [react(), pwaWorker()],
    server: {
      port: 5173,
      strictPort: true,
      headers: { 'Referrer-Policy': 'no-referrer-when-downgrade' },
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:' + PORT,
          changeOrigin: true,
          configure(proxy) {
            proxy.on('error', (_error, _request, response) => {
              if (!(response instanceof ServerResponse) || response.headersSent || response.writableEnded) return;
              response.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
              response.end(JSON.stringify({ error: 'The server is temporarily unavailable. Try again.' }));
            });
          },
        },
      },
    },
  };
});
