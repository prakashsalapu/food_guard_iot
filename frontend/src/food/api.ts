import { z } from 'zod';
import { accountClient } from '../auth/api';
import { pointSchema } from '../auth/contracts';
import { queryClient } from '../lib/query-client';

export const selectableCategories = ['RICE_BIRYANI', 'MEALS_THALIS', 'BREAKFAST_TIFFINS', 'CURRIES_DAL', 'SNACKS_BAKERY', 'SWEETS_DESSERTS', 'FRUITS_VEGETABLES', 'DAIRY_BEVERAGES', 'GRAINS_GROCERIES', 'OTHER'] as const;
export const categories = [...selectableCategories, 'COOKED', 'BAKERY', 'PRODUCE', 'VEGETABLES', 'FRUITS', 'GRAINS', 'DAIRY', 'PREPARED_MEALS', 'BAKED_GOODS', 'CANNED_FOODS', 'BEVERAGES', 'SNACKS'] as const;
export const foodTags = ['Vegetarian', 'Non-Vegetarian', 'Eggetarian', 'Vegan', 'Jain Food', 'Homemade', 'Cooked Food', 'Raw Food', 'Packaged Food', 'Frozen Food'] as const;
export const storedFoodTags = [...foodTags, 'Gluten-Free', 'Organic', 'Fresh', 'Frozen', 'Cooked', 'Raw', 'Halal', 'Kosher', 'Dairy-Free', 'Nut-Free'] as const;
export const foodTypeLabels: Record<string, string> = { RICE_BIRYANI: 'Rice & Biryani', MEALS_THALIS: 'Meals & Thalis', BREAKFAST_TIFFINS: 'Breakfast & Tiffins', CURRIES_DAL: 'Curries & Dal', SNACKS_BAKERY: 'Snacks & Bakery', SWEETS_DESSERTS: 'Sweets & Desserts', FRUITS_VEGETABLES: 'Fruits & Vegetables', DAIRY_BEVERAGES: 'Dairy & Beverages', GRAINS_GROCERIES: 'Grains & Groceries', OTHER: 'Other Food' };
export function dietaryConflict(tags: readonly string[]) {
  return (tags.includes('Non-Vegetarian') && tags.some(tag => ['Vegetarian', 'Vegan', 'Jain Food', 'Eggetarian'].includes(tag))) || (tags.includes('Eggetarian') && tags.some(tag => ['Vegetarian', 'Vegan', 'Jain Food'].includes(tag)));
}
export const units = ['SERVING', 'KG'] as const;
export const statuses = [
  'AVAILABLE',
  'RESERVED',
  'IN_DELIVERY',
  'DISTRIBUTED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
] as const;
export type Point = z.infer<typeof pointSchema>;
const food = z.object({
  id: z.uuid(),
  category: z.enum(categories),
  description: z.string(),
  quantity: z.string(),
  unit: z.enum(units),
  allergens: z.array(z.string()),
  foodTags: z.array(z.enum(storedFoodTags)).default([]),
  storageHistory: z.string(),
  preparedAt: z.string(),
  useBy: z.string(),
  status: z.enum(statuses),
  version: z.number(),
  createdAt: z.string().optional(),
  photoId: z.uuid().nullable().optional(),
  distanceM: z.number().optional(),
  pickupPoint: pointSchema.optional(),
  pickupAddress: z.string().optional(),
});
export type Food = z.infer<typeof food>;
export type FoodInput = Pick<
  Food,
  | 'category'
  | 'description'
  | 'quantity'
  | 'unit'
  | 'allergens'
  | 'foodTags'
  | 'storageHistory'
  | 'preparedAt'
  | 'useBy'
