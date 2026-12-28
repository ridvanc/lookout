import assert from 'node:assert/strict';
import { createWriteStream, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { mask, parseSince, scanLogs } from '../plugins/lookout/scripts/log-scan.mjs';

// Pencere şimdiye göre kurulur; "path" kaynakları dosya değişme zamanına da bakar.
const UNTIL = new Date(Math.floor(Date.now() / 1000) * 1000);
const SINCE = new Date(UNTIL.getTime() - 16 * 3_600_000);
const at = (minutesAgo) => new Date(UNTIL.getTime() - minutesAgo * 60_000);
const iso = (minutesAgo) => at(minutesAgo).toISOString();
const pad = (n, width = 2) => String(n).padStart(width, '0');
/** Saat dilimi yazmayan UTC damgası; kaynak utc: true ile okunur, böylece test makinesinin dilimi önemsizdir. */
const plain = (minutesAgo, sep = ',') => iso(minutesAgo).replace('T', ' ').replace('Z', '').replace('.', sep);

let dir;
before(() => {
  dir = mkdtempSync(join(tmpdir(), 'lookout log-'));
});
after(() => rmSync(dir, { recursive: true, force: true }));

let seq = 0;
function write(content, name = `log-${++seq}.log`) {
  const path = join(dir, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, Array.isArray(content) ? content.join('\n') + '\n' : content);
  return name;
}

/** Kabuk komutu yerine geçer; Windows'ta da aynı çalışır. */
const js = (code) => `"${process.execPath}" "${write(code, `betik-${++seq}.mjs`)}"`;
const say = (text, to = 'log') => js(`console.${to}(${JSON.stringify(text)})`);

const scan = (sources, options = {}) => scanLogs({ sources, since: SINCE, until: UNTIL, cwd: dir, ...options });

async function scanText(content, options) {
  const result = await scan([{ name: 'backend', type: 'file', path: write(content), utc: true }], options);
  assert.equal(result.sources[0].error, undefined);
  return { ...result, source: result.sources[0] };
}

const categories = (groups) => groups.map((g) => g.category).sort();

/* ---------------------------------------------------------------- biçimler */

test('Spring Boot: çok satırlı yığın tek olaydır, kök neden ve uygulama satırı bulunur', async () => {
  const { groups, source } = await scanText([
    `${plain(30, '.')}  INFO 4121 --- [           main] c.acme.Application : Started Application in 8.123 seconds (process running for 9)`,
    `${plain(20, '.')} ERROR 4121 --- [nio-8080-exec-7] c.acme.web.ErrorAdvice : Sipariş 48213 kaydedilemedi`,
    'org.springframework.dao.QueryTimeoutException: could not execute query',
    '\tat org.springframework.orm.jpa.vendor.HibernateJpaDialect.convert(HibernateJpaDialect.java:271)',
    '\tat com.acme.order.OrderService.save(OrderService.java:123)',
    '\tat java.base/java.lang.Thread.run(Thread.java:1583)',
    'Caused by: java.net.SocketTimeoutException: Read timed out',
    '\tat java.base/sun.nio.ch.NioSocketImpl.timedRead(NioSocketImpl.java:278)',
    '\t... 42 more',
    `${plain(19, '.')}  INFO 4121 --- [nio-8080-exec-8] c.acme.web.Health : ok`,
  ]);
  assert.equal(source.events, 3);
  assert.equal(source.inWindow, 3);
  assert.equal(groups.length, 1);
  const [g] = groups;
  assert.equal(g.category, 'zaman_asimi');
  assert.equal(g.title, 'Zaman aşımı: SocketTimeoutException Read timed out');
  assert.equal(g.signature, 'Sipariş # kaydedilemedi');
  assert.equal(g.frame, 'OrderService.java:123');
  assert.deepEqual(g.levels, { ERROR: 1 });
  assert.equal(g.first, iso(20));
  assert.equal(g.last, iso(20));
  assert.match(g.sample, /Caused by: java\.net\.SocketTimeoutException/);
  assert.match(g.key, /^[0-9a-f]{10}$/);
});

test('Serilog metin çıktısı ve .NET iç hatası', async () => {
  const { groups } = await scanText([
    `${plain(5, '.')} +00:00 [ERR] Rapor alınamadı`,
    'System.InvalidOperationException: Rapor servisi çalışmadı.',
    ' ---> Microsoft.Data.SqlClient.SqlException (0x80131904): Execution Timeout Expired.  The timeout period elapsed prior to completion of the operation.',
    '   at Microsoft.Data.SqlClient.SqlConnection.OnError(SqlException exception)',
    '   at Acme.Reports.ReportStore.<LoadAsync>d__5.MoveNext() in /src/Reports/ReportStore.cs:line 42',
    '   --- End of inner exception stack trace ---',
    '   at Acme.Api.ReportsController.Get(Int32 id) in /src/Api/ReportsController.cs:line 17',
  ]);
  assert.equal(groups[0].title, 'Zaman aşımı: SqlException Execution Timeout Expired');
  assert.equal(groups[0].frame, '/src/Reports/ReportStore.cs:42');
});

test('Serilog konsolu: yalnız saat yazan satır zamansız sayılır ama olayı başlatır', async () => {
  const { groups, source } = await scanText([
    '[08:12:00 INF] Başladı',
    '[08:12:01 ERR] Beklenmeyen durum',
    'System.NullReferenceException: Object reference not set to an instance of an object.',
    '   at Acme.Stock.StockService.Find(String code)',
    '[08:12:02 INF] Devam',
  ]);
  assert.equal(source.events, 3);
  assert.equal(source.untimed, 3);
  assert.equal(source.inWindow, 0);
  assert.equal(groups[0].category, 'null_hatasi');
  assert.equal(groups[0].frame, 'Acme.Stock.StockService.Find');
  assert.equal(groups[0].first, null);
});

test('ASP.NET konsol biçimi: mesaj girintili alt satırdan alınır', async () => {
  const { groups, source } = await scanText([
    'info: Microsoft.Hosting.Lifetime[14]',
    '      Now listening on: http://localhost:5000',
    'fail: Microsoft.AspNetCore.Server.Kestrel[13]',
    '      Connection id "0HN1ABCD2EFGH", Request id "0HN1ABCD2EFGH:00000002": An unhandled exception was thrown by the application.',
    "      System.NullReferenceException: Object reference not set to an instance of an object.",
    '         at Acme.Api.CartController.Get(Int32 id) in /src/Api/CartController.cs:line 31',
    '         at Microsoft.AspNetCore.Mvc.Infrastructure.ActionMethodExecutor.Execute()',
    'info: Microsoft.EntityFrameworkCore.Database.Command[20101]',
    "      Executed DbCommand (4,120ms) [Parameters=[@p0='?' (DbType = Int32)], CommandType='Text', CommandTimeout='30']",
    '      SELECT [o].[Id] FROM [Orders] AS [o]',
    'info: Microsoft.EntityFrameworkCore.Database.Command[20101]',
    "      Executed DbCommand (3,900ms) [Parameters=[], CommandType='Text', CommandTimeout='30']",
    '      SELECT [u].[Id] FROM [Users] AS [u]',
    'info: Microsoft.EntityFrameworkCore.Database.Command[20101]',
    "      Executed DbCommand (12ms) [Parameters=[], CommandType='Text', CommandTimeout='30']",
    '      SELECT 1',
  ]);
  assert.equal(source.events, 5);
  assert.deepEqual(categories(groups), ['null_hatasi', 'yavas', 'yavas']);
  const error = groups.find((g) => g.category === 'null_hatasi');
  assert.match(error.signature, /An unhandled exception was thrown/);
  assert.equal(error.frame, '/src/Api/CartController.cs:31');
  const orders = groups.find((g) => g.signature.includes('Orders'));
  assert.equal(orders.maxMs, 4120);
  assert.match(orders.title, /^Yavaş işlem: Executed DbCommand \(#ms\) SELECT/);
});

test('NLog, logback, Python ve nginx hata satırlarında seviye bulunur', async () => {
  const { groups } = await scanText([
    `${plain(9, '.')}1234|ERROR|Acme.Mail.Sender|Posta gönderilemedi`,
    `${plain(8)} [http-1] ERROR com.acme.Stock - Stok okunamadı`,
    `${plain(7)} - acme.jobs - CRITICAL - İş durdu`,
    `[${plain(6, '.')}] [123] [error] Worker boot failed`,
    `${plain(5, '.').replaceAll('-', '/').replace(/\.\d+$/, '')} [error] 31#31: *88 upstream timed out (110: Connection timed out) while reading, request: "GET /api/raporlar/77?ay=5 HTTP/1.1", host: "x"`,
  ]);
  assert.deepEqual(groups.map((g) => g.signature).sort(), [
    'Posta gönderilemedi',
    'Stok okunamadı',
    'Worker boot failed',
    'upstream timed out (#: Connection timed out) while reading, request: GET /api/raporlar/# HTTP/#, host: \'…\'',
    'İş durdu',
  ].sort());
  assert.deepEqual(groups.find((g) => g.signature === 'İş durdu').levels, { FATAL: 1 });
});

test('Python Traceback: en içteki uygulama satırı ve asıl hata seçilir', async () => {
  const { groups, source } = await scanText([
    'INFO:     Application startup complete.',
    'ERROR:    Exception in ASGI application',
    'Traceback (most recent call last):',
    '  File "/usr/local/lib/python3.12/site-packages/starlette/routing.py", line 677, in __call__',
    '    await route.handle(scope, receive, send)',
    '  File "/app/services/order.py", line 42, in get_order',
    '    return pool.fetch(timeout=5)',
    '  File "/usr/local/lib/python3.12/site-packages/asyncpg/pool.py", line 9, in fetch',
    'KeyError: \'order_id\'',
    '',
    'During handling of the above exception, another exception occurred:',
    '',
    'Traceback (most recent call last):',
    '  File "/app/main.py", line 7, in handler',
    'RuntimeError: sipariş yok',
    'INFO:     Shutting down',
  ]);
  assert.equal(source.events, 3);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].category, 'hata');
  assert.equal(groups[0].frame, 'services/order.py:42');
  assert.match(groups[0].title, /^Hata: KeyError/);
});

test('seviyesiz çökme çıktısı, önündeki INFO olayına yapışıp kaybolmaz', async () => {
  const { groups } = await scanText([
    `${plain(5)} - app - INFO - Başladı`,
    'Traceback (most recent call last):',
    '  File "/app/worker.py", line 12, in run',
    'ConnectionRefusedError: [Errno 111] Connection refused',
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].category, 'baglanti');
  assert.equal(groups[0].frame, 'worker.py:12');
});

test('JSON satırları: Serilog compact, ECS, pino, Winston, NLog, structlog', async () => {
  const lines = [
    { '@t': iso(60), '@mt': 'User {UserName} logged in', UserName: 'timeout', '@x': 'System.Exception: x\n   at A.B.C()' },
    { '@t': iso(59), '@l': 'Error', '@mt': 'HTTP {RequestMethod} {RequestPath} responded {StatusCode} in {Elapsed:0.0000} ms', RequestMethod: 'GET', RequestPath: '/api/orders/5', StatusCode: 500, Elapsed: 12.5 },
    { '@timestamp': iso(58), 'log.level': 'ERROR', message: 'Kayıt okunamadı', 'error.type': 'java.lang.NullPointerException', 'error.stack_trace': 'java.lang.NullPointerException: x\n\tat com.acme.A.b(A.java:5)' },
    { '@timestamp': iso(57), log: { level: 'error' }, message: 'İç içe alanlar', error: { type: 'org.postgresql.util.PSQLException', message: 'relation does not exist', stack_trace: '\tat com.acme.B.c(B.java:6)' }, trace: { id: 'abc' } },
    { level: 50, time: at(56).getTime(), msg: 'request errored', err: { type: 'TypeError', message: "Cannot read properties of undefined (reading 'id')", stack: "TypeError: Cannot read properties of undefined (reading 'id')\n    at getUser (/app/node_modules/x/index.js:1:1)\n    at handler (/app/src/x.js:10:5)" } },
    { level: 'warn', message: 'Redis connection lost', timestamp: iso(55) },
    { time: plain(54, '.'), level: 'Fatal', message: 'Disk işlemi', exception: 'System.IO.IOException: There is not enough space on the disk.' },
    { event: 'payment_failed', level: 'error', timestamp: iso(53), exception: 'Traceback (most recent call last):\n  File "/app/pay.py", line 3, in pay\nPermissionError: permission denied' },
    { level: 30, time: at(52).getTime(), msg: 'request completed', responseTime: 7001 },
    { '@timestamp': iso(51), log: { level: 'INFO' }, message: 'işlem bitti', event: { duration: 9_000_000_000 } },
  ];
  const { groups, source } = await scanText(lines.map((l) => JSON.stringify(l)));
  assert.equal(source.events, lines.length);
  assert.equal(source.inWindow, lines.length);
  const by = (text) => groups.find((g) => g.signature.includes(text));
  assert.equal(groups.length, 9);
  assert.equal(by('responded').category, 'http_5xx');
  assert.match(by('responded').signature, /GET \/api\/orders\/# responded/);
  assert.equal(by('Kayıt okunamadı').category, 'null_hatasi');
  assert.equal(by('Kayıt okunamadı').frame, 'A.java:5');
  assert.equal(by('İç içe').category, 'veritabani');
  assert.equal(by('request errored').frame, 'src/x.js:10');
  assert.equal(by('Redis').category, 'baglanti');
  assert.equal(by('Disk işlemi').category, 'disk');
  assert.equal(by('payment_failed').category, 'yetki');
  assert.equal(by('request completed').maxMs, 7001);
  assert.equal(by('işlem bitti').maxMs, 9000);
});

test('zaman ve seviye yazmayan konsol çıktısında yığın izli hata yakalanır', async () => {
  const { groups, source } = await scanText([
    'Server listening on 3000',
    'TypeError: fetch failed',
    '    at node:internal/deps/undici/undici:1:1',
    '    at async load (file:///app/src/load.ts:9:5) {',
    '  [cause]: Error: connect ECONNREFUSED 127.0.0.1:5432',
    'Bitti',
  ]);
  assert.equal(source.ok, true);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].category, 'baglanti');
  assert.equal(groups[0].frame, 'src/load.ts:9');
});

