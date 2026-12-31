import { getPrisma } from '../database/client.js';

export const adminDb = () => getPrisma();

export const donationSelect = {
  id: true, donor_id: true, category: true, description: true, quantity: true,
  unit: true, food_tags: true, allergens: true, storage_history: true, prepared_at: true,
  use_by: true, pickup_address: true, pickup_locality: true, photo_id: true, status: true,
  created_at: true, donor: { select: { email: true, profile: { select: { display_name: true } } } },
  requests: { orderBy: { created_at: 'desc' }, take: 5, select: { id: true, status: true, created_at: true, orphanage: { select: { email: true, profile: { select: { display_name: true } } } }, delivery: { select: { id: true, status: true } } } },
} as const;

