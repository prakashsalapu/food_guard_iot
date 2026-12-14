import { config } from 'dotenv';
import { io } from 'socket.io-client';
import { fileURLToPath } from 'node:url';
config({ path: fileURLToPath(new URL('../../../backend/.env.f3b.local', import.meta.url)), quiet: true });
const accounts = JSON.parse(process.env.FG_TEST_ACCOUNTS);
const origin = process.env.F3_API_ORIGIN || 'http://localhost:5000';
const response = await fetch(origin + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' }, body: JSON.stringify({ email: accounts.ORPHANAGE, password: process.env.FG_TEST_PASSWORD }) });
if (!response.ok) { console.log('Login HTTP', response.status); process.exit(1); }
const token = (await response.json()).data.accessToken;
const socket = io(origin, { path: '/api/socket.io', transports: ['websocket'], reconnection: false, auth: { accessToken: token }, timeout: 5000 });
socket.on('connect', async () => {
  console.log('Socket connected');
  const donorResponse = await fetch(origin + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' }, body: JSON.stringify({ email: accounts.DONOR, password: process.env.FG_TEST_PASSWORD }) });
  if (!donorResponse.ok) { console.log('Donor login HTTP', donorResponse.status); socket.disconnect(); process.exitCode = 1; return; }
  const donorToken = (await donorResponse.json()).data.accessToken;
  const now = Date.now();
  const published = await fetch(origin + '/api/v1/donations', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${donorToken}` }, body: JSON.stringify({ category: 'COOKED', description: 'F3 synthetic socket check', quantity: '4', unit: 'SERVING', preparedAt: new Date(now - 3600000).toISOString(), useBy: new Date(now + 86400000).toISOString(), allergens: ['UNKNOWN'], storageHistory: 'Synthetic refrigerated storage', pickupPoint: { lat: 12.9716, lng: 77.5946 }, pickupAddress: 'F3 synthetic pickup' }) });
  console.log('Publish HTTP', published.status);
  if (!published.ok) { socket.disconnect(); process.exitCode = 1; }
});
socket.on('notification-created', event => { console.log('Notification event received:', Boolean(event.id)); socket.disconnect(); });
setTimeout(() => { if (socket.connected) { console.log('Notification event timed out'); socket.disconnect(); process.exitCode = 1; } }, 15000);
socket.on('connect_error', error => { console.log('Socket error:', error.message); socket.disconnect(); process.exitCode = 1; });
