import process from 'node:process';

export const isolatedBrowserProbe = Object.freeze({
  path: '/api/v1/__fixture/browser-isolation',
  header: 'x-foodguard-browser-fixture',
  value: 'isolated-schema',
});

export function assertIsolatedBrowserEnvironment() {
  if (process.env.FG_BROWSER_TEST !== 'yes') {
    throw new Error('Set FG_BROWSER_TEST=yes only for the isolated browser fixture.');
  }
}

export async function assertIsolatedBrowserServer() {
  const { path, header, value } = isolatedBrowserProbe;
  const errorMessage = 'The verified isolated browser fixture is required on localhost:5084. Start backend/scripts/verify-frontend-auth.ts.';
  let response;
  try {
    response = await globalThis.fetch(`http://localhost:5084${path}`, {
      redirect: 'error',
      signal: globalThis.AbortSignal.timeout(3000),
    });
  } catch {
    throw new Error(errorMessage);
  }

  if (response.status !== 204 || response.headers.get(header) !== value) {
    await response.body?.cancel();
    throw new Error(errorMessage);
  }
}
