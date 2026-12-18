/* global process, fetch, console */
import 'dotenv/config';
import { config } from 'dotenv';
import { getPrisma, disconnectDatabase } from '../dist/database/client.js';

config({ path: '.env.final.local', quiet: true });
const accounts = JSON.parse(process.env.FG_TEST_ACCOUNTS || '{}');
const db = getPrisma();
try {
  const donor = await db.user.findUniqueOrThrow({ where: { email: accounts.DONOR } });
  const lot = await db.donation.findFirstOrThrow({ where: { donor_id: donor.id, photo_id: { not: null }, status: 'AVAILABLE' }, orderBy: { created_at: 'desc' }, select: { id: true, photo_id: true } });
  const login = await fetch('http://localhost:5001/api/v1/auth/login', { method: 'POST', headers: { Origin: process.env.FRONTEND_ORIGIN, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: accounts.ORPHANAGE, password: process.env.FG_TEST_PASSWORD }) });
  if (login.status !== 200) throw new Error(`Orphanage login ${login.status}`);
  const token = (await login.json()).data.accessToken;
  const detail = await fetch(`http://localhost:5001/api/v1/donations/${lot.id}`, { headers: { Authorization: `Bearer ${token}` } });
  const body = await detail.json();
  const photo = await fetch(`http://localhost:5001/api/v1/photos/${lot.photo_id}`, { headers: { Authorization: `Bearer ${token}` } });
  console.log(JSON.stringify({ detailStatus: detail.status, detailPhotoId: body.data?.photoId === lot.photo_id, photoStatus: photo.status }));
} finally { await disconnectDatabase(); }
