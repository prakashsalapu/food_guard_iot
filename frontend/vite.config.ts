import { build, defineConfig, loadEnv, type Rollup } from 'vite';
import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';
export default defineConfig(({ mode }) => {
  // The isolated browser runner uses its own API and must not inherit the local runtime target.
  if (mode === 'isolated') {
    process.env.VITE_API_URL ??= 'http://localhost:5084/api';
    process.env.VITE_SOCKET_URL ??= 'http://localhost:5084';
  }
  if (mode !== 'development' && mode !== 'production') process.env.VITE_REALTIME_ENABLED ??= 'true';
  const environment = loadEnv(mode, process.cwd(), 'VITE_');
  const deployment = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as {
    rewrites: Array<{ source: string; destination: string }>;
  };
  const backend = deployment.rewrites.find(rewrite => rewrite.source === '/api/:path*')!;
  const workerCode = async () => {
    const config = Object.fromEntries(['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'STORAGE_BUCKET', 'MESSAGING_SENDER_ID', 'APP_ID'].map((key, i) => [
      ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'][i], environment['VITE_FIREBASE_' + key] || '',
    ]));
    const result = await build({ configFile: false, publicDir: false, logLevel: 'error', define: { __FIREBASE_CONFIG__: JSON.stringify(config) },
      build: { write: false, lib: { entry: fileURLToPath(new URL('./src/pwa/sw.ts', import.meta.url)), name: 'FoodGuardWorker', formats: ['iife'] }, minify: true } });
    return (result as Rollup.RollupOutput[])[0].output.find(chunk => chunk.type === 'chunk')!.code;
  };
  return {
    plugins: [react(), tailwindcss(), {
      name: 'foodguard-worker',
      async generateBundle() { this.emitFile({ type: 'asset', fileName: 'sw.js', source: await workerCode() }); },
      configureServer(server) {
        server.middlewares.use('/sw.js', async (_req, res, next) => {
          try { res.setHeader('Content-Type', 'application/javascript'); res.setHeader('Cache-Control', 'no-store'); res.end(await workerCode()); }
          catch (error) { next(error); }
        });
      },
    }],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    // Vercel's deployed socket path can serve the SPA fallback. Use the same
    // Render destination as the API rewrite; keep HTTP auth cookies first-party.
    define: mode === 'production' ? {
      'import.meta.env.VITE_SOCKET_URL': JSON.stringify(environment.VITE_SOCKET_URL || new URL(backend.destination).origin),
    } : undefined,
    server: { port: 5173, strictPort: true, headers: { 'Cross-Origin-Opener-Policy': 'same-origin-allow-popups' } },
  };
});
