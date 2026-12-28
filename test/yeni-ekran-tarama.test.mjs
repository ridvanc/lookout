// Eksik listeyle başlar: tarama menüde gördüğü ekranları kendisi bulmalı, bakmalı ve listeye eklemeli.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { found, project, truth } from './ortak.mjs';

const START = ['/', '/siparisler', '/denetim-kayitlari'];
let p;
let r;
const list = () => JSON.parse(readFileSync(join(p.root, '.lookout/ekranlar.json'), 'utf8'));
before(async () => {
  p = await project(START, { ignoreScreens: ['^/raporlar'] });
  r = await p.run('--no-logs');
}, { timeout: 300000 });
after(() => p?.close());

test('yeni ekranları listeye ekler, var olmayan ekran uydurmaz', () => {
  assert.equal(r.code, 0, r.out);
  const real = new Set(truth.screens.map((s) => s.path.replace(/:\w+/g, ':id')));
  const added = r.report.added.map((s) => s.path);
  assert.ok(added.length >= 100, `${added.length} ekran eklendi`);
  assert.deepEqual(added.filter((x) => !real.has(x)), []);
  assert.deepEqual(list().map((s) => s.path), [...START, ...added]);
  assert.ok(list().find((s) => s.path === '/siparisler/:id')?.from);
});

test('eklenen ekranlardaki sorunları aynı gün bulur', () => {
  const all = found(r.report);
  for (const [path, kind] of [['/finans/kur-takibi', 'api_5xx'], ['/satis/hizli-siparis', 'form_layout'], ['/uretim/is-emirleri', 'header_drift']]) {
    assert.ok(all.some((f) => f.path === path && f.kind === kind), `${path} ${kind}`);
  }
  assert.match(r.summary, /## Listeye eklenen yeni ekranlar/);
});

test('ignoreScreens dışında kalan eklenmez, işlem yapan istek gitmez', () => {
  assert.ok(!list().some((s) => s.path.startsWith('/raporlar')));
  assert.deepEqual(p.app.requests.filter((x) => ['PUT', 'PATCH', 'DELETE'].includes(x.method)), []);
});
