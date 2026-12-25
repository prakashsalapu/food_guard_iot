import axios from 'axios';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { accountClient } from '../auth/api';
import { useAuth } from '../auth/store';
import { lifecycle } from './lifecycle-diagnostics';

type Kind = 'food' | 'profile';
type Width = 160 | 256 | 640 | 960;
type Entry = { account: string; kind: Kind; id: string; width?: Width; base: string; cacheKey: string; version: string; blob: Blob; url: string; refs: number; retired: boolean; revoked: boolean; grantedAt: number; grantUntil: number; expiryTimer?: ReturnType<typeof setTimeout> };
const entries = new Map<string, Entry>();
const latest = new Map<string, string>();
const live = new Set<Entry>();
const pending = new Map<string, Promise<Entry>>();
const generations = new Map<string, number>();
const maxBytes = 64 * 1024 * 1024;
const maxEntries = 64;
// Match the existing short dashboard freshness window; never persist grants.
const grantDuration = 15000;
let totalBytes = 0;
let sessionGeneration = 0;
let revision = 0;
const listeners = new Set<() => void>();
function publish() { revision++; for (const listener of listeners) listener(); }
function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }

function resourceKey(account: string, kind: Kind, id: string) { return JSON.stringify([account, kind, id]); }
function baseKey(account: string, kind: Kind, id: string, width?: Width) { return JSON.stringify([account, kind, id, width ?? 'original']); }
function validGrant(entry: Entry | undefined): entry is Entry {
  return !!entry && !entry.revoked && Date.now() < entry.grantUntil;
}
function reusableImage(account: string, kind: Kind, id: string, width?: Width): Entry | undefined {
  const base = baseKey(account, kind, id, width);
  const exact = entries.get(latest.get(base) ?? '');
  if (validGrant(exact)) return exact;
  // Image IDs identify the same protected resource; use an authorized rendition
  // while another size loads rather than blanking the image during navigation.
  for (const entry of entries.values()) {
    if (entry.account === account && entry.kind === kind && entry.id === id && validGrant(entry)) return entry;
  }
  return undefined;
}
function renewGrant(entry: Entry) {
  if (entry.expiryTimer) clearTimeout(entry.expiryTimer);
  entry.grantedAt = Date.now(); entry.grantUntil = entry.grantedAt + grantDuration;
  entry.expiryTimer = setTimeout(() => { entry.expiryTimer = undefined; if (!entry.revoked) publish(); }, grantDuration + 1);
}
function revoke(entry: Entry) {
  if (!entry.revoked) { entry.revoked = true; if (entry.expiryTimer) clearTimeout(entry.expiryTimer); live.delete(entry); URL.revokeObjectURL(entry.url); entry.blob = new Blob(); }
}
function remove(entry: Entry, force = false) {
  if (entries.get(entry.cacheKey) === entry) { entries.delete(entry.cacheKey); totalBytes -= entry.blob.size; }
  if (latest.get(entry.base) === entry.cacheKey) latest.delete(entry.base);
  entry.retired = true;
  if (force || entry.refs === 0) revoke(entry);
}
export function clearProtectedImages() {
  sessionGeneration++;
  for (const entry of live) remove(entry, true);
  pending.clear(); generations.clear();
  publish();
}
export function invalidateProtectedImages(kind: Kind, id?: string) {
  const account = useAuth.getState().user?.id;
  if (!account) return;
  for (const entry of live) if (entry.account === account && entry.kind === kind && (!id || entry.id === id)) remove(entry, true);
  // Invalidate pending work too, including requests for versions not yet cached.
  for (const key of pending.keys()) {
    const [owner, type, resource] = JSON.parse(key) as [string, Kind, string];
    if (owner === account && type === kind && (!id || resource === id)) {
      const scope = resourceKey(owner, type, resource);
      generations.set(scope, (generations.get(scope) ?? 0) + 1);
      pending.delete(key);
    }
  }
  publish();
}
const unsubscribeAuth = useAuth.subscribe((state, previous) => {
  if (state.user?.id !== previous.user?.id || (!!previous.accessToken && !state.accessToken) ||
    (state.user && previous.user && (state.user.role !== previous.user.role || state.user.approval !== previous.user.approval ||
      state.user.verified !== previous.user.verified || (state.user.operational === false && previous.user.operational !== false) ||
      (state.user.policyAccepted === false && previous.user.policyAccepted !== false)))) clearProtectedImages();
});
// A changed custom-hook signature cannot safely reuse mounted React hook state.
// Reload the development page instead of retaining an incompatible Fast Refresh tree.
if (import.meta.hot) {
  import.meta.hot.dispose(() => { unsubscribeAuth(); clearProtectedImages(); });
  import.meta.hot.accept(() => { lifecycle('protected-image-hot-reload'); window.location.reload(); });
}

