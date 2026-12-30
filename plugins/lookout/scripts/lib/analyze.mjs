import { hash } from './config.mjs';
import { parentOf } from './new-screens.mjs';

// 'tasarım' arıza değildir: ölçülebilen boşluk ve yerleşim kusurları ayrı başlıkta durur.
export const SEVERITIES = ['kritik', 'yüksek', 'orta', 'düşük', 'tasarım'];

// [önem, grup başlığı, kaç ekranda görülürse kritik]
const KINDS = {
  crash: ['kritik', 'Ekran sekmeyi çökertiyor'],
  frozen: ['kritik', 'Ekran donuyor'],
  blank_page: ['yüksek', 'Ekran bembeyaz açılıyor', 3],
  page_http: ['yüksek', null, 5],
  nav_error: ['yüksek', 'Ekran açılmıyor', 5],
  not_found: ['orta', 'Bağlantı "Sayfa bulunamadı" ekranına çıkıyor'],
  api_5xx: ['yüksek', null, 5],
  api_failed: ['yüksek', null, 5],
  api_hang: ['yüksek', null, 5],
  body_error: ['yüksek', null, 5],
  page_exception: ['yüksek', null, 5],
  spinner: ['yüksek', 'Yükleniyor göstergesi kaybolmuyor', 5],
  rows_lost: ['yüksek', 'Önceden kayıt gelen ekran bugün boş', 5],
  empty_expected: ['yüksek', 'Kayıt gelmesi gereken ekran boş', 5],
  empty_render: ['yüksek', 'API kayıt döndürüyor ama tablo boş', 5],
  dead_button: ['orta', 'Detay düğmesi bir şey açmıyor'],
  covered_control: ['orta', 'Tıklanamayan düğme/alan'],
  api_auth: ['orta', null],
  api_4xx: ['orta', null],
  login_redirect: ['orta', 'Oturum açıkken giriş sayfasına atıyor'],
  slow_page: ['orta', 'Yavaş açılan ekran'],
  slow_api: ['orta', null],
  header_misalign: ['orta', 'Tablo başlığı kolonla hizalı değil'],
  header_hscroll: ['orta', 'Sağa kaydırınca başlık gövdeyle gitmiyor'],
  header_lost: ['orta', 'Kaydırınca tablo başlığı kayboluyor'],
  header_drift: ['orta', 'Kaydırırken tablo başlığı oynuyor'],
  header_transparent: ['orta', 'Sabit başlık saydam, satırlar altından görünüyor'],
  header_covered: ['orta', 'Kaydırınca tablo başlığının üstü örtülüyor'],
  overflow_x: ['orta', 'Sayfa yatayda taşıyor'],
  junk_text: ['orta', 'Ekranda undefined / Invalid Date gibi ham değer'],
  raw_i18n: ['orta', 'Çevrilmemiş metin anahtarı'],
  raw_date: ['orta', 'Tarih ham biçimde'],
  low_contrast: ['orta', 'Okunmayan soluk yazı'],
  write_on_load: ['orta', null],
  slower: ['düşük', 'Normalinden yavaş açılan ekran'],
  slow_under_load: ['düşük', 'Yalnız yük altında yavaş'],
  header_not_sticky: ['düşük', 'Uzun listede başlık sabit değil'],
  redirected: ['düşük', 'Ekran başka adrese yönleniyor'],
  dialog: ['düşük', 'Açılışta uyarı kutusu'],
  console_error: ['düşük', null],
  asset_missing: ['düşük', null],
  broken_image: ['düşük', 'Yüklenmeyen resim'],
  clipped_text: ['düşük', 'Kesik yazı'],
  dup_calls: ['düşük', null],
  style_outlier: ['düşük', 'Görünümü diğer ekranlardan farklı'],
  date_outlier: ['düşük', 'Tarih biçimi diğer ekranlardan farklı'],
  field_misaligned: ['tasarım', 'Form alanları hizasız'],
  form_layout: ['tasarım', 'Form ekranı iyi kullanmıyor'],
  empty_space: ['tasarım', 'İçeriğin ortasında gereksiz boşluk'],
  step_failed: ['düşük', 'Ayardaki ekran adımı çalışmıyor'],
  scan_error: ['düşük', 'İncelenemeyen ekran'],
};
const STYLE_NAMES = { baslik: 'Sayfa başlığı', birincil_dugme: 'Ana düğme', tablo_basligi: 'Tablo başlığı', tablo_hucresi: 'Tablo yazısı', tarih_bicimi: 'Tarih biçimi' };
// Ekran zaten bozuksa boşluk/yavaşlık karşılaştırması anlamsız olur.
const HARD = new Set(['not_found', 'crash', 'frozen', 'blank_page', 'page_http', 'nav_error', 'api_5xx', 'api_failed', 'api_hang', 'body_error', 'page_exception', 'spinner']);

