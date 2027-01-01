type PhotoFile = { size: number; bytes: () => Promise<Uint8Array> };

// Expo fetch accepts byte-producing files; React Native's { uri } part is unsupported.
export function photoPart(uri: string, name: string, type: string, open: (uri: string) => PhotoFile): Blob {
  const file = open(uri);
  return { name, type, bytes: async () => {
    if (!Number.isFinite(file.size) || file.size <= 0 || file.size > 5 * 1024 * 1024) throw new Error('Choose an image up to 5 MiB.');
    const bytes = await file.bytes();
    if (!bytes.length || bytes.length > 5 * 1024 * 1024) throw new Error('Choose an image up to 5 MiB.');
    return bytes;
  } } as unknown as Blob;
}
