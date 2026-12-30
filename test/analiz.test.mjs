import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze, pickToday, pickVisual } from '../plugins/lookout/scripts/lib/analyze.mjs';
import { renderHtml, renderSummary } from '../plugins/lookout/scripts/lib/report.mjs';

const cfg = { ignore: [], thresholds: { pageMs: 5000 } };
const empty = () => ({ screens: {}, open: {} });
const screen = (path, over = {}) => ({ path, name: path, findings: [], tabs: [], links: [], loadMs: 800, rows: 10, hasGrid: true, hash: '80'.repeat(640), thumb: 'x', ...over });
const f = (kind, sig = '', over = {}) => ({ kind, sig, detail: `${kind} ayrıntı`, ...over });
const go = (results, { state = empty(), logs = null, partial = false, day = '2026-12-29', c = cfg } = {}) =>
  analyze({ cfg: c, ui: { ok: true, results }, logs, state, now: new Date(`${day}T05:30:00Z`), partial });
const logGroup = (over = {}) => ({ key: 'aabbccddee', category: 'zaman_asimi', title: 'Zaman aşımı: SQL', count: 10, perHour: 1, first: null, last: null, sample: 'örnek', source: 'api', repo: null, frame: null, maxMs: null, traceHits: [], pathHits: [], ...over });

test('aynı API hatası tek bulguda toplanır, 5 ekranda kritik olur', () => {
  const r = go(['/a', '/b', '/c', '/d', '/e'].map((p) => screen(p, { findings: [f('api_5xx', 'GET /api/x 500')] })));
  assert.equal(r.groups.length, 1);
  assert.equal(r.groups[0].severity, 'kritik');
  assert.equal(r.groups[0].screens.length, 5);
});

test('ertesi gün: süren, yayılan ve düzelen ayrılır', () => {
  const one = go([screen('/a', { findings: [f('overflow_x'), f('raw_i18n')] }), screen('/b')]);
  const two = go([screen('/a', { findings: [f('overflow_x')] }), screen('/b', { findings: [f('overflow_x')] })], { state: one.next, day: '2026-12-30' });
  assert.equal(two.groups[0].status, 'yayılıyor');
  assert.equal(two.groups[0].since, '2026-12-29');
  assert.deepEqual(two.fixed.map((x) => x.title), ['Çevrilmemiş metin anahtarı']);
});

test('aynı gün: bakılmış sağlam ekran atlanır, detayın listesi birlikte gelir', () => {
  const now = new Date('2026-12-29T12:00:00');
  const at = (d) => ({ scannedAt: new Date(`${d}T08:00:00`).toISOString() });
  const screens = ['/saglam', '/arizali', '/hafif', '/dun', '/liste', '/liste/:id', '/kurulum'].map((path) => ({ path }));
  screens.push({ path: '/oncelikli', priority: true });
  const state = {
    screens: Object.fromEntries(screens.map((s) => [s.path, at(s.path === '/dun' ? '2026-12-28' : '2026-12-29')])),
    open: { a: { screen: '/arizali', severity: 'orta' }, b: { screen: '/hafif', severity: 'düşük' }, c: { screen: '/liste/:id', severity: 'yüksek' }, d: { source: 'api', severity: 'kritik' } },
  };
  assert.deepEqual(pickToday(screens, state, now, [screens[6]]).map((s) => s.path), ['/arizali', '/dun', '/liste', '/liste/:id', '/kurulum', '/oncelikli']);
});

test('bakılamayan ekran ve okunamayan log "düzelmiş" sayılmaz', () => {
  const logs = { sources: [{ name: 'api', ok: true }], groups: [logGroup()] };
  const one = go([screen('/a', { findings: [f('overflow_x')] }), screen('/b')], { logs });
  const two = go([screen('/b')], { state: one.next, logs: { sources: [{ name: 'api', ok: false, error: 'x' }], groups: [] } });
  assert.deepEqual(two.fixed, []);
  assert.equal(Object.keys(two.next.open).length, 2);
});

test('dün dolu bugün boş ekran yakalanır', () => {
  const one = go([screen('/a', { rows: 25 })]);
  const two = go([screen('/a', { rows: 0, findings: [f('empty_expected')] })], { state: one.next });
  assert.deepEqual(two.groups.map((g) => g.kind), ['rows_lost']);
});

test('boş kalan ekran sonraki kontrolde düzelmiş sayılmaz, kayıt gelince sayılır', () => {
  const one = go([screen('/a', { rows: 25 })], { day: '2026-12-27' });
  const two = go([screen('/a', { rows: 0 })], { state: one.next, day: '2026-12-28' });
  const three = go([screen('/a', { rows: 0 })], { state: two.next });
  assert.deepEqual(three.groups.map((g) => [g.kind, g.status, g.since]), [['rows_lost', 'devam', '2026-12-28']]);
  assert.deepEqual(three.fixed, []);
  const four = go([screen('/a', { rows: 3 })], { state: three.next, day: '2026-12-30' });
  assert.equal(four.groups.length, 0);
  assert.equal(four.fixed.length, 1);
  assert.equal(four.next.screens['/a'].rows, 3);
});

test('normalinden yavaş ekran üç ölçümden sonra fark edilir', () => {
  const state = { open: {}, screens: { '/a': { loads: [900, 1000, 1100] } } };
  assert.deepEqual(go([screen('/a', { loadMs: 3200 })], { state }).groups.map((g) => g.kind), ['slower']);
  assert.deepEqual(go([screen('/a', { loadMs: 1900 })], { state }).groups, []);
});

