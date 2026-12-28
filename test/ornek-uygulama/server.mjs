// Deneme amaçlı ERP uygulaması. Tarayıcının (scanner) yakalaması gereken kusurlar beklenen.json içinde.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { buildCatalog } from './catalog.mjs';
import { generatedList, lineStates, listOf, orderLines, orderShipments, recentMoves, summary } from './data.mjs';
import { createLog } from './log.mjs';

const PUBLIC = fileURLToPath(new URL('./public/', import.meta.url));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const USER = { username: 'demo', password: 'demo1234', name: 'Demo Kullanıcı' };

const HANGING = new Set(['/api/entegrasyon/e-fatura-kuyrugu']);
const FAILING = new Set(['/api/kur/guncel', '/api/ayarlar/sirket/banka-hesaplari']);
const DELAYS = { '/api/raporlar/satis-analizi': 4500, '/api/raporlar/stok-yaslandirma': 800 };

const ok = (data) => ({ status: 200, body: { success: true, data } });
const items = (rows) => ok({ items: rows, total: rows.length });
const notFound = { status: 404, body: { success: false, message: 'İstenen adres bulunamadı' } };

async function readJson(req) {
  let text = '';
  for await (const chunk of req) text += chunk;
  try { return JSON.parse(text || '{}'); } catch { return {}; }
}

function createApi({ screens, lists }) {
  const generated = new Map(lists.map((l) => [l.path, l]));
  const groups = [...Map.groupBy(screens.filter((s) => s.group), (s) => s.group)]
    .map(([name, entries]) => ({ name, items: entries.map(({ path, name, type }) => ({ path, name, type })) }));

  return function get(path) {
    const route = path.slice('/api'.length);
    if (route === '/menu') return ok({ groups });
    if (route === '/ben') return ok({ name: USER.name, username: USER.username });
    if (route === '/ozet') return ok(summary());
    if (route === '/uretim/hat-durumu') return items(lineStates());
    if (route === '/ayarlar/sirket') return ok({ title: 'Demo Sanayi ve Ticaret A.Ş.', taxOffice: 'Beşiktaş', taxNo: '1234567890', city: 'İstanbul', foundedAt: '2004-03-15T09:00:00.000Z' });
    if (route === '/kullanici/tercihler') return ok({ language: 'tr', pageSize: '50', theme: 'light' });
    // Prosedür hata alınca ara katman bunu 200 ile sarıyor.
    if (route === '/kalite/uygunsuzluklar') return { status: 200, body: { success: false, message: 'Uygunsuzluk listesi alınamadı: PKG_KALITE.LISTE geçersiz durumda', data: null } };

    if (generated.has(route)) return items(generatedList(generated.get(route)));
    const rows = listOf(route.slice(1));
    if (rows) return items(rows);

    const [, base, id, part] = route.match(/^(.+?)\/(\d+)(?:\/([a-z-]+))?$/) ?? [];
    if (!base) return notFound;
    const owner = generated.has(base) ? generatedList(generated.get(base)) : ['/siparisler', '/musteriler'].includes(base) && listOf(base.slice(1));
    const record = owner && owner.find((x) => x.id === Number(id));
    if (!record) return notFound;
    if (!part) return ok(generated.has(base) ? { ...record, moves: recentMoves(route) } : record);
    if (part === 'kalemler') return items(orderLines(id));
    if (part === 'sevkiyat') return items(orderShipments(id));
    if (part === 'durumlar' || part === 'belgeler') return items(recentMoves(route));
    if (part === 'siparisler') return items(listOf('siparisler').filter((o) => (o.customerId - id) % 16 === 0).slice(0, 8));
    return notFound;
  };
}

export async function start({ port = 0, logFile, screenCount = 210 } = {}) {
  const get = createApi(buildCatalog(screenCount));
  const log = createLog(logFile);
  const requests = [];
  const tokens = new Set();
  const timers = new Set();

  async function handleApi(req, res, url) {
    const id = req.headers['x-request-id'] ?? randomUUID();
    const path = url.pathname;
    const began = Date.now();
    requests.push({ method: req.method, path, at: began });
    res.setHeader('x-request-id', id);
    // İstemci vazgeçse de satır düşsün; 499 nginx'teki gibi "istemci kapattı" demek.
    res.once('close', () => log.request(req.method, path, res.writableEnded ? res.statusCode : 499, Date.now() - began, id));
    const send = ({ status, body }) => {
      if (res.destroyed) return;
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };

    if (path === '/api/auth/giris' && req.method === 'POST') {
      const { kullanici, sifre } = await readJson(req);
      if (kullanici !== USER.username || sifre !== USER.password) return send({ status: 401, body: { success: false, message: 'Kullanıcı adı veya şifre hatalı' } });
      const token = randomUUID();
      tokens.add(token);
      return send(ok({ token }));
    }
    // EventSource başlık gönderemediği için akışta belirteç sorgudan okunur.
    const token = req.headers.authorization?.replace(/^Bearer /, '') ?? url.searchParams.get('access_token');
    if (!tokens.has(token)) return send({ status: 401, body: { success: false, message: 'Oturum bulunamadı' } });

    if (path === '/api/kullanici/tercihler' && req.method === 'PUT') return send(ok(await readJson(req)));
    if (req.method !== 'GET') return send({ status: 405, body: { success: false, message: 'Yöntem desteklenmiyor' } });

    if (path === '/api/bildirimler/akis') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      const push = () => res.write(`data: ${JSON.stringify({ date: new Date().toISOString(), text: 'Yeni sipariş alındı' })}\n\n`);
      res.write(': bağlandı\n\n');
      const timer = setInterval(push, 3000);
      timers.add(timer);
      return res.once('close', () => { clearInterval(timer); timers.delete(timer); });
    }
    if (HANGING.has(path)) return;
    await sleep(DELAYS[path] ?? 15 + (path.length * 7) % 45, undefined, { ref: false });
    if (FAILING.has(path)) {
      log.failure(req.method, path, id);
      return send({ status: 500, body: { success: false, message: 'Beklenmeyen bir hata oluştu', requestId: id } });
    }
    send(get(path));
  }

  async function handleStatic(res, pathname) {
    const file = normalize(join(PUBLIC, pathname));
    const wanted = file.startsWith(PUBLIC) && !file.endsWith(sep) && MIME[extname(file)] ? file : null;
    const found = wanted && (await readFile(wanted).catch(() => null));
    res.writeHead(200, { 'content-type': found ? MIME[extname(file)] : MIME['.html'], 'cache-control': 'no-cache' });
    res.end(found || (await readFile(join(PUBLIC, 'index.html'))));
  }

  const server = http.createServer((req, res) => {
    const fail = (e) => { console.error(e); res.destroy(); };
    let url, pathname;
    try {
      url = new URL(req.url, 'http://localhost');
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return res.writeHead(400).end();
    }
    (pathname.startsWith('/api/') ? handleApi(req, res, url) : handleStatic(res, pathname)).catch(fail);
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  const actual = server.address().port;

  return {
    url: `http://127.0.0.1:${actual}`,
    port: actual,
    requests,
    async stop() {
      timers.forEach(clearInterval);
      const closed = new Promise((resolve) => server.close(resolve));
      server.closeAllConnections();
      await closed;
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
  const app = await start({ port: Number(arg('port') ?? 4300), logFile: arg('log'), screenCount: Number(arg('screens') ?? 210) });
  console.log(`Örnek uygulama: ${app.url}  (demo / demo1234)`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.stop().then(() => process.exit(0)));
}
