import { z } from 'zod';
import { pointSchema } from '../database/geography.js';

export const statuses = ['AVAILABLE', 'RESERVED', 'IN_DELIVERY', 'DISTRIBUTED', 'REJECTED', 'CANCELLED', 'EXPIRED'] as const;
export const selectableCategories = ['COOKED', 'BAKERY', 'PRODUCE', 'VEGETABLES', 'FRUITS', 'GRAINS', 'DAIRY', 'PREPARED_MEALS', 'BAKED_GOODS', 'CANNED_FOODS', 'BEVERAGES', 'SNACKS', 'OTHER'] as const;
export const categories = selectableCategories;
// Accept already-open forms while persisting only established database enum values.
const previousFoodTypes: Record<string, typeof categories[number]> = {
  RICE_BIRYANI: 'COOKED', MEALS_THALIS: 'PREPARED_MEALS', BREAKFAST_TIFFINS: 'COOKED',
  CURRIES_DAL: 'COOKED', SNACKS_BAKERY: 'BAKERY', SWEETS_DESSERTS: 'BAKED_GOODS',
  FRUITS_VEGETABLES: 'PRODUCE', DAIRY_BEVERAGES: 'DAIRY', GRAINS_GROCERIES: 'GRAINS',
};
export const categorySchema = z.preprocess(value => typeof value === 'string' && Object.hasOwn(previousFoodTypes, value) ? previousFoodTypes[value] : value, z.enum(categories));
export const selectableFoodTags = ['Vegetarian', 'Non-Vegetarian', 'Eggetarian', 'Vegan', 'Jain Food', 'Homemade', 'Cooked Food', 'Raw Food', 'Packaged Food', 'Frozen Food'] as const;
export const foodTags = [...selectableFoodTags, 'Gluten-Free', 'Organic', 'Fresh', 'Frozen', 'Cooked', 'Raw', 'Halal', 'Kosher', 'Dairy-Free', 'Nut-Free'] as const;
export function dietaryConflict(tags: readonly string[]) {
  return (tags.includes('Non-Vegetarian') && tags.some(tag => ['Vegetarian', 'Vegan', 'Jain Food', 'Eggetarian'].includes(tag))) || (tags.includes('Eggetarian') && tags.some(tag => ['Vegetarian', 'Vegan', 'Jain Food'].includes(tag)));
}
const text = (max: number) => z.string().trim().min(1).max(max);
export const donationFields = z.strictObject({
  category: categorySchema, description: text(5000),
  quantity: z.string().regex(/^\d{1,9}(\.\d{1,3})?$/).refine((value) => Number(value) > 0, 'Quantity must be positive.'),
  unit: z.enum(['SERVING', 'KG']),
  preparedAt: z.iso.datetime({ offset: true }), useBy: z.iso.datetime({ offset: true }),
  // Accept legacy client payloads and preserve their publication fingerprints.
  allergens: z.unknown().transform(value => Array.isArray(value) ? value.map(item => typeof item === 'string' ? (['NONE', 'UNKNOWN'].includes(item.trim().toUpperCase()) ? item.trim().toUpperCase() : item.trim()) : item) : value).optional(),
  storageHistory: z.unknown().transform(value => typeof value === 'string' ? value.trim() : value).optional(),
  foodTags: z.array(z.enum(foodTags)).max(20).refine((tags) => new Set(tags).size === tags.length && !dietaryConflict(tags), 'Choose compatible dietary tags.').optional(),
  pickupPoint: pointSchema, pickupAddress: text(1000), photoId: z.uuid().nullable().optional(),
});
export const createSchema = donationFields.extend({ category: categorySchema, foodTags: z.array(z.enum(selectableFoodTags)).max(10).refine(tags => new Set(tags).size === tags.length && !dietaryConflict(tags), 'Choose compatible dietary tags.').optional() });
export const updateSchema = donationFields.partial().extend({ expectedVersion: z.number().int().positive() })
  .refine((value) => Object.keys(value).some((key) => key !== 'expectedVersion'), 'At least one editable field is required.');
export const cancelSchema = z.strictObject({ reason: text(500) });
export const listSchema = z.strictObject({
  search: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().max(1000).optional(), status: z.enum(statuses).optional(), category: categorySchema.optional(),
});
export const cursorSchema = z.strictObject({ createdAt: z.iso.datetime(), id: z.uuid() });
export function decodeCursor(value?: string) {
  if (!value) return undefined;
  return cursorSchema.parse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8')));
}
export type DonationInput = z.output<typeof createSchema>;
export type DonationUpdate = z.output<typeof updateSchema>;
export type ListInput = z.output<typeof listSchema>;
