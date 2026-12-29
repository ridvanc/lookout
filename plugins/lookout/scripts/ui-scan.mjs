import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { askForFile, credentials, formLogin, isLoggedIn, loadState, LoginNeeded, manualLogin, onLoginPage, restoreCookies, saveState } from './lib/auth.mjs';
import { BrowserError, launch, sleep } from './lib/chrome.mjs';
import { detailStep } from './lib/detail-checks.mjs';
import { listDetails, walkDetails } from './lib/details.mjs';
import { layoutChecks } from './lib/layout-checks.mjs';
import { appLinks, findNewScreens, isSafeLink, parentOf, unlisted } from './lib/new-screens.mjs';
import { openNextTab, pageChecks, runStep } from './lib/page-checks.mjs';
import { openFirstRow, reactRoutes } from './lib/react-checks.mjs';
import { normalizePath, Tab } from './lib/tab.mjs';
import { mask } from './log-scan.mjs';

const slug = (s) => s.replace(/^\//, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 80) || 'ana-ekran';
const sec = (ms) => (ms / 1000).toFixed(1).replace('.', ',') + ' sn';
const isApi = (r) => r.type === 'XHR' || r.type === 'Fetch';
// Tek sayfalık uygulama olmayan adrese de HTTP 200 döner, yalnız başlığından anlaşılır.
const NOT_FOUND = /(sayfa|ekran|page|route).{0,20}(bulunamad|mevcut değil|not found|does not exist)|^\s*404\b|^\s*not found\s*$/i;
const HARD = new Set(['not_found', 'api_5xx', 'api_4xx', 'api_auth', 'api_failed', 'api_hang', 'body_error', 'page_exception', 'spinner', 'frozen', 'crash', 'nav_error', 'page_http']);
const SLOW = new Set(['slow_page', 'slow_api']);
const RECHECK = new Set([...HARD, ...SLOW, 'empty_expected', 'empty_render']);

/** Yanıttaki en büyük kayıt listesini bulur. */
function findList(v, depth = 0) {
  if (Array.isArray(v)) return { length: v.length, keys: v[0] && typeof v[0] === 'object' ? Object.keys(v[0]).length : 0 };
  if (!v || typeof v !== 'object' || depth > 2) return null;
  let best = null;
  for (const x of Object.values(v)) {
    const l = findList(x, depth + 1);
    if (l && (!best || l.length > best.length)) best = l;
  }
  return best;
}

function bodyError(j) {
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  const low = Object.fromEntries(Object.entries(j).map(([k, v]) => [k.toLowerCase(), v]));
  const bad = ['success', 'issuccess', 'succeeded', 'issucceeded'].some((k) => low[k] === false) || low.haserror === true || low.iserror === true;
  if (!bad) return null;
  const e = low.error ?? low.errors;
  const msg = low.message ?? low.errormessage ?? (typeof e === 'string' ? e : (e?.message ?? e?.[0]?.message ?? e?.[0]));
  return typeof msg === 'string' ? msg : 'mesaj yok';
}

const apiInfo = (r) => ({ method: r.method, path: normalizePath(r.url), rawPath: new URL(r.url).pathname, status: r.status ?? null, ms: r.ms ?? (r.ttfb ? Math.round(r.ttfb) : null), trace: r.trace ?? null, at: new Date(r.wall).toISOString() });

async function networkFindings(cfg, tab) {
  const out = [];
  const lists = [];
  const add = (kind, r, detail, sig) => {
    const api = apiInfo(r);
    out.push({ kind, detail, sig: sig ?? `${api.method} ${api.path}${kind.startsWith('api_') && r.status ? ' ' + r.status : ''}`, api });
  };
  const requests = [...tab.requests.values()].filter((r) => !tab.isIgnored(r.url));
  const doc = requests.find((r) => r.type === 'Document');
  if (doc?.status >= 400) add('page_http', doc, `Sayfa HTTP ${doc.status} döndü`);

  for (const r of requests) {
    const p = normalizePath(r.url);
    if (!isApi(r)) {
      if (r !== doc && r.status >= 400) add('asset_missing', r, `Dosya yüklenmiyor (${r.status}): ${p}`);
      continue;
    }
    if (r.failed && !r.status) add('api_failed', r, `${r.method} ${p} bağlantı hatası: ${r.error}`);
    else if (r.status >= 500) add('api_5xx', r, `${r.method} ${p} HTTP ${r.status}`);
    else if (r.status === 401 || r.status === 403) add('api_auth', r, `${r.method} ${p} yetki hatası (${r.status})`);
    else if (r.status >= 400) add('api_4xx', r, `${r.method} ${p} HTTP ${r.status}`);
    const took = r.ms ?? r.ttfb;
    if (!r.stream && took > cfg.thresholds.apiMs) add('slow_api', r, `${r.method} ${p} ${sec(took)} sürdü`);
  }

  const json = requests.filter((r) => isApi(r) && r.status < 300 && !r.stream && r.done && /json/.test(r.mime ?? '') && r.size < 1.5e6).slice(0, 25);
  await Promise.all(json.map(async (r) => {
    let j;
    try { j = JSON.parse(await tab.body(r)); } catch { return; }
    const err = bodyError(j);
    if (err) add('body_error', r, `${r.method} ${normalizePath(r.url)} HTTP ${r.status} döndü ama gövdede hata var: "${mask(err).slice(0, 150)}"`);
    const list = findList(j);
    if (list) lists.push({ api: `${r.method} ${normalizePath(r.url)}`, ...list });
  }));

  // Aynı istek 1,5 saniye içinde 3+ kez atıldıysa gereksiz tekrar. Düzenli yoklama (polling) sayılmaz.
  const same = Map.groupBy(requests.filter((r) => isApi(r) && r.method === 'GET'), (r) => r.url);
  for (const group of same.values()) {
    const t = group.map((r) => r.start).sort((a, b) => a - b);
    const n = Math.max(...t.map((s) => t.filter((x) => x >= s && x < s + 1.5).length));
    if (n >= 3) add('dup_calls', group[0], `${group[0].method} ${normalizePath(group[0].url)} açılışta ${n} kez çağrılıyor`);
  }
  return { out, lists };
}

function errorFindings(cfg, tab, hasApiError) {
  const skip = cfg.ignoreConsole.map((s) => new RegExp(s, 'i'));
  const echo = /HttpErrorResponse|\b(Api|Axios|Http|Network|Fetch|Request)\w*(Error|Exception)\b|Failed to (fetch|load)|Request failed|status code \d{3}|Http failure/i;
  const seen = new Set();
  return tab.errors.flatMap((e) => {
    const t = mask(e.text);
    if (seen.has(t) || skip.some((r) => r.test(t))) return [];
    seen.add(t);
    if ((hasApiError || tab.blocked.length) && echo.test(t)) return []; // Aynı API hatasının yankısı
    return [{ kind: e.kind, detail: e.at ? `${t} (${e.at})` : t, sig: t.replace(/\d+/g, 'N').slice(0, 120) }];
  });
}

/** Açık ekranı, sekmeyi ya da detay penceresini (`layer`: kaçıncı pencere) inceler. */
async function inspect(ctx, tab, screen, settled, res, tabName, layer) {
  const { cfg } = ctx;
  const found = [];
  const push = (f) => found.push({ sig: '', ...f, ...(tabName && { tab: tabName }), ...(layer && { layer: true, at: tabName }) });
  const what = layer ? 'Detay' : 'Ekran';

  const { out, lists } = await networkFindings(cfg, tab);
  out.forEach(push);
  if (!settled.ok) {
    const limit = Math.round(cfg.settleTimeoutMs / 1000);
    for (const r of settled.pending.filter(isApi)) push({ kind: 'api_hang', detail: `${r.method} ${normalizePath(r.url)} ${limit} sn içinde yanıt vermedi`, sig: `${r.method} ${normalizePath(r.url)}`, api: apiInfo(r) });
    if (settled.busy) push({ kind: 'spinner', detail: `Yükleniyor göstergesi hiç kaybolmuyor (${settled.busy})` });
  }
  errorFindings(cfg, tab, found.some((f) => HARD.has(f.kind))).forEach(push);
  for (const d of tab.dialogs.splice(0)) push({ kind: 'dialog', detail: `${layer ? 'Detay açılırken' : 'Açılışta'} uyarı kutusu çıkıyor: "${mask(d)}"` });
  for (const b of tab.blocked.splice(0)) push({ kind: 'write_on_load', detail: `${what} açılırken veri değiştiren istek atıyor: ${b.method} ${b.url} (engellendi)`, sig: `${b.method} ${b.url}` });

  const name = slug(screen.path) + (layer ? `--detay-${layer}-${slug(tabName).slice(0, 40)}` : tabName ? '--' + slug(tabName) : '');
  const shot = await tab.screenshot();
  const page = await tab.eval(pageChecks, [{ rowSelector: screen.rowSelector }], 15000);
  page.findings.filter((f) => !layer || !res.findings.some((x) => x.kind === f.kind && (x.detail === f.detail || (f.el && x.el === f.el)))).forEach(push);
  if (!tabName && NOT_FOUND.test(page.title)) push({ kind: 'not_found', detail: `Ekran yerine "${page.title}" çıkıyor` });
  // Bozuk ekranda her yer boş görünür; yerleşim ancak ekran sağlamsa ölçülür.
  const layout = ctx.isRecheck || found.some((f) => HARD.has(f.kind)) ? [] : (await tab.eval(layoutChecks, [], 15000)).findings
    .filter((f) => !res.findings.some((x) => x.kind === f.kind && x.detail === f.detail));
  layout.forEach(push);

  if (page.rows === 0 || (page.rows === null && page.emptyText)) {
    const broken = found.some((f) => HARD.has(f.kind));
    const seen = lists.map((l) => `${l.api}: ${l.length} kayıt`).join('; ') || 'liste dönen API çağrısı yok';
    const full = lists.find((l) => l.length > 0 && l.keys >= 3);
    if (!broken && page.rows === 0 && full) push({ kind: 'empty_render', detail: `${full.api} ${full.length} kayıt döndürdü ama tablo boş` });
    else if (!broken && screen.expectData && !tabName) push({ kind: 'empty_expected', detail: `Kayıt gelmesi gereken ekran boş (${seen})` });
  }

  const layoutOnly = !page.findings.some((f) => f.el);
  const visual = !layoutOnly || layout.length > 0;
  if (!tabName || layer || visual) {
    res.shots.push(name + '.jpg');
    writeFileSync(join(ctx.outDir, 'ekran', name + '.jpg'), shot);
  }
  if (visual && !ctx.isRecheck) {
    await tab.eval((only) => window.__lookoutKanit(true, only), [layoutOnly]);
    writeFileSync(join(ctx.outDir, 'kanit', name + '.jpg'), await tab.screenshot(70));
    await tab.eval((only) => window.__lookoutKanit(false, only), [layoutOnly]);
    found.filter((f) => f.el).forEach((f) => (f.evidence = `kanit/${name}.jpg`));
  }
  if (ctx.tallShots && !ctx.isRecheck) {
    const full = await tab.tallScreenshot();
    if (full) {
      res.shots.push(name + '--tam.jpg');
      writeFileSync(join(ctx.outDir, 'ekran', name + '--tam.jpg'), full);
    }
  }
  res.findings.push(...found);
  return { page, shot };
}

const addLinks = (cfg, res, page) => {
  res.links = [...new Set([...res.links, ...appLinks(cfg, page.links)])];
  res.rowLinks = [...new Set([...(res.rowLinks ?? []), ...appLinks(cfg, page.rowLinks)])];
};
const idleOf = (ctx, path) => new Set(ctx.history[path]?.idle);
const targetOf = (screen) => screen.start ?? screen.resolved ?? screen.path;

/** Ekranı açar, ayardaki adımları uygular. */
async function openScreen(ctx, tab, screen, res) {
  await tab.goto(ctx.cfg.baseUrl + targetOf(screen));
  let settled = await tab.settle();
  const loadMs = settled.endedAt - tab.navStart;
  const unfinished = !settled.ok && settled.unfinished;
  if (ctx.cfg.auth.type !== 'yok' && (await onLoginPage(ctx.cfg, tab))) throw Object.assign(new Error('Giriş sayfası açıldı'), { code: 'LOGIN' });
  for (const step of screen.steps ?? []) {
    if (step.wait) await sleep(Math.min(step.wait, 5000));
    if (step.click || step.dblclick) {
      const problem = await tab.eval(runStep, [step]);
      if (problem) res?.findings.push({ kind: 'step_failed', sig: '', detail: `Ayardaki adım çalışmadı: ${problem}` });
      tab.lastActivity = Date.now();
      settled = await tab.settle();
    }
  }
  return { settled, loadMs, unfinished };
}

async function scanScreen(ctx, tab, screen) {
  const { cfg } = ctx;
  const started = Date.now();
  const res = { path: screen.path, name: screen.name, priority: !!screen.priority, findings: [], shots: [], tabs: [], links: [] };
  const target = targetOf(screen);
  try {
    const { settled, loadMs, unfinished } = await openScreen(ctx, tab, screen, res);
    res.loadMs = loadMs;
    res.url = await tab.url();
    const wanted = normalizePath(cfg.baseUrl + target).replace(/\/$/, '');
    const landed = normalizePath(res.url).replace(/\/$/, '');
    if (!screen.steps && !landed.startsWith(wanted)) res.findings.push({ kind: 'redirected', sig: '', detail: `Ekran açılmadı, ${landed || '/'} adresine yönlendi` });

    const { page, shot } = await inspect(ctx, tab, screen, settled, res);
    if (unfinished && !res.findings.some((f) => HARD.has(f.kind))) {
      res.unfinished = true;
      res.findings.push({ kind: 'slow_page', sig: '', detail: `Ekran ${sec(res.loadMs)} beklenmesine rağmen tam açılmadı` });
    }
    if (settled.ok && res.loadMs > cfg.thresholds.pageMs) res.findings.push({ kind: 'slow_page', sig: '', detail: `Ekran ${sec(res.loadMs)} içinde açıldı` });
    if (!page.title && !page.hasGrid && (await tab.eval(() => document.body.innerText.trim().length < 5 && !document.querySelector('img,svg,canvas,input')))) {
      res.findings.push({ kind: 'blank_page', sig: '', detail: 'Ekran bembeyaz, hiçbir içerik yok' });
    }
    Object.assign(res, { title: page.title, rows: page.rows, hasGrid: page.hasGrid, style: page.style, links: appLinks(cfg, page.links), rowLinks: appLinks(cfg, page.rowLinks), routes: await readRoutes(cfg, tab) });
    if (!ctx.isRecheck) Object.assign(res, await ctx.tool.eval(thumbnail, ['data:image/jpeg;base64,' + shot.toString('base64')]));

    const wantDetails = !ctx.isRecheck && screen.details !== false;
    const idle = idleOf(ctx, screen.path);
    if (wantDetails) res.todo = await listDetails(tab, cfg, 0, [], idle);
    if (screen.tabs !== false) {
      const seen = [];
      while (seen.length < 40 && res.tabs.length < cfg.maxTabs && Date.now() - started < 45000) {
        tab.requests = new Map();
        tab.errors = [];
        if (wantDetails) await tab.eval(detailStep, [{ do: 'mark' }]);
        const next = await tab.eval(openNextTab, [seen]);
        seen.push(...next.opened);
        if (!next.tab) break;
        seen.push(next.tab);
        res.tabs.push(next.tab);
        tab.lastActivity = Date.now();
        addLinks(cfg, res, (await inspect(ctx, tab, screen, await tab.settle(), res, next.tab)).page);
        if (wantDetails) res.todo.push(...(await listDetails(tab, cfg, 1, [{ type: 'base-tab', key: next.tab, label: next.tab, before: res.tabs.slice(0, -1) }], idle)));
      }
    }
  } catch (e) {
    if (e.code === 'LOGIN') return { ...res, loggedOut: true };
    const kind = e.code === 'CDP_TIMEOUT' ? 'frozen' : e.code === 'CRASH' ? 'crash' : e.code === 'NAV' ? 'nav_error' : 'scan_error';
    const detail = { frozen: 'Ekran dondu, tarayıcıya yanıt vermiyor', crash: 'Ekran sekmeyi çökertti', nav_error: `Ekran açılmadı: ${e.message}`, scan_error: `Ekran incelenemedi: ${e.message.slice(0, 200)}` }[kind];
    res.findings.push({ kind, sig: '', detail });
    res.dirtyTab = true;
  }
  res.tookMs = Date.now() - started;
  return res;
}

/** Ekran görüntüsünden küçük önizleme ve "dünküyle aynı mı" karşılaştırması için 32x20 gri özet çıkarır. */
async function thumbnail(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const draw = (w, h) => {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, 0, 0, w, h);
    return [c, x];
  };
  const [c] = draw(480, Math.round((480 * img.height) / img.width));
  const { data } = draw(32, 20)[1].getImageData(0, 0, 32, 20);
  let hash = '';
  for (let i = 0; i < data.length; i += 4) hash += Math.round((data[i] + data[i + 1] + data[i + 2]) / 3).toString(16).padStart(2, '0');
  return { thumb: c.toDataURL('image/jpeg', 0.7), hash };
}

