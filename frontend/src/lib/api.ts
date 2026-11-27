import axios from 'axios';
export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api', timeout: 5000 });
export async function checkHealth(): Promise<boolean> { const response = await api.get<unknown>('/health'); const body = response.data; if (!body || typeof body !== 'object' || !('data' in body) || !body.data || typeof body.data !== 'object' || !('status' in body.data) || body.data.status !== 'ok') throw new Error('Unexpected health response'); return true; }
