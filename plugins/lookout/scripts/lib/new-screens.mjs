// Gezilen ekranlardaki bağlantılardan, listede olmayan ekranları çıkarır.
import { normalizePath } from './tab.mjs';

// Bağlantıya gitmek bile işlem yapabilir (eski usul /kayit/sil/5). Yalnız tam parça eşleşir: /silinenler bir ekrandır, /sil değildir.
const ACTION = 'sil|delete|remove|destroy|onayla|approve|reddet|reject|iptal|iptal-et|cancel|gonder|send|calistir|run|execute|aktif-et|pasif-et|activate|deactivate|kilitle|lock|sifirla|reset|logout|log-out|signout|sign-out|cikis|oturum-kapat';
const DOWNLOAD = 'download|indir|export|disa-aktar|print|yazdir';
const UNSAFE = new RegExp(`/(${ACTION}|${DOWNLOAD})(?=[/?#]|$)|[?&](action|islem|cmd|do)=(${ACTION}|${DOWNLOAD})\\b|\\.(pdf|xlsx?|csv|zip|rar|docx?|pptx?|xml|json|txt|png|jpe?g|gif|svg|mp4)([?#]|$)`, 'i');
const FORM_WORD = /^(yeni|new|create|ekle|add|duzenle|edit|detay|detail)$/i;

export const isSafeLink = (link) => !UNSAFE.test(link);

/** Uygulama bir alt klasörde çalışıyorsa (https://x/portal) bağlantılardan o kısmı atar, dışarıya çıkanları eler. */
export function appLinks(cfg, links) {
  const base = new URL(cfg.baseUrl).pathname.replace(/\/$/, '');
  return base ? links.filter((l) => l === base || l.startsWith(base + '/')).map((l) => l.slice(base.length) || '/') : links;
}

const keyOf = (link) => normalizePath(link.split('?')[0]).replace(/(.)\/$/, '$1') || '/';
const parts = (key) => key.split('/').slice(1);

/** Bağlantı listede olmayan, gidilmesi güvenli bir ekran mı? */
function filter(known, cfg) {
  const exact = new Set(known.map((p) => keyOf(p.replace(/:\w+/g, '0'))));
  const patterns = known.filter((p) => /\/:\w/.test(p)).map((p) => new RegExp('^' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:\w+/g, '[^/]+') + '/?$'));
  const ignore = cfg.ignoreScreens.map((s) => new RegExp(s, 'i'));
  const isKnown = (key) => exact.has(key) || (!FORM_WORD.test(parts(key).at(-1)) && patterns.some((r) => r.test(key)));
  return (link, key) => key !== '/' && isSafeLink(link) && !isKnown(key) && !ignore.some((r) => r.test(key));
}

/** Görülüp listeye girmeyen adresler. */
export function unlisted(results, known, cfg) {
  const wanted = filter(known, cfg);
  const links = results.flatMap((r) => [...(r.links ?? []), ...(r.routes ?? []).filter((x) => !x.probe).map((x) => x.path)]);
  return [...new Set(links.filter((l) => wanted(l, routeKey(l))).map(keyOf))];
}

const routeKey = (path) => keyOf(path.replace(/:\w+/g, '0'));
const matcher = (path) => new RegExp('^' + path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:\w+/g, '[^/]+') + '/?$');

/** "/siparisler/:id/kalemler" ekranının kaydı "/siparisler" listesinden açılır. */
export const parentOf = (path) => path.split(/\/:\w+/)[0] || '/';

/**
 * `results`: gezilen ekranlar (`links`, tablo satırındakiler `rowLinks`). `known`: listedeki ve bugün denenmiş yollar.
 * Kayıt bağlantıları (/urun/klavye-siyah, /urun/fare-kablolu…) tek ekran sayılır: /urun/:id.
 */
export function findNewScreens(results, known, cfg) {
  const wanted = filter(known, cfg);
  const out = new Map();
  // React Router'dan okunan yollar kesindir: hangi bağlantının kayıt, hangisinin ekran olduğunu tahmine bırakmaz.
  const routes = [...new Map(results.flatMap((r) => (r.routes ?? []).map((x) => [x.path, { ...x, from: r.path }]))).values()].filter((x) => wanted(x.path, routeKey(x.path)));
  const fixed = new Set(results.flatMap((r) => (r.routes ?? []).map((x) => x.path)).filter((p) => !p.includes('/:')));
  const records = routes.filter((x) => x.path.includes('/:')).sort((a, b) => a.path.split('/:').length - b.path.split('/:').length).map((x) => ({ ...x, re: matcher(x.path) }));
  const recordOf = (link, key) => !fixed.has(key) && records.find((x) => x.re.test(link.split('?')[0]));
  const add = (key, link, from) => out.has(key) || !wanted(link, key) || out.set(key, { path: key, sample: link, from });
  for (const r of results) for (const link of [...(r.rowLinks ?? []), ...(r.links ?? [])]) {
    const hit = wanted(link, keyOf(link)) && recordOf(link, keyOf(link));
    if (hit && !out.has(hit.path)) out.set(hit.path, { path: hit.path, sample: link, from: r.path });
  }
  for (const x of routes) if (!x.path.includes('/:') && !out.has(x.path)) out.set(x.path, { path: x.path, sample: x.path, from: x.from, ...(x.probe && { probe: true }) });

  for (const r of results) {
    const rows = new Set(r.rowLinks ?? []);
    const groups = Map.groupBy([...rows].map((link) => ({ link, key: keyOf(link) })).filter((x) => wanted(x.link, x.key) && !recordOf(x.link, x.key)), (x) => `${parts(x.key).length}|${parts(x.key)[0]}`);
    for (const items of groups.values()) {
      const cols = parts(items[0].key).map((_, i) => new Set(items.map((x) => parts(x.key)[i])));
      const single = new Set(items.map((x) => x.key)).size === 1 && items[0].key.includes(':id');
      // Birkaç satırla kayıt mı ekran mı ayırt edilemez; tahmin etmek yerine raporda "listede yok" diye kalır.
      if (!single && !cols.some((c) => c.size >= 3)) continue;
      const key = '/' + parts(items[0].key).map((s, i) => (cols[i].size >= 3 ? ':id' : s)).join('/');
      add(key, items[0].link, r.path);
    }
  }
  for (const r of results) {
    const rows = new Set(r.rowLinks ?? []);
    for (const link of r.links ?? []) {
      const key = keyOf(link);
      if (!rows.has(link) && wanted(link, key) && !recordOf(link, key)) add(key, link, r.path);
    }
  }
  // Bağlantısı hiç görülmeyen kayıt ekranı: listesinde satıra tıklanarak açılır. Önce bağlantılar tükensin.
  if (!out.size) for (const x of records) {
    const from = parentOf(x.path);
    if (results.some((r) => r.path === from && r.rows > 0)) out.set(x.path, { path: x.path, from, click: true });
  }
  return [...out.values()];
}

/** Listenin biçimini bozmadan sonuna ekler; depodaki fark yalnız yeni satırlar olur. */
export function appendScreens(raw, added) {
  const lines = added.map((s) => '  ' + JSON.stringify(s)).join(',\n');
  const body = raw.trimEnd().replace(/\s*\]$/, '');
  return `${body}${body.trim() === '[' ? '' : ','}\n${lines}\n]\n`;
}
