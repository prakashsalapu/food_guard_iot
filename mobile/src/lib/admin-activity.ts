export function hasNextActivityPage(page: number, limit: number, total: number) {
  return Number.isInteger(page) && page > 0 && Number.isInteger(limit) && limit > 0 && Number.isInteger(total) && total >= 0 && page * limit < total;
}