/** Kuyruktaki ekranları paralel sekmelerle gezer. */
const openTab = async (ctx) => (await Tab.open(ctx.chrome, ctx.cfg, ctx.state)).warmUp(ctx.home);

async function drain(ctx, queue, workers, onResult) {
  await Promise.all(Array.from({ length: Math.min(workers, queue.length) }, async () => {
    let tab = ctx.pool.pop() ?? (await openTab(ctx));
    while (queue.length && !ctx.aborted && Date.now() < ctx.deadline) {
      const screen = queue.shift();
      const res = await scanScreen(ctx, tab, screen);
      if (res.loggedOut) {
        if (await sessionAlive(ctx)) res.findings.push({ kind: 'login_redirect', sig: '', detail: 'Oturum açıkken bu ekran giriş sayfasına atıyor' });
        else { queue.unshift(screen); ctx.aborted = 'Oturum tarama sırasında düştü'; break; }
        res.dirtyTab = true;
      }
      if (ctx.chrome.cdp.closed) { queue.unshift(screen); ctx.aborted = 'Tarayıcı beklenmedik şekilde kapandı'; break; }
      onResult(res, screen);
      if (res.dirtyTab) { await tab.close(); tab = await openTab(ctx); }
    }
    ctx.pool.push(tab);
  }));
}

