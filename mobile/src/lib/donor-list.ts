export function donorDonationPath(filters: { search: string; status: string; category: string }) {
  const query = new URLSearchParams({ limit: '12' });
  if (filters.search.trim()) query.set('search', filters.search.trim());
  if (filters.status) query.set('status', filters.status);
  if (filters.category) query.set('category', filters.category);
  return '/v1/donations?' + query.toString();
}
