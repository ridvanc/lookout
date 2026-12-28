import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { launch, sleep } from './chrome.mjs';
import { hasPasswordField } from './page-checks.mjs';
import { Tab } from './tab.mjs';

export class LoginNeeded extends Error {}

// Tarayıcının ilk sayfası yavaş bir makinede onlarca saniye sürebilir; giriş adımları ekran süresiyle sınırlanmaz.
const COLD_MS = 60000;

const statePath = (cfg) => join(cfg.privateDir, 'oturum.json');

export function loadState(cfg) {
  try { return JSON.parse(readFileSync(statePath(cfg), 'utf8')); } catch { return null; }
}

/** Oturumu proje klasörüne değil, kullanıcının ev dizinine ve yalnız ona açık yazar. */
export async function saveState(cfg, tab) {
  const [{ cookies }, storage] = await Promise.all([
    tab.chrome.cdp.send('Storage.getCookies'),
    tab.eval(() => ({ origin: location.origin, local: { ...localStorage }, session: { ...sessionStorage } }), [], COLD_MS),
  ]);
  delete storage.session.__lookout;
  if (storage.origin !== new URL(cfg.baseUrl).origin) return null;
  const state = { cookies, storage };
  mkdirSync(dirname(statePath(cfg)), { recursive: true, mode: 0o700 });
  writeFileSync(statePath(cfg), JSON.stringify(state), { mode: 0o600 });
  return state;
}

export async function restoreCookies(chrome, state) {
  if (state?.cookies?.length) await chrome.cdp.send('Storage.setCookies', { cookies: state.cookies });
}

export async function onLoginPage(cfg, tab, timeout) {
  const url = await tab.url();
  if (new URL(url).origin !== new URL(cfg.baseUrl).origin) return true;
  return new RegExp(cfg.auth.loginPattern, 'i').test(url) || tab.eval(hasPasswordField, [], timeout);
}

const homeUrl = (cfg) => cfg.baseUrl + (cfg.auth.checkPath ?? '/');

/** Oturum açık mı? Açıksa sekme ana ekranda kalır. */
export async function isLoggedIn(cfg, tab) {
  await tab.goto(homeUrl(cfg), COLD_MS);
  await tab.settle(30000);
  return cfg.auth.type === 'yok' || !(await onLoginPage(cfg, tab, COLD_MS));
}

/** Ortam değişkenindeki test kullanıcısıyla formu doldurur. Değerler hiçbir çıktıya yazılmaz. */
export async function formLogin(cfg, tab) {
  const f = cfg.auth.form;
  const user = process.env[f.userEnv];
  const pass = process.env[f.passEnv];
  if (!user || !pass) throw new LoginNeeded(`Giriş için ${f.userEnv} ve ${f.passEnv} ortam değişkenlerini tanımla.`);
  tab.allowWrites = true;
  try {
    await tab.goto(cfg.baseUrl + (cfg.auth.loginPath ?? '/'), COLD_MS);
    await tab.settle(30000);
    for (const [selector, value] of [[f.user, user], [f.pass, pass]]) {
      const ok = await tab.eval((s) => { const e = document.querySelector(s); e?.focus(); e?.select?.(); return !!e; }, [selector], COLD_MS);
      if (!ok) throw new LoginNeeded(`Giriş formunda "${selector}" alanı yok. Ayardaki auth.form seçicilerini düzelt.`);
      await tab.send('Input.insertText', { text: value });
    }
    const ok = await tab.eval((s) => { const e = document.querySelector(s); e?.click(); return !!e; }, [f.submit], COLD_MS);
    if (!ok) throw new LoginNeeded(`Giriş formunda "${f.submit}" düğmesi yok. Ayardaki auth.form seçicilerini düzelt.`);
    for (let i = 0; i < 100; i++) {
      await sleep(150);
      if (!(await onLoginPage(cfg, tab).catch(() => true))) {
        await tab.settle();
        return saveState(cfg, tab);
      }
    }
    throw new LoginNeeded('Test kullanıcısıyla giriş yapılamadı. Kullanıcı kilitlenmiş ya da şifre değişmiş olabilir.');
  } finally {
    tab.allowWrites = false;
  }
}

/** Görünür pencere açar, geliştirici kendisi giriş yapar. */
export async function manualLogin(cfg, log) {
  const chrome = await launch({ ...cfg.launch, headless: false });
  try {
    const tab = await Tab.open(chrome, cfg, null);
    tab.allowWrites = true;
    await tab.goto(homeUrl(cfg));
    log(`Tarayıcı açıldı. ${cfg.baseUrl} için giriş yap; pencere kendi kapanacak.`);
    let stable = 0;
    for (const end = Date.now() + cfg.auth.waitMinutes * 60000; Date.now() < end; ) {
      await sleep(1000);
      if (chrome.exited || chrome.cdp.closed) throw new LoginNeeded('Giriş tamamlanmadan pencere kapandı.');
      const waiting = await onLoginPage(cfg, tab).catch(() => true);
      const ready = !waiting && (!cfg.auth.loggedInSelector || (await tab.eval((s) => !!document.querySelector(s), [cfg.auth.loggedInSelector]).catch(() => false)));
      stable = ready ? stable + 1 : 0;
      if (stable >= 3) return await saveState(cfg, tab);
    }
    throw new LoginNeeded(`${cfg.auth.waitMinutes} dakika içinde giriş yapılmadı.`);
  } finally {
    await chrome.close();
  }
}