// Bunlar ekranları birbiriyle karşılaştırır; listenin bir parçasına bakınca ne bulunur ne çözülmüş sayılır.
const COMPARED = new Set(['style_outlier', 'date_outlier'].map((k) => hash(`${k}|`, 6)));

const raise = (sev) => SEVERITIES[Math.max(0, SEVERITIES.indexOf(sev) - 1)];
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const secs = (ms) => (ms / 1000).toFixed(1).replace('.', ',') + ' sn';

/** Çoğunluğun stilinden ayrılan ekranları bulur. */
function styleOutliers(results) {
  const out = [];
  for (const key of Object.keys(STYLE_NAMES)) {
    const have = results.filter((r) => r.style?.[key]);
    if (have.length < 8) continue;
    const counts = Map.groupBy(have, (r) => r.style[key]);
    const [common, group] = [...counts].sort((a, b) => b[1].length - a[1].length)[0];
    if (group.length / have.length < 0.7) continue;
    for (const [value, rs] of counts) {
      if (value === common || rs.length / have.length > 0.15) continue;
      for (const r of rs) if (key !== 'tablo_basligi' || !r.findings.some((f) => f.kind === 'header_transparent')) out.push([r, { kind: key === 'tarih_bicimi' ? 'date_outlier' : 'style_outlier', sig: '', detail: `${STYLE_NAMES[key]}: ${value}. Diğer ekranlarda: ${common}` }]);
    }
  }
  return out;
}

/** Önceki günlerle karşılaştırınca ortaya çıkan bulgular. */
function historyFindings(r, prev) {
  if (!prev || r.findings.some((f) => HARD.has(f.kind))) return;
  if (prev.rows > 0 && r.rows === 0 && r.hasGrid) {
    r.findings = r.findings.filter((f) => f.kind !== 'empty_expected');
    r.findings.push({ kind: 'rows_lost', sig: '', detail: `Önceden kayıt vardı (${prev.rows} satır), bugün boş` });
  }
  const usual = prev.loads?.length >= 3 ? median(prev.loads) : null;
  if (usual && r.loadMs > usual * 2 && r.loadMs - usual > 1500 && !r.findings.some((f) => f.kind.startsWith('slow'))) {
    r.findings.push({ kind: 'slower', sig: '', detail: `${secs(r.loadMs)} içinde açıldı, normali ${secs(usual)}` });
  }
}

function uiGroups(results, cfg) {
  const groups = new Map();
  for (const r of results) for (const f of r.findings) {
    if (f.kind === 'header_lost' && f.ownBox === false) f.kind = 'header_not_sticky';
    const id = `${f.kind}|${f.sig}`;
    if (!groups.has(id)) groups.set(id, { area: 'ekran', kind: f.kind, id: hash(id, 6), items: [] });
    groups.get(id).items.push({ screen: r.path, name: r.name, priority: r.priority, ...f });
  }
  return [...groups.values()].map((g) => {
    const [base, title, critAt] = KINDS[g.kind];
    const screens = [...new Set(g.items.map((i) => i.screen))];
    let severity = base;
    if (critAt && (screens.length >= critAt || g.items.some((i) => i.priority))) severity = 'kritik';
    if (g.kind === 'slow_page' && results.some((r) => screens.includes(r.path) && r.loadMs > cfg.thresholds.pageMs * 2)) severity = 'yüksek';
    const repeats = g.items.map((i) => i.repeat).filter(Boolean);
    return { ...g, severity, screens, title: title ?? g.items[0].detail, intermittent: repeats.length > 0 && repeats.every((x) => x === '1/2') };
  });
}

function logSeverity(g, spike) {
  const n = g.count;
  let s = { bellek: 'kritik', disk: 'kritik', havuz: 'kritik', kilit: 'yüksek', zaman_asimi: n >= 5 ? 'yüksek' : 'orta', baglanti: n >= 10 ? 'yüksek' : 'orta', yetki: 'düşük', yavas: n >= 20 || g.maxMs > 10000 ? 'orta' : 'düşük' }[g.category] ?? (n >= 20 ? 'yüksek' : 'orta');
  if (spike) s = raise(s);
  return s;
}