function sessionAlive(ctx) {
  ctx.sessionCheck ??= (async () => {
    await restoreCookies(ctx.chrome, ctx.state);
    const t = await Tab.open(ctx.chrome, ctx.cfg, ctx.state);
    try { return await isLoggedIn(ctx.cfg, t); } catch { return false; } finally { await t.close(); }
  })().finally(() => (ctx.sessionCheck = null));
  return ctx.sessionCheck;
}

async function readRoutes(cfg, tab) {
  const routes = await tab.eval(reactRoutes).catch(() => []);
  return routes.flatMap((r) => appLinks(cfg, [r.path]).map((path) => ({ ...r, path })));
}

/** Bağlantı yerine satır tıklamasıyla açılan ekranın adresini, listesindeki ilk kaydı açarak öğrenir. */
async function samplesByClick(ctx, wanted, screens, log) {
  const out = new Map();
  const queue = wanted.map((s) => ({ ...s, from: s.from ?? parentOf(s.path) }));
  if (queue.length) log(`${queue.length} kayıt ekranı için listede satıra tıklanıyor`);
  await Promise.all(Array.from({ length: Math.min(ctx.cfg.workers, queue.length) }, async () => {
    let tab = ctx.pool.pop() ?? (await openTab(ctx));
    while (queue.length && !ctx.aborted && Date.now() < ctx.deadline) {
      const s = queue.shift();
      const list = screens.find((x) => x.path === s.from);
      const links = { all: new Set(), staticPaths: screens.map((x) => x.path) };
      try {
        for (const how of ['single', 'double', 'button']) {
          await tab.goto(ctx.cfg.baseUrl + (list?.start ?? list?.sample ?? s.from));
          await tab.settle();
          for (const step of list?.steps ?? []) { if (step.wait) await sleep(Math.min(step.wait, 5000)); else { await tab.eval(runStep, [step]); await tab.settle(); } }
          if (!(await tab.eval(openFirstRow, [how]))) continue;
          await sleep(300);
          await tab.settle();
          const url = new URL(await tab.url());
          links.all = new Set(appLinks(ctx.cfg, [url.pathname + url.search + (url.hash.startsWith('#/') ? url.hash : '')]));
          const sample = resolveSample({ path: s.path }, links);
          if (sample) { out.set(s.path, sample); break; }
        }
      } catch {
        await tab.close();
        tab = await openTab(ctx);
      }
    }
    ctx.pool.push(tab);
  }));
  return out;
}

