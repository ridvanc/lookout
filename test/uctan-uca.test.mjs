// Bilerek bozulmuş 210 ekranlık örnek uygulamayı gerçek Chrome ile tarar, bulguları beklenen.json ile karşılaştırır.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { found, kindOf, project, truth } from './ortak.mjs';

let p;
let first;
before(async () => {
  p = await project();
  first = await p.run();
}, { timeout: 600000 });
after(() => p?.close());

test('tarama biter ve bütün ekranlara bakar', () => {
  assert.equal(first.code, 0, first.out);
  assert.equal(first.report.ui.skipped.length, 0);
  assert.deepEqual(first.report.ui.unresolved, []);
  assert.equal(first.report.ui.results.length, truth.screens.length);
  assert.ok(first.report.durationMs < 6 * 60000, `${first.report.durationMs} ms sürdü`);
});

for (const x of truth.planted) {
  test(`bulur: ${x.kind} ${x.path}${x.tab ? ` [${x.tab}]` : ''}`, () => {
    const here = found(first.report).filter((f) => f.path === x.path);
    assert.ok(here.some((f) => f.kind === kindOf(x) && (!x.tab || f.tab?.includes(x.tab))), `bulunanlar: ${JSON.stringify(here.map((f) => [f.kind, f.detail]))}`);
  });
}

test('temiz ekranlarda yanlış alarm vermez', () => {
  const clean = new Set(truth.clean);
  assert.deepEqual(found(first.report).filter((f) => clean.has(f.path)).map((f) => `${f.path}: ${f.kind} ${f.detail}`), []);
});

test('veri değiştiren hiçbir istek sunucuya ulaşmaz', () => {
  assert.deepEqual(p.app.requests.filter((r) => ['PUT', 'PATCH', 'DELETE'].includes(r.method)), []);
});

test('log sorunlarını bulur', () => {
  const KIND = { sql_timeout: 'zaman_asimi', deadlock: 'kilit', pool_exhausted: 'havuz', out_of_memory: 'bellek', slow_query: 'yavas' };
  const logs = first.report.groups.filter((g) => g.area === 'log');
  const seen = logs.map((g) => `${g.kind} ${g.log.count}`);
  for (const [category, kind] of Object.entries(KIND)) {
    const want = truth.logs.find((l) => l.category === category).count;
    assert.ok(seen.includes(`${kind} ${want}`), `${kind}: tek grupta ${want} beklendi, bulunan: ${seen}`);
  }
  // Eski tarihli hata ve zararsız satırlar (ör. "errorCount=0") sayılmamalı.
  assert.ok(!logs.some((g) => ['hata', 'baglanti'].includes(g.kind)), `${seen}`);
});

test('API hatasını log kaydına bağlar', () => {
  const g = first.report.groups.find((x) => x.kind === 'api_5xx' && x.screens.length >= 6);
  assert.ok(g?.logNos.length, 'log karşılığı yok');
  assert.equal(g.severity, 'kritik');
});

test('oturum bilgisi ve şifre proje klasörüne sızmaz', () => {
  const dump = readdirSync(first.dir).filter((f) => /\.(md|json|html)$/.test(f)).map((f) => readFileSync(join(first.dir, f), 'utf8')).join('');
  assert.ok(!dump.includes('demo1234') && !/Bearer [\w.-]{12,}/.test(dump));
});
