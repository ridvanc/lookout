// Adında "detay" geçmeyen düğmelerin açtığı popup ve drawer'lar. Her pencerenin içinde başka bir bozuk metin var:
// bulunduysa pencere gerçekten açılmıştır. Veri değiştiren hiçbir istek sunucuya ulaşmamalıdır.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { readsOnly } from '../plugins/lookout/scripts/lib/tab.mjs';

const HTML = `<!doctype html><html lang="tr"><meta charset="utf-8"><title>Deneme</title>
<style>body{margin:16px;font:16px sans-serif;background:#fff;color:#222}td,th{padding:6px 24px 6px 0;text-align:left}.link{cursor:pointer;color:#0645ad}
.perde{position:fixed;inset:0;background:#0006}.cekmece{position:absolute;right:0;top:0;bottom:0;width:560px;background:#fff;padding:24px}
.kart{cursor:pointer;width:260px;padding:16px;border:1px solid #ccc}.bildirim{position:fixed;right:16px;top:16px;padding:16px;background:#fff;border:1px solid #ccc}
footer{margin-top:24px}</style>
<nav><a href="/">Müşteriler</a> <a href="/izgara">Izgara</a></nav><main></main><script>
const main = document.querySelector('main');
const post = (u, b = '{}') => fetch('/api/' + u, { method: 'POST', body: b }).then((r) => r.json());
/** Drawer: rol yazılmamış, yalnız konumuyla pencere olduğu anlaşılır. */
const drawer = (html, map = {}) => {
  const d = document.createElement('div');
  d.className = 'perde'; d.style.zIndex = 1000;
  d.innerHTML = '<div class="cekmece">' + html + '</div>';
  document.body.append(d);
  for (const [k, f] of Object.entries(map)) d.querySelectorAll('[data-k="' + k + '"]').forEach((b) => (b.onclick = () => f(b)));
};
const bozuk = (ad) => '<p>' + ad + ' tarihi: Invalid Date</p>';
addEventListener('keydown', (e) => e.key === 'Escape' && [...document.querySelectorAll('.perde')].at(-1)?.remove());
const bildir = (t) => { const d = document.createElement('div'); d.className = 'bildirim toast'; d.style.zIndex = 2000; d.textContent = t; document.body.append(d); };
const btn = (k, t, x = '') => '<button data-k="' + k + '" ' + x + '>' + t + '</button>';
const svg = (c) => '<svg class="' + c + '" width="18" height="18"><rect width="18" height="18"/></svg>';

if (location.pathname === '/izgara') {
  // Tıklamayı satır değil ızgaranın kendisi dinler (AG Grid böyle çalışır).
  main.innerHTML = '<h1>Izgara</h1><div role="grid" class="ag-root"><div role="row"><span role="columnheader">No</span> <span role="columnheader">Ad</span></div>' +
    [1, 2, 3].map((n) => '<div role="row" class="ag-row"><span role="gridcell">' + n + '</span> <span role="gridcell">Kayıt</span></div>').join('') + '</div>';
  document.querySelector('.ag-root').addEventListener('dblclick', (e) => e.target.closest('.ag-row') && drawer('<h2>Kayıt</h2>' + bozuk('Izgara')));
} else {
  main.innerHTML = '<h1>Müşteriler</h1><p>' + btn('yeni', 'Yeni Ekle') + btn('filtre', 'Filtreler') + btn('menu', 'Kolonlar') + btn('hesap', 'Bakiyeleri yenile') + btn('ekstre', 'Ekstre') + btn('ara', 'Ara') + btn('sil', svg('lucide-trash-2')) + btn('kart', 'Müşteri kartı') + btn('balon', 'Özet bilgi') + btn('olustur', 'Oluştur', 'aria-haspopup="menu"') + '</p>' +
    '<div class="kart" data-k="ozet"><h3>Bekleyenler</h3><p>14 kayıt</p></div>' +
    '<table><thead><tr><th>No</th><th>Ad</th><th>Tutar</th><th></th></tr></thead><tbody>' + [1, 2, 3].map((n) => '<tr><td><a data-k="no" class="link">' + (1000 + n) + '</a></td><td><span class="link" data-k="ad">Müşteri ' + n + '</span></td><td>' + n + '0,00</td><td>' +
      btn('duzenle', 'Düzenle') + btn('bos', svg('x')) + btn('simge', svg('x')) + btn('kaldir', '<i class="fa fa-trash"></i>&nbsp;') + '</td></tr>').join('') + '</tbody></table>';
  const on = (k, f, type = 'onclick') => main.querySelectorAll('[data-k="' + k + '"]').forEach((e) => (e[type] = f));
  on('yeni', () => drawer('<h2>Yeni müşteri</h2><p><label>Ad <input></label></p>' + bozuk('Yeni') + btn('sec', 'Şehir seç') + '<footer>' + btn('ekle', 'Ekle') + btn('kaydet', 'Kaydet') + '</footer>', {
    sec: () => drawer('<h2>Şehirler</h2>' + bozuk('Şehir')), ekle: () => post('musteri/ekle'), kaydet: () => post('musteri/kaydet') }));
  on('filtre', () => drawer('<h2>Filtre</h2>' + bozuk('Filtre')));
  on('menu', () => drawer('<h2>Kolonlar</h2>' + bozuk('Kolon')), 'onpointerdown'); // Radix menüsü tıklamayı değil basmayı dinler
  on('balon', (e) => e.currentTarget.insertAdjacentHTML('afterend', '<div class="ant-popover perde" style="position:absolute;inset:auto;z-index:1030"><div role="tooltip" style="width:300px;height:120px;background:#fff">' + bozuk('Balon') + '</div></div>'));
  on('olustur', (e) => {
    e.currentTarget.insertAdjacentHTML('afterend', '<div role="menu" class="menu"><div role="menuitem" data-k="fatura">Fatura</div><div role="menuitem" data-k="toplu">Toplu sil</div></div>');
    const m = document.querySelector('.menu');
    m.children[0].onclick = () => { m.remove(); drawer('<h2>Fatura</h2>' + bozuk('Fatura')); };
    m.children[1].onclick = () => post('musteri/toplu-sil');
  });
  on('ozet', () => drawer('<h2>Bekleyenler</h2>' + bozuk('Kart')));
  on('no', () => drawer('<h2>Hareket</h2>' + bozuk('Numara')));
  on('ad', async () => { const r = await post('musteri/getir'); drawer('<h2>Müşteri</h2><h3>' + r.ad + '</h3>' + bozuk('Ad')); });
  on('duzenle', () => drawer('<h2>Müşteri düzenle</h2><p><label>Vergi no <input></label></p>' + bozuk('Düzenle')));
  on('simge', () => drawer('<h2>Notlar</h2>' + bozuk('Simge')));
  on('kart', () => { drawer('<h2>Kart</h2><p>Bekleyin</p>'); post('musteri/kart').catch(() => {}); });
  on('ekstre', async () => { await post('musteri/ekstre'); drawer('<h2>Ekstre</h2>' + bozuk('Ekstre')); });
  on('hesap', () => { post('bakiye/yenile').catch(() => {}); bildir('Bakiyeler yenilendi'); });
  on('ara', () => post('musteri/ara'));
  on('sil', () => post('musteri/sil'));
  on('kaldir', () => post('musteri/kaldir'));
}
</script></html>`;

