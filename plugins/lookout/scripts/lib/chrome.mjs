import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Cdp } from './cdp.mjs';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Tarayıcı hiç açılamadı: ekranlara bakılamaz ama loglara bakılır. */
export class BrowserError extends Error {}

export function findChrome(configured) {
  const env = process.env;
  const candidates = [
    configured,
    env.CHROME_PATH,
    ...(process.platform === 'darwin'
      ? [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          `${env.HOME}/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`,
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          '/Applications/Chromium.app/Contents/MacOS/Chromium',
        ]
      : process.platform === 'win32'
        ? [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA]
            .filter(Boolean)
            .flatMap((d) => [
              join(d, 'Google/Chrome/Application/chrome.exe'),
              join(d, 'Microsoft/Edge/Application/msedge.exe'),
            ])
        : [
            '/usr/bin/google-chrome',
            '/usr/bin/google-chrome-stable',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
            '/usr/bin/microsoft-edge',
            '/snap/bin/chromium',
          ]),
  ].filter(Boolean);
  const found = candidates.find((p) => existsSync(p));
  if (!found) {
    throw new BrowserError('Chrome ya da Edge bulunamadı. Kur ya da CHROME_PATH ortam değişkeniyle yolunu ver.');
  }
  return found;
}

export async function launch({ chromePath, profileDir, headless = true, viewport, extraArgs = [], ignoreHttpsErrors }) {
  mkdirSync(profileDir, { recursive: true, mode: 0o700 });
  const portFile = join(profileDir, 'DevToolsActivePort');
  rmSync(portFile, { force: true });

  const args = [
    ...(headless ? ['--headless=new'] : []),
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    `--window-size=${viewport.width},${viewport.height}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--disable-extensions',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-back-forward-cache',
    '--disable-features=SpareRendererForSitePerProcess,CalculateNativeWinOcclusion',
    '--password-store=basic',
    '--use-mock-keychain',
    ...(ignoreHttpsErrors ? ['--ignore-certificate-errors'] : []),
    ...extraArgs,
    'about:blank',
  ];
  const proc = spawn(findChrome(chromePath), args, { stdio: 'ignore' });
  let exited = false;
  proc.on('exit', () => (exited = true));
  proc.on('error', () => (exited = true));

  let wsUrl;
  for (let i = 0; i < 600 && !wsUrl; i++) {
    if (exited) break;
    if (existsSync(portFile)) {
      const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
      if (port && path) wsUrl = `ws://127.0.0.1:${port}${path}`;
    }
    if (!wsUrl) await sleep(100);
  }
  if (!wsUrl) {
    proc.kill();
    throw new BrowserError('Chrome açılamadı. Aynı proje için başka bir lookout taraması açık olabilir; onu kapatıp tekrar dene.');
  }

  const cdp = await Cdp.connect(wsUrl).catch((e) => {
    proc.kill('SIGKILL');
    throw new BrowserError(e.message);
  });
  // Detay düğmesi dosya indirebilir; taranan sistemden bilgisayara dosya inmesin.
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {});
  return {
    cdp,
    get exited() { return exited; },
    async close() {
      await cdp.send('Browser.close', {}, undefined, 3000).catch(() => {});
      cdp.close();
      for (let i = 0; i < 30 && !exited; i++) await sleep(100);
      if (!exited) proc.kill('SIGKILL');
    },
  };
}
