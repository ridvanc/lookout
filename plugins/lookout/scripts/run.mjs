#!/usr/bin/env node
// Günlük kontrolün tek giriş noktası: ekranlar + loglar + rapor.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

if (Number(process.versions.node.split('.')[0]) < 22) {
  console.error(`Node 22 ya da üstü gerekiyor, kurulu olan ${process.versions.node}.`);
  process.exit(2);
}

const { analyze, pickToday, pickVisual, sameDay } = await import('./lib/analyze.mjs');
const { ConfigError, loadConfig, loadScreens, routeFingerprint } = await import('./lib/config.mjs');
const { appendScreens } = await import('./lib/new-screens.mjs');
const { renderHtml, renderSummary } = await import('./lib/report.mjs');
const { discover, scanUi } = await import('./ui-scan.mjs');
const { parseSince, scanLogs } = await import('./log-scan.mjs');

// Detaylarda basılan düğmelerin kapsamı değişince artırılır; ekranlara parça parça baştan bakılır.
const DETAIL_VERSION = 2;

const HELP = `Kullanım: node run.mjs [seçenekler]
  --only /a,/b       yalnız bu ekranlar (düzeltme sonrası doğrulama; geçmişi değiştirmez)
  --all              bugün bakılmış ekranlara da baştan bak
  --base-url URL     başka adreste dene, ör. http://localhost:4200
  --no-logs          loglara bakma
  --no-ui            ekranlara bakma
  --since 16h        log aralığı (varsayılan: son kontrolden beri)
  --budget 5         ekran taraması için dakika
  --no-login         oturum kapalıysa giriş penceresi açma
  --setup            kurulumun sıradaki parçası: detayına hiç inilmemiş 100 ekran (sayı: setupChunk)
  --discover         ekranları gezip adres listesi çıkar
  --root KLASÖR      proje kökü (varsayılan: bulunduğun klasör)`;

const { values: opt } = parseArgs({
  options: {
    only: { type: 'string' }, all: { type: 'boolean' }, 'base-url': { type: 'string' }, 'no-logs': { type: 'boolean' }, 'no-ui': { type: 'boolean' }, since: { type: 'string' },
    budget: { type: 'string' }, 'no-login': { type: 'boolean' }, discover: { type: 'boolean' }, setup: { type: 'boolean' }, root: { type: 'string' }, help: { type: 'boolean' },
  },
});
if (opt.help) { console.log(HELP); process.exit(0); }

const log = (m) => console.log(`[${new Date().toLocaleTimeString('tr-TR')}] ${m}`);
const pad = (n) => String(n).padStart(2, '0');
const folderName = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