> & {
  pickupPoint: Point;
  pickupAddress: string;
  photoId?: string | null;
};
const requestState = z.enum(['ACCEPTED', 'CANCELLED']);
const reference = z.object({
  requestId: z.uuid(),
  deliveryId: z.uuid(),
  status: requestState,
});
const requestRow = z.object({
  id: z.uuid(),
  donationId: z.uuid(),
  deliveryId: z.uuid(),
  status: requestState,
  donationStatus: z.enum(statuses),
  quantity: z.string(),
  unit: z.enum(units),
  createdAt: z.string(),
});
const requestInfo = reference.extend({
  donationId: z.uuid(),
  deliveryStatus: z.string(),
  quantity: z.string(),
  unit: z.enum(units),
  createdAt: z.string(),
});
const event = z.object({
  id: z.uuid(),
  fromState: z.string().nullable(),
  toState: z.string().nullable(),
  reason: z.string(),
  occurredAt: z.string(),
});
const summary = z.object({
  unit: z.enum(units),
  status: z.enum(statuses),
  lots: z.number(),
  quantity: z.string(),
});
export type Filters = {
  search?: string;
  category?: string;
  status?: string;
  unit?: string;
  minQuantity?: string;
  maxQuantity?: string;
  radiusM?: string;
  useByAfter?: string;
  allocated?: string;
};
export type Page<T> = { data: T[]; nextCursor: string | null };
async function page<T>(
  path: string,
  schema: z.ZodType<T>,
  filters: Filters,
  cursor?: string,
) {
  const result = await accountClient.get(path, {
    params: { ...filters, cursor, limit: 12 },
  });
  return z
    .object({ data: z.array(schema), nextCursor: z.string().nullable() })
    .parse(result.data);
}
export const foodKeys = {
  root: ['private', 'food'] as const,
  list: (role: string, filters: Filters) => [
    ...foodKeys.root,
    role,
    'list',
    filters,
  ],
  detail: (role: string, id: string) => [...foodKeys.root, role, 'detail', id],
  requests: (role: string, filters: Filters, lot?: string) => [
    ...foodKeys.root,
    role,
    'requests',
    filters,
    lot,
  ],
  request: (role: string, id: string) => [
    ...foodKeys.root,
    role,
    'request',
    id,
  ],
  history: (id: string) => [...foodKeys.root, 'history', id],
  summary: ['private', 'food', 'summary'] as const,
};
export const refreshFood = () =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: foodKeys.root }),
    queryClient.invalidateQueries({ queryKey: ['private', 'profile'] }),
  ]);
export const foodApi = {
  addressSearch: async (text: string) => z.array(z.object({ address: z.string(), point: pointSchema })).parse((await accountClient.post('/donations/address-search', { text })).data.data),
  reverseGeocode: async (point: Point) => z.object({ address: z.string().min(1).max(1000) }).parse((await accountClient.post('/donations/reverse-geocode', point, { timeout: 10000 })).data.data).address,
  list: (filters: Filters, cursor?: string) =>
    page('/donations', food, filters, cursor),
  detail: async (id: string) =>
    food.parse((await accountClient.get('/donations/' + id)).data.data),
  save: async (input: FoodInput, edit?: { id: string; version: number }, key?: string) =>
    food.parse(
      (edit
        ? await accountClient.patch('/donations/' + edit.id, {
            ...input,
            expectedVersion: edit.version,
          })
        : await accountClient.post('/donations', input, { headers: { 'Idempotency-Key': key ?? crypto.randomUUID() } })
      ).data.data,
    ),
  cancel: (id: string, reason: string) =>
    accountClient.post('/donations/' + id + '/cancel', { reason }),
  history: (id: string, cursor?: string) =>
    page('/donations/' + id + '/history', event, {}, cursor),
  summary: async () =>
    z
      .array(summary)
      .parse((await accountClient.get('/donations/summary')).data.data),
  categorySummary: async () => z.array(z.object({ category: z.string(), count: z.number() }))
    .parse((await accountClient.get('/donations/summary', { params: { groupBy: 'category' } })).data.data),
  requests: (filters: Filters, cursor?: string, lot?: string) =>
    page(
      lot ? '/donations/' + lot + '/requests' : '/requests',
      requestRow,
      filters,
      cursor,
    ),
  request: async (id: string) =>
    requestInfo.parse((await accountClient.get('/requests/' + id)).data.data),
  reserve: async (id: string, key: string) =>
    reference.parse(
      (
        await accountClient.post(
          '/donations/' + id + '/requests',
          {},
          { headers: { 'Idempotency-Key': key } },
        )
      ).data.data,
    ),
  release: (deliveryId: string, reason: string) =>
    accountClient.post('/deliveries/' + deliveryId + '/cancel', { reason }),
  upload: async (file: File, progress: (percent: number) => void, key?: string) => {
    const body = new FormData();
    body.append('image', file);
    const result = await accountClient.post('/photos', body, {
      headers: { 'Idempotency-Key': key ?? crypto.randomUUID() },
      timeout: 60000,
      onUploadProgress: (e) => {
        if (e.total) progress(Math.round((100 * e.loaded) / e.total));
      },
    });
    return z.object({ id: z.uuid() }).parse(result.data.data).id;
  },
  photo: async (id: string) =>
    (await accountClient.get<Blob>('/photos/' + id, { responseType: 'blob' }))
      .data,
  removePhoto: (id: string) => accountClient.delete('/photos/' + id),
};
export const label = (value: string) =>
  foodTypeLabels[value] ?? value
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^./, (c) => c.toUpperCase());
export const amount = (quantity: string, unit: string) =>
  Number(quantity).toLocaleString(undefined, { maximumFractionDigits: 3 }) +
  ' ' +
  (unit === 'KG' ? 'kg' : Number(quantity) === 1 ? 'serving' : 'servings');
export const localTime = (value: string) =>
  new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'long',
  }).format(new Date(value));
export const shortDateTime = (value: string) =>
  new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
