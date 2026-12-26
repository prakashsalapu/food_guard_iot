import { useEffect, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import axios from 'axios';
import { Link } from 'react-router-dom';
import {
  Button,
  ErrorState,
  Pagination,
  Skeleton,
} from '../components/ui/foundation';
import { apiError } from '../auth/api';
import { useProtectedImage } from '../lib/protected-image';
import { localTime, refreshFood, type Page } from './api';

export function Failure({
  error,
  retry,
}: {
  error: unknown;
  retry?: () => unknown;
}) {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  return (
    <>
      <ErrorState
        message={
          status === 403
            ? 'Access denied. This record may no longer be available to your account.'
            : apiError(error).message
        }
        retry={retry}
      />
      {status === 403 && <Link to="/unauthorized">View account access</Link>}
    </>
  );
}
export function usePages<T>(
  key: readonly unknown[],
  load: (cursor?: string) => Promise<Page<T>>,
  refetchInterval?: number,
) {
  return useInfiniteQuery({
    queryKey: key,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => load(pageParam),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval,
  });
}
export function More({
  more,
  busy,
  next,
}: {
  more: boolean;
  busy: boolean;
  next: () => void;
}) {
  return more ? (
    <Pagination>
      <Button variant="secondary" disabled={busy} onClick={next}>
        {busy ? 'Loading…' : 'Load more'}
      </Button>
    </Pagination>
  ) : null;
}
export function useConnection() {
  const [ready, setReady] = useState(navigator.onLine);
  useEffect(() => {
    let active = true;
    const offline = () => setReady(false);
    const online = async () => {
      await refreshFood();
      if (active) setReady(navigator.onLine);
    };
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    return () => {
      active = false;
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
    };
  }, []);
  return ready;
}
export function ConnectionNotice({
  ready,
  updated,
}: {
  ready: boolean;
  updated?: number;
}) {
  return ready ? null : (
    <p role="status">
      Offline or reconnecting.{' '}
      {updated
        ? 'Last updated ' + localTime(new Date(updated).toISOString()) + '. '
        : ''}
      Changes require a connection.
    </p>
  );
}
export function useBlobUrl(blob?: Blob) {
  const [current, setCurrent] = useState<{ blob: Blob; url: string }>();
  useEffect(() => {
    if (!blob) {
      setCurrent(undefined);
      return;
    }
    const next = URL.createObjectURL(blob);
    setCurrent({ blob, url: next });
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return current && current.blob === blob ? current.url : '';
}
export function NoFoodPhoto() {
  return <div className="food-photo-placeholder"><svg viewBox="0 0 128 82" aria-hidden="true"><ellipse cx="64" cy="45" rx="59" ry="36" fill="var(--food-placeholder-icon-bg, #e6ece1)"/><g fill="none" stroke="var(--food-placeholder-icon-stroke, #a3b29c)" strokeWidth="2.5" strokeLinecap="round"><path d="M30 57a34 34 0 0 1 68 0H30ZM64 23v-6m-5 0h10M24 63h80M35 68h58M49 10c-3-4-3-6 0-9M76 10c-3-4-3-6 0-9M12 25h8m-4-4v8m92-4h8m-4-4v8"/></g></svg><span>Food photo not provided</span></div>;
}
export function PrivatePhoto({ id, allowRetry = true, enabled = true, width }: { id: string; allowRetry?: boolean; enabled?: boolean; width?: 160 | 256 | 640 | 960 }) {
  const q = useProtectedImage('food', id, width, enabled);
  if (q.isError && !q.imageUrl) return <div className="food-photo-unavailable" role="status"><span>Food photo unavailable</span>{allowRetry && <button type="button" onClick={() => void q.refetch()}>Retry image</button>}</div>;
  return q.imageUrl ? (
    <img className="food-photo" alt="Donor-provided food photo" src={q.imageUrl} decoding="async" />
  ) : (
    <Skeleton label="Loading donation photo" />
  );
}
