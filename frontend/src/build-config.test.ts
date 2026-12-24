// @vitest-environment node
import { fileURLToPath, URL } from 'node:url';
import ts from 'typescript';
import { expect, test } from 'vitest';

function getProjectFiles(configName: string) {
  const configPath = fileURLToPath(new URL(`../${configName}`, import.meta.url));
  const frontendPath = fileURLToPath(new URL('../', import.meta.url));
  const { config, error } = ts.readConfigFile(configPath, ts.sys.readFile);
  expect(error).toBeUndefined();
  const project = ts.parseJsonConfigFileContent(config, ts.sys, frontendPath);
  expect(project.errors).toEqual([]);
  return project.fileNames;
}

test('production typechecking excludes Playwright configuration and tests', () => {
  const browserFiles = getProjectFiles('tsconfig.playwright.json');
  expect(browserFiles.some((file) => file.endsWith('/playwright.config.ts'))).toBe(true);
  expect(browserFiles.some((file) => file.endsWith('/tests/verify-isolated-server.ts'))).toBe(true);

  const productionFiles = getProjectFiles('tsconfig.json');
  const sharedFiles = productionFiles.filter((file) => browserFiles.includes(file));
  expect(sharedFiles.map((file) => file.split('/').at(-1))).toEqual(['vite-env.d.ts']);
});