const root = mkdtempSync(join(tmpdir(), 'lookout-'));
const RUN = process.env.LOOKOUT_RUN ?? join(import.meta.dirname, '../plugins/lookout/scripts/run.mjs');
const posts = new Set();
let server;
const run = async (...args) => {
  const p = spawn(process.execPath, [RUN, '--root', root, '--no-logs', ...args], { env: { ...process.env, LOOKOUT_HOME: join(root, 'ev') } });
  let out = '';
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (out += d));
  const code = await new Promise((ok) => p.on('close', ok));
  const dir = out.match(/ÖZET: (.*)ozet\.md/)?.[1];
  if (process.env.LOOKOUT_SHOW) console.log(out);
  assert.equal(code, 0, out);
  const report = JSON.parse(readFileSync(join(dir, 'rapor.json'), 'utf8'));
  return { report, summary: readFileSync(join(dir, 'ozet.md'), 'utf8'), of: (path) => report.ui.results.find((r) => r.path === path) };
};
const ayar = (more) => writeFileSync(join(root, '.lookout/ayar.json'), JSON.stringify({ project: 'popup', baseUrl: `http://127.0.0.1:${server.address().port}`, auth: { type: 'yok' }, logs: [], ...more }));
const opened = (r) => r.findings.filter((f) => f.kind === 'junk_text').map((f) => f.detail.match(/"(\S+) tarihi/)?.[1]).sort();

before(async () => {
  server = http.createServer((q, s) => {
    if (!q.url.startsWith('/api/')) return s.writeHead(200, { 'content-type': 'text/html' }).end(HTML);
    if (q.method === 'POST') posts.add(q.url.slice(5));
    s.writeHead(200, { 'content-type': 'application/json' }).end('{"ad":"Deneme Ltd."}');
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  mkdirSync(join(root, '.lookout'));
  ayar();
  writeFileSync(join(root, '.lookout/ekranlar.json'), JSON.stringify(['/', '/izgara'].map((path) => ({ path, name: path }))));
});
after(() => { server?.close(); rmSync(root, { recursive: true, force: true }); });

test('popup ve drawer nasıl açılırsa açılsın içine girer', { timeout: 300000 }, async (t) => {
  const r = await run();
  const all = r.of('/').findings.map((f) => `${f.kind} [${f.tab ?? ''}] ${f.detail}`);
  await t.test('düğme, simge, kart, hücredeki bağlantı ve ızgara satırı', () => {
    assert.deepEqual(opened(r.of('/')), ['Ad', 'Balon', 'Düzenle', 'Fatura', 'Filtre', 'Kart', 'Kolon', 'Numara', 'Simge', 'Yeni', 'Şehir'].sort(), all.join('\n'));
    assert.deepEqual(opened(r.of('/izgara')), ['Izgara']);
  });
  await t.test('veri değiştirebilecek istek sunucuya ulaşmaz, okuyan istek ulaşır', () => assert.deepEqual([...posts].sort(), ['musteri/ara', 'musteri/getir']));
  await t.test('engellenen istek hata sayılmaz, raporda söylenir', () => {
    assert.deepEqual(all.filter((x) => !x.startsWith('junk_text')), []);
    for (const u of ['musteri/kart', 'musteri/ekstre', 'bakiye/yenile']) assert.ok(r.summary.includes(`/api/${u}`), u);
  });
  await t.test('pencerenin yolu okunur yazılır', () => assert.ok(['No', 'Ad', 'Yeni Ekle › Şehir seç', 'Bekleyenler'].every((l) => r.of('/').looked.includes(l)), r.of('/').looked.join(' | ')));
  await t.test('ertesi gün bir şey açmayan düğmelere yine basmaz, izin verilen isteğin penceresini açar', async () => {
    posts.clear();
    ayar({ allowUrls: ['musteri/ekstre'] });
    const two = await run();
    assert.ok(opened(two.of('/')).includes('Ekstre'));
    // İzin değişince hepsi yeniden denenir; bir sonraki gün denenmez.
    posts.clear();
    const three = await run('--all');
    assert.equal(opened(three.of('/')).length, 12);
    assert.deepEqual([...posts].sort(), ['musteri/ekstre', 'musteri/getir']);
  });
});

test('POST adresinden okuma mı yazma mı olduğu anlaşılır', () => {
  const read = (path, postData) => readsOnly({ url: `http://x${path}`, postData });
  for (const p of ['/api/Customer/GetAll', '/api/customers/search', '/api/KayitListele', '/api/kayit/getir', '/odata/Orders', '/hub/negotiate']) assert.ok(read(p), p);
  for (const p of ['/api/customer/123/approve', '/api/order', '/api/SaveOrder', '/api/MusteriEkle', '/api/customer/getAndUpdate', '/api/siparis/guncelleme', '/api/report/generate', '/api/kayit']) assert.ok(!read(p), p);
  assert.ok(read('/graphql', '{"query":"query A{x}"}'));
  assert.ok(!read('/graphql', '{"query":"mutation A{x}"}'));
});
