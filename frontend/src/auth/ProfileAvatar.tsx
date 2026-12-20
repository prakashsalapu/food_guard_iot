import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { accountClient } from './api';
import { usableData } from '../lib/query-client';

export function ProfileAvatar({ name, imageUrl, userId, className }: { name: string; imageUrl?: string | null; userId?: string; className: string }) {
  const [url, setUrl] = useState<string>();
  const image = useQuery({ queryKey: ['private', 'profile-image', userId ?? 'self'], enabled: !!imageUrl, queryFn: async () => (await accountClient.get<Blob>(userId ? `/admin/users/${userId}/profile-image` : '/me/profile/image', { responseType: 'blob' })).data });
  const data = usableData(image);
  useEffect(() => { if (!data || !imageUrl) { setUrl(undefined); return; } const objectUrl = URL.createObjectURL(data); setUrl(objectUrl); return () => URL.revokeObjectURL(objectUrl); }, [data, imageUrl]);
  const initials = name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'U';
  return <span className={className} aria-hidden="true">{url && imageUrl && data ? <img src={url} alt="" /> : initials}</span>;
}
