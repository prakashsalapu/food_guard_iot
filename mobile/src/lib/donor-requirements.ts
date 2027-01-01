export type Requirement = { id: string; category: string; quantity: string; unit: string; description: string; urgent: boolean; status: string; requiredBy: string; orphanageName?: string; distanceM?: number | null; address: string | null; reservationId: string | null; isMine: boolean };

export async function discoverRequirements(request: <T>(path: string) => Promise<T>): Promise<Requirement[]> {
  let cursor: string | null = null;
  const data: Requirement[] = [];
  do {
    const page: { data: Requirement[]; nextCursor: string | null } = await request('/v1/food-requirements?status=PENDING&sort=priority' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
    data.push(...page.data);
    cursor = page.nextCursor;
  } while (cursor);
  return data.sort((a, b) => Number(b.urgent) - Number(a.urgent) || (a.distanceM ?? Infinity) - (b.distanceM ?? Infinity));
}
