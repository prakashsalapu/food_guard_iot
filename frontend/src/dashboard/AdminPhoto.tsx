import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { accountClient, apiError } from '../auth/api';

export function AdminPhoto({ id }: { id: string }) {
  const [url, setUrl] = useState<string>();
  const photo = useQuery({ queryKey: ['private', 'admin-photo', id], queryFn: async () => (await accountClient.get<Blob>(`/photos/${id}`, { responseType: 'blob' })).data });
  useEffect(() => {
    if (!photo.data) return;
    const objectUrl = URL.createObjectURL(photo.data);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [photo.data]);
  if (photo.isPending) return <p role="status">Loading food image…</p>;
  if (photo.isError) return <p role="alert">Image unavailable: {apiError(photo.error).message}</p>;
  return url ? <img className="fg-admin-photo" src={url} alt="Food donation" /> : null;
}
