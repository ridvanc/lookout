import { createHash } from 'node:crypto';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export class ConfigError extends Error {}

export const hash = (s, n = 10) => createHash('sha1').update(s).digest('hex').slice(0, n);

const DEFAULTS = {
  env: 'test',
  budgetMinutes: 5,
  workers: 5,
  viewport: { width: 1440, height: 900 },
  settleTimeoutMs: 12000,
  maxTabs: 12,
  setupChunk: 100,
  detailMinutes: 3,
  detailWords: [],
  thresholds: { pageMs: 5000, apiMs: 2000, logSlowMs: 3000 },
  auth: { type: 'elle', loginPattern: '/(login|signin|sign-in|giris|oturum-ac|auth|sso)([/?#]|$)', waitMinutes: 5 },
  repos: {},
  logs: [],
  logSince: 'auto',
  visualPerDay: 18,
  keepRuns: 7,
  routeFiles: [],
  ignore: [],
  ignoreScreens: [],
  ignoreUrls: [],
  ignoreConsole: [],
  allowUrls: [],
};

const readJson = (file) => {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new ConfigError(`${file} okunamadı: ${e.message}`); }
};

export function loadConfig(root, overrides = {}) {
  const dir = join(root, '.lookout');
  const main = join(dir, 'ayar.json');
  if (!existsSync(main)) throw new ConfigError('Bu projede lookout kurulmamış. Önce /lookout:setup çalıştır.');
  const local = join(dir, 'ayar.yerel.json');
  const user = { ...readJson(main), ...(existsSync(local) && readJson(local)), ...overrides };
  const cfg = { ...DEFAULTS, ...user };
  for (const k of ['thresholds', 'auth', 'viewport']) cfg[k] = { ...DEFAULTS[k], ...user[k] };

  if (!/^https?:\/\//.test(cfg.baseUrl ?? '')) throw new ConfigError('ayar.json içinde baseUrl eksik ya da http ile başlamıyor.');
  if (!['elle', 'form', 'yok'].includes(cfg.auth.type)) throw new ConfigError('auth.type "elle", "form" ya da "yok" olmalı.');
  if (cfg.auth.type === 'form') {
    for (const k of ['user', 'pass', 'submit', 'userEnv', 'passEnv']) if (!cfg.auth.form?.[k]) throw new ConfigError(`auth.form.${k} eksik.`);
  }
  cfg.baseUrl = cfg.baseUrl.replace(/\/$/, '');
  if (cfg.env === 'prod') cfg.workers = Math.min(cfg.workers, 3);

  cfg.root = root;
  cfg.dir = dir;
  cfg.project ??= root.split(/[\\/]/).pop();
  cfg.privateDir = join(process.env.LOOKOUT_HOME ?? join(homedir(), '.lookout'), `${cfg.project.replace(/[^\w-]+/g, '-')}-${hash(new URL(cfg.baseUrl).origin, 8)}`);
  cfg.launch = { chromePath: cfg.chromePath, profileDir: join(cfg.privateDir, 'profil'), viewport: cfg.viewport, extraArgs: cfg.chromeArgs, ignoreHttpsErrors: cfg.ignoreHttpsErrors };
  return cfg;
}

export function loadScreens(cfg) {
  const file = join(cfg.dir, 'ekranlar.json');
  if (!existsSync(file)) throw new ConfigError('Ekran listesi (.lookout/ekranlar.json) yok. /lookout:setup ile oluştur.');
  const list = readJson(file);
  if (!Array.isArray(list) || !list.length) throw new ConfigError('ekranlar.json boş ya da liste değil.');
  const seen = new Set();
  for (const s of list) {
    if (typeof s.path !== 'string' || !s.path.startsWith('/')) throw new ConfigError(`ekranlar.json: path "/" ile başlamalı: ${JSON.stringify(s).slice(0, 100)}`);
    if (seen.has(s.path)) throw new ConfigError(`ekranlar.json: ${s.path} iki kez yazılmış.`);
    seen.add(s.path);
    s.name ??= s.path;
  }
  return list;
}

/** Yönlendirme dosyalarının özeti; değişince ekran listesi eskimiş olabilir. */
export function routeFingerprint(cfg) {
  if (!cfg.routeFiles.length) return null;
  const files = globSync(cfg.routeFiles, { cwd: cfg.root, exclude: (f) => String(f.name ?? f).includes('node_modules') }).sort();
  return files.length ? hash(files.map((f) => readFileSync(join(cfg.root, f), 'utf8')).join('\0')) : null;
}