test('satır önekleri: docker compose servisi atılır, "ERROR | mesaj" seviyesi atılmaz, loguru ve Türkçe .NET okunur', async () => {
  const compose = await scanText([`api-1  | ${plain(5)} ERROR compose hatası`, 'api-1  | java.lang.RuntimeException: q', 'api-1  | \tat com.acme.Z.q(Z.java:4)']);
  assert.deepEqual([compose.source.events, compose.groups[0].signature, compose.groups[0].frame], [1, 'compose hatası', 'Z.java:4']);
  const piped = await scanText(['INFO  | başladı', 'ERROR | borulu hata']);
  assert.deepEqual(piped.groups.map((g) => g.signature), ['borulu hata']);
  const loguru = await scanText([`${plain(5, '.')} | ERROR    | app.jobs:run:12 - iş bitmedi`]);
  assert.equal(loguru.groups[0].signature, 'app.jobs:run:# - iş bitmedi');
  const turkish = await scanText([
    `${plain(5)} ERROR Kayıt hatası`,
    'System.NullReferenceException: Nesne başvurusu bir nesnenin örneğine ayarlanmadı.',
    '   konum: System.Data.X.Y()',
    '   konum: Acme.Form1.button1_Click(Object sender, EventArgs e) C:\\proj\\src\\Form1.cs içinde: satır 42',
  ]);
  assert.equal(turkish.groups[0].frame, 'C:\\proj\\src\\Form1.cs:42');
});