async function main() {
  const now = new Date();
  const cfg = loadConfig(opt.root ?? process.cwd(), { ...(opt['base-url'] && { baseUrl: opt['base-url'] }), ...(opt.budget && { budgetMinutes: Number(opt.budget) }) });
  const outRoot = join(cfg.dir, 'cikti');
  mkdirSync(outRoot, { recursive: true });
  if (!existsSync(join(cfg.dir, '.gitignore'))) writeFileSync(join(cfg.dir, '.gitignore'), 'cikti/\nayar.yerel.json\n');

  if (opt.discover) {
    const found = await discover({ cfg, log });
    const file = join(outRoot, 'kesif.json');
    writeFileSync(file, JSON.stringify(found.screens, null, 1));
    log(`${found.screens.length} adres bulundu${found.left ? `, ${found.left} adrese süre yetmedi` : ''}: ${file}`);
    return;
  }

  let screens = loadScreens(cfg);
  const all = screens;
  const partial = !!opt.only;
  if (partial) {
    const want = opt.only.split(',').map((s) => s.trim());
    const missing = want.filter((w) => !screens.some((s) => s.path === w));
    if (missing.length) throw new ConfigError(`Ekran listesinde yok: ${missing.join(', ')}`);
    // Detay ekranı örnek kaydını liste ekranından bulur, o yüzden kaynağı da gezilir.
    const parents = screens.filter((s) => want.includes(s.path) && s.from).map((s) => s.from);
    screens = screens.filter((s) => want.includes(s.path) || parents.includes(s.path));
  }

  const stateFile = join(outRoot, 'durum.json');
  let state = { screens: {}, open: {} };
  if (existsSync(stateFile)) try { state = { ...state, ...JSON.parse(readFileSync(stateFile, 'utf8')) }; } catch { log('Önceki durum dosyası bozuk, geçmiş sıfırdan başlıyor.'); }
  const sameTarget = !state.baseUrl || state.baseUrl === cfg.baseUrl;
  if (!sameTarget && !partial) state = { screens: {}, open: {} };

  // İzin verilen istekler değişince dün açılmayan pencere bugün açılabilir.
  const allowed = cfg.allowUrls.join('\n');
  const retry = (state.allowed ?? '') !== allowed;
  if (retry) state = { ...state, allowed };
  for (const s of Object.values(state.screens)) {
    // Daha az düğmeye basan eski sürümün baktığı ekrana baştan bakılır.
    if (s.setupAt && s.setupV !== DETAIL_VERSION) for (const k of ['setupAt', 'detailAt', 'detailFrom', 'idle', 'idleAt']) delete s[k];
    // Bir şey açmayan düğmeler ayda bir yeniden denenir.
    if (retry || now - Date.parse(s.idleAt ?? now) > 30 * 86400e3) for (const k of ['idle', 'idleAt']) delete s[k];
  }

  // Kurulum parça parça ilerler: detayına bir kez bile inilmemiş ekran kaldıkça her çalıştırma sıradakileri alır.
  const isLeft = (s) => !state.screens[s.path]?.setupAt;
  const left = screens.filter(isLeft).length;
  if (opt.setup) {
    if (!left) { log(`Kurulum bitmiş: ${screens.length} ekranın hepsinin detaylarına inildi.`); return; }
    const chunk = screens.filter(isLeft).sort((a, b) => !!b.priority - !!a.priority).slice(0, cfg.setupChunk);
    const parents = new Set(chunk.map((s) => s.from).filter(Boolean));
    screens = screens.filter((s) => chunk.includes(s) || parents.has(s.path));
    log(`Kurulum: kalan ${left} ekrandan ${chunk.length} tanesine bakılacak`);
  }
  // Aynı gün ikinci çalıştırma bütün listeyi baştan gezmez. Günün ilk kontrolü her zaman tamdır.
  let skippedToday = 0;
  if (!partial && !opt.setup && !opt.all && !opt['no-ui'] && !retry) {
    const today = pickToday(screens, state, now, screens.filter(isLeft).slice(0, cfg.setupChunk));
    skippedToday = screens.length - today.length;
    screens = today;
    if (skippedToday) log(`Bugün bakılmış ${skippedToday} ekran atlanıyor (hepsi için --all)`);
  }
  const narrow = skippedToday > 0;
  const worried = new Set(Object.values(state.open).filter((v) => v.details).map((v) => v.screen));
  const details = partial || opt.setup
    ? { minutes: 60, limit: partial ? Infinity : cfg.setupChunk, revisit: partial, worried }
    : { minutes: cfg.detailMinutes && Math.min(15, cfg.detailMinutes + left * 0.12), limit: cfg.setupChunk, revisit: left < 20 && !narrow, perScreen: left < 20 ? 60000 : undefined, worried };

  const outDir = join(outRoot, (partial ? 'dogrulama_' : '') + folderName(now));
  for (const d of ['ekran', 'kanit']) mkdirSync(join(outDir, d), { recursive: true });

  let ui = null;
  if (!opt['no-ui']) {
    log(`${screens.length} ekran taranıyor: ${cfg.baseUrl}`);
    ui = await scanUi({ cfg, screens, outDir, deadline: Date.now() + cfg.budgetMinutes * 60000, known: all, history: partial ? {} : state.screens, details, allowLogin: !opt['no-login'], tallShots: partial, findNew: !partial, log });
    if (ui.added?.length) {
      const file = join(cfg.dir, 'ekranlar.json');
      writeFileSync(file, appendScreens(readFileSync(file, 'utf8'), ui.added));
      screens = [...screens, ...ui.added];
      log(`${ui.added.length} yeni ekran listeye eklendi`);
    }
    log(ui.ok ? `Ekranlar bitti: ${ui.results.length}/${screens.length}` : ui.message);
  }

  try {
    let logs = null;
    let since = null;
    if (!opt['no-logs'] && (!partial || opt.since)) {
      const wanted = opt.since ?? (cfg.logSince === 'auto' ? null : cfg.logSince);
      const last = Date.parse(state.lastLogUntil ?? '');
      // Hafta sonu sonrası pazartesi günü cuma akşamından beri olan her şeye bakılır, en çok 4 gün.
      since = new Date(wanted ? now - parseSince(wanted) : Math.max(last || now - 16 * 3600e3, now - 96 * 3600e3));
      const failing = (ui?.results ?? []).flatMap((r) => r.findings).filter((f) => f.api && !['dup_calls', 'slow_api'].includes(f.kind)).map((f) => f.api);
      if (cfg.logs.length) log(`Loglara bakılıyor: ${cfg.logs.map((s) => s.name).join(', ')}`);
      logs = await scanLogs({
        sources: cfg.logs, since, until: new Date(), slowMs: cfg.thresholds.logSlowMs, cwd: cfg.root,
        correlate: { traceIds: [...new Set(failing.map((a) => a.trace).filter(Boolean))], paths: [...new Set(failing.map((a) => a.rawPath))] },
      });
    }

    const added = ui?.added ?? [];
    const listed = [...all, ...added];
    const { groups, silenced, fixed, next } = analyze({ cfg, ui, logs, state, now, partial, narrow });
    let setup = null;
    if (ui?.ok && !partial && details.minutes) {
      const done = (p) => { (next.screens[p] ??= {}).setupAt ??= now.toISOString(); next.screens[p].setupV = DETAIL_VERSION; };
      // Açılamayan ya da örnek kaydı olmayan ekran kurulumu bekletmez, raporda zaten yazar.
      for (const r of ui.results) if (r.detailsDone || !r.todo) done(r.path);
      for (const p of ui.unresolved) done(p);
      if (left || added.length) setup = { total: listed.length, left: listed.filter((s) => !next.screens[s.path]?.setupAt).length, chunk: cfg.setupChunk };
    }
    let visual = null;
    if (ui?.ok && !partial && cfg.visualPerDay > 0) {
      for (const s of added) next.screens[s.path].addedAt = now.toISOString();
      // Gözle bakma payı günlüktür: bugün bakılan ekran ikinci kontrolde yeniden gösterilmez.
      const seen = (p) => narrow && sameDay(state.screens[p]?.visualAt, now);
      const quota = Math.max(0, cfg.visualPerDay - all.filter((s) => seen(s.path)).length);
      const pick = pickVisual(ui.results.filter((r) => !seen(r.path)), { ...state, screens: { ...state.screens, ...Object.fromEntries(added.map((s) => [s.path, next.screens[s.path]])) } }, quota);
      visual = { changed: pick.changed, files: await ui.makeSheets(pick.list) };
      for (const r of pick.list) next.screens[r.path].visualAt = now.toISOString();
    }

    const fp = routeFingerprint(cfg);
    const data = {
      project: cfg.project, env: cfg.env, baseUrl: cfg.baseUrl, now, since, ui, logs, groups, silenced, fixed, visual, partial, added, setup, skippedToday, screenCount: Math.max(partial ? screens.length : listed.length, ui?.results?.length ?? 0),
      routesChanged: !!(fp && state.routes && fp !== state.routes), durationMs: Date.now() - now,
      sampleOf: Object.fromEntries((ui?.results ?? []).filter((r) => r.url).map((r) => [r.path, r.url.replace(cfg.baseUrl, '')])),
    };
    writeFileSync(join(outDir, 'ozet.md'), renderSummary(data));
    writeFileSync(join(outDir, 'rapor.html'), renderHtml(data));
    const slim = (ui?.results ?? []).map(({ thumb, hash, links, rowLinks, routes, todo, details, ...r }) => ({ ...r, details: details?.map((x) => x.name) }));
    writeFileSync(join(outDir, 'rapor.json'), JSON.stringify({ ...data, ui: ui && { ...ui, results: slim }, groups: groups.map(({ logs: _, ...g }) => g) }, null, 1));

    if (!partial) {
      Object.assign(next, { baseUrl: cfg.baseUrl, lastRun: now.toISOString(), routes: fp });
      if (logs?.sources.length && logs.sources.every((s) => s.ok)) next.lastLogUntil = now.toISOString();
      writeFileSync(stateFile, JSON.stringify(next));
    }
    const old = readdirSync(outRoot).filter((f) => /^(dogrulama_)?\d{4}-/.test(f)).sort((a, b) => a.replace('dogrulama_', '').localeCompare(b.replace('dogrulama_', '')));
    for (const f of old.slice(0, -cfg.keepRuns)) rmSync(join(outRoot, f), { recursive: true, force: true });

    log(`Bitti. ${groups.length} bulgu, ${listed.length} ekranlık listeden ${ui?.results?.length ?? 0} ekran tarandı.`);
    if (setup?.left) log(`Kurulum: ${setup.total - setup.left}/${setup.total} ekran bitti, ${setup.left} ekran kaldı.`);
    console.log(`ÖZET: ${join(outDir, 'ozet.md')}`);
    console.log(`RAPOR: ${join(outDir, 'rapor.html')}`);
    if (ui && !ui.ok) process.exitCode = { oturum: 3, erisim: 4, tarayici: 5 }[ui.reason];
  } finally {
    await ui?.close?.();
  }
}

main().catch((e) => {
  if (e instanceof ConfigError || /^(Chrome|Süre)/.test(e.message)) console.error(`HATA: ${e.message}`);
  else console.error(e);
  process.exit(e.name === 'LoginNeeded' ? 3 : 2);
});
