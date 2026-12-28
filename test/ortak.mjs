// Uçtan uca testlerin ortak kurulumu: örnek uygulamayı açar, geçici bir proje klasöründe taramayı çalıştırır.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './ornek-uygulama/server.mjs';

const RUN = join(import.meta.dirname, '../plugins/lookout/scripts/run.mjs');
export const truth = JSON.parse(readFileSync(join(import.meta.dirname, 'ornek-uygulama/beklenen.json'), 'utf8'));
const KIND = { api_500: 'api_5xx', api_404: 'api_4xx', stuck_spinner: 'spinner', tab_error: 'api_5xx' };
export const kindOf = (p) => KIND[p.kind] ?? p.kind;
export const found = (report) => report.ui.results.flatMap((r) => r.findings.map((f) => ({ path: r.path, ...f })));

/** `paths` verilirse ekran listesi yalnız onlardan oluşur; kısa testler böyle hızlı biter. Yeni ekran arama o zaman kapalıdır. */
export async function project(paths, extra = { ignoreScreens: ['.'] }) {
  const root = mkdtempSync(join(tmpdir(), 'lookout-'));
  mkdirSync(join(root, '.lookout'));
  const app = await start({ port: 0, logFile: join(root, 'app.log') });
  writeFileSync(join(root, '.lookout/ayar.json'), JSON.stringify({
    project: 'ornek',
    baseUrl: app.url,
    auth: { type: 'form', loginPath: '/giris', form: { user: 'input[name=kullanici]', pass: 'input[name=sifre]', submit: 'button[type=submit]', userEnv: 'ORNEK_USER', passEnv: 'ORNEK_PASS' } },
    logs: [{ name: 'backend', type: 'file', path: 'app.log' }],
    ...(paths && extra),
  }));
  writeFileSync(join(root, '.lookout/ekranlar.json'), JSON.stringify(paths ? truth.screens.filter((s) => paths.includes(s.path)) : truth.screens));

  const run = (...args) => new Promise((ok) => {
    const p = spawn(process.execPath, [RUN, '--root', root, ...args], { env: { ...process.env, LOOKOUT_HOME: join(root, 'ev'), ORNEK_USER: 'demo', ORNEK_PASS: 'demo1234' } });
    let out = '';
    for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (out += d));
    p.on('close', (code) => {
      if (process.env.LOOKOUT_SHOW) console.log(out);
      const dir = out.match(/ÖZET: (.*)ozet\.md/)?.[1];
      ok({ code, out, dir, report: dir && JSON.parse(readFileSync(join(dir, 'rapor.json'), 'utf8')), summary: dir && readFileSync(join(dir, 'ozet.md'), 'utf8') });
    });
  });
  const close = async () => {
    await app.stop();
    if (!process.env.LOOKOUT_SHOW) rmSync(root, { recursive: true, force: true });
  };
  return { root, app, run, close, stateFile: join(root, '.lookout/cikti/durum.json') };
}