test('stil aykırılığı çoğunluğa göre bulunur, bölünmüş sistemde sessiz kalır', () => {
  const styled = (n, v) => Array.from({ length: n }, (_, i) => screen(`/${v}${i}`, { style: { tarih_bicimi: v } }));
  assert.deepEqual(go([...styled(12, 'gg.aa.yyyy'), ...styled(1, 'yyyy-aa-gg')]).groups.map((g) => [g.kind, g.screens.length]), [['date_outlier', 1]]);
  assert.deepEqual(go([...styled(7, 'gg.aa.yyyy'), ...styled(6, 'yyyy-aa-gg')]).groups, []);
});

test('susturma kimlik ve tarihle çalışır', () => {
  const list = [screen('/a', { findings: [f('overflow_x')] })];
  const id = go(list).groups[0].id;
  assert.equal(go(list, { c: { ...cfg, ignore: [{ id, until: '2027-01-01' }] } }).groups.length, 0);
  assert.equal(go(list, { c: { ...cfg, ignore: [{ id, until: '2026-12-01' }] } }).groups.length, 1);
});

test('log sıçraması önemi yükseltir, istek numarası ekrana bağlar', () => {
  const state = { screens: {}, open: { 'log|aabbccddee': { first: '2026-12-20', perHour: 0.5 } } };
  const logs = { sources: [{ name: 'api', ok: true }], groups: [logGroup({ perHour: 2, traceHits: ['t1'] })] };
  const r = go([screen('/a', { findings: [f('api_5xx', 'GET /api/x 500', { api: { trace: 't1', rawPath: '/api/x', path: '/api/x' } })] })], { state, logs });
  const log = r.groups.find((g) => g.area === 'log');
  assert.equal(log.severity, 'kritik');
  assert.equal(log.spike, 4);
  assert.deepEqual(r.groups.find((g) => g.area === 'ekran').logNos, [log.no]);
});

test('göz kontrolü sırası her gün döner, değişen ekran öne geçer', () => {
  const list = ['/a', '/b', '/c', '/d'].map((p) => screen(p));
  const state = { screens: { '/a': { visualAt: '2026-12-28T00:00:00Z' }, '/b': { visualAt: '2026-12-27T00:00:00Z' }, '/c': { visualAt: '2026-12-28T00:00:00Z', hash: 'ff'.repeat(640) } } };
  const p = pickVisual(list, state, 3);
  assert.deepEqual(p.changed, ['/c']);
  assert.deepEqual(p.list.map((r) => r.path), ['/c', '/d', '/b']);
});

test('rapor: kapsam uyarıları görünür, metin HTML olarak kaçar', () => {
  const logs = { sources: [{ name: 'api', ok: false, error: 'bağlantı yok' }, { name: 'db', ok: true, inWindow: 0, untimed: 0 }], groups: [] };
  const ui = { ok: true, results: [screen('/a', { findings: [f('junk_text', '', { detail: '<img src=x onerror=alert(1)>', el: 'td' })] })], skipped: ['/z'], unresolved: ['/s/:id'], unknown: [] };
  const a = analyze({ cfg, ui, logs, state: empty(), now: new Date(), partial: false });
  const d = { project: 'p', env: 'test', baseUrl: 'http://x', now: new Date(), since: new Date(), ui, logs, ...a, visual: null, screenCount: 3, sampleOf: {}, durationMs: 1000 };
  const md = renderSummary(d);
  for (const s of ['"api" logu okunamadı', '"db" logunda bu aralıkta hiç kayıt yok', '/z', '/s/:id']) assert.ok(md.includes(s), s);
  assert.ok(!renderHtml(d).includes('<img src=x'));
});

test('yeni ekranlar günlük gözle kontrol sayısının üstüne eklenir', () => {
  const results = Array.from({ length: 30 }, (_, i) => ({ path: `/e${i}`, thumb: 'x', hash: '00', findings: [] }));
  const screens = { '/e28': { addedAt: '2026-12-29' }, '/e29': { addedAt: '2026-12-29' }, '/e27': { addedAt: '2026-12-01', visualAt: '2026-12-02' } };
  const { list } = pickVisual(results, { screens }, 18);
  assert.equal(list.length, 20);
  assert.deepEqual(list.slice(0, 2).map((r) => r.path), ['/e28', '/e29']);
});

test('gece yarısından sonra bulgu dünün tarihiyle yazılmaz', () => {
  const zone = process.env.TZ;
  process.env.TZ = 'Europe/Istanbul';
  try {
    const { next } = analyze({ cfg, ui: { ok: true, results: [screen('/a', { findings: [f('overflow_x')] })] }, logs: null, state: empty(), now: new Date('2026-12-28T23:22:00Z'), partial: false });
    assert.deepEqual(Object.values(next.open).map((v) => v.first), ['2026-12-29']);
  } finally {
    if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
  }
});

test('detaydaki bulgu, o pencere yine açılmadan düzelmiş sayılmaz', () => {
  const deep = (over) => [screen('/a', { todo: [1], looked: ['Detay'], ...over })];
  const one = go(deep({ findings: [f('api_5xx', 'GET /api/x 500', { tab: 'Detay', layer: true, at: 'Detay' })] }));
  assert.equal(go(deep({ looked: [] }), { state: one.next }).fixed.length, 0);
  assert.equal(go(deep(), { state: one.next }).fixed.length, 1);
});