test('metin logunun içine basılmış JSON ayrı olay sayılmaz', async () => {
  const { groups, source } = await scanText([
    `${plain(5)} ERROR Servis yanıtı işlenemedi`,
    '{"message":"Not found","code":404}',
    `${plain(4)} INFO tamam`,
  ]);
  assert.equal(source.events, 2);
  assert.match(groups[0].sample, /Not found/);
});

test('erişim logu: 5xx ve 499 sorundur, 4xx değildir; yol imzaya girer', async () => {
  const d = at(10);
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
  const stamp = `${pad(d.getUTCDate())}/${month}/${d.getUTCFullYear()}:${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} +0000`;
  const line = (request, status) => `10.0.0.7 - ayse [${stamp}] "${request}" ${status} 1234567 "-" "Mozilla/5.0"`;
  const { groups } = await scanText([
    line('GET /api/v1/orders/123?token=abc HTTP/1.1', 504),
    line('GET /api/v1/orders/456 HTTP/1.1', 504),
    line('GET /api/users HTTP/2.0', 499),
    line('POST /api/users HTTP/1.1', 500),
    line('GET /api/health HTTP/1.1', 503),
    line('GET /timeout HTTP/1.1', 404),
    line('GET /ok HTTP/1.1', 200),
  ]);
  assert.deepEqual(groups.map((g) => `${g.category} ${g.signature}`).sort(), [
    'baglanti 503 GET /api/health',
    'http_5xx 500 POST /api/users',
    'zaman_asimi 499 GET /api/users',
    'zaman_asimi 504 GET /api/v1/orders/#',
  ]);
  assert.equal(groups[0].count, 2);
  assert.equal(groups[0].last, d.toISOString());
  assert.doesNotMatch(JSON.stringify(groups), /abc/);
});

