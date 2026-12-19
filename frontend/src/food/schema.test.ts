import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { donationFormSchema, toLocalInput, toPayload } from './schema';
const valid = {
  description: 'Vegetable soup',
  quantity: '2.125',
  unit: 'KG',
  category: 'COOKED',
  foodTags: ['Vegan'] as ('Vegan')[],
  preparedAt: '2026-11-28T06:00:01.123Z',
  useBy: '2026-11-28T15:00:00Z',
  allergens: 'Milk, Wheat',
  storageHistory: 'Refrigerated',
  pickupPoint: { lat: 0, lng: 0 },
  pickupAddress: 'North entrance',
} as const;
describe('Donation form contract', () => {
  beforeEach(() =>
    vi.useFakeTimers().setSystemTime(new Date('2026-11-28T10:00:00Z')),
  );
  afterEach(() => vi.useRealTimers());
  it('preserves quantity, split allergens, UTC timestamps and zero coordinates', () => {
    const fields = donationFormSchema.parse({
      ...valid,
      preparedAt: toLocalInput(valid.preparedAt),
    });
    expect(toPayload(fields)).toMatchObject({
      ...valid,
      useBy: '2026-11-28T15:00:00.000Z',
      allergens: ['Milk', 'Wheat'],
    });
  });
  it.each([
    { quantity: '0' },
    { quantity: '1000000000' },
    { quantity: '2.0002' },
    { unit: 'SERVING' },
    { preparedAt: valid.useBy },
    { useBy: valid.preparedAt },
    { pickupPoint: { lat: 91, lng: 0 } },
    { pickupPoint: { lat: 0, lng: -181 } },
    { allergens: 'Milk, ' },
    { category: 'INVALID' },
    { foodTags: ['Not a food tag'] },
    { useBy: '2026-11-30T10:00:00Z' },
  ])('rejects invalid donation field %j', (patch) => {
    expect(donationFormSchema.safeParse({ ...valid, ...patch }).success).toBe(
      false,
    );
  });
});

it('normalizes the existing pending breakfast form to a supported category', () => {
  vi.useFakeTimers().setSystemTime(new Date('2026-11-28T10:00:00Z'));
  try { expect(donationFormSchema.parse({ ...valid, category: 'BREAKFAST_TIFFINS' }).category).toBe('COOKED'); }
  finally { vi.useRealTimers(); }
});