function ignored(cfg, g, today) {
  return cfg.ignore.find((i) => {
    if (i.until && i.until < today) return false;
    if (i.id) return i.id === g.id;
    return (!i.screen || g.screens?.every((s) => s === i.screen)) && i.match && new RegExp(i.match, 'i').test(g.title);
  });
}

/** Ham sonuçları gruplar, önem verir, önceki kontrolle karşılaştırır ve yeni durumu hesaplar. */
export function analyze({ cfg, ui, logs, state, now, partial, narrow = false }) {
  const today = now.toLocaleDateString('sv'); // yerel gün, yyyy-aa-gg
  const results = ui?.ok ? ui.results : [];
  const scanned = new Set(results.map((r) => r.path));
  const looked = new Map(results.map((r) => [r.path, r]));
  // Detay penceresindeki bulgu, ancak o pencere bugün yine açıldıysa çözülmüş sayılır.
  const checked = (v) => scanned.has(v.screen) && (!v.details || looked.get(v.screen).detailsWhole || v.details.every((d) => looked.get(v.screen).looked?.includes(d)));
  if (!partial) for (const r of results) historyFindings(r, state.screens[r.path]);
  if (!partial && !narrow) for (const [r, f] of styleOutliers(results)) r.findings.push(f);

  const all = uiGroups(results, cfg);
  for (const g of logs?.groups ?? []) {
    const prev = state.open[`log|${g.key}`];
    const spike = prev?.perHour && g.count >= 10 && g.perHour >= prev.perHour * 3 ? Math.round(g.perHour / prev.perHour) : null;
    all.push({ area: 'log', kind: g.category, id: g.key.slice(0, 6), severity: logSeverity(g, spike), title: g.title, spike, log: g });
  }

  const keysOf = (g) => (g.area === 'log' ? [`log|${g.log.key}`] : [...new Set(g.items.map((i) => `ui|${g.id}|${i.screen}`))]);
  const open = { ...state.open };
  for (const g of all) {
    const keys = keysOf(g);
    g.fresh = keys.filter((k) => !state.open[k]).length;
    g.status = g.fresh === keys.length ? 'yeni' : g.fresh ? 'yayılıyor' : 'devam';
    g.since = keys.map((k) => state.open[k]?.first).filter(Boolean).sort()[0] ?? today;
  }

  // UI hatasını, aynı istek numarasını ya da yolu taşıyan log kaydına bağla.
  const logGroups = all.filter((g) => g.area === 'log');
  for (const g of all) {
    if (g.area !== 'ekran') continue;
    const traces = new Set(g.items.map((i) => i.api?.trace).filter(Boolean));
    const paths = new Set(g.items.filter((i) => i.api && !i.kind.startsWith('dup')).map((i) => i.api.rawPath));
    const linked = logGroups.filter((l) => l.log.traceHits.some((t) => traces.has(t)));
    g.logs = linked.length ? linked : logGroups.filter((l) => l.kind !== 'yavas' && l.log.pathHits.some((p) => paths.has(p)));
  }

  const silenced = all.filter((g) => ignored(cfg, g, today));
  const groups = all.filter((g) => !silenced.includes(g)).sort((a, b) =>
    SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || (b.status === 'yeni') - (a.status === 'yeni') || (b.screens?.length ?? b.log.count) - (a.screens?.length ?? a.log.count));
  groups.forEach((g, i) => (g.no = i + 1));
  for (const g of groups) g.logNos = (g.logs ?? []).map((l) => l.no).filter(Boolean);

  // Dün açık olup bugün bakıldığı hâlde çıkmayanlar çözülmüştür. Bakılamayanlar açık kalır.
  const present = new Set(all.flatMap(keysOf));
  const okSources = new Set((logs?.sources ?? []).filter((s) => s.ok).map((s) => s.name));
  const resolved = new Map();
  if (!partial) {
    for (const [k, v] of Object.entries(state.open)) {
      if (present.has(k) || (narrow && COMPARED.has(k.split('|')[1])) || !(v.source ? okSources.has(v.source) : checked(v))) continue;
      delete open[k];
      const id = `${v.title}|${v.severity}`;
      resolved.set(id, { title: v.title, severity: v.severity, screens: [...(resolved.get(id)?.screens ?? []), ...(v.screen ? [v.screen] : [])] });
    }
    for (const g of all) for (const k of keysOf(g)) {
      const screen = g.area === 'ekran' && k.split('|').slice(2).join('|');
      const items = g.items?.filter((i) => i.screen === screen) ?? [];
      const details = items.length && items.every((i) => i.layer) && { details: [...new Set(items.map((i) => i.at))] };
      open[k] = { first: state.open[k]?.first ?? today, title: g.title, severity: g.severity, ...(g.area === 'log' ? { source: g.log.source, perHour: g.log.perHour } : { screen, ...details }) };
    }
  }
  // Çözülen grup başka ekranlarda sürüyorsa "çözüldü" deme.
  const stillOpen = new Set(Object.values(open).map((v) => v.title));
  const fixed = [...resolved.values()].filter((r) => !stillOpen.has(r.title) && r.severity !== 'düşük');

  const screens = { ...state.screens };
  for (const r of results) {
    const p = screens[r.path] ?? {};
    const broken = r.findings.some((f) => HARD.has(f.kind));
    // Boş kalan ekranın eski satır sayısı saklanır; yoksa 0 olağan sayılır, bulgu ertesi gün düzelmiş görünür.
    const lost = r.findings.some((f) => f.kind === 'rows_lost');
    screens[r.path] = { ...p, scannedAt: now.toISOString(), ...(!broken && { rows: lost ? p.rows : r.rows, hash: r.hash, loads: [...(p.loads ?? []), r.loadMs].slice(-10) }), ...(r.detailsDone && { detailAt: now.toISOString() }), ...(r.idle && { idle: [...new Set([...(p.idle ?? []), ...r.idle])], idleAt: p.idleAt ?? now.toISOString() }), ...(r.todo && { detailFrom: r.detailFrom ?? p.detailFrom ?? 0 }) };
  }
  return { groups, silenced, fixed, next: { ...state, version: 1, screens, open } };
}

