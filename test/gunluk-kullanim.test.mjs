// Günlük akış: ikinci gün karşılaştırması, tek ekran doğrulaması, kapalı sistem. Kısa ekran listesiyle.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { found, project } from './ortak.mjs';

const CLEAN = '/satis/teklifler';
const LIST = ['/', CLEAN, '/musteriler', '/finans/kur-takibi', '/satis/fatura-kalemleri', '/denetim-kayitlari', '/satis/hizli-siparis'];
let p;
before(async () => (p = await project(LIST)));
after(() => p?.close());

test('ikinci gün: süren bulgular "devam", düzelen "düzelmiş" görünür', { timeout: 300000 }, async () => {
  const first = await p.run();
  assert.equal(first.code, 0, first.out);
  assert.ok(first.report.groups.every((g) => g.status === 'yeni'));

  const state = JSON.parse(readFileSync(p.stateFile, 'utf8'));
  state.open[`ui|ffffff|${CLEAN}`] = { first: '2026-01-01', title: 'Eski sorun', severity: 'yüksek', screen: CLEAN };
  writeFileSync(p.stateFile, JSON.stringify(state));
  const second = await p.run('--no-logs', '--all');
  assert.equal(second.code, 0, second.out);
  assert.ok(second.report.fixed.some((f) => f.title === 'Eski sorun'));
  const steady = second.report.groups.filter((g) => ['api_5xx', 'header_misalign', 'empty_expected', 'form_layout'].includes(g.kind));
  assert.equal(steady.length, 4, JSON.stringify(second.report.groups.map((g) => g.kind)));
  assert.ok(steady.every((g) => g.status === 'devam'), JSON.stringify(steady.map((g) => [g.kind, g.status])));
});

test('aynı gün yeniden çalışınca yalnız arızalı ve bakılmamış ekranlara bakar, ertesi gün hepsini gezer', { timeout: 300000 }, async () => {
  const state = JSON.parse(readFileSync(p.stateFile, 'utf8'));
  delete state.screens['/musteriler'].scannedAt;
  writeFileSync(p.stateFile, JSON.stringify(state));
  const r = await p.run('--no-logs');
  assert.equal(r.code, 0, r.out);
  const paths = r.report.ui.results.map((x) => x.path);
  assert.ok(paths.includes('/musteriler') && paths.includes('/denetim-kayitlari'), paths.join());
  assert.ok(!paths.includes(CLEAN), paths.join());
  assert.equal(r.report.skippedToday, LIST.length - paths.length);
  assert.match(r.summary, /yeniden bakılmadı/);
  assert.deepEqual(r.report.fixed, []);
  // Dün bakılmış gibi: ertesi günün ilk kontrolü yine tamdır.
  const next = JSON.parse(readFileSync(p.stateFile, 'utf8'));
  for (const s of Object.values(next.screens)) s.scannedAt = new Date(Date.now() - 86400e3).toISOString();
  writeFileSync(p.stateFile, JSON.stringify(next));
  const tomorrow = await p.run('--no-logs');
  assert.equal(tomorrow.report.ui.results.length, LIST.length);
});

test('--only geçmişi değiştirmez, ekranın tamamını da görüntüler', { timeout: 120000 }, async () => {
  const before = readFileSync(p.stateFile, 'utf8');
  const r = await p.run('--only', '/satis/hizli-siparis');
  assert.equal(r.code, 0, r.out);
  assert.ok(found(r.report).some((f) => f.kind === 'form_layout'));
  assert.ok(existsSync(join(r.dir, 'ekran/satis-hizli-siparis--tam.jpg')));
  assert.match(r.summary, /ekran\/satis-hizli-siparis--tam\.jpg/);
  assert.equal(readFileSync(p.stateFile, 'utf8'), before);
});

test('tarayıcı açılmazsa loglara yine bakar', { timeout: 60000 }, async () => {
  const file = join(p.root, '.lookout/ayar.yerel.json');
  writeFileSync(file, JSON.stringify({ chromePath: process.execPath }));
  const r = await p.run();
  rmSync(file);
  assert.equal(r.code, 5, r.out);
  assert.match(r.summary, /Ekranlara bakılamadı\. Chrome açılamadı/);
  assert.ok(r.report.groups.some((g) => g.area === 'log'));
});

test('sistem kapalıyken ekran başına değil tek hata verir', { timeout: 90000 }, async () => {
  const r = await p.run('--base-url', 'http://127.0.0.1:9', '--no-logs', '--only', CLEAN);
  assert.equal(r.code, 4, r.out);
  assert.match(r.summary, /Ekranlara bakılamadı/);
});
