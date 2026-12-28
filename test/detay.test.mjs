// İç içe detaylar: liste > sipariş penceresi > kalem penceresi > geçmiş penceresi. Hata en dipte, yüzeyden görünmez.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const HTML = `<!doctype html><html lang="tr"><meta charset="utf-8"><title>Deneme</title>
<style>body{margin:16px;font:16px sans-serif;background:#fff;color:#222}td,th{padding:6px 24px 6px 0;text-align:left}
.perde{position:fixed;inset:0;background:#0006}.pencere{position:absolute;left:300px;top:80px;width:640px;background:#fff;padding:24px}</style>
<nav><a href="/">Ana sayfa</a> <a href="/siparisler">Siparişler</a></nav><main></main><script>
const main = document.querySelector('main');
const get = (u, o) => fetch(u, o).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
const go = (p) => { history.pushState(null, '', p); document.querySelectorAll('.perde').forEach((e) => e.remove()); draw(); };
/** Pencere: Escape yalnız üsttekini kapatır. */
const modal = (html) => {
  const d = document.createElement('div');
  d.className = 'perde';
  d.innerHTML = '<div class="pencere" role="dialog">' + html + '</div>';
  document.body.append(d);
  return d;
};
addEventListener('keydown', (e) => e.key === 'Escape' && [...document.querySelectorAll('.perde')].at(-1)?.remove());
const on = (root, map) => { for (const [k, f] of Object.entries(map)) root.querySelectorAll('[data-k="' + k + '"]').forEach((b) => (b.onclick = () => f(b))); };
const table = (heads, rows) => '<table><thead><tr>' + heads.map((h) => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' + (rows.map((r) => '<tr>' + r.map((c) => '<td>' + c + '</td>').join('') + '</tr>').join('') || '<tr><td colspan="9">Kayıt yok</td></tr>') + '</tbody></table>';
const btn = (k, t, v = '') => '<button data-k="' + k + '" data-v="' + v + '">' + t + '</button>';
const yaz = () => fetch('/api/yaz', { method: 'POST' });

const siparis = async (no) => {
  const kalem = await get('/api/kalem/' + no);
  on(modal('<h2>Sipariş ' + no + '</h2>' + table(['Ürün', 'Adet', ''], kalem.map((k) => [k.ad, k.adet, btn('kalem', 'İncele', k.id)])) + btn('sil', 'Siparişi sil') + btn('ekle', 'Detay ekle') + btn('musteri', 'Müşteri detayı')), {
    sil: yaz, ekle: yaz, musteri: () => go('/musteri/5'),
    kalem: (b) => on(modal('<h2>Kalem ' + b.dataset.v + '</h2><p>Kalemin bilgileri</p>' + btn('gecmis', 'Geçmiş') + btn('siparis', 'Sipariş detayı')), {
      siparis: () => siparis(no),
      gecmis: () => { const m = modal('<h2>Kalem geçmişi</h2><p>Bekleyin</p>'); get('/api/gecmis').catch(() => (m.querySelector('p').textContent = 'Geçmiş alınamadı')); },
    }),
  });
};
const PAGES = {
  '/': () => {
    main.innerHTML = '<h1>Özet</h1>' + ['Satış', 'Stok', 'Kasa'].map((t) => '<section><h3>' + t + '</h3>' + btn('kutu', 'Detay', t) + '<div></div></section>').join('');
    on(main, { kutu: (b) => (b.nextSibling.innerHTML = '<p>' + b.dataset.v + ' tutarı: ' + (b.dataset.v === 'Stok' ? 'undefined' : '100') + '</p>') });
  },
  '/siparisler': () => {
    main.innerHTML = '<h1>Siparişler</h1>' + table(['No', 'Müşteri', ''], Array.from({ length: 12 }, (_, i) => [1001 + i, 'Müşteri ' + (i + 1), btn('detay', 'Detay', 1001 + i)]));
    on(main, { detay: (b) => siparis(b.dataset.v) });
  },
  '/musteri/5': () => {
    main.innerHTML = '<h1>Müşteri 5</h1><p>Müşterinin bilgileri</p>' + btn('adres', 'Adres detayı') + '<div></div>';
    on(main, { adres: (b) => (b.nextSibling.innerHTML = '<p>Kayıt tarihi: Invalid Date</p>') });
  },
  '/menulu': () => {
    main.innerHTML = '<h1>Faturalar</h1>' + table(['No', 'Tutar', ''], [1, 2, 3].map((n) => ['F-' + n, '100,00', '<button aria-haspopup="menu" data-k="menu">⋮</button>']));
    on(main, { menu: (b) => { const d = document.createElement('div'); d.innerHTML = '<div role="menu"><div role="menuitem" data-k="gor">Görüntüle</div><div role="menuitem" data-k="sil">Sil</div></div>'; b.after(d); on(d, { sil: yaz, gor: () => { d.remove(); modal('<h2>Fatura</h2><p>Vergi dairesi: undefined</p>'); } }); } });
  },
  '/satir': () => {
    main.innerHTML = '<h1>Cihazlar</h1>' + table(['No', 'Ad'], [['1', 'Yazıcı'], ['2', 'Tarayıcı']]);
    main.querySelectorAll('tbody tr').forEach((r) => (r.ondblclick = () => {
      const m = modal('<h2>Cihaz</h2><div role="tablist"><button role="tab" aria-selected="true">Genel</button><button role="tab" aria-selected="false">Ekler</button></div><div class="ic"><p>Genel bilgiler</p></div>');
      const [genel, ekler] = m.querySelectorAll('[role=tab]');
      ekler.onclick = () => { genel.ariaSelected = 'false'; ekler.ariaSelected = 'true'; m.querySelector('.ic').innerHTML = '<p>Ekler burada</p><details><summary>Dosya listesi</summary><p>Dosya: undefined</p></details>'; };
    }));
  },
  '/olu': () => { main.innerHTML = '<h1>Raporlar</h1><p>Aylık rapor hazır.</p>' + btn('yok', 'Rapor detayı') + btn('belge', 'Belgeyi görüntüle'); on(main, { belge: () => (location.href = '/api/belge') }); },
};
const draw = () => (PAGES[location.pathname] ?? (() => (main.innerHTML = '<h1>Sayfa bulunamadı</h1>')))();
draw();
</script></html>`;

const PATHS = ['/', '/siparisler', '/menulu', '/satir', '/olu'];
const roots = [];
let server, deep, writes = 0, files = 0;
const FILE = `lookout-deneme-${process.pid}.pdf`;

function project(extra = {}) {
  const root = mkdtempSync(join(tmpdir(), 'lookout-'));
  roots.push(root);
  mkdirSync(join(root, '.lookout'));
  writeFileSync(join(root, '.lookout/ayar.json'), JSON.stringify({ project: 'detay', baseUrl: `http://127.0.0.1:${server.address().port}`, auth: { type: 'yok' }, logs: [], ...extra }));
  writeFileSync(join(root, '.lookout/ekranlar.json'), JSON.stringify(PATHS.map((path) => ({ path, name: path }))));
  const run = async (...args) => {
    const p = spawn(process.execPath, [join(import.meta.dirname, '../plugins/lookout/scripts/run.mjs'), '--root', root, '--no-logs', ...args], { env: { ...process.env, LOOKOUT_HOME: join(root, 'ev') } });
    let out = '';
    for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (out += d));
    const code = await new Promise((ok) => p.on('close', ok));
    if (process.env.LOOKOUT_SHOW) console.log(out);
    const dir = out.match(/ÖZET: (.*)ozet\.md/)?.[1];
    return { code, out, report: dir && JSON.parse(readFileSync(join(dir, 'rapor.json'), 'utf8')), summary: dir && readFileSync(join(dir, 'ozet.md'), 'utf8') };
  };
  return { root, run };
}
const of = (r, path) => r.report.ui.results.find((x) => x.path === path);
const at = (r, path, kind) => of(r, path).findings.filter((f) => f.kind === kind).map((f) => f.tab);

before(async () => {
  server = http.createServer((q, s) => {
    if (!q.url.startsWith('/api/')) return s.writeHead(200, { 'content-type': 'text/html' }).end(HTML);
    if (q.url === '/api/yaz') writes++;
    if (q.url === '/api/belge') { files++; return s.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${FILE}"` }).end('%PDF-1.4'); }
    // İlk siparişin kalemi yok: yalnız ilk kayda bakan tarama kalem penceresini hiç görmez.
    const body = q.url === '/api/kalem/1001' ? [] : [{ id: 7, ad: 'Klavye', adet: 2 }, { id: 8, ad: 'Fare', adet: 1 }];
    s.writeHead(q.url === '/api/gecmis' ? 500 : 200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const p = project();
  deep = { ...(await p.run()), list: JSON.parse(readFileSync(join(p.root, '.lookout/ekranlar.json'), 'utf8')) };
}, { timeout: 180000 });
after(() => { server?.close(); roots.forEach((r) => rmSync(r, { recursive: true, force: true })); });

if (process.env.LOOKOUT_SHOW) test('göster', () => console.log(deep.report.ui.results.map((r) => [r.path, r.looked, r.windows, r.tookMs, r.findings.map((f) => f.kind)]), deep.report.ui.unknown));

test('iç içe pencerelerin en dibine kadar iner, aynı pencerede dönüp durmaz', () => {
  assert.equal(deep.code, 0, deep.out);
  assert.deepEqual(at(deep, '/siparisler', 'api_5xx'), ['Detay › İncele › Geçmiş']);
  assert.match(deep.summary, /\/siparisler \[detay Detay › İncele › Geçmiş\]/);
  assert.equal(of(deep, '/siparisler').detailsDone, true);
  assert.ok(of(deep, '/siparisler').windows <= 6, `${of(deep, '/siparisler').windows} pencere: ${of(deep, '/siparisler').looked}`);
});

test('satır çift tıklaması, penceredeki sekme, akordeon ve ⋮ menüsü de açılır', () => {
  assert.deepEqual(at(deep, '/satir', 'junk_text'), ['Satır › Ekler › Dosya listesi']);
  assert.deepEqual(at(deep, '/menulu', 'junk_text'), ['Görüntüle']);
});

test('yan yana kutuların her birinin detayına bakar', () => {
  assert.equal(of(deep, '/').windows, 3);
  assert.deepEqual(at(deep, '/', 'junk_text'), ['Detay (Stok)']);
});

test('detaydan gidilen ekranı listeye ekler, onun da detayına iner', () => {
  assert.ok(deep.list.some((s) => s.path === '/musteri/:id'), JSON.stringify(deep.list));
  assert.deepEqual(at(deep, '/musteri/:id', 'junk_text'), ['Adres detayı']);
});

test('açılmayan detay düğmesini bildirir, veri değiştiren düğmeye basmaz, arkadaki ekranı bozuk sanmaz', () => {
  assert.deepEqual(of(deep, '/olu').findings.map((f) => f.kind), ['dead_button']);
  assert.equal(writes, 0);
  const others = deep.report.ui.results.flatMap((r) => r.findings).filter((f) => !['api_5xx', 'junk_text', 'dead_button'].includes(f.kind));
  assert.deepEqual(others.map((f) => `${f.kind} ${f.tab} ${f.detail}`), []);
});

test('dosya indiren düğme bilgisayara dosya bırakmaz, ölü düğme sayılmaz', () => {
  assert.ok(files > 0);
  assert.equal(existsSync(join(homedir(), 'Downloads', FILE)), false);
  assert.deepEqual(of(deep, '/olu').findings.map((f) => f.sig), ['Rapor detayı']);
});

test('kurulum parça parça ilerler, kaldığı yerden sürer, bitince söyler', { timeout: 180000 }, async () => {
  const { run } = project({ setupChunk: 3, ignoreScreens: ['.'] });
  const first = await run('--setup');
  assert.deepEqual(first.report.ui.results.map((r) => r.path).sort(), ['/', '/menulu', '/siparisler']);
  assert.match(first.summary, /5 ekranın 3 tanesinin detaylarına inildi\. Kalan 2 ekrana/);
  const second = await run('--setup');
  assert.deepEqual(second.report.ui.results.map((r) => r.path).sort(), ['/olu', '/satir']);
  assert.match(second.summary, /Kurulum bitti: 5 ekranın hepsinin/);
  assert.match((await run('--setup')).out, /Kurulum bitmiş/);
});
