#!/usr/bin/env node
// Günlük kontrolün tek giriş noktası: ekranlar + loglar + rapor.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

if (Number(process.versions.node.split('.')[0]) < 22) {
  console.error(`Node 22 ya da üstü gerekiyor, kurulu olan ${process.versions.node}.`);
  process.exit(2);
}

const { analyze, pickVisual } = await import('./lib/analyze.mjs');
const { ConfigError, loadConfig, loadScreens, routeFingerprint } = await import('./lib/config.mjs');
const { appendScreens } = await import('./lib/new-screens.mjs');
const { renderHtml, renderSummary } = await import('./lib/report.mjs');
const { discover, scanUi } = await import('./ui-scan.mjs');
const { parseSince, scanLogs } = await import('./log-scan.mjs');

const HELP = `Kullanım: node run.mjs [seçenekler]
  --only /a,/b       yalnız bu ekranlar (düzeltme sonrası doğrulama; geçmişi değiştirmez)
  --base-url URL     başka adreste dene, ör. http://localhost:4200
  --no-logs          loglara bakma
  --no-ui            ekranlara bakma
  --since 16h        log aralığı (varsayılan: son kontrolden beri)
  --budget 5         ekran taraması için dakika
  --no-login         oturum kapalıysa giriş penceresi açma
  --discover         ekranları gezip adres listesi çıkar
  --root KLASÖR      proje kökü (varsayılan: bulunduğun klasör)`;

const { values: opt } = parseArgs({
  options: {
    only: { type: 'string' }, 'base-url': { type: 'string' }, 'no-logs': { type: 'boolean' }, 'no-ui': { type: 'boolean' }, since: { type: 'string' },
    budget: { type: 'string' }, 'no-login': { type: 'boolean' }, discover: { type: 'boolean' }, root: { type: 'string' }, help: { type: 'boolean' },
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
  const total = screens.length;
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

  const outDir = join(outRoot, (partial ? 'dogrulama_' : '') + folderName(now));
  for (const d of ['ekran', 'kanit']) mkdirSync(join(outDir, d), { recursive: true });

  let ui = null;
  if (!opt['no-ui']) {
    log(`${screens.length} ekran taranıyor: ${cfg.baseUrl}`);
    const lastSeen = Object.fromEntries(Object.entries(state.screens).map(([k, v]) => [k, v.scannedAt]));
    ui = await scanUi({ cfg, screens, outDir, deadline: Date.now() + cfg.budgetMinutes * 60000, lastSeen, allowLogin: !opt['no-login'], tallShots: partial, findNew: !partial, log });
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
    const { groups, silenced, fixed, next } = analyze({ cfg, ui, logs, state, now, partial });
    let visual = null;
    if (ui?.ok && !partial && cfg.visualPerDay > 0) {
      for (const s of added) next.screens[s.path].addedAt = now.toISOString();
      const pick = pickVisual(ui.results, { ...state, screens: { ...state.screens, ...Object.fromEntries(added.map((s) => [s.path, next.screens[s.path]])) } }, cfg.visualPerDay);
      visual = { changed: pick.changed, files: await ui.makeSheets(pick.list) };
      for (const r of pick.list) next.screens[r.path].visualAt = now.toISOString();
    }

    const fp = routeFingerprint(cfg);
    const data = {
      project: cfg.project, env: cfg.env, baseUrl: cfg.baseUrl, now, since, ui, logs, groups, silenced, fixed, visual, partial, added, screenCount: Math.max(screens.length, ui?.results?.length ?? 0),
      routesChanged: !!(fp && state.routes && fp !== state.routes), durationMs: Date.now() - now,
      sampleOf: Object.fromEntries((ui?.results ?? []).filter((r) => r.url).map((r) => [r.path, r.url.replace(cfg.baseUrl, '')])),
    };
    writeFileSync(join(outDir, 'ozet.md'), renderSummary(data));
    writeFileSync(join(outDir, 'rapor.html'), renderHtml(data));
    const slim = (ui?.results ?? []).map(({ thumb, hash, links, rowLinks, ...r }) => r);
    writeFileSync(join(outDir, 'rapor.json'), JSON.stringify({ ...data, ui: ui && { ...ui, results: slim }, groups: groups.map(({ logs: _, ...g }) => g) }, null, 1));

    if (!partial) {
      Object.assign(next, { baseUrl: cfg.baseUrl, lastRun: now.toISOString(), routes: fp });
      if (logs?.sources.length && logs.sources.every((s) => s.ok)) next.lastLogUntil = now.toISOString();
      writeFileSync(stateFile, JSON.stringify(next));
    }
    const old = readdirSync(outRoot).filter((f) => /^(dogrulama_)?\d{4}-/.test(f)).sort((a, b) => a.replace('dogrulama_', '').localeCompare(b.replace('dogrulama_', '')));
    for (const f of old.slice(0, -cfg.keepRuns)) rmSync(join(outRoot, f), { recursive: true, force: true });

    log(`Bitti. ${groups.length} bulgu, ${total + added.length} ekranlık listeden ${ui?.results?.length ?? 0} ekran tarandı.`);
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
