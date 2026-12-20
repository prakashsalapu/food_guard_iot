import { apiError } from '../auth/api';
import { useProtectedImage } from '../lib/protected-image';

export function AdminPhoto({ id }: { id: string }) {
  const photo = useProtectedImage('food', id);
  if (photo.isPending) return <p role="status">Loading food image…</p>;
  if (photo.isError) return <p role="alert">Image unavailable: {apiError(photo.error).message}</p>;
  return photo.imageUrl ? <img className="fg-admin-photo" src={photo.imageUrl} alt="Food donation" decoding="async" /> : null;
}
