export const isolatedBrowserProbe: Readonly<{ path: string; header: string; value: string }>;
export function assertIsolatedBrowserEnvironment(): void;
export function assertIsolatedBrowserServer(): Promise<void>;