export const sameDay = (iso, now) => !!iso && new Date(iso).toLocaleDateString('sv') === now.toLocaleDateString('sv');

/**
 * Bugün daha önce kontrol yapıldıysa yeniden bakılacak ekranlar: bugün bakılmamış, arızası açık, öncelikli
 * ve kurulumda sırası gelen (`left`) ekranlar. Örnek kaydını listeden bulan ekranın listesi de gelir.
 */
export function pickToday(screens, state, now, left = []) {
  const minor = new Set(['düşük', 'tasarım']);
  const broken = new Set(Object.values(state.open).filter((v) => v.screen && !minor.has(v.severity)).map((v) => v.screen));
  const want = screens.filter((s) => s.priority || broken.has(s.path) || left.includes(s) || !sameDay(state.screens[s.path]?.scannedAt, now));
  const parents = new Set(want.filter((s) => /\/:\w/.test(s.path) && !s.start && !s.sample).map((s) => s.from ?? parentOf(s.path)));
  return screens.filter((s) => want.includes(s) || parents.has(s.path));
}

// Liste ilk kez dolarken yüzlerce yeni ekran gelebilir; o gün sığmayan ertesi günlerde ilk sıradadır.
const MAX_NEW_VISUAL = 36;

/**
 * Bugün gözle bakılacak ekranlar: önce görüntüsü değişenler, sonra en uzun süredir bakılmayanlar.
 * Yeni ekranlar (`addedAt` yazılı, henüz bakılmamış) bu sayının üstüne eklenir.
 */
export function pickVisual(results, state, count) {
  const diff = (a, b) => {
    if (!a || !b || a.length !== b.length) return 0;
    let n = 0;
    for (let i = 0; i < a.length; i += 2) n += Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16));
    return n / (a.length / 2);
  };
  const usable = results.filter((r) => r.thumb && !r.findings.some((f) => HARD.has(f.kind)));
  const isNew = (r) => state.screens[r.path]?.addedAt && !state.screens[r.path].visualAt;
  const fresh = usable.filter(isNew).slice(0, MAX_NEW_VISUAL);
  const ok = usable.filter((r) => !isNew(r));
  const changed = ok.map((r) => [r, diff(r.hash, state.screens[r.path]?.hash)]).filter(([, d]) => d > 10).sort((a, b) => b[1] - a[1]).map(([r]) => r).slice(0, Math.ceil(count / 2));
  const rest = ok.filter((r) => !changed.includes(r)).sort((a, b) => (Date.parse(state.screens[a.path]?.visualAt ?? 0) || 0) - (Date.parse(state.screens[b.path]?.visualAt ?? 0) || 0));
  return { changed: changed.map((r) => r.path), list: [...fresh, ...[...changed, ...rest].slice(0, count)] };
}
