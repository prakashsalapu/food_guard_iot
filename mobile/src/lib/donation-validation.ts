// Mirrors the web donation form's client-side rules; the API remains authoritative.
export type DonationValues = {
  description: string; category: string; quantity: string; unit: 'SERVING' | 'KG';
  foodTags: string[]; preparedAt: string; useBy: string;
  pickupAddress: string; pickupPoint: { lat: number; lng: number } | null;
};
export const categories = ['COOKED', 'BAKERY', 'PRODUCE', 'VEGETABLES', 'FRUITS', 'GRAINS', 'DAIRY', 'PREPARED_MEALS', 'BAKED_GOODS', 'CANNED_FOODS', 'BEVERAGES', 'SNACKS', 'OTHER'] as const;
export const foodTags = ['Vegetarian', 'Non-Vegetarian', 'Eggetarian', 'Vegan', 'Jain Food', 'Homemade', 'Cooked Food', 'Raw Food', 'Packaged Food', 'Frozen Food'] as const;
export function dietaryConflict(tags: readonly string[]) {
  return (tags.includes('Non-Vegetarian') && tags.some(tag => ['Vegetarian', 'Vegan', 'Jain Food', 'Eggetarian'].includes(tag))) || (tags.includes('Eggetarian') && tags.some(tag => ['Vegetarian', 'Vegan', 'Jain Food'].includes(tag)));
}
export function validateDonation(value: DonationValues, now = Date.now()): Partial<Record<keyof DonationValues, string>> {
  const errors: Partial<Record<keyof DonationValues, string>> = {};
  if (!value.description.trim() || value.description.trim().length > 5000) errors.description = 'Enter a food description of up to 5000 characters.';
  if (!categories.includes(value.category as typeof categories[number])) errors.category = 'Choose a food type.';
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(value.quantity)) errors.quantity = 'Use up to nine digits and three decimal places.';
  else if (Number(value.quantity) <= 0) errors.quantity = 'Enter a positive quantity.';
  else if (value.unit === 'SERVING' && !Number.isInteger(Number(value.quantity))) errors.quantity = 'Enter a whole number of servings.';
  if (dietaryConflict(value.foodTags)) errors.foodTags = 'Choose compatible dietary tags.';
  const prepared = Date.parse(value.preparedAt), expiry = Date.parse(value.useBy);
  if (!Number.isFinite(prepared) || prepared > now) errors.preparedAt = 'Enter a preparation time in the past or present.';
  if (!Number.isFinite(expiry) || expiry <= now || expiry <= prepared) errors.useBy = 'Enter a future use-by time after preparation.';
  else if (['COOKED', 'PREPARED_MEALS'].includes(value.category) && expiry - prepared > 86400000) errors.useBy = 'Cooked food use-by must be within 24 hours of preparation. Storage conditions may require a much shorter interval.';
  if (!value.pickupAddress.trim() || value.pickupAddress.trim().length > 1000) errors.pickupAddress = 'Enter a pickup address.';
  const point = value.pickupPoint;
  if (!point || !Number.isFinite(point.lat) || !Number.isFinite(point.lng) || Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180) errors.pickupPoint = 'Select a pickup location.';
  return errors;
}
