import catCooked from './cat-cooked.webp';
import catBakery from './cat-bakery.webp';
import catProduce from './cat-produce.webp';
import catOther from './cat-other.webp';
import impactMeal from './impact-meal.webp';
import sidebarThali from './sidebar-thali.webp';

export const foodAssets = {
  cooked: catCooked,
  bakery: catBakery,
  produce: catProduce,
  other: catOther,
  impactMeal,
  sidebarThali,
} as const;

export function categoryFoodImage(category: string): string {
  switch (category) {
    case 'COOKED':
      return catCooked;
    case 'BAKERY':
      return catBakery;
    case 'PRODUCE':
      return catProduce;
    default:
      return catOther;
  }
}

