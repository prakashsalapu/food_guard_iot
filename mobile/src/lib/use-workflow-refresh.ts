import { useCallback, useEffect, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { useAuth } from './auth';
import { useRealtime } from './realtime';
import { subscribeWorkflowRefresh } from './workflow-refresh';

export function useWorkflowRefresh(refresh: () => void, enabled = true) {
  const socket = useRealtime();
  const { user } = useAuth();
  const callback = useRef(refresh);
  useEffect(() => { callback.current = refresh; }, [refresh]);
  const ownerId = user?.id;
  useFocusEffect(useCallback(() => {
    if (!enabled || !socket || !ownerId) return;
    return subscribeWorkflowRefresh(socket, ownerId, () => callback.current());
  }, [enabled, socket, ownerId]));
}
