// Backend loglarını tarar: olayları ayıklar, sorunlu olanları seçer, aynı sorunları gruplar.
// Backend dili bilinmediği için yaygın .NET, Java, Node, Python ve nginx/apache biçimlerini tanır.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, globSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';

const HOUR = 3_600_000;
const MAX_FILE_BYTES = 300 * 1024 * 1024;
const MAX_STDERR_CHARS = 20 * 1024 * 1024;
const MAX_EVENT_LINES = 300;
const MAX_TEXT = 12_000;
const MAX_SAMPLE = 1500;
const SAMPLE_STACK_LINES = 12;
// Mesajı normalleşmeyen bir log belleği doldurmasın; bu sayıdan sonra gruplar mesajsız ayrılır.
const MAX_DISTINCT_GROUPS = 5000;

const CATEGORY_LABELS = {
  bellek: 'Bellek yetersiz',
  disk: 'Disk dolu',
  havuz: 'Bağlantı havuzu',
  kilit: 'Kilitlenme',
  zaman_asimi: 'Zaman aşımı',
  baglanti: 'Bağlantı hatası',
  veritabani: 'Veritabanı hatası',
  null_hatasi: 'Boş değer (null) hatası',
  http_5xx: 'Sunucu hatası (5xx)',
  yetki: 'Yetki hatası',
  hata: 'Hata',
  yavas: 'Yavaş işlem',
};

/* ------------------------------------------------------------------ */
/* Maskeleme                                                           */
/* ------------------------------------------------------------------ */

const SECRET_KEY = String.raw`(?:password|passwd|pwd|parola|ş[iİ]fre|sifre|secret|token|api[ _-]?key|access[_-]?key|private[_-]?key)(?:[_-]?(?:hash|value|key|salt|again|confirm\w*))?`;
// "token: expired", "password: null" sır değil, hatanın kendisidir.
const NOT_SECRET = String.raw`(?!(?:expired|invalid|missing|required|null|undefined|empty|yok|boş|geçersiz)(?:[\s,;&"'}\])]|$))`;
const SECRET_VALUE = String.raw`\\+"(?:(?!\\+").)*\\+"|"(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|[^\s;&"'<>\\]+`;

