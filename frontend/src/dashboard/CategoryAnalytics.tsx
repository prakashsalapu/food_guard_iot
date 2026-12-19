import { label } from '../food/api';
import './category-analytics.css';
// These legacy categories are explicit subsets of the newer combined categories.
// Broad prepared/cooked meals and canned foods have no unambiguous modern mapping.
const aliases: Record<string, string> = {
  BAKERY: 'SNACKS_BAKERY', BAKED_GOODS: 'SNACKS_BAKERY', SNACKS: 'SNACKS_BAKERY',
  PRODUCE: 'FRUITS_VEGETABLES', FRUITS: 'FRUITS_VEGETABLES', VEGETABLES: 'FRUITS_VEGETABLES',
  DAIRY: 'DAIRY_BEVERAGES', BEVERAGES: 'DAIRY_BEVERAGES', GRAINS: 'GRAINS_GROCERIES',
};
export function categoryCounts(rows: readonly { category: string; count?: number }[]) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const category = aliases[row.category] ?? row.category;
    counts.set(category, (counts.get(category) ?? 0) + (row.count ?? 1));
  }
  return [...counts].map(([category, count]) => ({ category, name: category === 'COOKED' ? 'Cooked meals' : category === 'FRUITS_VEGETABLES' ? 'Fruits & Vegetables' : label(category), count, percentage: count / rows.reduce((sum, row) => sum + (row.count ?? 1), 0) * 100 }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
export function CategoryAnalytics({ rows }: { rows: readonly { category: string; count?: number }[] }) {
  const data = categoryCounts(rows);
  const total = rows.reduce((sum, row) => sum + (row.count ?? 1), 0);
  if (!data.length) return <p className="fg-category-analytics-empty">No donation category data yet.</p>;
  return <div className="fg-category-analytics">
    <p className="fg-category-analytics-total">{total.toLocaleString()} donation{total === 1 ? '' : 's'} across {data.length} categor{data.length === 1 ? 'y' : 'ies'}</p>
    <ul aria-label="Donation categories" tabIndex={0}>{data.map(row => <li key={row.category}>
      <div className="fg-category-analytics-label"><span>{row.name}</span><span><strong>{row.count.toLocaleString()}</strong><span className="fg-category-analytics-percent">{row.percentage.toLocaleString(undefined, { maximumFractionDigits: 1 })}%</span></span></div>
      <progress max={100} value={row.percentage} aria-label={`${row.name}: ${row.count} donations`} />
    </li>)}</ul>
  </div>;
}
