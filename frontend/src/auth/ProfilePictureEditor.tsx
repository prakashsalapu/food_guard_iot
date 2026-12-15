import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { accountClient, apiError } from './api';
import { queryClient } from '../lib/query-client';
import { ProfileAvatar } from './ProfileAvatar';
import type { Profile } from './contracts';

export function ProfilePictureEditor({ profile }: { profile: Profile }) {
  const [source, setSource] = useState<string>();
  const [zoom, setZoom] = useState(1);
  const [x, setX] = useState(50);
  const [y, setY] = useState(50);
  const [message, setMessage] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const image = useRef<HTMLImageElement | undefined>(undefined);
  useEffect(() => { if (!source) return; const loaded = new Image(); loaded.onload = () => { image.current = loaded; draw(); }; loaded.src = source; return () => { image.current = undefined; }; }, [source]);
  useEffect(() => { draw(); }, [zoom, x, y]);
  function draw() {
    const target = canvas.current; const img = image.current;
    if (!target || !img) return;
    const side = Math.min(img.naturalWidth, img.naturalHeight) / zoom;
    const left = (img.naturalWidth - side) * x / 100;
    const top = (img.naturalHeight - side) * y / 100;
    target.getContext('2d')?.drawImage(img, left, top, side, side, 0, 0, 512, 512);
  }
  const mutation = useMutation({ mutationFn: async (remove: boolean) => {
    if (remove) return (await accountClient.delete('/me/profile/image')).data.data;
    const blob = await new Promise<Blob>((resolve, reject) => canvas.current?.toBlob(result => result ? resolve(result) : reject(new Error('Unable to process image.')), 'image/jpeg', 0.85));
    const form = new FormData(); form.append('image', blob, 'profile.jpg');
    return (await accountClient.post('/me/profile/image', form)).data.data;
  }, onSuccess: async updated => { queryClient.setQueryData(['private', 'profile'], updated); await queryClient.invalidateQueries({ queryKey: ['private', 'profile-image'] }); setSource(undefined); setMessage('Profile picture updated.'); }, onError: error => setMessage(apiError(error).message) });
  return <section className="fg-picture-editor"><h2>Profile picture</h2><ProfileAvatar className="fg-profile-avatar" name={profile.displayName} imageUrl={profile.imageUrl} />
    <label className="fg-picture-file">Choose image<input type="file" accept="image/jpeg,image/png,image/webp" onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (!file) return; if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) { setMessage('Choose a JPEG, PNG or WebP image up to 5 MB.'); return; } const reader = new FileReader(); reader.onload = () => { setSource(String(reader.result)); setZoom(1); setX(50); setY(50); setMessage(''); }; reader.onerror = () => setMessage('Image could not be read.'); reader.readAsDataURL(file); }} /></label>
    {source && <div className="fg-picture-crop"><canvas ref={canvas} width={512} height={512} aria-label="Square crop preview" /><label>Zoom<input type="range" min="1" max="3" step="0.05" value={zoom} onChange={event => setZoom(Number(event.target.value))} /></label><label>Horizontal position<input type="range" min="0" max="100" value={x} onChange={event => setX(Number(event.target.value))} /></label><label>Vertical position<input type="range" min="0" max="100" value={y} onChange={event => setY(Number(event.target.value))} /></label><div className="action-row"><button type="button" className="primary-button" disabled={mutation.isPending} onClick={() => mutation.mutate(false)}>Upload picture</button><button type="button" className="secondary-button" onClick={() => setSource(undefined)}>Cancel crop</button></div></div>}
    {profile.imageUrl && <button type="button" className="secondary-button" disabled={mutation.isPending} onClick={() => mutation.mutate(true)}>Remove picture</button>}{message && <p role="status">{message}</p>}
  </section>;
}

