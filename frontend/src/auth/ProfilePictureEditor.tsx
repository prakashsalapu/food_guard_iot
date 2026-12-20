import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { accountClient, apiError } from './api';
import { queryClient } from '../lib/query-client';
import { invalidateProtectedImages } from '../lib/protected-image';
import { ProfileAvatar } from './ProfileAvatar';
import type { Profile } from './contracts';

export function ProfilePictureEditor({ profile }: { profile: Profile }) {
  const [source, setSource] = useState<string>();
  const [zoom, setZoom] = useState(1);
  const [x, setX] = useState(50);
  const [y, setY] = useState(50);
  const [message, setMessage] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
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
    setMessage('');
    setUploadProgress(0);
    if (remove) return (await accountClient.delete('/me/profile/image')).data.data;
    const blob = await new Promise<Blob>((resolve, reject) => canvas.current?.toBlob(result => result ? resolve(result) : reject(new Error('Unable to process image.')), 'image/jpeg', 0.85));
    const form = new FormData(); form.append('image', blob, 'profile.jpg');
    return (await accountClient.post('/me/profile/image', form, { onUploadProgress: event => {
      if (event.total) setUploadProgress(Math.round(event.loaded * 100 / event.total));
    } })).data.data;
  }, onSuccess: async updated => { invalidateProtectedImages('profile'); queryClient.setQueryData(['private', 'profile'], updated); await queryClient.invalidateQueries({ queryKey: ['private', 'profile-image'] }); setSource(undefined); setMessage('Profile picture updated.'); }, onError: error => setMessage(apiError(error).message) });
  const hasError = !!message && message !== 'Profile picture updated.';
  return <section className="fg-picture-editor" aria-label="Profile picture" aria-busy={mutation.isPending}>
    <div className="fg-picture-row">
      {source ? <span className="fg-profile-avatar fg-picture-avatar"><img src={source} alt="Selected profile photo" /></span> : <ProfileAvatar className="fg-profile-avatar fg-picture-avatar" name={profile.displayName} imageUrl={profile.imageUrl} />}
      <div className="fg-picture-controls">
        <div className="fg-picture-actions">
          <button type="button" className="fg-picture-change" disabled={mutation.isPending} onClick={() => fileInput.current?.click()}><Upload size={16} aria-hidden="true" />Change photo</button>
          {profile.imageUrl && <button type="button" className="fg-picture-remove" disabled={mutation.isPending} onClick={() => mutation.mutate(true)}>Remove</button>}
        </div>
        <p className="fg-picture-hint">JPEG, PNG, GIF or WebP · Max 5 MiB</p>
      </div>
    </div>
    <input ref={fileInput} hidden type="file" aria-label="Choose profile photo" accept="image/jpeg,image/png,image/webp,image/gif" disabled={mutation.isPending} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (!file) return; if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type) || file.size > 5 * 1024 * 1024) { setMessage('Choose a JPEG, PNG, GIF or WebP image up to 5 MB.'); return; } const reader = new FileReader(); reader.onload = () => { setSource(String(reader.result)); setZoom(1); setX(50); setY(50); setMessage(''); }; reader.onerror = () => setMessage('Image could not be read.'); reader.readAsDataURL(file); }} />
    {source && <div className="fg-picture-crop"><canvas ref={canvas} width={512} height={512} aria-label="Square crop preview" /><label>Zoom<input type="range" min="1" max="3" step="0.05" value={zoom} disabled={mutation.isPending} onChange={event => setZoom(Number(event.target.value))} /></label><label>Horizontal position<input type="range" min="0" max="100" value={x} disabled={mutation.isPending} onChange={event => setX(Number(event.target.value))} /></label><label>Vertical position<input type="range" min="0" max="100" value={y} disabled={mutation.isPending} onChange={event => setY(Number(event.target.value))} /></label><div className="action-row"><button type="button" className="primary-button" disabled={mutation.isPending} onClick={() => mutation.mutate(false)}>{mutation.isPending ? 'Uploading…' : 'Upload picture'}</button><button type="button" className="secondary-button" disabled={mutation.isPending} onClick={() => setSource(undefined)}>Cancel crop</button></div></div>}
    {mutation.isPending && <div className="fg-picture-progress" role="status">{mutation.variables ? 'Removing photo…' : <><progress max={100} value={uploadProgress} aria-label="Photo upload progress" /><span>{uploadProgress < 100 ? `Uploading ${uploadProgress}%` : 'Processing photo…'}</span></>}</div>}
    {message && <p className={`fg-picture-message${hasError ? ' fg-picture-error' : ''}`} role={hasError ? 'alert' : 'status'}>{message}</p>}
  </section>;
}

