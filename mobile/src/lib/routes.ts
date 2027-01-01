// Expo Router exposes an index screen at its parent directory's URL.
export const orphanageHome = '/orphanage';
export const volunteerHome = '/volunteer';

export function donorTabSelected(url: string, path: string, view?: string) {
  const [pathname, query] = url.split('?');
  if (path !== pathname) return false;
  return !query || new URLSearchParams(query).get('view') === view;
}

export function mergeNotificationPages<T extends { id: string }>(first: T[], additional: T[]) {
  const seen = new Set<string>();
  return [...first, ...additional].filter(item => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}