const MASK_URL_LOGIN = /\b([a-z][a-z0-9+.-]{0,30}:\/\/)[^\s/?"'<>]+@/gi;
const MASK_JWT = /\beyJ[\w-]{5,}\.[\w-]+(?:\.[\w-]*)?/g;
const MASK_BEARER = /\b(Bearer)\s+(?!(?:token|auth\w*|scheme|error|realm|was|is|not|challenge)\b)[\w\-.~+/]+=*/gi;
const MASK_BASIC = /\b([Bb]asic|BASIC)\s+(?=\S*[\d=A-Z])[A-Za-z0-9+/]{8,}={0,2}/g;
const MASK_AUTH_HEADER = /(\bauthorization\\*["']?[ \t]*[:=][ \t]*\\*["']?)(?:(?:Bearer|Basic|Digest|Negotiate|ApiKey|Token)[ \t]+)?[^\s"'\\]+/gi;
const MASK_COOKIE_HEADER = /(\b(?:set-)?cookie\\*["']?[ \t]*[:=][ \t]*\\*["']?)[^"'\\\r\n]+/gi;
// Bağlantı cümlesinde değer ';' işaretine kadar sürer; boşluk ve virgül de parolanın parçasıdır.
const MASK_CONNECTION_STRING = /(;[ \t]*(?:password|pwd)[ \t]*=)(?![ \t]*["'])[^;"'\r\n]+/gi;
const MASK_KEY_VALUE = new RegExp(String.raw`(${SECRET_KEY}\\*["']?[ \t]*[:=][ \t]*)${NOT_SECRET}(${SECRET_VALUE})`, 'gi');
const MASK_XML = new RegExp(String.raw`(<(?:\w+:)?${SECRET_KEY}(?:\s[^>]*)?>)[^<]+`, 'gi');
const MASK_EMAIL = /[\p{L}\p{N}._%+-]{1,64}(?:@|%40)[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.[A-Za-z]{2,}(?![\w])/gu;
const MASK_IBAN_TR = /\bTR ?\d{2}(?: ?\d{4}){5} ?\d{2}\b/gi;
const MASK_IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g;
const MASK_CARD = /(?<![\w.-])\d(?:[ -]?\d){12,18}(?![\w-]|\.\d)/g;
const CARD_PREFIX = /^(?:4|5[1-5]|2[2-7]|3[47]|6|9792)/;
const MASK_PHONE_PREFIXED = /(?<![\w.])(?:\+?90[ -]?|0[ ]?)\(?5\d{2}\)?[ -]?\d{3}[ -]?\d{2}[ -]?\d{2}(?!\w|\.\d)/g;
// Önek yoksa ayraçsız ya da "532 123 45 67" biçimi aranır; "500 1234567" (HTTP kodu + bayt) telefon değildir.
const MASK_PHONE_BARE = /(?<![\w.-])5[0-6]\d(?:\d{7}| \d{3} \d{2} \d{2})(?!\w|\.\d| ?(?:ms|ns|us|µs|bytes?|B)\b)/g;
// Sağlama basamağına bakılmaz: hatalı girilmiş kimlik numarası da kişisel veridir.
const MASK_TCKN = /(?<![A-Za-z0-9]|\d\.)[1-9]\d{10}(?![A-Za-z0-9]|\.\d)/g;

export function mask(text) {
  return String(text ?? '')
    .replace(MASK_URL_LOGIN, '$1[gizli]@')
    .replace(MASK_JWT, '[gizli]')
    .replace(MASK_BEARER, '$1 [gizli]')
    .replace(MASK_BASIC, '$1 [gizli]')
    .replace(MASK_AUTH_HEADER, '$1[gizli]')
    .replace(MASK_COOKIE_HEADER, '$1[gizli]')
    .replace(MASK_CONNECTION_STRING, '$1[gizli]')
    .replace(MASK_KEY_VALUE, (_, key, value) => key + hideValue(value))
    .replace(MASK_XML, '$1[gizli]')
    .replace(MASK_EMAIL, '[e-posta]')
    .replace(MASK_IBAN_TR, '[iban]')
    .replace(MASK_IBAN, (m) => (isIban(m) ? '[iban]' : m))
    .replace(MASK_CARD, (m) => (isCard(m) ? '[kart]' : m))
    .replace(MASK_PHONE_PREFIXED, '[telefon]')
    .replace(MASK_PHONE_BARE, '[telefon]')
    .replace(MASK_TCKN, '[tckn]');
}

// Tırnaklar korunur ki örnekteki JSON okunur kalsın.
function hideValue(value) {
  const quote = value.match(/^\\*["']/)?.[0] ?? '';
  return `${quote}[gizli]${quote}`;
}

function isCard(text) {
  const digits = text.replace(/\D/g, '');
  return CARD_PREFIX.test(digits) && luhn(digits);
}

function luhn(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2) d = d > 4 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

function isIban(text) {
  const s = text.replaceAll(' ', '');
  let rest = 0;
  for (const ch of s.slice(4) + s.slice(0, 4)) {
    for (const digit of String(parseInt(ch, 36))) rest = (rest * 10 + Number(digit)) % 97;
  }
  return rest === 1;
}

/* ------------------------------------------------------------------ */
/* Zaman                                                               */
/* ------------------------------------------------------------------ */

export function parseSince(str) {
  const m = /^\s*(\d+)\s*([mhd])\s*$/i.exec(String(str ?? ''));
  const ms = m && Number(m[1]) * { m: 60_000, h: HOUR, d: 24 * HOUR }[m[2].toLowerCase()];
  if (!ms) throw new Error(`Geçersiz süre: "${str}". Örnek: 90m, 16h, 2d`);
  return ms;
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const CLOCK = String.raw`(\d{1,2}):(\d{2}):(\d{2})(?:[.,](\d{1,9}))?`;
const ZONE = String.raw`(?: ?(Z|[+-]\d{2}:?\d{2})(?![\w:]))?`;
const STAMP_YMD = new RegExp(String.raw`^\[?(\d{4})[-/.](\d{2})[-/.](\d{2})[T ]${CLOCK}${ZONE}\]?`);
const STAMP_DMY = new RegExp(String.raw`^\[?(\d{2})[-/.](\d{2}|[A-Za-z]{3})[-/.](\d{4})[T :]${CLOCK}${ZONE}\]?`);
const STAMP_CLOCK = new RegExp(String.raw`^\[?${CLOCK}\]?(?=[\s|\]])`);

function parseStamp(line, utc) {
  const code = line.charCodeAt(line[0] === '[' ? 1 : 0);
  if (!(code >= 48 && code <= 57)) return null;
  let m = STAMP_YMD.exec(line);
  if (m) return { ts: toEpoch(m[1], m[2] - 1, m[3], m, utc), length: m[0].length };
  m = STAMP_DMY.exec(line);
  if (m) {
    const month = MONTHS[m[2].toLowerCase()] ?? m[2] - 1;
    return { ts: toEpoch(m[3], month, m[1], m, utc), length: m[0].length };
  }
  m = STAMP_CLOCK.exec(line);
  return m && { ts: null, length: m[0].length };
}

function toEpoch(year, month, day, m, utc) {
  if (!(month >= 0 && month < 12)) return null;
  const parts = [+year, month, +day, +m[4], +m[5], +m[6], Number((m[7] ?? '0').slice(0, 3).padEnd(3, '0'))];
  const zone = m[8];
  if (!zone && !utc) return new Date(...parts).getTime();
  const ms = Date.UTC(...parts);
  if (!zone || zone === 'Z') return ms;
  const minutes = Number(zone.slice(1, 3)) * 60 + Number(zone.slice(-2));
  return ms - (zone[0] === '-' ? -minutes : minutes) * 60_000;
}

function valueToEpoch(value, utc) {
  if (typeof value === 'string') {
    const stamp = parseStamp(value, utc);
    if (stamp) return stamp.ts;
    if (!/^\d+(?:\.\d+)?$/.test(value)) return null;
  }
  const n = Number(value);
  if (value == null || !(n > 1e8)) return null;
  if (n > 1e17) return Math.floor(n / 1e6);
  if (n > 1e14) return Math.floor(n / 1e3);
  return n > 1e11 ? Math.floor(n) : Math.floor(n * 1000);
}

/* ------------------------------------------------------------------ */
/* Seviye                                                              */
/* ------------------------------------------------------------------ */

const LEVELS = {
  TRACE: ['trace', 'trce', 'verbose', 'vrb', 'finest', 'finer', 'silly'],
  DEBUG: ['debug', 'dbug', 'dbg', 'fine', 'config'],
  INFO: ['information', 'informational', 'info', 'inf', 'notice'],
  WARN: ['warning', 'warn', 'wrn'],
  ERROR: ['error', 'err', 'severe', 'fail'],
  FATAL: ['fatal', 'ftl', 'critical', 'crit', 'emergency', 'emerg', 'panic', 'alert'],
};
const LEVEL_OF = new Map(Object.entries(LEVELS).flatMap(([level, words]) => words.map((w) => [w, level])));

function toLevel(value) {
  // pino/bunyan sayıları; 10'un altındaki sayılar her kütüphanede başka anlama gelir.
  if (typeof value === 'number') {
    if (value < 10) return null;
    return ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'][Math.min(Math.floor(value / 10), 6) - 1];
  }
  if (typeof value !== 'string') return null;
  return LEVEL_OF.get(stripAnsi(value).trim().toLowerCase()) ?? null;
}

// "ERROR msg" seviyedir; "error count" ya da satır başındaki "Error: ..." (JS hata metni) değildir.
function wordLevel(word, next, afterStamp) {
  const level = LEVEL_OF.get(word.toLowerCase());
  if (!level) return null;
  if (word === word.toUpperCase()) return /^(?:$|[\s:|\],/-])/.test(next) ? level : null;
  if (word === word.toLowerCase()) return /^(?::|\]|\s*\||\s+-\s)/.test(next) ? level : null;
  return afterStamp && /^[\s:|\]]/.test(next) ? level : null;
}

/** Satır başındaki zaman + seviye. Yeni olay başlatmayan satır için null döner. */
function parseHead(line, utc) {
  const stamp = parseStamp(line, utc);
  if (!stamp) {
    const found = findLevel(line, false);
    return found && { ts: null, stamped: false, ...found };
  }
  const rest = line.slice(stamp.length);
  const found = findLevel(rest, true) ?? { level: null, body: cleanBody(rest) };
  return { ts: stamp.ts, stamped: true, ...found };
}

// Seviyeden önce thread, pid, logger adı gelebilir; mesajın içindeki "ERROR" kelimesine kadar gidilmez.
function findLevel(text, afterStamp) {
  let i = 0;
  let bareWords = 0;
  for (let step = 0; step < 8; step++) {
    if (afterStamp) while (i < text.length && ' \t|:-,'.includes(text[i])) i++;
    const open = text[i];
    if (open === '[' || open === '(' || open === '<') {
      const end = text.indexOf({ '[': ']', '(': ')', '<': '>' }[open], i);
      if (end < 0) return null;
      const level = LEVEL_OF.get(text.slice(i + 1, end).trim().toLowerCase());
      if (level) return { level, body: cleanBody(text.slice(end + 1)) };
      if (!afterStamp) return null;
      i = end + 1;
      continue;
    }
    const word = /^[^\s|:[\](),]+/.exec(text.slice(i, i + 120))?.[0];
    if (!word) return null;
    const next = text.slice(i + word.length, i + word.length + 4);
    const level = wordLevel(word, next, afterStamp);
    if (level) return { level, body: cleanBody(text.slice(i + word.length)) };
    if (!afterStamp) return null;
    const isField = /^\d+$/.test(word) || /^\s*\||^\s+-\s/.test(next);
    if (!isField && ++bareWords > 1) return null;
    i += word.length;
  }
  return null;
}

const SPRING_HEAD = /^\d+\s+---\s+(?:\[[^\]]*\]\s*)+\S+\s*:\s+/;
const NGINX_ERROR_HEAD = /^\d+#\d+:\s+(?:\*\d+\s+)?/;
const LOGGER_HEAD = /^(?:\[[^\]]*\]\s*)?(?:[\w$]+(?:\.[\w$]+)+\s+[-:]\s+|[\w.$`+]+\|)/;

function cleanBody(text) {
  const body = text.replace(/^[\s|:\])>,-]+/, '');
  return body.replace(SPRING_HEAD, '').replace(NGINX_ERROR_HEAD, '').replace(LOGGER_HEAD, '');
}

/* ------------------------------------------------------------------ */
/* Süre                                                                */
/* ------------------------------------------------------------------ */

// Uzunluk sınırlı: "1,2,3,..." gibi uzun listelerde arama karesel büyümesin.
const NUM = String.raw`(?<![\d.,])(\d{1,12}(?:[.,]\d{1,9}){0,4})`;
const UNIT = String.raw`(ms|msec|millis(?:econds?)?|milisaniye|sn|saniye|secs?|seconds?|s)(?![\w])`;
const HAS_DURATION = /\d\s?(?:m?s\b|mil|msec|sn\b|sec|saniye)|\d:\d\d:\d\d/i;
// "timeout süresi: 30 sn", "session duration: 3600 s" ayardır, geçen süre değildir.
const NOT_CONFIG = String.raw`(?<!(?:aşımı|timeout|oturum|session|bekleme|geçerlilik|cache|önbellek|token|max|min|default|configured)[ _-]?)`;
const DURATION_PATTERNS = [
  String.raw`(?:\btook|\belapsed(?: ?time)?|${NOT_CONFIG}duration|\b(?:execution|response|processing|request|query) ?time|\btime taken|${NOT_CONFIG}süre(?:si)?|\bSlowQuery|\bDbCommand)\s*(?:of|is|[:=([])?\s*${NUM}\s*${UNIT}`,
  String.raw`\b(?:completed|finished|processed|executed|responded|returned|served|handled|loaded|succeeded|failed|done|ended|rendered|fetched)\b(?:(?!next|retry|again|expire|timeout)[^\n;]){0,150}?\bin\s+${NUM}\s*${UNIT}`,
  String.raw`\bRequest finished\b[^\n]{0,400}?\s${NUM}(ms)\b`,
  String.raw`\b(?:GET|POST|PUT|PATCH|DELETE)\s\S+\s\d{3}\s${NUM}\s*(ms)\b`,
  String.raw`${NUM}\s*${UNIT}\s+(?:sürdü|içinde (?:tamamlandı|bitti))`,
].map((source) => new RegExp(source, 'gi'));
const TIME_SPAN = /\b(?:elapsed|duration|took|süre(?:si)?)\s*[:=]?\s*(\d{1,2}):(\d{2}):(\d{2}(?:[.,]\d+)?)/i;

// "4,120ms" 4120'dir (EF Core binlik ayraç basar), "4.120 ms" 4,12'dir (morgan üç ondalık basar).
// Saniyede virgül + üç hane ondalıktır: "5,234 s".
function parseNumber(text, isMs) {
  const lastSep = Math.max(text.lastIndexOf('.'), text.lastIndexOf(','));
  if (lastSep < 0) return Number(text);
  const seps = text.match(/[.,]/g);
  const mixed = new Set(seps).size > 1;
  const thousands = mixed ? false : seps.length > 1 || (isMs && /^[1-9]\d{0,2},\d{3}$/.test(text));
  if (thousands) return Number(text.replace(/[.,]/g, ''));
  return Number(`${text.slice(0, lastSep).replace(/[.,]/g, '')}.${text.slice(lastSep + 1)}`);
}

function toMs(number, unit) {
  const isMs = /^m/i.test(unit);
  return parseNumber(number, isMs) * (isMs ? 1 : 1000);
}

function spanToMs([, h, m, s]) {
  return (Number(h) * 3600 + Number(m) * 60 + Number(s.replace(',', '.'))) * 1000;
}

function durationInText(text) {
  if (!HAS_DURATION.test(text)) return null;
  let worst = null;
  for (const pattern of DURATION_PATTERNS) {
    for (const m of text.matchAll(pattern)) worst = Math.max(worst ?? 0, toMs(m[1], m[2]));
  }
  const span = TIME_SPAN.exec(text);
  return span ? Math.max(worst ?? 0, spanToMs(span)) : worst;
}

/* ------------------------------------------------------------------ */
/* JSON olayları                                                       */
/* ------------------------------------------------------------------ */

const TS_FIELDS = ['@t', '@timestamp', 'timestamp', 'Timestamp', 'time', 'Time', 'ts', 'datetime', 'asctime', 'date'];
const LEVEL_FIELDS = ['@l', 'level', 'Level', 'log.level', 'severity', 'Severity', 'levelname', 'LogLevel', 'logLevel', 'loglevel', 'log_level'];
const MESSAGE_FIELDS = ['@m', 'message', 'Message', 'RenderedMessage', 'msg', 'event', 'line', 'log'];
const TEMPLATE_FIELDS = ['@mt', 'MessageTemplate', 'messageTemplate'];
const EXCEPTION_FIELDS = ['@x', 'exception', 'Exception', 'err', 'error', 'Error', 'thrown', 'exc_info'];
const STACK_FIELDS = ['stack', 'stack_trace', 'stackTrace', 'StackTrace', 'stacktrace', 'extendedStackTrace', 'error.stack_trace', 'err.stack', 'error.stack', 'exception.stacktrace'];
const DURATION_FIELDS = Object.entries({
  duration_ms: 1, durationMs: 1, DurationMs: 1, elapsed_ms: 1, elapsedMs: 1, ElapsedMs: 1,
  elapsedMilliseconds: 1, ElapsedMilliseconds: 1, Elapsed: 1, elapsed: 1, responseTime: 1,
  response_time_ms: 1, latency_ms: 1, latencyMs: 1, duration: 1, Duration: 1, took: 1,
  'event.duration': 1e-6, request_time: 1000,
});
// Yol ve SQL sorunu ayırt eder; kullanıcı adı, sipariş no gibi değerler ise grubu gereksiz böler.
const TEMPLATE_KEEP = /path|method|url|route|action|endpoint|command|controller|handler|job|queue/i;

function field(obj, name) {
  if (name in obj) return obj[name];
  if (!name.includes('.')) return undefined;
  return name.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);
}

function pick(obj, names) {
  for (const name of names) {
    const value = field(obj, name);
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

function tryJson(line) {
  const isObject = line[0] === '{';
  if (!isObject && !(line[0] === '[' && /^\[\s*[[{"\]]/.test(line))) return null;
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

function exceptionText(obj) {
  const value = pick(obj, EXCEPTION_FIELDS);
  if (typeof value === 'string') return [value, pick(obj, STACK_FIELDS)].filter((v) => typeof v === 'string').join('\n');
  const o = value && typeof value === 'object' ? value : {};
  const stack = pick(o, STACK_FIELDS) ?? pick(obj, STACK_FIELDS);
  const type = pick(o, ['type', 'Type', 'ClassName', 'name', 'class']) ?? pick(obj, ['error.type', 'exception.type', 'exception_class']);
  const message = pick(o, ['message', 'Message', 'reason']) ?? pick(obj, ['error.message', 'exception.message']);
  const head = [type, message].filter((v) => typeof v === 'string').join(': ');
  if (typeof stack !== 'string') return head;
  return typeof type === 'string' && !stack.includes(type) ? `${head}\n${stack}` : stack;
}

function renderTemplate(template, obj, keep) {
  const props = obj.Properties ?? obj;
  return template.replace(/\{[@$]?(\w+)[^{}]*\}/g, (hole, name) => {
    const value = props[name];
    if (value === undefined || !(keep ?? TEMPLATE_KEEP).test(name)) return hole;
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  });
}

function jsonDuration(obj) {
  for (const props of [obj, obj.Properties]) {
    if (!props || typeof props !== 'object') continue;
    for (const [name, factor] of DURATION_FIELDS) {
      const value = field(props, name);
      if (typeof value === 'number') return value * factor;
      if (typeof value !== 'string') continue;
      const span = /^(\d{1,2}):(\d{2}):(\d{2}(?:[.,]\d+)?)$/.exec(value);
      if (span) return spanToMs(span);
      const m = new RegExp(`^${NUM}\\s*(?:${UNIT})?$`, 'i').exec(value);
      if (m) return m[2] ? toMs(m[1], m[2]) : parseNumber(m[1], true) * factor;
    }
  }
  return null;
}

function jsonEvent(obj, wrapperTs, utc) {
  let ts = wrapperTs ?? valueToEpoch(pick(obj, TS_FIELDS), utc);
  // Serilog compact, Information seviyesini yazmaz.
  let level = toLevel(pick(obj, LEVEL_FIELDS)) ?? ('@t' in obj ? 'INFO' : null);
  const template = pick(obj, TEMPLATE_FIELDS);
  const raw = pick(obj, MESSAGE_FIELDS) ?? (typeof template === 'string' ? renderTemplate(template, obj, /./) : '');
  const [first, ...rest] = (typeof raw === 'string' ? stripAnsi(raw) : JSON.stringify(raw)).trim().split(/\r?\n/);
  let body = first;
  const inner = level ? null : parseHead(first, utc);
  if (inner) {
    level = inner.level;
    body = inner.body;
    ts ??= inner.ts;
  }
  const detail = [...rest, ...exceptionText(obj).split(/\r?\n/)].filter(Boolean).slice(0, MAX_EVENT_LINES);
  if (!body) body = detail.shift() ?? '';
  const signatureText = typeof template === 'string' ? renderTemplate(template, obj) : null;
  return { ts, level, body, detail, signatureText, durationMs: jsonDuration(obj), json: obj };
}

/* ------------------------------------------------------------------ */
/* Satırları olaylara çevirme                                          */
/* ------------------------------------------------------------------ */

const ACCESS_LINE = /^\S+(?: \S+){1,4} \[(\d{2}\/\w{3}\/\d{4}:[^\]]+)\] "([^"]*)" (\d{3}) /;
// docker compose ve "kubectl logs --prefix" satırın başına servis/pod adını ekler.
const SERVICE_PREFIX = /^(?:([\w.-]+)\s+\| |\[pod\/\S+\] )/;
// "kubectl logs --timestamps" / "docker logs -t": damga her satıra basılır, yığın satırlarına da.
const TRANSPORT_STAMP = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.(\d+))?Z) (?:std(?:out|err) [FP] )?(.*)$/;
const CRASH_START = /^(?:Unhandled exception\b|Exception in thread "|Traceback \(most recent)/;
const CONTINUATION = /^(?:\s|Caused by:|\.\.\. \d+ more|--- End|During handling|The above exception|Traceback \(most recent)/;

function stripAnsi(text) {
  return text.includes('\u001b') ? text.replace(/\u001b\[[\d;]*m/g, '') : text;
}

class LineParser {
  #current = null;
  #stamped = false;
  #transport = false;
  #openTraceback = false;
  recognized = false;
  truncated = false;

  constructor({ utc, emit }) {
    this.utc = utc;
    this.emit = emit;
  }

  line(input, wrapperTs = null) {
    let line = stripAnsi(input);
    if (line.charCodeAt(0) === 0xfeff) line = line.slice(1);
    const prefix = SERVICE_PREFIX.exec(line);
    if (prefix && !LEVEL_OF.has(prefix[1]?.toLowerCase())) line = line.slice(prefix[0].length);
    [line, wrapperTs] = this.#stripTransport(line, wrapperTs);
    if (!line.trim()) return;

    const json = tryJson(line);
    if (json && this.#json(json, wrapperTs)) return;
    if (this.#access(line)) return;

    const head = parseHead(line, this.utc);
    if (head && (head.stamped || !this.#stamped)) this.#start(line, head, wrapperTs);
    else if (this.#continues(line)) this.#append(line);
    else this.#start(line, { ts: null, level: null, body: line.trim() }, wrapperTs);
  }

  end() {
    const event = this.#current;
    this.#current = null;
    this.#openTraceback = false;
    if (event) this.emit(event);
  }

  /** Dosya ya da Loki akışı değişince önceki akışın biçim bilgisi taşınmaz. */
  reset() {
    this.end();
    this.#stamped = false;
    this.#transport = false;
  }

  #stripTransport(line, wrapperTs) {
    const m = line[10] === 'T' && TRANSPORT_STAMP.exec(line);
    if (!m || !(this.#transport || m[2]?.length >= 8)) return [line, wrapperTs];
    this.#transport = true;
    this.recognized = true;
    return [m[3], parseStamp(m[1]).ts];
  }

  #start(line, head, wrapperTs) {
    this.end();
    if (head.stamped) this.#stamped = true;
    if (head.stamped || head.level) this.recognized = true;
    this.#openTraceback = line.startsWith('Traceback');
    // Sarmalayanın zamanı dilimlidir; satırdaki dilimsiz saatten güvenilirdir.
    this.#current = { ts: wrapperTs ?? head.ts, level: head.level, body: head.body, detail: [], header: line };
  }

  #continues(line) {
    const event = this.#current;
    if (!event) return false;
    const calm = !event.level || event.level === 'INFO' || event.level === 'DEBUG' || event.level === 'TRACE';
    if (calm && !this.#openTraceback && CRASH_START.test(line)) return false;
    // Zaman ve seviye taşımayan akışta girintisiz satır ayrı bir olaydır.
    return event.level || this.#stamped || this.#openTraceback || CONTINUATION.test(line);
  }

  #append(line) {
    if (line.startsWith('Traceback')) this.#openTraceback = true;
    else if (!/^\s/.test(line)) this.#openTraceback = false;
    if (this.#current.detail.length < MAX_EVENT_LINES) this.#current.detail.push(line);
  }

  #access(line) {
    const m = line.includes('] "') && ACCESS_LINE.exec(line);
    if (!m) return false;
    this.end();
    this.recognized = true;
    const status = Number(m[3]);
    const [method, target = ''] = m[2].split(' ');
    const level = status >= 500 ? 'ERROR' : status === 499 ? 'WARN' : 'INFO';
    const ts = parseStamp(m[1], this.utc)?.ts ?? null;
    this.emit({ ts, level, body: m[2], detail: [], header: line, access: { status, method, target } });
    return true;
  }

  #json(value, wrapperTs) {
    if (this.#expand(value)) {
      this.recognized = true;
      return true;
    }
    if (!value || typeof value !== 'object') return false;
    if (typeof value.log === 'string' && value.stream) {
      this.line(value.log.replace(/\r?\n$/, ''), valueToEpoch(value.time, true));
      return true;
    }
    const event = jsonEvent(value, wrapperTs, this.utc);
    // Metin logunun içine basılmış JSON (istek gövdesi gibi) ayrı bir olay değildir.
    if (this.#current && event.ts === null && !event.level) return false;
    this.end();
    if (event.ts !== null || event.level) this.recognized = true;
    this.emit(event);
    return true;
  }

  /** Tek satırlık Elasticsearch / Loki yanıtını ya da diziyi olaylara açar. */
  #expand(value) {
    if (Array.isArray(value)) {
      this.end();
      for (const item of value) this.#item(item);
      return true;
    }
    if (Array.isArray(value?.hits?.hits)) {
      this.end();
      const { hits, total } = value.hits;
      if ((total?.value ?? total) > hits.length) this.truncated = true;
      for (const hit of hits) this.#item(hit._source ?? hit);
      return true;
    }
    if (Array.isArray(value?.data?.result)) {
      for (const stream of value.data.result) this.#lokiStream(stream.values ?? []);
      return true;
    }
    return false;
  }

  #item(item) {
    if (typeof item === 'string') this.line(item);
    else this.#json(item, null);
  }

  // Loki varsayılan olarak yeniden eskiye döner; yığın satırları için sıra düzeltilir.
  #lokiStream(values) {
    this.reset();
    const sorted = values.toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    for (const [ns, line] of sorted) this.line(String(line), Number(String(ns).slice(0, -6)));
    this.reset();
  }
}

/* ------------------------------------------------------------------ */
/* Yığın izi: kök neden ve ilk uygulama satırı                         */
/* ------------------------------------------------------------------ */

const FRAMEWORK = /^(?:java|javax|jakarta|jdk|sun|com\.sun|kotlin|scala|org\.(?:springframework|hibernate|apache|postgresql|eclipse|aspectj|junit)|com\.(?:zaxxer|mysql|fasterxml|microsoft|oracle)|io\.(?:netty|undertow|micrometer)|reactor|oracle|okhttp3|feign|Microsoft|System|Npgsql|MySql|MySqlConnector|Oracle|Dapper|Polly|Serilog|NLog|Newtonsoft|MediatR|AutoMapper|FluentValidation|StackExchange|Swashbuckle|Grpc|RabbitMQ|MassTransit|Hangfire|lambda_method)(?:\.|$)/;
const FRAMEWORK_PATH = /node_modules|node:internal|site-packages|dist-packages|\/lib\/python\d|^<|^node:/;
const JAVA_FRAME = /^\s*at (?:[\w.@-]*\/{1,2})*([\w.$]+)\.[\w$<>]+\(([\w$]+\.(?:java|kt|scala|groovy):\d+)\)/;
const NODE_FRAME = /^\s*at (?:.*?\()?((?:file:\/{2,3})?(?:[A-Za-z]:)?[^():]+\.[cm]?[jt]sx?):(\d+):\d+\)?(?: \{)?\s*$/;
// Türkçe .NET Framework: "konum: X() C:\F.cs içinde: satır 42"
const DOTNET_FRAME = /^\s*(?:at|konum:) ([^\s(]+)\(([^)]*)\)?.*?(?: in (.+):line (\d+)| (\S.*) içinde: satır (\d+))?\s*$/;
const PYTHON_FRAME = /^\s*File "([^"]+)", line (\d+)/;
const FRAME_LINE = /^\s*(?:at |konum: |File "|\.\.\. \d+ )/;
const DEPLOY_ROOT = /^(?:file:\/{2,3})?(?:[A-Za-z]:)?[\\/](?:usr\/src\/app|app|srv\/app|opt\/app|workspace)[\\/]/;

// Dağıtım klasörü ortamdan ortama değişir; anahtar ve gösterim proje içi yola göre olmalı.
function projectPath(path) {
  const rel = path.replace(/^async /, '').replace(DEPLOY_ROOT, '').replaceAll('\\', '/');
  const src = rel.lastIndexOf('/src/');
  return src >= 0 ? rel.slice(src + 1) : rel.split('/').filter(Boolean).slice(-3).join('/');
}

function parseFrame(line) {
  let m = JAVA_FRAME.exec(line);
  if (m) return !FRAMEWORK.test(m[1]) && { label: m[2], id: m[2].replace(/:\d+$/, '') };
  m = NODE_FRAME.exec(line) ?? PYTHON_FRAME.exec(line);
  if (m) return !FRAMEWORK_PATH.test(m[1]) && { label: `${projectPath(m[1])}:${m[2]}`, id: projectPath(m[1]) };
  m = DOTNET_FRAME.exec(line);
  if (!m || FRAMEWORK.test(m[1]) || /^(?:Native Method|Unknown Source|<)/.test(m[2])) return null;
  const file = m[3] ?? m[5];
  if (file) return { label: `${file}:${m[4] ?? m[6]}`, id: projectPath(file) };
  const method = cleanDotnetMethod(m[1]);
  return { label: method, id: method };
}

// Derleyicinin ürettiği "<GetAsync>d__5.MoveNext" adındaki numara her derlemede değişebilir.
function cleanDotnetMethod(name) {
  return name.replace(/\.?<>c(?:__DisplayClass[\d_]+)?/g, '').replace(/<+(\w+)>[\w|]*(?:>d)?(?:\.MoveNext)?/g, '$1');
}

function firstAppFrame(event) {
  // Python en içteki çağrıyı en sona yazar; ilk Traceback bloğu kök nedendir.
  const python = event.detail.some((l) => PYTHON_FRAME.test(l));
  let found = null;
  for (const line of event.detail) {
    if (python && found && !/^\s/.test(line)) break;
    const frame = FRAME_LINE.test(line) && parseFrame(line);
    if (!frame) continue;
    found = frame;
    if (!python) break;
  }
  return found;
}

const CLASS_NAME = String.raw`(?:[\w$]+\.)*[A-Za-z_$][\w$]*`;
const CAUSE = new RegExp(String.raw`(?:Caused by:|--->|\[cause\]:)\s*(${CLASS_NAME})(?:\s*\([^)\n]*\))?(?::[ \t]*([^\n]*?))?(?=\s*--->|\n|$)`, 'g');
const EXCEPTION = /(?<![\w.$])((?:[\w$]+\.)*[A-Z][\w$]*(?:Exception|Error|Throwable))\b(?:\s*\([^)\n]*\))?(?::[ \t]*([^\n]*?))?(?=\s*--->|\n|$)/;
const PYTHON_ERROR = /^([A-Za-z_][\w.]*)(?:: (.*))?$/;

function rootCause(text) {
  const python = text.indexOf('Traceback (most recent call last)');
  if (python >= 0) {
    const line = text.slice(python).split('\n').slice(1).find((l) => /^\S/.test(l));
    const m = line && PYTHON_ERROR.exec(line);
    if (m) return { name: m[1], message: m[2] ?? '' };
  }
  const m = [...text.matchAll(CAUSE)].at(-1) ?? EXCEPTION.exec(text);
  return m ? { name: m[1], message: m[2] ?? '' } : null;
}

/* ------------------------------------------------------------------ */
/* Sorun mu, hangi türden?                                             */
/* ------------------------------------------------------------------ */

const status = (code) => String.raw`\b(?:HTTP(?:\/[\d.]+"?)?|status(?:[ _]?code)?|responded|response)[^\n\d]{0,20}${code}\b`;
const either = (...parts) => new RegExp(parts.join('|'), 'i');

// INFO dahil her seviyede aranır; "HeapDumpOnOutOfMemoryError" gibi ayar satırları elenmeli.
const MEMORY = /\bOutOfMemory(?:Error|Exception)\b|\bout of memory\b(?! (?:limit|handler|check))|\bOOMKilled\b|\bMemoryError\b|cannot allocate memory|GC overhead limit exceeded|insufficient memory|yetersiz bellek|bellek yetersiz/i;
const DISK = /no space left on device|\bENOSPC\b|\bdisk (?:is |was )?full\b(?! (?:check|threshold|alert|kontrol))|not enough space on the disk|disk quota exceeded|disk dolu\b|yeterli disk alanı yok/i;
// "CommandTimeout='30'" ve "Connect Timeout=30" ayardır, zaman aşımı değildir.
const TIMEOUT = String.raw`time[ -]?out(?!\w*\s*=)|timed[ -]?out|ETIMEDOUT|ESOCKETTIMEDOUT|deadline ?exceeded|zaman ?aşımı`;

const CATEGORIES = [
  ['bellek', MEMORY],
  ['disk', DISK],
  ['havuz', /pool (?:is |was |has been )?(?:exhausted|full|empty)|connection from the pool|max pool size was reached|HikariPool\S* - Connection is not available|QueuePool limit|remaining connection slots|too many (?:clients|connections)|timeout acquiring a connection|PoolExhausted|havuz\S* (?:dolu|dolmuş|tükendi)/i],
  ['kilit', /deadlock|lock wait timeout|lock request time ?out|could not obtain lock|LockAcquisition|PessimisticLock|database is locked|ORA-00060|lock timeout|kilitlenme/i],
  ['zaman_asimi', either(TIMEOUT, status(504), '\\b504 gateway')],
  ['baglanti', either(
    'connection (?:was |has been |is )?(?:refused|reset|closed|aborted|lost|terminated)', 'ECONN(?:REFUSED|RESET|ABORTED)', '\\bEPIPE\\b', 'ENOTFOUND', 'EAI_AGAIN',
    'EHOSTUNREACH|ENETUNREACH', 'broken pipe', 'unknown ?host', 'no such host', 'name or service not known', 'could not connect', 'unable to connect', 'failed to connect',
    'unable to acquire JDBC connection', 'could not (?:get|open) (?:a )?(?:JDBC )?connection', 'actively refused', 'network-related or instance-specific', 'forcibly closed',
    'communications link failure', 'socket hang up', 'no route to host', 'SocketException|ConnectException', 'service unavailable', status(503),
    'bağlantı (?:kurulamadı|reddedildi|kesildi|koptu|hatası)', 'bağlanılamadı',
  )],
  ['veritabani', /Sql(?:Exception|State|Syntax|Error)|PSQL|Npgsql|Postgres|\bORA-\d{5}|MySql|DbUpdate|DbException|DataIntegrity|ConstraintViolation|JDBCException|Hibernate|JpaSystem|PersistenceException|QueryFailedError|Sequelize|Prisma|sqlalchemy|psycopg|IntegrityError|OperationalError|duplicate key|unique constraint|foreign key|violates .{0,40}constraint|invalid (?:object|column) name|veritabanı/i],
  ['null_hatasi', /NullReference|NullPointer|object reference not set|(?:properties|property .{0,80}) of (?:undefined|null)|null is not an object|undefined is not|NoneType|ArgumentNull|value cannot be null/i],
  ['http_5xx', either(status('5\\d\\d'), '\\b5\\d\\d (?:internal server error|bad gateway)', 'internal server error', 'bad gateway')],
  ['yetki', either('unauthorized', 'forbidden', 'access (?:is )?denied', 'permission denied', 'authentication failed', 'login failed', 'invalid (?:token|credentials)', status('40[13]'), 'token (?:has |is )?expired', 'jwt expired', 'yetkisiz', 'yetkiniz', 'erişim engellendi')],
];
const WARN_FALLBACK = [['zaman_asimi', new RegExp(TIMEOUT, 'i')], ['havuz', /pool|havuz/i], ['baglanti', /connection|bağlantı/i]];

const firstMatch = (table, text) => table.find(([, pattern]) => pattern.test(text))?.[0] ?? null;

/** Yığın satırları hariç metin: "ThreadPoolExecutor" geçen her çerçeve havuz sorunu değildir. */
function headText(event) {
  if (!event.detail.length) return event.body.slice(0, MAX_TEXT);
  const python = event.detail.some((l) => PYTHON_FRAME.test(l));
  const lines = event.detail.filter((l) => (python ? /^\S/.test(l) : !FRAME_LINE.test(l)));
  return [event.body, ...lines].join('\n').slice(0, MAX_TEXT);
}

// Seviye yazmayan akışta yığın izi taşıyan ya da çökme satırıyla başlayan olay hatadır.
function inferLevel(event) {
  const crashed = CRASH_START.test(event.body);
  const hasStack = event.detail.some((l) => FRAME_LINE.test(l));
  return crashed || (hasStack && EXCEPTION.test(`${event.body}\n${event.detail.join('\n')}`)) ? 'ERROR' : null;
}

function accessCategory({ status: code }) {
  if (code === 504 || code === 499) return 'zaman_asimi';
  if (code === 503) return 'baglanti';
  return code >= 500 ? 'http_5xx' : null;
}

function classify(event, slowMs) {
  if (event.access) return { category: accessCategory(event.access) };
  const text = headText(event);
  const level = event.level ?? inferLevel(event);
  const duration = Math.max(event.durationMs ?? 0, durationInText(text) ?? 0);
  const slow = duration > slowMs;
  return { category: categoryOf(level, text, slow), text, level, duration };
}

function categoryOf(level, text, slow) {
  if (level === 'ERROR' || level === 'FATAL') return firstMatch(CATEGORIES, text) ?? 'hata';
  if (MEMORY.test(text)) return 'bellek';
  if (DISK.test(text)) return 'disk';
  if (level === 'WARN') {
    const broad = firstMatch(WARN_FALLBACK, text) ?? (/deadlock/i.test(text) ? 'kilit' : null);
    const exact = broad && firstMatch(CATEGORIES, text);
    if (exact || broad) return exact ?? (slow ? 'yavas' : broad);
  }
  return slow ? 'yavas' : null;
}

/* ------------------------------------------------------------------ */
/* Gruplama                                                            */
/* ------------------------------------------------------------------ */

const HTTP_REQUEST = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) \//;

/** Aynı sorunun farklı kayıtlarını tek metne indirir: değişken parçalar # ya da '…' olur. */
function normalize(text) {
  return mask(text.slice(0, 1500))
    .replace(/\[Parameters=.*?CommandTimeout='?\d*'?\]\s*/g, '')
    .replace(/((?:https?:\/)?\/[^\s?"'<>]*)\?[^\s"'<>)]*/g, '$1')
    .replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi, '#')
    .replace(/(?<!\w)(["'`])((?:(?!\1)[^\n]){0,200})\1(?!\w)/g, (m, _, inner) => (HTTP_REQUEST.test(inner) ? inner : "'…'"))
    .replace(/\d{4}[-/.]\d{2}[-/.]\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?/g, '#')
    .replace(/\/(?!v\d+(?:\/|\b))(?=[^/\s"',;)\]]*\d)[^/\s"',;)\]]+/g, '/#')
    .replace(/\[(?:kart|tckn|telefon|iban)\]/g, '#')
    .replace(/\b(?:0x)?(?=[a-f]*\d)[0-9a-f]{8,}\b/gi, '#')
    .replace(/\b(?=(?:[A-Za-z]*\d){3})[A-Za-z0-9]{8,}\b/g, '#')
    .replace(/\b(?:\d+(?:[.,]\d+)?(?:ms|ns|us|µs|[dhms])){2,}(?![A-Za-z\d])/g, '#')
    .replace(/(?<![A-Za-z_])\d+(?:[.,:]\d+)*|(?<=[A-Za-z_])\d{2,}/g, '#')
    .replace(/#(?:\s*,\s*#)+/g, '#')
    .replace(/'…'(?:\s*,\s*'…')+/g, "'…'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

function signatureOf(event) {
  if (event.access) {
    const { status: code, method, target } = event.access;
    return `${code} ${method} ${normalize(target)}`.trim();
  }
  const text = event.signatureText ?? event.body;
  if (event.signatureText || !/DbCommand/.test(text)) return normalize(text.split('\n')[0]);
  // EF Core SQL'i alt satırlara basar; eklenmezse bütün yavaş sorgular tek gruba düşer.
  return normalize([text, ...event.detail.slice(0, 10)].join(' '));
}

function titleOf(category, signature, cause) {
  const name = cause?.name.split('.').at(-1).replace(/^(?:Error|Exception)$/, '') ?? '';
  const message = normalize(cause?.message ?? '') || signature;
  const sentence = message.split(/(?<=\S\S)[.;]\s/)[0].replace(/\.$/, '');
  const detail = name && !sentence.startsWith(name) ? `${name} ${sentence}` : sentence;
  const title = `${CATEGORY_LABELS[category]}: ${detail}`.trim();
  return title.length > 120 ? `${title.slice(0, 119)}…` : title;
}

function sampleOf(event) {
  const when = event.ts === null ? '' : `${new Date(event.ts).toISOString()} `;
  const header = event.header ?? `${when}${event.level ?? ''} ${event.body}`;
  const lines = [header, ...event.detail.slice(0, SAMPLE_STACK_LINES)];
  const cause = event.detail.findLastIndex((l) => l.startsWith('Caused by:'));
  if (cause >= SAMPLE_STACK_LINES) lines.push('…', event.detail[cause]);
  // Önce maskele sonra kes: yarım kalan bir anahtar maskeye yakalanmayabilir.
  return mask(lines.join('\n').slice(0, MAX_SAMPLE * 4)).slice(0, MAX_SAMPLE);
}

function hashKey(parts) {
  return createHash('sha1').update(parts.join('\u0000')).digest('hex').slice(0, 10);
}

class GroupBook {
  #groups = new Map();

  constructor({ slowMs, correlate }) {
    this.slowMs = slowMs;
    this.traceIds = (correlate?.traceIds ?? []).filter(Boolean);
    this.paths = (correlate?.paths ?? []).map((path) => [path, pathPattern(path)]).filter(([, pattern]) => pattern);
  }

  /** Olay sorunsa gruba ekler; sorun olup olmadığını döner. */
  add(event, source) {
    const { category, text, level, duration } = classify(event, this.slowMs);
    if (!category) return false;
    if (level) event.level = level;
    const cause = event.access ? null : rootCause(text);
    const frame = firstAppFrame(event);
    let signature = signatureOf(event) || normalize(cause?.name ?? '');
    if (this.#groups.size >= MAX_DISTINCT_GROUPS) signature = '(çok çeşitli mesajlar)';
    // Havuz, bellek, disk tek kaynağın tükenmesidir: hangi istekte patladığı ayrı sorun yapmaz.
    const shared = cause?.message && ['havuz', 'bellek', 'disk'].includes(category);
    const key = hashKey([source.name, category, shared ? normalize(cause.message) : signature, cause?.name ?? '', frame?.id ?? '']);
    let group = this.#groups.get(key);
    if (!group) {
      group = this.#create({ key, category, signature, cause, frame, event, source });
      this.#groups.set(key, group);
    }
    this.#count(group, event, duration);
    this.#correlate(group, event);
    return true;
  }

  #create({ key, category, signature, cause, frame, event, source }) {
    return {
      key, category, title: titleOf(category, signature, cause), signature,
      count: 0, first: null, last: null, perHour: 0, levels: {},
      sample: sampleOf(event), frame: frame?.label ?? null,
      source: source.name, repo: source.repo ?? null, maxMs: null, traceHits: [], pathHits: [],
    };
  }

  #count(group, event, duration) {
    group.count++;
    const level = event.level ?? 'UNKNOWN';
    group.levels[level] = (group.levels[level] ?? 0) + 1;
    if (event.ts !== null) {
      group.first = Math.min(group.first ?? Infinity, event.ts);
      group.last = Math.max(group.last ?? -Infinity, event.ts);
    }
    if (group.category !== 'yavas' || duration <= (group.maxMs ?? 0)) return;
    // Yavaş işlemde en kötü kayıt en öğretici örnektir.
    if (group.maxMs !== null) group.sample = sampleOf(event);
    group.maxMs = Math.round(duration);
  }

  #correlate(group, event) {
    const traceIds = this.traceIds.filter((id) => !group.traceHits.includes(id));
    const paths = this.paths.filter(([path]) => !group.pathHits.includes(path));
    if (!traceIds.length && !paths.length) return;
    const text = event.json ? JSON.stringify(event.json) : [event.header, ...event.detail].join('\n');
    group.traceHits.push(...traceIds.filter((id) => text.includes(id)));
    group.pathHits.push(...paths.filter(([, pattern]) => pattern.test(text)).map(([path]) => path));
  }

  list(windowMs, maxGroups) {
    const hours = Math.max(windowMs / HOUR, 1 / 60);
    const iso = (ms) => (ms === null ? null : new Date(ms).toISOString());
    return [...this.#groups.values()]
      .sort((a, b) => b.count - a.count || (b.last ?? 0) - (a.last ?? 0))
      .slice(0, maxGroups)
      .map((g) => ({ ...g, first: iso(g.first), last: iso(g.last), perHour: Math.round((g.count / hours) * 100) / 100 }));
  }
}

// "/api/orders", "/api/orders/5" ya da "/api/orders-eski" içinde geçiyor diye eşleşmiş sayılmaz.
function pathPattern(path) {
  const clean = String(path ?? '').split(/[?#]/)[0].replace(/\/+$/, '');
  if (clean.length < 2) return null;
  return new RegExp(`${clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-]|/[\\w-])`, 'i');
}

/* ------------------------------------------------------------------ */
/* Kaynakları okuma                                                    */
/* ------------------------------------------------------------------ */

const FS_ERRORS = { ENOENT: 'dosya bulunamadı', EACCES: 'okuma izni yok', EPERM: 'okuma izni yok', EISDIR: 'bu bir klasör' };

// Akış hatası Node sürümüne göre akıştan ya da readline'dan gelir; biri dinlenmezse süreç çöker.
function readLines(stream, onLine) {
  return new Promise((ok, fail) => {
    const rl = createInterface({ input: stream, crlfDelay: Infinity });
    const stop = (err) => {
      fail(err);
      rl.close();
    };
    stream.on('error', stop);
    rl.on('error', stop);
    rl.on('line', onLine);
    rl.once('close', ok);
  });
}

function matchFiles(pattern, cwd) {
  const direct = resolve(cwd, pattern);
  const found = existsSync(direct) ? [direct] : globSync(pattern, { cwd }).map((p) => resolve(cwd, p));
  return found.map((path) => ({ path, stat: statSync(path, { throwIfNoEntry: false }) })).filter((f) => f.stat?.isFile()).sort((a, b) => (a.path < b.path ? -1 : 1));
}

async function readFileSource(source, ctx) {
  if (!source.path) throw new Error('Kaynakta "path" tanımlı değil');
  const files = matchFiles(source.path, ctx.cwd);
  if (!files.length) throw new Error(`Eşleşen log dosyası yok: ${source.path}`);
  const problems = [];
  for (const { path, stat } of files) {
    if (stat.mtimeMs < ctx.since.getTime()) continue;
    try {
      await readLogFile(path, stat.size, ctx);
    } catch (err) {
      problems.push(`${path}: ${FS_ERRORS[err.code] ?? err.message}`);
    }
    ctx.parser.reset();
  }
  if (problems.length) throw new Error(`Okunamayan dosya: ${problems.join('; ')}`);
}

function readLogFile(path, size, ctx) {
  if (path.endsWith('.gz')) {
    const file = createReadStream(path);
    const gunzip = createGunzip();
    file.once('error', (err) => gunzip.destroy(err));
    return readLines(file.pipe(gunzip), ctx.onLine);
  }
  const start = Math.max(0, size - MAX_FILE_BYTES);
  if (!start) return readLines(createReadStream(path), ctx.onLine);
  ctx.stats.truncated = true;
  let partial = true; // Ortadan başlandığı için ilk satır yarımdır.
  return readLines(createReadStream(path, { start }), (line) => {
    if (!partial) ctx.onLine(line);
    partial = false;
  });
}

function fillCommand(command, { since, until }) {
  const values = {
    since: `${sinceHours(since, until)}h`,
    sinceISO: since.toISOString(),
    untilISO: until.toISOString(),
    sinceEpoch: String(Math.floor(since.getTime() / 1000)),
  };
  return command.replace(/\{(since|sinceISO|untilISO|sinceEpoch)\}/g, (_, name) => values[name]);
}

// "--since=16h" şimdiden geriye sayar. Bir dakikalık pay, taramanın birkaç ms geç başlamasının 17h'e yuvarlanmasını önler.
function sinceHours(since, until) {
  const end = Math.max(until.getTime(), Date.now() - 60_000);
  return Math.max(1, Math.ceil((end - since.getTime()) / HOUR));
}

function killTree(child) {
  try {
    // Windows'ta kabuğu kapatmak içindeki komutu kapatmaz.
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }).on('error', () => child.kill());
    else process.kill(-child.pid, 'SIGKILL');
  } catch {
    // Süreç bu arada kendiliğinden bitmiş olabilir.
  }
  child.stdout.destroy();
  child.stderr.destroy();
}

async function runCommand(command, timeoutSec, ctx) {
  // Ayrı süreç grubu: zaman aşımında kabuğun başlattığı alt süreçler de kapansın.
  const child = spawn(command, { shell: true, cwd: ctx.cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (chunk) => {
    if (stderr.length < MAX_STDERR_CHARS) stderr += chunk;
  });
  let timedOut = false;
  let timer;
  const exit = new Promise((ok, fail) => {
    child.once('error', fail);
    child.once('close', ok);
  });
  const reading = readLines(child.stdout, (line) => timedOut || ctx.onLine(line));
  const timeout = new Promise((ok) => {
    timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
      ok(null);
    }, timeoutSec * 1000);
  });
  try {
    const code = await Promise.race([Promise.all([exit, reading]).then(([c]) => c), timeout]);
    return { code, stderr, timedOut };
  } finally {
    clearTimeout(timer);
  }
}

async function readCommandSource(source, ctx) {
  if (!source.command) throw new Error('Kaynakta "command" tanımlı değil');
  const timeoutSec = source.timeoutSec ?? 60;
  const { code, stderr, timedOut } = await runCommand(fillCommand(source.command, ctx), timeoutSec, ctx);
  const notes = stderr.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('Defaulted container'));
  const tail = notes.slice(-5).join(' ').slice(-400);
  const partial = ctx.stats.lines ? ` (o ana kadar ${ctx.stats.lines} satır okundu)` : '';
  if (timedOut) throw new Error(`Komut ${timeoutSec} saniyede bitmedi, durduruldu${partial}`);
  if (code !== 0) throw new Error(`Komut ${code ?? 'sinyal'} koduyla başarısız oldu${tail ? `: ${tail}` : ''}`);
  readStderrLog(notes, tail, ctx);
}

// "docker logs" uygulamanın stderr'ini stderr'e yazar; Python ve uvicorn hataları oradadır.
// "kubectl ... | tail" gibi boru hatlarında ise asıl komut patlasa bile çıkış kodu 0 olur.
function readStderrLog(notes, tail, ctx) {
  if (!notes.length) return;
  const looksLikeLog = notes.length > 5 || notes.some((l) => l.startsWith('{') || parseStamp(l));
  if (!ctx.stats.lines && !looksLikeLog) throw new Error(`Komut log döndürmedi, hata çıktısı yazdı: ${tail}`);
  ctx.parser.reset();
  for (const line of notes) ctx.onLine(line);
}

async function scanSource(source, shared) {
  const started = performance.now();
  const stats = { name: source.name, ok: true, lines: 0, events: 0, inWindow: 0, untimed: 0, truncated: false, durationMs: 0 };
  const [from, to] = [shared.since.getTime(), shared.until.getTime()];
  let foundIssue = false;
  const emit = (event) => {
    stats.events++;
    if (event.ts === null) stats.untimed++;
    else if (event.ts < from || event.ts > to) return;
    else stats.inWindow++;
    if (shared.book.add(normalizeAspNet(event), source)) foundIssue = true;
  };
  const parser = new LineParser({ utc: source.utc === true, emit });
  const onLine = (line) => {
    stats.lines++;
    parser.line(line);
  };
  const ctx = { ...shared, stats, parser, onLine };
  try {
    const read = { file: readFileSource, command: readCommandSource }[source.type];
    if (!read) throw new Error(`Bilinmeyen kaynak türü: ${source.type}`);
    await read(source, ctx);
    parser.end();
    if (stats.events && !parser.recognized && !foundIssue) {
      throw new Error(`${stats.lines} satır okundu ama hiçbirinde zaman ya da seviye bulunamadı; log biçimi tanınmadı. Çok satırlı JSON ise tek satıra indirin (jq -c .)`);
    }
  } catch (err) {
    parser.end();
    stats.ok = false;
    stats.error = mask(err.message);
  }
  stats.truncated ||= parser.truncated;
  stats.durationMs = Math.round(performance.now() - started);
  return stats;
}

// ASP.NET konsolu: "fail: Kategori[0]" satırında mesaj yoktur, mesaj girintili alt satırdadır.
function normalizeAspNet(event) {
  if (!event.header || !/^[\w.`+<>]+\[\d+\]$/.test(event.body) || !event.detail.length) return event;
  const [message, ...detail] = event.detail.map((l) => l.replace(/^ {6}/, ''));
  return { ...event, header: `${event.header}\n${message}`, body: message.trim(), detail };
}

export async function scanLogs({ sources, since, until, slowMs = 3000, correlate = { traceIds: [], paths: [] }, cwd = process.cwd(), maxGroups = 200 }) {
  const book = new GroupBook({ slowMs, correlate });
  const shared = { since, until, cwd, book };
  const results = await Promise.all((sources ?? []).map((source) => scanSource(source, shared)));
  return { sources: results, groups: book.list(until - since, maxGroups) };
}