/* ---------------------------------------------------------------- zaman */

test('tarih biçimleri aynı ana çözülür ve pencere dışı olaylar atılır', async () => {
  const t = at(60);
  const [y, m, d] = [t.getUTCFullYear(), pad(t.getUTCMonth() + 1), pad(t.getUTCDate())];
  const clock = `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}`;
  const plus3 = new Date(t.getTime() + 3 * 3_600_000).toISOString().replace('.000Z', '');
  const { groups, source } = await scanText([
    `${t.toISOString()} ERROR hata`,
    `${plus3}+03:00 ERROR hata`,
    `${plus3.replace('T', ' ')},000 +0300 ERROR hata`,
    `${d}.${m}.${y} ${clock} ERROR hata`,
    `[${d}/${m}/${y} ${clock}] ERROR hata`,
    `${iso(17 * 60)} ERROR eski`,
    `${iso(-5)} ERROR gelecekte`,
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].count, 5);
  assert.equal(groups[0].first, t.toISOString());
  assert.equal(groups[0].last, t.toISOString());
  assert.equal(groups[0].perHour, 0.31);
  assert.equal(source.events, 7);
  assert.equal(source.inWindow, 5);
});

test('dilimsiz saat, utc ayarı yoksa makinenin yerel saatidir', async () => {
  const original = process.env.TZ;
  process.env.TZ = 'Asia/Tokyo';
  try {
    const t = at(30);
    const local = new Date(t.getTime() + 9 * 3_600_000).toISOString().replace('T', ' ').replace(/\..*/, '');
    const { groups } = await scan([{ name: 'a', type: 'file', path: write([`${local} ERROR hata`]) }]);
    assert.equal(groups[0].first, t.toISOString());
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});

test('parseSince', () => {
  assert.equal(parseSince('16h'), 57_600_000);
  assert.equal(parseSince('90m'), 5_400_000);
  assert.equal(parseSince('2d'), 172_800_000);
  for (const bad of ['', '0h', '16', 'dün', '-3h', undefined]) assert.throws(() => parseSince(bad), /Geçersiz süre/);
});

/* ---------------------------------------------------------------- sorun ayrımı */

test('kelimesi geçen INFO satırları sorun sayılmaz', async () => {
  const messages = [
    'Configured timeout=30s', '0 errors found', 'ErrorHandler registered', 'ERROR count is 0', 'Retrying in 30 seconds',
    'Processing completed, next run in 3600 s', 'zaman aşımı süresi: 30 sn', 'Session duration: 3600 s', 'Database connection pool started',
    'Command line argument: -XX:+HeapDumpOnOutOfMemoryError', 'Deadlock detector enabled', 'Took 12.345 ms', 'completed in 0,850 s',
    'GET /api/x 200 5.120 ms - 12', 'HTTP GET /api/x responded 200 in 45.1234 ms', 'Started App in 8.1 seconds',
  ];
  const { groups, source } = await scanText(messages.map((m) => `${plain(5)} INFO ${m}`));
  assert.deepEqual(groups, []);
  assert.equal(source.inWindow, messages.length);
});

test('WARN yalnız zaman aşımı, havuz, kilit ya da bağlantı söylüyorsa sorundur', async () => {
  const { groups } = await scanText([
    `${plain(5)} WARN Eski API kullanılıyor`,
    `${plain(5)} WARN Upstream request timed out`,
    `${plain(5)} WARN HikariPool-1 - Connection is not available, request timed out after 30000ms`,
    `${plain(5)} WARN Transaction deadlock, will retry`,
    `${plain(5)} WARN Connection reset by peer`,
  ]);
  assert.deepEqual(categories(groups), ['baglanti', 'havuz', 'kilit', 'zaman_asimi']);
});

test('bellek ve disk sorunu seviyeden bağımsız yakalanır', async () => {
  const { groups } = await scanText([
    `${plain(5)} INFO Worker exited: java.lang.OutOfMemoryError: Java heap space`,
    `${plain(5)} DEBUG write failed: No space left on device`,
  ]);
  assert.deepEqual(categories(groups), ['bellek', 'disk']);
});

test('yığın satırlarındaki sınıf adları kategoriyi değiştirmez', async () => {
  const { groups } = await scanText([
    `${plain(5)} ERROR Beklenmeyen durum`,
    'java.lang.IllegalStateException: x',
    '\tat com.acme.net.ConnectionTimeoutFilter.run(ConnectionTimeoutFilter.java:5)',
    '\tat org.hibernate.deadlock.X.y(X.java:1)',
  ]);
  assert.deepEqual(categories(groups), ['hata']);
});

test('süre okuma: birim, binlik ayraç ve ondalık', async () => {
  const cases = {
    'Import took 5234 ms': 5234,
    'Executed DbCommand (4,120ms) SELECT 1': 4120,
    'Job completed in 5.2s': 5200,
    'HTTP GET /a responded 200 in 6012.33 ms': 6012,
    'süre: 4500 ms': 4500,
    'Rapor 7 saniye sürdü': 7000,
    'Request finished HTTP/1.1 GET http://localhost/api/b - 200 - application/json 5012.5ms': 5013,
    'Elapsed: 00:00:05.250': 5250,
    'işlem süresi=12.345,6 ms': 12346,
    'completed in 5,234 s': 5234,
  };
  for (const [message, expected] of Object.entries(cases)) {
    const { groups } = await scanText([`${plain(5)} INFO ${message}`]);
    assert.equal(groups.length, 1, message);
    assert.equal(groups[0].category, 'yavas', message);
    assert.equal(groups[0].maxMs, expected, message);
  }
});

test('yavaş grup en kötü süreyi ve onun örneğini taşır, eşik ayarlanabilir', async () => {
  const lines = [4000, 9000, 5000, 900].map((ms) => `${plain(5)} INFO Rapor took ${ms} ms`);
  const { groups } = await scanText(lines);
  assert.equal(groups[0].count, 3);
  assert.equal(groups[0].maxMs, 9000);
  assert.match(groups[0].sample, /9000 ms/);
  assert.equal((await scanText(lines, { slowMs: 10_000 })).groups.length, 0);
});

/* ---------------------------------------------------------------- gruplama */

test('aynı hata farklı kimlik ve satır numarasıyla tek anahtardır, başka gün de değişmez', async () => {
  const event = (minutes, order, uuid, line, version) => [
    `${plain(minutes)} [http-${order % 7}] ERROR com.acme.Orders - Order ${order} for 'müşteri ${order}' failed, ref ${uuid}, ip 10.0.0.${order % 200}, GET /api/orders/${order}?t=${order}`,
    'java.lang.IllegalStateException: bad state',
    `\tat com.acme.OrderService.save(OrderService.java:${line})`,
    `\tat org.springframework.web.Servlet.run(Servlet.java:${version})`,
  ];
  const a = await scanText([...event(50, 1, '3f2b0979-540b-4143-9a8b-114b9e807568', 10, 1), ...event(40, 99123, 'a1b2c3d4-0000-4143-9a8b-ffffffffffff', 77, 2)]);
  const b = await scanText(event(3, 5551234, '00000000-540b-4143-9a8b-114b9e807568', 300, 3));
  assert.equal(a.groups.length, 1);
  assert.equal(a.groups[0].count, 2);
  assert.equal(a.groups[0].key, b.groups[0].key);
  assert.equal(a.groups[0].frame, 'OrderService.java:10');
});

test('aynı mesaj farklı kod yerinden geliyorsa ayrı gruptur; sıralama sayıya göredir ve kesilebilir', async () => {
  const event = (file) => [`${plain(5)} ERROR Beklenmeyen hata`, 'java.lang.RuntimeException: x', `\tat com.acme.X.y(${file}.java:1)`];
  const lines = [...event('A'), ...event('B'), ...event('B')];
  const { groups } = await scanText(lines);
  assert.deepEqual(groups.map((g) => [g.frame, g.count]), [['B.java:1', 2], ['A.java:1', 1]]);
  assert.equal((await scanText(lines, { maxGroups: 1 })).groups.length, 1);
});

test('örnek en fazla 1500 karakterdir ve derindeki kök nedeni içerir', async () => {
  const { groups } = await scanText([
    `${plain(5)} ERROR Hata`,
    'java.lang.RuntimeException: dış',
    ...Array.from({ length: 40 }, (_, i) => `\tat org.apache.Foo.bar(Foo.java:${i})`),
    'Caused by: java.lang.IllegalArgumentException: asıl neden',
  ]);
  assert.ok(groups[0].sample.length <= 1500);
  assert.match(groups[0].sample, /asıl neden/);
  assert.equal(groups[0].frame, null);
});

/* ---------------------------------------------------------------- maskeleme */

test('mask gizli ve kişisel verileri kapatır', () => {
  const cases = [
    ['Authorization: Bearer abc123.def-456', 'abc123'],
    ['token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl bitti', 'eyJ'],
    ['password=S3cret! user=ali', 'S3cret'],
    ['{"password":"a\\"b c","user":"ali"}', 'b c'],
    ['{"body":"{\\"apiKey\\":\\"k-998\\"}"}', 'k-998'],
    ['Server=db;User Id=sa;Password=P@ss, w0rd;Encrypt=true', 'w0rd'],
    ['postgres://app:hunter2@db:5432/x', 'hunter2'],
    ['GET /cb?access_token=zzz9&x=1', 'zzz9'],
    ['<Password>gizliParola</Password>', 'gizliParola'],
    ['şifre: abc987', 'abc987'],
    ['kullanıcı ayşe.yılmaz@firma.com.tr', 'firma'],
    ['TCKN 10000000146 kayıtlı', '10000000146'],
    ['IBAN TR33 0006 1005 1978 6457 8413 26', '1978'],
    ['iban=DE89370400440532013000', '370400'],
    ['kart 4111 1111 1111 1111', '1111'],
    ['tel 0532 123 45 67', '123 45'],
    ['tel +905321234567', '5321234567'],
    ['tel 5321234567', '5321234567'],
  ];
  for (const [text, secret] of cases) assert.ok(!mask(text).includes(secret), `${text} -> ${mask(text)}`);
  assert.equal(mask('Server=db;Password=x y;Encrypt=true'), 'Server=db;Password=[gizli];Encrypt=true');
  assert.equal(mask('{"password":"x","user":"ali"}'), '{"password":"[gizli]","user":"ali"}');
  assert.equal(mask(null), '');
});

test('mask zaman, süre, satır numarası ve iz kimliğine dokunmaz', () => {
  const safe = [
    '2026-12-29T05:12:00.1234567Z took 5234 ms at OrderService.java:123',
    '1798521120000 1798521120 20261229081200',
    'trace 3f2b0979-540b-4143-9a8b-114b9e807568 4bf92f3577b34da6a3ce929d0e0e4736',
    '"GET / HTTP/1.1" 500 1234567',
    'CancellationToken cancellationToken) in /src/File.cs:line 42',
    'at java.base@17.0.1/java.lang.Thread.run(Thread.java:1583)',
    'Basic authentication failed, Bearer token missing',
    'Invalid token: expired',
    '29/Dec/2026:08:12:00 +0300',
  ];
  for (const text of safe) assert.equal(mask(text), text);
});

test('örnek, başlık ve imza maskelidir', async () => {
  const { groups } = await scanText([
    `${plain(5)} ERROR Giriş olmadı password=S3cret! kullanıcı ali@firma.com`,
    'System.Exception: bağlantı Server=x;Password=T0psecret;',
  ]);
  assert.doesNotMatch(JSON.stringify(groups), /S3cret|firma|T0psecret/);
});

/* ---------------------------------------------------------------- sarmalayıcılar */

test('Elasticsearch yanıtı açılır, eksik sayfa kesilmiş sayılır', async () => {
  const hit = (source) => ({ _index: 'x', _source: source });
  const response = {
    hits: {
      total: { value: 500 },
      hits: [
        hit({ '@timestamp': iso(9), log: { level: 'ERROR' }, message: 'Birinci hata' }),
        hit({ '@timestamp': iso(8), message: `${plain(8)} [main] ERROR com.acme.A - İkinci hata\njava.lang.NullPointerException: x\n\tat com.acme.A.b(A.java:5)` }),
        hit({ '@timestamp': iso(7), message: `${plain(7)} INFO tamam` }),
      ],
    },
  };
  const { groups, source } = await scanText([JSON.stringify(response)]);
  assert.equal(source.lines, 1);
  assert.equal(source.events, 3);
  assert.equal(source.truncated, true);
  assert.deepEqual(groups.map((g) => g.signature).sort(), ['Birinci hata', 'İkinci hata'].sort());
  assert.equal(groups.find((g) => g.signature === 'İkinci hata').frame, 'A.java:5');
});

test('Loki yanıtı: yeniden eskiye gelen satırlar sıraya konur, içteki JSON okunur', async () => {
  const ns = (minutes, extra = 0) => `${at(minutes).getTime()}${pad(extra, 6)}`;
  const response = {
    status: 'success',
    data: {
      resultType: 'streams',
      result: [
        { stream: { app: 'api' }, values: [
          [ns(5, 3), 'info: Acme[0]'],
          [ns(5, 2), '         at Acme.X.Y() in /src/X.cs:line 3'],
          [ns(5, 1), '      Patladı'],
          [ns(5, 0), 'fail: Acme.Service[0]'],
        ] },
        { stream: { app: 'web' }, values: [[ns(4), JSON.stringify({ level: 50, msg: 'iç hata' })]] },
      ],
    },
  };
  const { groups } = await scanText([JSON.stringify(response)]);
  assert.deepEqual(groups.map((g) => [g.signature, g.frame, g.first]).sort(), [['Patladı', '/src/X.cs:3', iso(5)], ['iç hata', null, iso(4)]].sort());
});

test('JSON dizisi, docker json-file ve kubectl --timestamps', async () => {
  const array = JSON.stringify([{ level: 'error', message: 'dizi hatası', timestamp: iso(3) }, `${iso(3)} ERROR metin hatası`]);
  const docker = ['ERROR docker hatası\n', 'java.lang.RuntimeException: x\n', '\tat com.acme.D.e(D.java:9)\n'].map((log) => JSON.stringify({ log, stream: 'stderr', time: iso(2) }));
  const nano = (extra) => iso(1).replace('Z', `${pad(extra, 6)}Z`);
  const k8s = [`${nano(1)} fail: Acme[0]`, `${nano(2)}       k8s hatası`, `${nano(3)}          at Acme.Q.W() in /src/Q.cs:line 8`];
  const results = [await scanText([array]), await scanText(docker), await scanText(k8s)];
  assert.deepEqual(results.map((r) => r.groups.map((g) => g.signature).sort()), [['dizi hatası', 'metin hatası'], ['docker hatası'], ['k8s hatası']]);
  assert.equal(results[1].groups[0].frame, 'D.java:9');
  assert.equal(results[2].groups[0].frame, '/src/Q.cs:8');
  assert.equal(results[2].source.untimed, 0);
});

/* ---------------------------------------------------------------- kaynaklar */

test('dosya deseni, gz, eski dosyayı atlama ve repo alanı', async () => {
  const line = (text) => [`${plain(5)} ERROR ${text}`];
  write(line('bir'), 'çoklu/app-1.log');
  write(line('iki'), 'çoklu/alt/app-2.log');
  write(gzipSync(line('üç')[0]), 'çoklu/app-3.log.gz');
  const old = write(line('eski'), 'çoklu/app-0.log');
  utimesSync(join(dir, old), at(3000), at(3000));
  const { sources, groups } = await scan([{ name: 'b', type: 'file', path: 'çoklu/**/app-*.log*', repo: '../backend', utc: true }]);
  assert.equal(sources[0].ok, true);
  assert.deepEqual(groups.map((g) => g.signature).sort(), ['bir', 'iki', 'üç'].sort());
  assert.equal(groups[0].repo, '../backend');
  assert.equal(groups[0].source, 'b');
});

test('okunamayan kaynak ok:false olur, boş kaynak ok:true; diğerleri sürer', async () => {
  const { sources, groups } = await scan([
    { name: 'yok', type: 'file', path: 'olmayan-*.log' },
    { name: 'bozuk-gz', type: 'file', path: write('gz değil', 'bozuk.log.gz') },
    { name: 'patlak', type: 'command', command: js('console.error("login denied token=abc999"); process.exitCode = 3') },
    { name: 'boru', type: 'command', command: `${js('console.error("error: You must be logged in"); process.exitCode = 1')} | ${js('process.stdin.pipe(process.stdout)')}` },
    { name: 'bos', type: 'command', command: js('') },
    { name: 'bos-dosya', type: 'file', path: write('') },
    { name: 'tanimsiz', type: 'ftp' },
    { name: 'bicimsiz', type: 'command', command: say('<html>Giriş yapın</html>') },
    { name: 'iyi', type: 'command', command: say(`${iso(5)} ERROR çalışan kaynak`) },
  ]);
  const by = Object.fromEntries(sources.map((s) => [s.name, s]));
  assert.deepEqual(sources.map((s) => s.ok), [false, false, false, false, true, true, false, false, true]);
  assert.match(by.yok.error, /Eşleşen log dosyası yok/);
  assert.match(by['bozuk-gz'].error, /Okunamayan dosya/);
  assert.match(by.patlak.error, /3 koduyla başarısız.*login denied/);
  assert.doesNotMatch(by.patlak.error, /abc999/);
  assert.match(by.boru.error, /logged in/);
  assert.match(by.bicimsiz.error, /log biçimi tanınmadı/);
  assert.equal(by.bos.lines, 0);
  assert.equal(by['bos-dosya'].lines, 0);
  assert.deepEqual(groups.map((g) => g.signature), ['çalışan kaynak']);
});

test('zaman aşımına uğrayan komut durdurulur, okunan kısım korunur', async () => {
  const started = Date.now();
  const { sources, groups } = await scan([{ name: 'k', type: 'command', command: js(`console.log("${iso(5)} ERROR ilk"); setTimeout(() => {}, 20000)`), timeoutSec: 3 }]);
  assert.ok(Date.now() - started < 8000);
  assert.equal(sources[0].ok, false);
  assert.match(sources[0].error, /3 saniyede bitmedi/);
  assert.equal(groups.length, 1);
});

test('komut yer tutucuları doldurulur, cwd kullanılır', async () => {
  const out = 'yer-tutucu.txt';
  await scan([{ name: 'k', type: 'command', command: `${js('console.log(process.argv.slice(2).join(" "))')} {since} {sinceISO} {untilISO} {sinceEpoch} > ${out}` }]);
  assert.equal(readFileSync(join(dir, out), 'utf8').trim(), `16h ${SINCE.toISOString()} ${UNTIL.toISOString()} ${SINCE.getTime() / 1000}`);
});

test('docker logs gibi stderr\'e yazan başarılı komut da taranır', async () => {
  const { sources, groups } = await scan([{ name: 'd', type: 'command', command: js(`console.log("${iso(5)} INFO istek"); console.error("${iso(5)} ERROR stderr hatası")`) }]);
  assert.equal(sources[0].ok, true);
  assert.equal(groups[0].signature, 'stderr hatası');
});

/* ---------------------------------------------------------------- eşleştirme */

test('ekrandan gelen iz kimliği ve yol gruplarda işaretlenir', async () => {
  const trace = '4bf92f3577b34da6a3ce929d0e0e4736';
  const { groups } = await scanText([
    JSON.stringify({ '@timestamp': iso(5), 'log.level': 'ERROR', message: 'Sipariş alınamadı', 'trace.id': trace, 'url.path': '/api/orders' }),
    `${plain(4)} ERROR GET /api/orders-eski/5 olmadı`,
  ], { correlate: { traceIds: [trace, 'yok-boyle-bir-iz'], paths: ['/api/orders', '/api/users'] } });
  const hit = groups.find((g) => g.signature === 'Sipariş alınamadı');
  assert.deepEqual(hit.traceHits, [trace]);
  assert.deepEqual(hit.pathHits, ['/api/orders']);
  assert.deepEqual(groups.find((g) => g !== hit).pathHits, []);
});

/* ---------------------------------------------------------------- hız */

test('200 bin satır birkaç saniyede taranır', async (t) => {
  const name = 'buyuk.log';
  const out = createWriteStream(join(dir, name));
  let lines = 0;
  for (let i = 0; lines < 200_000; i++) {
    const stamp = plain(900 - (i % 900));
    const chunk = i % 10
      ? [`${stamp} [http-${i % 50}] INFO  com.acme.web.Access - HTTP GET /api/orders/${i} responded 200 in ${i % 900}.12 ms`]
      : [`${stamp} [http-${i % 50}] ERROR com.acme.Orders - Order ${i} failed`, 'java.lang.IllegalStateException: x', `\tat org.springframework.A.b(A.java:${i % 90})`, `\tat com.acme.OrderService${i % 30 ? '' : 'V2'}.save(OrderService.java:9)`];
    out.write(chunk.join('\n') + '\n');
    lines += chunk.length;
  }
  await new Promise((ok) => out.end(ok));
  const { sources, groups } = await scan([{ name: 'b', type: 'file', path: name, utc: true }]);
  t.diagnostic(`${sources[0].lines} satır, ${sources[0].durationMs} ms`);
  assert.equal(sources[0].lines, lines);
  assert.equal(groups.length, 1);
  assert.ok(sources[0].durationMs < 6000, `${sources[0].durationMs} ms sürdü`);
});
