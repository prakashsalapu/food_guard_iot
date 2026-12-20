import { useProtectedImage } from '../lib/protected-image';

export function ProfileAvatar({ name, imageUrl, userId, className }: { name: string; imageUrl?: string | null; userId?: string; className: string }) {
  const width = typeof window !== 'undefined' && window.devicePixelRatio > 2 ? 256 : 160;
  const image = useProtectedImage('profile', userId ?? 'self', width, !!imageUrl);
  const initials = name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'U';
  return <span className={className} aria-hidden="true">{image.imageUrl && imageUrl ? <img src={image.imageUrl} alt="" decoding="async" /> : initials}</span>;
}
