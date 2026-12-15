import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { accountClient } from './api';

export function ProfileAvatar({ name, imageUrl, userId, className }: { name: string; imageUrl?: string | null; userId?: string; className: string }) {
  const [url, setUrl] = useState<string>();
  const image = useQuery({ queryKey: ['private', 'profile-image', userId ?? 'self'], enabled: !!imageUrl, queryFn: async () => (await accountClient.get<Blob>(userId ? `/admin/users/${userId}/profile-image` : '/me/profile/image', { responseType: 'blob' })).data });
  useEffect(() => { if (!image.data || !imageUrl) { setUrl(undefined); return; } const objectUrl = URL.createObjectURL(image.data); setUrl(objectUrl); return () => URL.revokeObjectURL(objectUrl); }, [image.data, imageUrl]);
  const initials = name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'U';
  return <span className={className} aria-hidden="true">{url && imageUrl ? <img src={url} alt="" /> : initials}</span>;
}
