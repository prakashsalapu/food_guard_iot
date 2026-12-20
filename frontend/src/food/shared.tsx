import { useEffect, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { Link } from 'react-router-dom';
import {
  Button,
  ErrorState,
  Pagination,
  Skeleton,
} from '../components/ui/foundation';
import { apiError } from '../auth/api';
import { usableData } from '../lib/query-client';
import { foodApi, localTime, refreshFood, type Page } from './api';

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
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!blob) {
      setUrl('');
      return;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}
export function PrivatePhoto({ id, allowRetry = true }: { id: string; allowRetry?: boolean }) {
  const q = useQuery({
    queryKey: ['private', 'food', 'photo', id],
    queryFn: () => foodApi.photo(id),
    gcTime: 0,
  });
  const data = usableData(q);
  const url = useBlobUrl(data);
  if (q.isError && !data) return <div className="food-photo-unavailable" role="status"><span>Food photo unavailable</span>{allowRetry && <button type="button" onClick={() => void q.refetch()}>Retry image</button>}</div>;
  return url && data ? (
    <><img className="food-photo" alt="Donor-provided food photo" src={url} />{q.isError && <span role="status">Photo refresh failed.</span>}</>
  ) : (
    <Skeleton label="Loading donation photo" />
  );
}
