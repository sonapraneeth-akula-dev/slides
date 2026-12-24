import { existsSync } from 'node:fs';
import { chromium, defineConfig } from '@playwright/test';

const systemCandidates = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

function resolveExecutablePath(): string | undefined {
  try {
    const bundled = chromium.executablePath();
    if (bundled && existsSync(bundled)) return undefined;
  } catch { /* fallback to system browser */ }
  return systemCandidates.find(candidate => existsSync(candidate));
}

const fallbackExecutable = resolveExecutablePath();

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  use: {
    browserName: 'chromium',
    headless: true,
    ...(fallbackExecutable ? { launchOptions: { executablePath: fallbackExecutable } } : {}),
  },
});