async function requestImage(account: string, kind: Kind, id: string, width?: Width): Promise<Entry> {
  const base = baseKey(account, kind, id, width);
  const existing = pending.get(base);
  if (existing) return existing;
  const session = sessionGeneration;
  const scope = resourceKey(account, kind, id);
  const generation = generations.get(scope) ?? 0;
  const work = (async () => {
    const cached = entries.get(latest.get(base) ?? '');
    lifecycle('image-cache', { source: cached ? 'revalidate' : 'miss' });
    const path = kind === 'food' ? `/photos/${id}` : id === 'self' ? '/me/profile/image' : `/admin/users/${id}/profile-image`;
    try {
      let response = await accountClient.get<Blob>(path, { responseType: 'blob', params: width ? { width } : undefined,
        headers: cached ? { 'If-None-Match': cached.version } : undefined,
        validateStatus: status => status === 304 || (status >= 200 && status < 300) });
      if (session !== sessionGeneration || account !== useAuth.getState().user?.id || generation !== (generations.get(scope) ?? 0)) throw new Error('Image access changed.');
      if (response.status === 304 && (!cached || entries.get(cached.cacheKey) !== cached || cached.revoked)) {
        response = await accountClient.get<Blob>(path, { responseType: 'blob', params: width ? { width } : undefined });
        if (session !== sessionGeneration || account !== useAuth.getState().user?.id || generation !== (generations.get(scope) ?? 0)) throw new Error('Image access changed.');
      }
      if (response.status === 304) {
        if (!cached || entries.get(cached.cacheKey) !== cached || cached.revoked) throw new Error('Cached image is unavailable.');
        entries.delete(cached.cacheKey); entries.set(cached.cacheKey, cached);
        renewGrant(cached); publish(); lifecycle('image-cache', { source: 'not-modified' });
        return cached;
      }
      const version = String(response.headers.etag ?? '');
      if (!(response.data instanceof Blob) || !response.data.size) throw new Error('Image is unavailable.');
      if (cached && version && version === cached.version && !cached.revoked) {
        entries.delete(cached.cacheKey); entries.set(cached.cacheKey, cached);
        renewGrant(cached); publish();
        return cached;
      }
      if (cached) remove(cached, true);
      const entry: Entry = { account, kind, id, width, base, cacheKey: JSON.stringify([base, version]), version, blob: response.data, url: URL.createObjectURL(response.data), refs: 1, retired: false, revoked: false, grantedAt: 0, grantUntil: 0 };
      renewGrant(entry);
      live.add(entry);
      // Allow a just-resolved image to mount before an LRU eviction can revoke it.
      setTimeout(() => { entry.refs--; if (entry.retired && entry.refs === 0) revoke(entry); }, 1000);
      // Old servers may omit an ETag; display their response but never reuse it.
      if (!version) { entry.retired = true; return entry; }
      entries.set(entry.cacheKey, entry); latest.set(base, entry.cacheKey); totalBytes += entry.blob.size;
      while (entries.size > maxEntries || totalBytes > maxBytes) remove(entries.values().next().value!);
      return entry;
    } catch (error) {
      if (session === sessionGeneration && generation === (generations.get(scope) ?? 0) && account === useAuth.getState().user?.id && axios.isAxiosError(error) && [401, 403, 404].includes(error.response?.status ?? 0)) invalidateProtectedImages(kind, id);
      throw error;
    }
  })();
  pending.set(base, work);
  try { return await work; } finally { if (pending.get(base) === work) pending.delete(base); }
}

export function useProtectedImage(kind: Kind, id: string, width?: Width, enabled = true) {
  const account = useAuth(state => state.user?.id);
  const hasToken = useAuth(state => !!state.accessToken);
  const client = useQueryClient();
  useSyncExternalStore(subscribe, () => revision, () => 0);
  const key = kind === 'food' ? ['private', 'food', 'photo', id, width ?? 'original', account] : ['private', 'profile-image', id, width ?? 'original', account];
  const candidate = account && hasToken ? reusableImage(account, kind, id, width) : undefined;
  const initialCacheHit = useRef(!!candidate && enabled);
  useEffect(() => { if (initialCacheHit.current) lifecycle('image-cache', { source: 'memory' }); }, []);
  const query = useQuery({ queryKey: key, enabled: enabled && !!account && hasToken, queryFn: () => {
    const state = client.getQueryState(key);
    const cached = account && !state?.data && !state?.error && !state?.isInvalidated ? reusableImage(account, kind, id, width) : undefined;
    if (cached && cached.width === width) { lifecycle('image-cache', { source: 'memory' }); return Promise.resolve(cached); }
    return requestImage(account!, kind, id, width);
  }, gcTime: 0, staleTime: grantDuration,
    initialData: () => candidate, initialDataUpdatedAt: () => candidate && candidate.width === width ? candidate.grantedAt : 0,
    placeholderData: () => candidate,
    refetchOnMount: true, refetchOnWindowFocus: true, refetchOnReconnect: true,
    // Allow slow authorization checks to finish before the grant expires.
    refetchInterval: q => q.state.status === 'error' || !q.state.data ? false : Math.max(1000, q.state.data.grantUntil - Date.now() - 7000) });
  const entry = enabled && hasToken && account && query.data?.account === account && validGrant(query.data) ? query.data : undefined;
  useEffect(() => {
    if (!entry) return;
    entry.refs++;
    return () => { entry.refs--; if (entry.retired && entry.refs === 0) revoke(entry); };
  }, [entry]);
  return { ...query, imageUrl: entry?.url };
}
