import { defineConfig, loadEnv } from 'vite';
import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';
export default defineConfig(({ mode }) => {
  const environment = loadEnv(mode, process.cwd(), 'VITE_');
  const deployment = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as {
    rewrites: Array<{ source: string; destination: string }>;
  };
  const backend = deployment.rewrites.find(rewrite => rewrite.source === '/api/:path*')!;
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    // Vercel's deployed socket path can serve the SPA fallback. Use the same
    // Render destination as the API rewrite; keep HTTP auth cookies first-party.
    define: mode === 'production' ? {
      'import.meta.env.VITE_SOCKET_URL': JSON.stringify(environment.VITE_SOCKET_URL || new URL(backend.destination).origin),
    } : undefined,
    server: { port: 5173, strictPort: true, headers: { 'Cross-Origin-Opener-Policy': 'same-origin-allow-popups' } },
  };
});
