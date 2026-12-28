// Ekran listesini bağlantıları izleyerek çıkarma (--discover).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { project, truth } from './ortak.mjs';

test('--discover bağlantılardan ekranları çıkarır', { timeout: 400000 }, async (t) => {
  const p = await project();
  t.after(() => p.close());
  const r = await p.run('--discover');
  assert.equal(r.code, 0, r.out);
  const seen = JSON.parse(readFileSync(join(p.root, '.lookout/cikti/kesif.json'), 'utf8')).map((s) => s.path);
  const missing = truth.screens.map((s) => s.path.replace(/:\w+/g, ':id')).filter((x) => !seen.includes(x));
  assert.ok(missing.length <= truth.screens.length * 0.1, `${missing.length} ekran bulunamadı: ${missing.slice(0, 20)}`);
});
