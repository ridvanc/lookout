import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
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

const loginFileName = (cfg) => cfg.loginFile.replace(homedir(), '~');

/**
 * Giriş bilgisi: önce ortam değişkeni, sonra ev dizinindeki giris.json. Dosya sunucu adına göre ayrılır;
 * depodaki baseUrl değişirse şifre başka bir sunucuya gitmez. Kayıt yoksa doldurulacak boş satırı ekler.
 */
export function credentials(cfg) {
  const { userEnv, passEnv } = cfg.auth.form ?? {};
  if (process.env[userEnv] && process.env[passEnv]) return { user: process.env[userEnv], pass: process.env[passEnv], from: `${userEnv} ve ${passEnv} ortam değişkenleri` };
  const { host } = new URL(cfg.baseUrl);
  let all = {};
  if (existsSync(cfg.loginFile)) {
    // Dosyayı elle oluşturan geliştirici izni açık bırakmış olabilir.
    try { chmodSync(cfg.loginFile, 0o600); } catch { /* izin değişmiyorsa da okunur */ }
    // JSON.parse'ın kendi mesajı dosyadan parça gösterir, şifre çıktıya sızardı.
    try { all = JSON.parse(readFileSync(cfg.loginFile, 'utf8').replace(/^\uFEFF/, '')); } catch { all = null; }
    if (!all || typeof all !== 'object' || Array.isArray(all)) throw new LoginNeeded(`${loginFileName(cfg)} okunamadı, JSON yazımı bozuk. Şifrede " ya da \\ varsa önüne \\ koy.`);
  }
  const { user, pass } = all[host] ?? {};
  if (user && pass) return { user: String(user), pass: String(pass), from: loginFileName(cfg) };
  if (!all[host]) {
    mkdirSync(dirname(cfg.loginFile), { recursive: true, mode: 0o700 });
    writeFileSync(cfg.loginFile, JSON.stringify({ ...all, [host]: { user: '', pass: '' } }, null, 2) + '\n', { mode: 0o600 });
  }
  return null;
}

export const askForFile = (cfg) => `Giriş bilgisi yok. ${loginFileName(cfg)} dosyasında "${new URL(cfg.baseUrl).host}" altındaki user ve pass alanlarını doldur, bir daha sorulmaz.`;

/** Sayfada çalışır: giriş formundaki alanı bulup odaklar ya da düğmeye basar. Ayarda seçici yoksa alanı kendisi tanır. */
function loginField(f, which) {
  const norm = (s) => (s ?? '').toLocaleLowerCase('tr').replace(/ı/g, 'i');
  const usable = (sel, root = document) => [...root.querySelectorAll(sel)].filter((e) => e.checkVisibility() && !e.disabled);
  const pass = f.pass ? document.querySelector(f.pass) : usable('input[type=password]')[0];
  let el = pass;
  if (which === 'user') {
    const before = usable('input', pass?.form ?? document).filter((e) => /^(text|email|tel|number)$/.test(e.type) && pass && e.compareDocumentPosition(pass) & Node.DOCUMENT_POSITION_FOLLOWING);
    const named = (e) => /user|kullanici|mail|posta|login|sicil/.test(norm(`${e.autocomplete} ${e.name} ${e.id} ${e.placeholder}`));
    el = f.user ? document.querySelector(f.user) : before.findLast(named) ?? before.at(-1);
  }
  if (which === 'submit') {
    const buttons = usable('button,input[type=submit],[role=button]', pass?.form ?? document);
    const says = (e) => norm(e.innerText || e.value);
    el = f.submit ? document.querySelector(f.submit)
      : buttons.find((e) => /giriş|oturum aç|log ?in|sign ?in/.test(says(e)) && !/ ile |with|google|microsoft|sso|unut|forgot/.test(says(e))) ?? (pass?.form && buttons.findLast((e) => e.type === 'submit'));
    el?.click();
  } else {
    el?.focus();
    el?.select?.();
  }
  return !!el;
}

/** Giriş formunu doldurur. Değerler hiçbir çıktıya yazılmaz. Hesap kilitlenmesin diye bir kez dener. */
export async function formLogin(cfg, tab, who) {
  const f = cfg.auth.form ?? {};
  const field = (which) => tab.eval(loginField, [f, which], COLD_MS);
  tab.allowWrites = true;
  try {
    await tab.goto(cfg.baseUrl + (cfg.auth.loginPath ?? '/'), COLD_MS);
    await tab.settle(30000);
    for (const [which, value, name] of [['user', who.user, 'kullanıcı adı'], ['pass', who.pass, 'şifre']]) {
      let ok = await field(which);
      for (let i = 0; i < 20 && !ok; i++) { await sleep(250); ok = await field(which); }
      if (!ok) throw new LoginNeeded(`Giriş sayfasında ${name} alanı bulunamadı${f[which] ? ` ("${f[which]}")` : ''}. Ayara auth.form.${which} ile doğru seçiciyi yaz.`);
      await tab.send('Input.insertText', { text: value });
    }
    if (!(await field('submit'))) {
      if (f.submit) throw new LoginNeeded(`Giriş formunda "${f.submit}" düğmesi yok. Ayardaki auth.form.submit seçicisini düzelt.`);
      await field('pass');
      for (const type of ['keyDown', 'keyUp']) await tab.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' && { text: '\r' }) });
    }
    for (let i = 0; i < 100; i++) {
      await sleep(150);
      if (!(await onLoginPage(cfg, tab).catch(() => true))) {
        await tab.settle();
        if (await isLoggedIn(cfg, tab)) return saveState(cfg, tab);
        throw new LoginNeeded('Giriş yapıldı ama oturum açılmadı. Sistem SMS kodu gibi ek bir adım istiyor olabilir.');
      }
    }
    throw new LoginNeeded(`Giriş yapılamadı. Bilgi buradan okundu: ${who.from}. Şifre değişmiş ya da kullanıcı kilitlenmiş olabilir.`);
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
