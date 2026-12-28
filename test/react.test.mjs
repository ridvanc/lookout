// React Router + Ant Design kullanan bir uygulamanın tarayıcıda bıraktığı izler, kütüphaneler kurulmadan taklit edilir:
// menü bağlantı değil onClick, detay satır tıklamasıyla açılıyor, sanal tablo rol yazmıyor, boş tablo "nested-loading" kutusunda.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { after, before, test } from 'node:test';

const HTML = `<!doctype html><html lang="tr"><meta charset="utf-8"><title>Deneme</title>
<style>body{margin:16px;font:16px sans-serif;background:#fff;color:#222}td,th{padding:6px 24px 6px 0;text-align:left}.ant-table-row{display:flex}.ant-table-cell{width:200px;padding:6px 0}</style>
<div id="root"></div><script>
const rows = Array.from({ length: 12 }, (_, i) => ({ id: 1001 + i, ad: 'Müşteri ' + (i + 1), tutar: '100,00' }));
const get = (u) => fetch(u).then((r) => r.json());
const go = (p) => { history.pushState(null, '', p); draw(); };
const table = (list, detail) => '<table><thead><tr><th>No</th><th>Ad</th></tr></thead><tbody>' + list.map((r) => '<tr' + (detail ? ' data-id="' + r.id + '"' : '') + '><td>' + r.id + '</td><td>' + r.ad + '</td></tr>').join('') + '</tbody></table>';
const PAGES = {
  '/': async () => '<h1>Ana sayfa</h1><p>Bugün yapılacak iş yok, iyi çalışmalar.</p><a href="/kaldirilan">Eski rapor</a>',
  '/siparisler': async () => '<h1>Siparişler</h1>' + table(await get('/api/siparisler'), true),
  '/denetim': async () => { await get('/api/bos'); return '<h1>Denetim</h1><div class="ant-spin-nested-loading"><div>Kayıt yok</div></div>'; },
  '/sanal': async () => { const l = await get('/api/siparisler'); return '<h1>Sanal tablo</h1><div class="ant-table"><div class="ant-table-header"><table><thead><tr><th style="width:200px;padding:0">No</th><th style="width:200px;padding:0">Ad</th></tr></thead></table></div><div class="ant-table-tbody-virtual">' + l.map((r) => '<div class="ant-table-row"><div class="ant-table-cell">' + r.id + '</div><div class="ant-table-cell">' + r.ad + '</div></div>').join('') + '</div></div>'; },
  '/gizli-rapor': async () => '<h1>Gizli rapor</h1><p>Menüde yer almayan ekran burada açılır.</p>',
  '/finans': async () => '<p></p>',
  '/finans/kasa': async () => '<h1>Kasa</h1><p>Kasa hareketleri burada görünür.</p>',
};
const el = (props) => ({ type: () => {}, props });
const route = (path, children) => el({ path, element: {}, ...(children && { children }) });
async function draw() {
  const p = location.pathname;
  const detail = p.match(/^\\/siparisler\\/(\\d+)$/);
  const html = detail ? '<h1>Sipariş ' + detail[1] + '</h1><p>Siparişin bütün bilgileri burada.</p>' : p === '/eski' ? null : await (PAGES[p] ?? (async () => '<h1>Sayfa bulunamadı</h1>'))();
  if (html === null) return go('/');
  const root = document.getElementById('root');
  root.innerHTML = '<nav><button data-go="/siparisler">Siparişler</button> <button data-go="/denetim">Denetim</button> <button data-go="/sanal">Sanal</button></nav>' + html;
  root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  root.querySelectorAll('[data-id]').forEach((r) => (r.onclick = () => go('/siparisler/' + r.dataset.id)));
  // React ağacı: Router > çerçeve > Routes. "finans/*" altındakiler ancak o ekran açılınca tanımlanır.
  const main = { type: () => {}, memoizedProps: { children: el({ element: {}, children: [el({ index: true, element: {} }), route('siparisler'), route('siparisler/:id'), route('denetim'), route('sanal'), route('gizli-rapor'), route('finans/*'), route('eski'), route('*')] }) } };
  if (p.startsWith('/finans')) main.child = { type: {}, memoizedProps: { value: { matches: [{ route: {} }, { route: { path: 'finans/*' } }] } }, child: { type: () => {}, memoizedProps: { children: [route('kasa')] } } };
  const router = { type: {}, memoizedProps: { value: { basename: '/', navigator: { createHref: (to) => to.pathname } } }, child: main };
  root.__reactContainer$x1 = { stateNode: { current: { type: null, memoizedProps: null, child: router } } };
}
addEventListener('popstate', draw); draw();
</script></html>`;

let root, server, code, report, out = '';
const list = () => JSON.parse(readFileSync(join(root, '.lookout/ekranlar.json'), 'utf8'));
const kinds = (path) => report.ui.results.find((r) => r.path === path)?.findings.map((f) => f.kind);
before(async () => {
  root = mkdtempSync(join(tmpdir(), 'lookout-'));
  server = http.createServer((q, s) => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ id: 1001 + i, ad: `Müşteri ${i + 1}`, tutar: '100,00' }));
    if (!q.url.startsWith('/api/')) return s.writeHead(200, { 'content-type': 'text/html' }).end(HTML);
    s.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(q.url === '/api/bos' ? [] : rows));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  mkdirSync(join(root, '.lookout'));
  writeFileSync(join(root, '.lookout/ayar.json'), JSON.stringify({ project: 'react', baseUrl: `http://127.0.0.1:${server.address().port}`, auth: { type: 'yok' }, logs: [] }));
  writeFileSync(join(root, '.lookout/ekranlar.json'), JSON.stringify([{ path: '/', name: 'Ana sayfa' }, { path: '/denetim', name: 'Denetim', expectData: true }]));
  const p = spawn(process.execPath, [join(import.meta.dirname, '../plugins/lookout/scripts/run.mjs'), '--root', root, '--no-logs'], { env: { ...process.env, LOOKOUT_HOME: join(root, 'ev') } });
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (out += d));
  code = await new Promise((ok) => p.on('close', ok));
  const dir = out.match(/ÖZET: (.*)ozet\.md/)?.[1];
  report = dir && JSON.parse(readFileSync(join(dir, 'rapor.json'), 'utf8'));
}, { timeout: 180000 });
after(() => { server?.close(); rmSync(root, { recursive: true, force: true }); });

test('menüde bağlantı olmasa da React Router\'daki ekranları bulur ve ekler', () => {
  assert.equal(code, 0, out);
  assert.deepEqual(list().map((s) => s.path).sort(), ['/', '/denetim', '/finans/kasa', '/gizli-rapor', '/sanal', '/siparisler', '/siparisler/:id']);
});

test('detay ekranını listede satıra tıklayarak açar', () => {
  assert.match(report.ui.results.find((r) => r.path === '/siparisler/:id').url, /\/siparisler\/1001$/);
});

test('olmayan ekrana giden bağlantıyı bildirir, listeye eklemez', () => {
  assert.deepEqual(kinds('/kaldirilan'), ['not_found']);
  assert.match(report.ui.results.find((r) => r.path === '/kaldirilan').findings[0].detail, /bağlantısı \/ ekranında/);
  assert.deepEqual(report.ui.unknown, []);
});

test('Ant Design kutusu yükleniyor, sanal tablo boş sanılmaz', () => {
  assert.deepEqual(kinds('/denetim'), ['empty_expected']);
  assert.equal(report.ui.results.find((r) => r.path === '/sanal').rows, 12);
  assert.ok(!kinds('/sanal').some((k) => /empty|spinner/.test(k)), kinds('/sanal').join());
});
