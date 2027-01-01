export function adminRequirementsPath(page: number, search: string, status: string) {
  const query = new URLSearchParams({ source: 'requirements', page: String(page), limit: '20' });
  if (search) query.set('search', search);
  if (status) query.set('status', status);
  return '/v1/admin/requests?' + query.toString();
}
