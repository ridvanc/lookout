// Giriş bilgisi ev dizinindeki giris.json dosyasından okunur; form ayarsız tanınır, şifre hiçbir çıktıya sızmaz.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { credentials } from '../plugins/lookout/scripts/lib/auth.mjs';

// <form> yok, önünde arama kutusu ve şirket kodu var, "Google ile giriş yap" önce geliyor: tanımanın zor hâli.
const LOGIN = `<!doctype html><html lang="tr"><meta charset="utf-8"><title>Giriş</title><h1>Giriş</h1>
<p><input placeholder="Ara"></p><button onclick="document.title='yanlış'">Google ile giriş yap</button>
<p><label>Kullanıcı <input id="kullaniciAdi"></label></p><p><label>Şirket kodu <input id="kod" value="01"></label></p>
<p><label>Şifre <input type="password" id="p"></label> <button onclick="p.focus()">Göster</button></p>
<button onclick="gir()">GİRİŞ YAP</button> <button>Şifremi unuttum</button><p id="m"></p>
<script>async function gir() {
  const r = await fetch('/api/gir', { method: 'POST', body: JSON.stringify([kullaniciAdi.value, p.value, kod.value]) });
  if (r.ok) location.href = '/'; else m.textContent = 'Hatalı giriş';
}</script></html>`;
const PASS = 'gizli"Şifre\\42';
const root = mkdtempSync(join(tmpdir(), 'lookout-'));
const home = join(root, 'ev');
const file = join(home, 'giris.json');
let server, host, tries = [];

const run = async () => {
  const p = spawn(process.execPath, [join(import.meta.dirname, '../plugins/lookout/scripts/run.mjs'), '--root', root, '--no-logs', '--no-login'], { env: { ...process.env, LOOKOUT_HOME: home } });
  let out = '';
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (out += d));
  return { code: await new Promise((ok) => p.on('close', ok)), out };
};
const write = (pass) => writeFileSync(file, JSON.stringify({ [host]: { user: 'deneme', pass } }));

before(async () => {
  server = http.createServer(async (q, s) => {
    const html = (b) => s.writeHead(200, { 'content-type': 'text/html' }).end(b);
    if (q.url === '/api/gir') {
      let body = '';
      for await (const c of q) body += c;
      tries.push(JSON.parse(body));
      const ok = body === JSON.stringify(['deneme', PASS, '01']);
      return s.writeHead(ok ? 200 : 401, ok ? { 'set-cookie': 'oturum=1; Path=/; HttpOnly' } : {}).end();
    }
    if (q.url.startsWith('/giris')) return html(LOGIN);
    if (!/oturum=1/.test(q.headers.cookie ?? '')) return s.writeHead(302, { location: '/giris' }).end();
    html('<!doctype html><html lang="tr"><meta charset="utf-8"><title>Ana</title><h1>Ana sayfa</h1><p>Hoş geldiniz</p></html>');
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  host = `127.0.0.1:${server.address().port}`;
  mkdirSync(join(root, '.lookout'));
  writeFileSync(join(root, '.lookout/ayar.json'), JSON.stringify({ project: 'giris', baseUrl: `http://${host}`, logs: [] }));
  writeFileSync(join(root, '.lookout/ekranlar.json'), JSON.stringify([{ path: '/', name: 'Ana' }]));
});
after(() => { server?.close(); rmSync(root, { recursive: true, force: true }); });

test('bilgi yoksa doldurulacak dosyayı hazırlar, yolunu söyler', { timeout: 180000 }, async () => {
  const r = await run();
  assert.equal(r.code, 3, r.out);
  assert.match(r.out, /giris\.json dosyasında "127\.0\.0\.1:\d+" altındaki user ve pass/);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { [host]: { user: '', pass: '' } });
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(tries.length, 0);
});

test('yanlış şifreyi bir kez dener, hesabı kilitletmez', { timeout: 180000 }, async () => {
  write('yanlis-sifre');
  const r = await run();
  assert.equal(r.code, 3, r.out);
  assert.match(r.out, /Giriş yapılamadı\. Bilgi buradan okundu: .*giris\.json/);
  assert.deepEqual(tries, [['deneme', 'yanlis-sifre', '01']]);
  assert.ok(!r.out.includes('yanlis-sifre'));
});

test('dosyadaki bilgiyle kendisi girer, şifre proje klasörüne ve çıktıya sızmaz', { timeout: 180000 }, async () => {
  write(PASS);
  const r = await run();
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(tries.at(-1), ['deneme', PASS, '01']);
  const texts = readdirSync(join(root, '.lookout'), { recursive: true }).filter((f) => /\.(md|json|html)$/.test(f)).map((f) => readFileSync(join(root, '.lookout', f), 'utf8'));
  assert.ok(texts.length > 3);
  for (const t of [r.out, ...texts]) assert.ok(!t.includes('gizli'), 'şifre sızdı');
});

test('bozuk dosyanın hata mesajı şifreyi göstermez, başka sunucuya şifre verilmez', () => {
  const cfg = (baseUrl) => ({ baseUrl, loginFile: file, auth: {} });
  assert.equal(credentials(cfg('https://baska.sunucu')), null);
  assert.equal(credentials(cfg(`http://${host}`)).pass, PASS);
  writeFileSync(file, `{ "${host}": { "user": "deneme", "pass": "gizli"Şifre" } }`);
  assert.throws(() => credentials(cfg(`http://${host}`)), (e) => /JSON yazımı bozuk/.test(e.message) && !/gizli|Şifre"/.test(e.message));
});
