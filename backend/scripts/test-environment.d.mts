export function assertTestDatabase(value: string | undefined): string;
export function configureTestEnvironment(settings?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
export function assertIsolatedBrowserEnvironment(settings?: NodeJS.ProcessEnv): void;
export function assertIsolatedBrowserServer(settings?: NodeJS.ProcessEnv, request?: typeof fetch): Promise<void>;

export function assertLocalMobileTarget(value: string | undefined): string;
export function configureLocalMobileEnvironment(settings?: NodeJS.ProcessEnv): Promise<NodeJS.ProcessEnv>;