/** ":id" içeren ekran için gezilen sayfalardaki bağlantılardan gerçek bir örnek bulur. */
function resolveSample(screen, links) {
  if (screen.sample) return screen.sample;
  const re = new RegExp('^' + screen.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:\w+/g, '[^/?#]+') + '/?([?#].*)?$');
  const literal = new Set(links.staticPaths);
  return [...links.all].find((l) => re.test(l) && !literal.has(l.split(/[?#]/)[0]) && !/\/(yeni|new|create|ekle|add)$/i.test(l));
}

async function openSession(cfg, { allowLogin, log }) {
  let state = loadState(cfg);
  let chrome = await launch({ ...cfg.launch, headless: true });
  try {
    await restoreCookies(chrome, state);
    let tab = await Tab.open(chrome, cfg, state);
    if (!(await isLoggedIn(cfg, tab))) {
      const who = credentials(cfg);
      let problem = askForFile(cfg);
      state = who && (await formLogin(cfg, tab, who).catch((e) => {
        if (!(e instanceof LoginNeeded)) throw e;
        problem = e.message;
      }));
      if (!state) {
        if (cfg.auth.type === 'form' || !allowLogin) throw new LoginNeeded(problem);
        log(problem);
        await chrome.close();
        state = await manualLogin(cfg, log);
        chrome = await launch({ ...cfg.launch, headless: true });
        await restoreCookies(chrome, state);
        tab = await Tab.open(chrome, cfg, state);
        if (!(await isLoggedIn(cfg, tab))) throw new LoginNeeded('Giriş yapıldı ama oturum taramaya taşınamadı. Kullanıcı adını ve şifreyi giris.json dosyasına yaz, lookout kendisi girsin.');
      }
    }
    return { chrome, state, tab };
  } catch (e) {
    await chrome.close();
    throw e;
  }
}

/**
 * Donan ya da tam açılmadan ölçülen ekrana baştan bakar. Yarım ekranda sorun görünmez,
 * bağlantıları da eksik kalır; ilk sonuç olduğu gibi bırakılırsa ekran yanlışlıkla temiz çıkar.
 */
async function rescanUnfinished(ctx, queue, results, log) {
  const again = queue.filter((s) => { const r = results.get(s.path); return r && (r.unfinished || r.findings.some((f) => f.kind === 'frozen')); }).slice(0, 20);
  if (!again.length) return;
  log(`Tam açılmayan ${again.length} ekrana baştan bakılıyor`);
  await drain(ctx, again, 2, (r) => results.set(r.path, { ...r, retried: true }));
}

/**
 * Listede olmayıp bağlantısı görülen ekranları da gezer. Yeni ekranda başka yeniler çıkabilir, bitene kadar sürer.
 * Açılanlar listeye eklenir. Ölü bağlantı bulgu olarak kalır; başka ekrana yönlendiren adres ekran sayılmaz.
 */
async function scanNewScreens(ctx, screens, results, { added, seen, tried, shells }, log) {
  while (!ctx.aborted && Date.now() < ctx.deadline) {
    const fresh = findNewScreens([...results.values(), ...shells], [...screens.map((s) => s.path), ...tried], ctx.cfg);
    if (!fresh.length) break;
    log(`Listede olmayan ${fresh.length} ekran bulundu, onlara da bakılıyor`);
    tried.push(...fresh.map((s) => s.path));
    const clicked = await samplesByClick(ctx, fresh.filter((s) => s.click), screens, log);
    const queue = fresh.map((s) => ({ ...s, sample: s.sample ?? clicked.get(s.path) })).filter((s) => s.sample).map(({ sample, from, path }) => ({ path, name: path, ...(path.includes('/:') && { from, resolved: sample }) }));
    const all = [...queue];
    await drain(ctx, queue, ctx.cfg.workers, (r) => results.set(r.path, r));
    await rescanUnfinished(ctx, all, results, log);
    for (const { resolved, ...s } of all) {
      const r = results.get(s.path);
      if (!r) continue;
      seen.push(s.path);
      const has = (...kinds) => r.findings.some((f) => kinds.includes(f.kind));
      // "finans/*" gibi bir yolun kendisi ekran olmayabilir; açılınca altındaki gerçek yollar öğrenilir.
      const found = fresh.find((x) => x.path === s.path);
      const shell = found.probe && r.routes?.some((x) => !x.probe && x.path.startsWith(s.path + '/')) && !r.routes.some((x) => !x.probe && x.path === s.path);
      if (shell) shells.push({ links: r.links, rowLinks: r.rowLinks, routes: r.routes, path: s.path });
      if (shell || has('redirected', 'login_redirect')) results.delete(s.path);
      else if (has('not_found')) r.findings.find((f) => f.kind === 'not_found').detail += `, bağlantısı ${found.from} ekranında`;
      else if (!has('page_http', 'nav_error')) {
        r.name = s.name = r.title || s.path;
        added.push({ ...s, resolved });
      }
    }
  }
}

/** Ekranların detaylarına sonuna kadar iner. `perScreen`: bir ekran bütün süreyi yemesin diye üst sınır (ms). */
async function drillDetails(ctx, queue, results, history, perScreen, log) {
  if (!queue.length) return;
  log(`${queue.length} ekranın detaylarına iniliyor`);
  let count = 0;
  await Promise.all(Array.from({ length: Math.min(ctx.cfg.workers, queue.length) }, async () => {
    const holder = { tab: ctx.pool.pop() ?? (await openTab(ctx)) };
    while (queue.length && !ctx.aborted && Date.now() < ctx.deadline) {
      const screen = queue.shift();
      const res = results.get(screen.path);
      const end = Date.now() + perScreen;
      const tools = {
        openScreen: (tab) => openScreen(ctx, tab, screen),
        newTab: () => openTab(ctx),
        inspect: async (tab, settled, label) => {
          const out = await inspect(ctx, tab, screen, settled, res, label, res.shots.length + 1);
          addLinks(ctx.cfg, res, out.page);
          (res.details ??= []).push({ name: label, ...(await ctx.tool.eval(thumbnail, ['data:image/jpeg;base64,' + out.shot.toString('base64')])) });
          return out;
        },
      };
      try {
        await walkDetails({ cfg: ctx.cfg, holder, res, from: history[screen.path]?.detailFrom ?? 0, idle: idleOf(ctx, screen.path), until: () => Math.min(end, ctx.deadline), tools });
      } catch (e) {
        if (ctx.chrome.cdp.closed) { ctx.aborted = 'Tarayıcı beklenmedik şekilde kapandı'; break; }
        if (e.code !== 'LOGIN') throw e;
        if (!(await sessionAlive(ctx))) { ctx.aborted = 'Oturum tarama sırasında düştü'; break; }
      }
      if (++count % 25 === 0) log(`${count} ekranın detayı bitti`);
    }
    ctx.pool.push(holder.tab);
  }));
}

/** Tekrar bakış: sorun kalıcı mı, anlık mı? Yavaşlık tek başına ölçülür ki taramanın kendi yükü yanıltmasın. */
async function recheck(ctx, screens, results, log) {
  const groups = new Map();
  for (const r of results.values()) for (const f of r.findings) if (RECHECK.has(f.kind) && !f.tab) {
    const k = `${f.kind}|${f.sig}`;
    if (!groups.has(k)) groups.set(k, { kind: f.kind, sig: f.sig, path: r.path, all: [] });
    groups.get(k).all.push(f);
  }
  const pick = (slow) => [...new Set([...groups.values()].filter((g) => SLOW.has(g.kind) === slow).map((g) => g.path))].slice(0, slow ? 12 : 30);
  const again = new Map();
  ctx.isRecheck = true;
  for (const [paths, workers] of [[pick(false), 3], [pick(true), 1]]) {
    const queue = paths.filter((p) => !again.has(p) || workers === 1).map((p) => ({ ...screens.find((s) => s.path === p), tabs: false }));
    if (queue.length) log(`Tekrar bakılıyor: ${queue.length} ekran${workers === 1 ? ' (yavaşlık, tek tek)' : ''}`);
    await drain(ctx, queue, workers, (r) => again.set(r.path, r));
  }
  for (const g of groups.values()) {
    const second = again.get(g.path);
    if (!second) continue;
    const hit = second.findings.find((f) => f.kind === g.kind && f.sig === g.sig);
    for (const f of g.all) {
      f.repeat = hit ? '2/2' : '1/2';
      if (!hit && SLOW.has(f.kind)) f.kind = 'slow_under_load';
    }
  }
}

/**
 * `history`: durum.json içindeki ekran geçmişi. `known`: listenin tamamı; `screens` onun bir parçası olabilir.
 * `details`: detaylara ayrılan süre (`minutes`), ilk kez inilecek ekran sayısı (`limit`), ekran başına süre (`perScreen`),
 * daha önce inilenlere yine bakılsın mı (`revisit`), detayında açık bulgu olan ekranlar (`worried`).
 */
export async function scanUi({ cfg, screens, outDir, deadline, known = screens, history = {}, details = { minutes: 0 }, allowLogin = true, tallShots = false, findNew = true, log }) {
  const t0 = Date.now();
  let session;
  try {
    session = await openSession(cfg, { allowLogin, log });
  } catch (e) {
    if (e.code === 'NAV') return { ok: false, reason: 'erisim', message: `${cfg.baseUrl} açılmıyor: ${e.message}` };
    if (e instanceof LoginNeeded) return { ok: false, reason: 'oturum', message: e.message };
    // Tarayıcı ya da makine tıkanmışsa ekranlara bakılamaz, loglara yine bakılır.
    if (e instanceof BrowserError || e.code === 'CDP_TIMEOUT') return { ok: false, reason: 'tarayici', message: e instanceof BrowserError ? e.message : 'Tarayıcı açıldı ama yanıt vermedi. Makine çok yüklü olabilir.' };
    throw e;
  }
  const { chrome, state, tab } = session;
  // Bütçenin bir kısmı tekrar bakışa kalsın. Giriş için beklenen süre bütçeden sayılmaz.
  const budget = deadline - t0;
  const ctx = { history, cfg, chrome, state, outDir, tallShots, home: cfg.baseUrl + (cfg.auth.checkPath ?? '/') };
  const tool = Tab.open(chrome, { ...cfg, viewport: { width: 1440, height: 1020 } }, null).then((t) => t.warmUp());
  const spare = Array.from({ length: Math.min(cfg.workers, screens.length) - 1 }, () => openTab(ctx));
  ctx.pool = [tab, ...(await Promise.all(spare))];
  ctx.tool = await tool;
  const begin = Date.now();
  ctx.deadline = begin + budget * 0.8;
  const results = new Map();
  const onResult = (r) => {
    results.set(r.path, r);
    if (results.size % 25 === 0) log(`${results.size}/${screens.length} ekran tarandı`);
  };
  try {
    const rank = (s) => (s.priority ? 0 : 1e15) + (Date.parse(history[s.path]?.scannedAt ?? 0) || 0);
    const ordered = [...screens].sort((a, b) => rank(a) - rank(b));
    const needsSample = (s) => /\/:\w/.test(s.path) && !s.start && !s.sample;
    const first = ordered.filter((s) => !needsSample(s)).map((s) => ({ ...s, resolved: s.sample }));
    const firstAll = [...first];
    await drain(ctx, first, cfg.workers, onResult);
    await rescanUnfinished(ctx, firstAll, results, log);

    const links = { all: new Set([...results.values()].flatMap((r) => r.links)), staticPaths: screens.map((s) => s.path) };
    const unresolved = [];
    const second = [];
    for (const s of ordered.filter(needsSample)) {
      const resolved = resolveSample(s, links);
      resolved ? second.push({ ...s, resolved }) : unresolved.push(s.path);
    }
    const clicked = await samplesByClick(ctx, ordered.filter((s) => unresolved.includes(s.path) && results.get(s.from ?? parentOf(s.path))?.rows > 0), screens, log);
    for (const [path, resolved] of clicked) {
      second.push({ ...screens.find((s) => s.path === path), resolved });
      unresolved.splice(unresolved.indexOf(path), 1);
      links.all.add(resolved);
    }
    const secondAll = [...second];
    await drain(ctx, second, cfg.workers, onResult);
    await rescanUnfinished(ctx, secondAll, results, log);
    const skipped = [...first, ...second].map((s) => s.path);

    // Yeni ekranlara listedekilerden artan süre kalır, o bittiyse de en az bir dakika.
    ctx.deadline = Math.max(begin + budget * 0.8, Date.now() + 60000);
    const fresh = { added: [], seen: [], tried: [], shells: [] };
    if (findNew) await scanNewScreens(ctx, known, results, fresh, log);

    // Önce detayına hiç inilmemiş ve dün detayında sorun çıkmış ekranlar, sonra en uzun süredir inilmeyenler.
    const detailEnd = Date.now() + details.minutes * 60000;
    let room = details.limit ?? Infinity;
    const worry = (p) => details.worried?.has(p);
    const when = (p) => (worry(p) ? 1 : Date.parse(history[p]?.detailAt ?? 0) || 0);
    let batch = [...firstAll, ...secondAll, ...fresh.added];
    while (details.minutes > 0 && batch.length && !ctx.aborted) {
      const n = fresh.added.length;
      const queue = [];
      for (const s of batch) {
        const r = results.get(s.path);
        if (r?.todo && !r.todo.length) Object.assign(r, { detailsDone: true, detailsWhole: true });
        else if (r?.todo) queue.push(s);
      }
      queue.sort((x, y) => when(x.path) - when(y.path) || !!y.priority - !!x.priority);
      ctx.deadline = detailEnd;
      await drillDetails(ctx, queue.filter((s) => (history[s.path]?.detailAt ? details.revisit || worry(s.path) : room-- > 0)), results, history, details.perScreen ?? Infinity, log);
      // Detaydan başka ekrana gidiliyorsa o ekran da taranır, sonra onun da detayına inilir.
      if (findNew && !ctx.aborted && Date.now() < detailEnd) await scanNewScreens(ctx, known, results, fresh, log);
      batch = fresh.added.slice(n);
    }
    const { added, seen } = fresh;
    ctx.deadline = Math.max(begin + budget, Date.now() + budget * 0.2);
    if (!ctx.aborted) await recheck(ctx, [...ordered.map((s) => ({ ...s, resolved: s.sample ?? resolveSample(s, links) })), ...added], results, log);
    const last = ctx.pool[0];
    if (!ctx.aborted && last && cfg.auth.type !== 'yok' && (await isLoggedIn(cfg, last).catch(() => false))) await saveState(cfg, last);

    const unknown = unlisted([...results.values()], [...known.map((s) => s.path), ...seen], cfg);
    const makeSheets = (list) => {
      const windows = list.flatMap((r) => (r.details ?? []).map((d) => ({ path: `${r.path} › ${d.name}`, thumb: d.thumb }))).slice(0, 18);
      return contactSheets(ctx.tool, [...list, ...windows], outDir);
    };
    return { ok: true, results: [...results.values()], added: added.map(({ resolved, ...s }) => s), unresolved, skipped, unknown, aborted: ctx.aborted ?? null, durationMs: Date.now() - begin, makeSheets, close: () => chrome.close() };
  } catch (e) {
    await chrome.close();
    throw e;
  }
}

/** Ekran önizlemelerini 9'arlı tek resimde toplar; göz kontrolü az sayıda resimle yapılır. */
async function contactSheets(tool, list, outDir) {
  const files = [];
  for (let i = 0; i < list.length; i += 9) {
    await tool.eval(async (items) => {
      document.body.style.cssText = 'margin:0;background:#fff;display:grid;grid-template-columns:repeat(3,480px);font:600 15px system-ui';
      document.body.replaceChildren(...items.map(({ label, thumb }) => {
        const d = document.createElement('div');
        d.style.cssText = 'height:336px;overflow:hidden;border:1px solid #999;box-sizing:border-box';
        const p = Object.assign(document.createElement('div'), { textContent: label });
        p.style.cssText = 'height:30px;line-height:30px;padding:0 8px;background:#111;color:#fff;white-space:nowrap;overflow:hidden';
        d.append(p, Object.assign(new Image(480), { src: thumb }));
        return d;
      }));
      await Promise.all([...document.images].map((im) => im.decode()));
    }, [list.slice(i, i + 9).map((r) => ({ label: r.path, thumb: r.thumb }))]);
    const file = `goz-kontrolu-${files.length + 1}.jpg`;
    writeFileSync(join(outDir, file), await tool.screenshot(80));
    files.push(file);
  }
  return files;
}

/** Ekran listesini çıkarmaya yardım: menü ve bağlantıları izleyerek adresleri toplar. */
export async function discover({ cfg, max = 400, minutes = 5, log }) {
  const session = await openSession(cfg, { allowLogin: true, log });
  const { chrome, state, tab } = session;
  const end = Date.now() + minutes * 60000;
  const seen = new Map();
  const queue = [];
  const records = new Set();
  const enqueue = (link) => {
    const key = normalizePath(link.split('?')[0]).replace(/\/$/, '') || '/';
    if (seen.has(key) || seen.size >= max || !isSafeLink(link)) return;
    seen.set(key, { path: key, sample: link });
    queue.push(key);
  };
  const visit = async (t, key) => {
    const s = seen.get(key);
    await t.goto(cfg.baseUrl + s.sample);
    await t.settle();
    if (await onLoginPage(cfg, t)) return;
    const page = await t.eval(pageChecks, [{}], 15000);
    delete s.error;
    Object.assign(s, { name: page.title, rows: page.rows, tabs: await t.eval(() => [...document.querySelectorAll('[role=tab]')].map((x) => x.innerText.trim()).filter(Boolean)) });
    appLinks(cfg, page.links).forEach(enqueue);
    // Kayıt ekranının örneği yoksa gezilmez, setup yolu bilsin diye listeye yazılır.
    for (const r of await readRoutes(cfg, t)) {
      if (!r.path.includes('/:')) enqueue(r.path);
      else if (!seen.has(normalizePath(r.path.replace(/:\w+/g, '0')))) records.add(r.path);
    }
  };
  try {
    // Kapalı alt menüler ilk sayfada açılır; bağlantılar ancak o zaman sayfaya eklenir.
    for (let i = 0; i < 4; i++) {
      const n = await tab.eval(() => {
        const closed = [...document.querySelectorAll('nav [aria-expanded=false],aside [aria-expanded=false],[role=navigation] [aria-expanded=false],[role=menu] [aria-expanded=false]')].filter((e) => e.checkVisibility());
        closed.forEach((e) => e.click());
        return closed.length;
      });
      if (!n) break;
      await sleep(400);
    }
    enqueue('/');
    appLinks(cfg, (await tab.eval(pageChecks, [{}], 15000)).links).forEach(enqueue);
    let active = 0;
    // Isınmamış sekme ilk ekranda takılabilir; yenisi de soğuk açılırsa takılma hiç bitmez.
    const home = cfg.baseUrl + (cfg.auth.checkPath ?? '/');
    const open = async () => (await Tab.open(chrome, cfg, state)).warmUp(home);
    const spare = [tab];
    await Promise.all(Array.from({ length: cfg.workers }, async () => {
      let t = spare.pop() ?? (await open());
      while ((queue.length || active) && Date.now() < end) {
        const key = queue.shift();
        if (!key) { await sleep(150); continue; }
        active++;
        try { await visit(t, key); } catch (e) {
          const s = seen.get(key);
          s.error = e.message.slice(0, 120);
          if (!s.retried) { s.retried = true; queue.push(key); } // bağlantıları kaybolmasın
          await t.close();
          t = await open();
        } finally { active--; }
      }
      await t.close();
    }));
    for (const path of records) if (!seen.has(normalizePath(path.replace(/:\w+/g, '0')))) seen.set(path, { path, from: parentOf(path) });
    return { screens: [...seen.values()].sort((a, b) => a.path.localeCompare(b.path)), left: queue.length };
  } finally {
    await chrome.close();
  }
}
