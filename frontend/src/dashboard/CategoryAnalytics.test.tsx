import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { CategoryAnalytics, categoryCounts } from './CategoryAnalytics';
afterEach(cleanup);
it('merges only explicit legacy subsets, preserves totals, and sorts by count', () => {
  const categories = ['BAKERY', 'BAKED_GOODS', 'SNACKS_BAKERY', 'FRUITS', 'VEGETABLES', 'FRUITS_VEGETABLES', 'COOKED', 'PREPARED_MEALS', 'MEALS_THALIS', 'CANNED_FOODS'];
  const rows = categories.map(category => ({ category }));
  const result = categoryCounts(rows);
  expect(result.find(row => row.category === 'SNACKS_BAKERY')?.count).toBe(3);
  expect(result.find(row => row.category === 'FRUITS_VEGETABLES')?.count).toBe(3);
  for (const category of ['COOKED', 'PREPARED_MEALS', 'MEALS_THALIS', 'CANNED_FOODS']) expect(result.find(row => row.category === category)?.count).toBe(1);
  expect(result.reduce((sum, row) => sum + row.count, 0)).toBe(rows.length);
  expect(result.reduce((sum, row) => sum + row.percentage, 0)).toBeCloseTo(100);
  expect(result.map(row => row.count)).toEqual([3, 3, 1, 1, 1, 1]);
});
it('counts donations rather than quantities, retains unknown historical types, and excludes absent categories', () => {
  const donations = [{ category: 'HISTORIC_TYPE', quantity: '20' }, { category: 'HISTORIC_TYPE', quantity: '2' }];
  const result = categoryCounts(donations);
  expect(result).toEqual([{ category: 'HISTORIC_TYPE', name: 'Historic type', count: 2, percentage: 100 }]);
});
it('renders no images or empty category tiles and exposes accurate progress values', () => {
  const { container } = render(<CategoryAnalytics rows={[{ category: 'FRUITS' }, { category: 'VEGETABLES' }]} />);
  expect(container.querySelector('img')).toBeNull();
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  expect(screen.getByText('Fruits & Vegetables')).toBeTruthy();
  expect(screen.getByText('100%')).toBeTruthy();
  expect(screen.getByRole('progressbar').getAttribute('value')).toBe('100');
});
it('uses an honest empty state without invented percentages', () => {
  render(<CategoryAnalytics rows={[]} />);
  expect(screen.getByText('No donation category data yet.')).toBeTruthy();
  expect(screen.queryByRole('progressbar')).toBeNull();
});
