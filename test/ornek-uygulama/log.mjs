// Logback benzeri metin günlüğü: canlı satırlar + açılışta yazılan 12 saatlik geçmiş.
import { appendFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { LOG_COUNTS } from './catalog.mjs';
import { rng } from './data.mjs';

const pad = (n, w = 2) => String(n).padStart(w, '0');
const stamp = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())},${pad(d.getMilliseconds(), 3)}`;
};
const row = (at, level, thread, logger, message) => `${stamp(at)} ${level.padEnd(5)} [${thread}] ${logger} - ${message}\n`;

const WEB_TAIL = [
  '\tat org.springframework.web.servlet.FrameworkServlet.service(FrameworkServlet.java:885)',
  '\tat org.apache.catalina.core.ApplicationFilterChain.doFilter(ApplicationFilterChain.java:195)',
  '\tat java.base/java.lang.Thread.run(Thread.java:1583)',
];
const JOB_TAIL = ['\tat java.base/java.util.concurrent.ThreadPoolExecutor.runWorker(ThreadPoolExecutor.java:1144)', '\tat java.base/java.lang.Thread.run(Thread.java:1583)'];
const trace = (...lines) => `${[...lines, ...WEB_TAIL].join('\n')}\n`;
const jobTrace = (...lines) => `${[...lines, ...JOB_TAIL].join('\n')}\n`;

const FAILURES = {
  '/api/kur/guncel': trace(
    'java.lang.NullPointerException: Cannot invoke "java.math.BigDecimal.doubleValue()" because "rate.buying" is null',
    '\tat com.demo.erp.finance.RateService.current(RateService.java:87)',
    '\tat com.demo.erp.finance.RateController.current(RateController.java:41)'),
  default: trace(
    'org.springframework.jdbc.BadSqlGrammarException: StatementCallback; bad SQL grammar [select iban, sube_kodu from sirket_banka]',
    '\tat com.demo.erp.settings.CompanyRepository.bankAccounts(CompanyRepository.java:112)',
    '\tat com.demo.erp.settings.CompanyController.bankAccounts(CompanyController.java:58)',
    'Caused by: java.sql.SQLSyntaxErrorException: ORA-00904: "SUBE_KODU": invalid identifier',
    '\tat oracle.jdbc.driver.T4CTTIoer11.processError(T4CTTIoer11.java:509)'),
};

const HARMLESS = [
  ['main', 'com.zaxxer.hikari.HikariConfig', 'Configured timeout=30s'],
  ['main', 'c.d.erp.config.HttpClientConfig', 'Configured timeout=30s, retryOnError=true'],
  ['scheduling-1', 'c.d.erp.jobs.ReconciliationJob', 'Mutabakat tamamlandı, errors=0'],
  ['scheduling-1', 'c.d.erp.jobs.ErrorReportJob', 'Error report mailed, 0 errors in last period'],
  ['scheduling-2', 'c.d.erp.session.SessionCleaner', '14 oturum session timeout nedeniyle kapatıldı'],
];
const PATHS = ['/api/siparisler', '/api/musteriler', '/api/stok/urunler', '/api/menu', '/api/ben', '/api/ozet', '/api/finans/odemeler', '/api/uretim/is-emirleri'];

export function history(now = Date.now()) {
  const r = rng(`log-${now}`);
  const minutes = (n) => now - n * 60_000 - r.int(0, 59_999);
  const thread = () => `http-nio-8080-exec-${r.int(1, 40)}`;
  const events = [];
  const add = (at, text) => events.push({ at, text });
  const repeat = (n, fn) => { for (let i = 0; i < n; i++) fn(i); };

  repeat(2000 - LOG_COUNTS.harmless, () => {
    const at = minutes(r.int(1, 718));
    if (r.int(1, 12) === 1) {
      add(at, row(at, 'INFO', 'scheduling-1', 'c.d.erp.jobs.StockSyncJob', `${r.int(20, 900)} stok kartı eşitlendi`));
    } else {
      add(at, row(at, 'INFO', thread(), 'c.d.erp.web.RequestLogFilter', `GET ${r.pick(PATHS)} 200 ${r.int(4, 260)}ms X-Request-Id=${randomUUID()}`));
    }
  });
  repeat(LOG_COUNTS.harmless, (i) => {
    const at = minutes(r.int(1, 718));
    add(at, row(at, 'INFO', ...HARMLESS[i % HARMLESS.length]));
  });
  repeat(LOG_COUNTS.sqlTimeout, () => {
    const at = minutes(r.int(20, 700));
    const order = r.int(10_000, 99_999);
    add(at, row(at, 'ERROR', thread(), 'c.d.erp.order.OrderService', `Sipariş ${order} okunamadı X-Request-Id=${randomUUID()}`) + trace(
      `org.springframework.dao.QueryTimeoutException: PreparedStatementCallback; SQL [select * from siparis_kalem where siparis_id = ${order}]; Query timeout after ${r.int(30_000, 30_400)} ms`,
      '\tat com.demo.erp.order.OrderRepository.findLines(OrderRepository.java:143)',
      '\tat com.demo.erp.order.OrderService.load(OrderService.java:76)',
      'Caused by: java.sql.SQLTimeoutException: ORA-01013: user requested cancel of current operation'));
  });
  repeat(LOG_COUNTS.deadlock, () => {
    const at = minutes(r.int(200, 420));
    add(at, row(at, 'ERROR', thread(), 'c.d.erp.stock.StockService', `Stok rezervasyonu yapılamadı X-Request-Id=${randomUUID()}`) + trace(
      `org.springframework.dao.CannotAcquireLockException: Transaction (Process ID ${r.int(51, 190)}) was deadlocked on lock resources with another process and has been chosen as the deadlock victim`,
      '\tat com.demo.erp.stock.StockRepository.reserve(StockRepository.java:210)',
      '\tat com.demo.erp.stock.StockService.reserve(StockService.java:98)'));
  });
  repeat(LOG_COUNTS.pool, (i) => {
    const at = minutes(152 - i);
    add(at, row(at, 'ERROR', thread(), 'c.d.erp.web.GlobalExceptionHandler', `İstek işlenemedi: GET ${r.pick(PATHS)} X-Request-Id=${randomUUID()}`) + trace(
      `java.sql.SQLTransientConnectionException: HikariPool-1 - Connection is not available, request timed out after ${r.int(30_000, 30_020)}ms (total=20, active=20, idle=0, waiting=${r.int(3, 48)})`,
      '\tat com.zaxxer.hikari.pool.HikariPool.createTimeoutException(HikariPool.java:686)',
      '\tat com.zaxxer.hikari.pool.HikariPool.getConnection(HikariPool.java:179)'));
  });
  repeat(LOG_COUNTS.oom, () => {
    const at = minutes(146);
    add(at, row(at, 'ERROR', 'report-worker-2', 'c.d.erp.report.ReportExporter', 'Excel aktarımı yarıda kaldı: stok-devir-2026.xlsx') + jobTrace(
      'java.lang.OutOfMemoryError: Java heap space',
      '\tat org.apache.poi.xssf.usermodel.XSSFSheet.createRow(XSSFSheet.java:781)',
      '\tat com.demo.erp.report.ReportExporter.write(ReportExporter.java:166)'));
  });
  repeat(LOG_COUNTS.slowQuery, (i) => {
    const at = minutes(r.int(5, 700));
    add(at, row(at, 'WARN', thread(), 'c.d.erp.db.SlowQueryListener', `Query took ${i ? r.int(3_000, 12_000) : 8423} ms: select sum(tutar) from cari_hareket where cari_id = ${r.int(100, 9_999)}`));
  });
  repeat(LOG_COUNTS.old, () => {
    const at = minutes(31 * 60);
    add(at, row(at, 'ERROR', 'mail-1', 'c.d.erp.mail.MailSender', 'Günlük özet e-postası gönderilemedi') + jobTrace(
      'org.springframework.mail.MailSendException: Mail server connection failed',
      '\tat com.demo.erp.mail.MailSender.send(MailSender.java:64)',
      'Caused by: java.net.ConnectException: Connection refused: smtp.example.com:587'));
  });
  return events.sort((a, b) => a.at - b.at).map((e) => e.text).join('');
}

export function createLog(file) {
  if (!file) return { request() {}, failure() {} };
  mkdirSync(dirname(file), { recursive: true });
  // Dolu dosyada geçmişi yinelemek beklenen sayıları bozar; yalnız boş dosyaya yazılır.
  if (!existsSync(file) || statSync(file).size === 0) appendFileSync(file, history());
  let n = 0;
  const thread = () => `http-nio-8080-exec-${(n++ % 20) + 1}`;
  const write = (level, logger, message, extra = '') => appendFileSync(file, row(Date.now(), level, thread(), logger, message) + extra);
  return {
    request: (method, path, status, ms, id) =>
      write('INFO', 'c.d.erp.web.RequestLogFilter', `${method} ${path} ${status} ${ms}ms X-Request-Id=${id}`),
    failure: (method, path, id) =>
      write('ERROR', 'c.d.erp.web.GlobalExceptionHandler', `İstek işlenemedi: ${method} ${path} X-Request-Id=${id}`, FAILURES[path] ?? FAILURES.default),
  };
}
