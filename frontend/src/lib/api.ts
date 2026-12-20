import axios from 'axios';
// Production uses the Vercel same-origin API rewrite. Google flow and refresh
// cookies must stay first-party when the frontend and Render have different sites.
export function apiRoot(configured: string): string {
  const root = configured.trim().replace(/\/+$/, '');
  // A bare server origin is a common local configuration; the API is mounted
  // under /api. Keep explicitly configured proxy paths intact.
  if (/^https?:\/\/[^/]+$/i.test(root)) return `${root}/api`;
  return root.replace(/\/api\/v1$/, '/api');
}
export const api = axios.create({ baseURL: import.meta.env.PROD ? '/api' : apiRoot(import.meta.env.VITE_API_URL || 'http://localhost:5001/api'), timeout: 5000 });
export async function checkHealth(): Promise<boolean> { const response = await api.get<unknown>('/health'); const body = response.data; if (!body || typeof body !== 'object' || !('data' in body) || !body.data || typeof body.data !== 'object' || !('status' in body.data) || body.data.status !== 'ok') throw new Error('Unexpected health response'); return true; }
