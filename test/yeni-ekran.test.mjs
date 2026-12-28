// Listede olmayan ekranların bağlantılardan çıkarılması.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appendScreens, appLinks, findNewScreens } from '../plugins/lookout/scripts/lib/new-screens.mjs';

const cfg = { baseUrl: 'http://x', ignoreScreens: [] };
const paths = (results, known, c = cfg) => findNewScreens(results, known, c).map((s) => s.path);

test('menüde olup listede olmayan ekranı bulur', () => {
  assert.deepEqual(paths([{ path: '/', links: ['/', '/siparisler', '/iadeler?durum=acik', '/iadeler/'] }], ['/', '/siparisler']), ['/iadeler']);
});

test('numaralı kayıtlar tek detay ekranı sayılır, örneği ve kaynağı bellidir', () => {
  const links = ['/iadeler/1', '/iadeler/2'];
  assert.deepEqual(findNewScreens([{ path: '/iadeler', links, rowLinks: links }], ['/iadeler'], cfg), [{ path: '/iadeler/:id', sample: '/iadeler/1', from: '/iadeler' }]);
  assert.deepEqual(paths([{ path: '/iadeler', links, rowLinks: links }], ['/iadeler', '/iadeler/:no']), []);
});

test('isimli kayıtlar ekran listesini şişirmez', () => {
  const rows = ['klavye', 'fare', 'monitor', 'kablo'].map((s) => `/urun/${s}/detay`);
  assert.deepEqual(paths([{ path: '/urunler', links: rows, rowLinks: rows }], ['/urunler']), ['/urun/:id/detay']);
  const two = rows.slice(0, 2);
  assert.deepEqual(paths([{ path: '/urunler', links: two, rowLinks: two }], ['/urunler']), []);
  assert.deepEqual(paths([{ path: '/', links: ['/urun/klavye'] }], ['/urun/:id']), []);
  assert.deepEqual(paths([{ path: '/', links: ['/urun/yeni'] }], ['/urun/:id']), ['/urun/yeni']);
});

test('işlem yapan ve dosya indiren bağlantıya gitmez, benzeyen ekrana gider', () => {
  const bad = ['/siparis/sil/5', '/siparis/5/onayla', '/cikis', '/logout?x=1', '/rapor.xlsx', '/rapor/export', '/kayit?islem=sil&id=3'];
  assert.deepEqual(paths([{ path: '/', links: [...bad, '/silinenler', '/onay-bekleyenler', '/iptal-edilenler'] }], ['/']), ['/silinenler', '/onay-bekleyenler', '/iptal-edilenler']);
});

test('ignoreScreens ile istenmeyen ekran eklenmez', () => {
  assert.deepEqual(paths([{ path: '/', links: ['/yardim/giris', '/iadeler'] }], ['/'], { ...cfg, ignoreScreens: ['^/yardim'] }), ['/iadeler']);
});

test('# kullanan ve alt klasörde çalışan uygulama', () => {
  assert.deepEqual(paths([{ path: '/#/a', links: ['/#/a', '/#/b'] }], ['/#/a']), ['/#/b']);
  assert.deepEqual(appLinks({ baseUrl: 'https://x/portal' }, ['/portal/a', '/portal', '/baska', '/portalim']), ['/a', '/']);
});

test('ekranlar.json biçimi korunur', () => {
  const raw = '[\n  { "path": "/", "name": "Ana" }\n]\n';
  const next = appendScreens(raw, [{ path: '/b', name: 'B' }]);
  assert.ok(next.startsWith('[\n  { "path": "/", "name": "Ana" },\n'));
  assert.deepEqual(JSON.parse(next).map((s) => s.path), ['/', '/b']);
  assert.deepEqual(JSON.parse(appendScreens('[]', [{ path: '/b' }])), [{ path: '/b' }]);
});
