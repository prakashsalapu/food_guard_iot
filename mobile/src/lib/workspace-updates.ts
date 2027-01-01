import { createContext, useContext } from 'react';
type WorkspaceUpdates = { refreshInbox: () => void; refreshProfile: (imageChange?: 'updated' | 'removed') => void; sharedAvatar: boolean; avatar?: string; avatarError?: string; profileName?: string };
export const WorkspaceUpdatesContext = createContext<WorkspaceUpdates>({ refreshInbox: () => {}, refreshProfile: () => {}, sharedAvatar: false });
export const useWorkspaceUpdates = () => useContext(WorkspaceUpdatesContext);
