import { z } from 'zod';
import { categories, units, storedFoodTags, dietaryConflict } from './api';
import { pointSchema } from '../auth/contracts';

const previousFoodTypes: Record<string, typeof categories[number]> = {
  RICE_BIRYANI: 'COOKED', MEALS_THALIS: 'PREPARED_MEALS', BREAKFAST_TIFFINS: 'COOKED',
  CURRIES_DAL: 'COOKED', SNACKS_BAKERY: 'BAKERY', SWEETS_DESSERTS: 'BAKED_GOODS',
  FRUITS_VEGETABLES: 'PRODUCE', DAIRY_BEVERAGES: 'DAIRY', GRAINS_GROCERIES: 'GRAINS',
};
const text = (max: number) =>
  z.string().trim().min(1, 'This field is required.').max(max);
export const quantityPattern = /^\d{1,9}(\.\d{1,3})?$/;
export const donationFormSchema = z
  .object({
    description: text(5000),
    category: z.preprocess((value: typeof categories[number]) => typeof value === 'string' && Object.hasOwn(previousFoodTypes, value) ? previousFoodTypes[value] : value, z.enum(categories)),
    unit: z.enum(units),
    quantity: z
      .string()
      .regex(quantityPattern, 'Use up to nine digits and three decimal places.')
      .refine((v) => Number(v) > 0, 'Enter a positive quantity.'),
    preparedAt: text(40),
    useBy: text(40),
    foodTags: z.array(z.enum(storedFoodTags)).max(20).refine(tags => !dietaryConflict(tags), 'Choose compatible dietary tags.'),
    pickupPoint: pointSchema,
    pickupAddress: text(1000),
  })
  .superRefine((v, ctx) => {
    const issue = (field: keyof typeof v, message: string) =>
      ctx.addIssue({ code: 'custom', path: [field], message });
    if (v.unit === 'SERVING' && !Number.isInteger(Number(v.quantity)))
      issue('quantity', 'Enter a whole number of servings.');
    const prepared = Date.parse(v.preparedAt),
      expiry = Date.parse(v.useBy),
      now = Date.now();
    if (!Number.isFinite(prepared) || prepared > now)
      issue('preparedAt', 'Enter a preparation time in the past or present.');
    if (!Number.isFinite(expiry) || expiry <= now || expiry <= prepared)
      issue('useBy', 'Enter a future use-by time after preparation.');
    if (['COOKED', 'PREPARED_MEALS'].includes(v.category) && expiry - prepared > 24 * 3600000)
      issue('useBy', 'Cooked food use-by must be within 24 hours of preparation. Storage conditions may require a much shorter interval.');
  });
export type FormValues = z.infer<typeof donationFormSchema>;
export function toLocalInput(iso: string) {
  const date = new Date(iso);
  return new Date(+date - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 23);
}
export function toPayload(v: FormValues) {
  return {
    ...v,
    preparedAt: new Date(v.preparedAt).toISOString(),
    useBy: new Date(v.useBy).toISOString(),
  };
}
