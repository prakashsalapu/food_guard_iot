let publishedId: string | undefined;

export function rememberPublishedDonation(id: string) { publishedId = id; }
export function consumePublishedDonation(id: string) {
  if (publishedId !== id) return false;
  publishedId = undefined;
  return true;
}
