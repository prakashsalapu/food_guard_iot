export type ReservationResult = { requestId: string; deliveryId: string };
type Request = <T>(path: string, options?: RequestInit) => Promise<T>;
type Row = { id: string; donationId: string; deliveryId: string; status: string };
type Page = { data: Row[]; nextCursor: string | null };

export async function withReservationDeadline<T>(run: (signal: AbortSignal) => Promise<T>, milliseconds: number): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([run(controller.signal), new Promise<never>((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new Error('Reservation request timed out.')); }, milliseconds);
    })]);
  } finally { if (timer) clearTimeout(timer); }
}

export async function findReservation(request: Request, donationId: string, milliseconds = 10000): Promise<ReservationResult | undefined> {
  return withReservationDeadline(async signal => {
    let cursor: string | null = null;
    for (let pageNumber = 0; pageNumber < 10; pageNumber++) {
      const query = '/v1/requests?limit=100&status=ACCEPTED' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
      const page: Page = await request<Page>(query, { signal });
      const found = page.data.find(row => row.donationId === donationId && row.status === 'ACCEPTED');
      if (found) return { requestId: found.id, deliveryId: found.deliveryId };
      cursor = page.nextCursor;
      if (!cursor) return undefined;
    }
    throw new Error('Could not check all reservations.');
  }, milliseconds);
}
