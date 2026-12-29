import { sleep } from './chrome.mjs';
import { busyIndicator } from './page-checks.mjs';

const TRACE_HEADERS = ['x-request-id', 'x-correlation-id', 'x-trace-id', 'traceid', 'request-id', 'traceparent'];
const STREAM_URL = /\/(signalr|hubs?|sockjs|socket\.io|sse|event-?stream)(\/|\?|$)/i;

export const isWrite = (method) => ['PUT', 'PATCH', 'DELETE'].includes(method);

const READS = /^(search|list|filter|query|get|find|fetch|load|read|lookup|select|grid|page|paged|paging|count|check|detail|details|view|show|report|options|autocomplete|graphql|odata|log|logs|track|telemetry|analytics|collect|envelope|metrics|events?|negotiate|ara|arama|liste|listele|listesi|getir|getirme|sorgu|sorgula|sorgulama|bul|detay|detayi|rapor|oku|goster|görüntüle)$/;
const WRITES = /^(save|create|add|insert|update|upsert|delete|remove|send|submit|approve|reject|cancel|process|execute|run|start|stop|close|sync|set|post|import|upload|generate|assign|complete|confirm|publish|pay|lock|unlock|copy|move|archive|reset|notify|(kaydet|ekle|olustur|oluştur|guncelle|güncelle|gonder|gönder|onayla|reddet|calistir|çalıştır|baslat|başlat|kapat|aktar|hesapla|tamamla|yukle|yükle|degistir|değiştir)(me|ma)?|sil|silme|onay|iptal|isle|işle|ata)$/;

/** POST isteği yalnız okuyor mu? Adresteki kelimelere, GraphQL'de sorgunun kendisine bakar. */
export function readsOnly({ url, postData }) {
  if (/graphql/i.test(url)) return !/"query"\s*:\s*"\s*mutation\b/.test(postData ?? '');
  let path = url;
  try { path = decodeURIComponent(new URL(url).pathname); } catch {}
  const words = path.replace(/([a-zçğıöşü])([A-ZÇĞİÖŞÜ])/g, '$1 $2').toLowerCase().split(/[^a-zçğıöşü]+/);
  return STREAM_URL.test(url) || (words.some((w) => READS.test(w)) && !words.some((w) => WRITES.test(w)));
}

/** Adresteki değişken parçaları (id, uuid) sadeleştirir; aynı uç aynı isimle gruplanır. */
export function normalizePath(url) {
  let p = url;
  try { const u = new URL(url); p = u.pathname + (u.hash.startsWith('#/') ? u.hash : ''); } catch {}
  return p
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
    .replace(/\/\d+(?=\/|$)/g, '/:id')
    .replace(/\/[0-9a-f]{16,}(?=\/|$)/gi, '/:id');
}

/** Tek Chrome sekmesi: gider, ağ trafiğini ve hataları kaydeder, ekranın durulmasını bekler. */
export class Tab {
  static async open(chrome, cfg, authState) {
    const t = new Tab();
    t.chrome = chrome;
    t.cfg = cfg;
    const { targetId } = await chrome.cdp.send('Target.createTarget', { url: 'about:blank', newWindow: true });
    const { sessionId } = await chrome.cdp.send('Target.attachToTarget', { targetId, flatten: true });
    Object.assign(t, { targetId, sessionId, ignore: cfg.ignoreUrls.map((s) => new RegExp(s, 'i')) });
    t.reset();
    t.off = chrome.cdp.on(sessionId, (m, p) => t.onEvent(m, p));
    const slow = 60000; // ilk açılışta süreç başlatmak uzun sürebilir
    await Promise.all([
      t.send('Page.enable', {}, slow),
      t.send('Network.enable', { maxTotalBufferSize: 50e6, maxResourceBufferSize: 5e6 }, slow),
      t.send('Runtime.enable', {}, slow),
      t.send('Log.enable', {}, slow),
      t.send('Emulation.setDeviceMetricsOverride', { ...cfg.viewport, deviceScaleFactor: 1, mobile: false }, slow),
      t.send('Emulation.setFocusEmulationEnabled', { enabled: true }, slow),
      t.send('Fetch.enable', { patterns: ['XHR', 'Fetch', 'Document'].map((resourceType) => ({ urlPattern: '*', resourceType })) }, slow),
    ]);
    const src = [];
    if (authState?.storage) {
      src.push(`(${(s) => {
        if (location.origin !== s.origin || sessionStorage.getItem('__lookout')) return;
        for (const [k, v] of Object.entries(s.session)) sessionStorage.setItem(k, v);
        for (const [k, v] of Object.entries(s.local)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
        sessionStorage.setItem('__lookout', '1');
      }})(${JSON.stringify(authState.storage)})`);
    }
    if (process.platform === 'darwin') {
      // macOS kaydırma çubuğunu üste bindirir; Windows'taki başlık kaymaları görünsün diye yer kaplayan çubuğa zorla.
      src.push(`addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style');s.textContent='::-webkit-scrollbar{width:15px;height:15px}::-webkit-scrollbar-thumb{background:#bbb}';document.head?.prepend(s)})`);
    }
    if (src.length) await t.send('Page.addScriptToEvaluateOnNewDocument', { source: src.map((s) => `try{${s}}catch{}`).join(';') });
    return t;
  }

  send(method, params, timeout) {
    return this.chrome.cdp.send(method, params, this.sessionId, timeout);
  }

  reset() {
    this.requests = new Map();
    this.errors = [];
    this.blocked = [];
    this.guarded = [];
    this.strict = false; // ne yaptığı bilinmeyen düğme: okuduğu belli olmayan POST da geçmez
    this.clicked = false;
    this.dialogs = [];
    this.loaded = false;
    this.crashed = false;
    this.lastActivity = Date.now();
  }

  isIgnored(url) {
    return this.ignore.some((r) => r.test(url));
  }

  onEvent(m, p) {
    switch (m) {
      case 'Fetch.requestPaused': {
        const { method, url } = p.request;
        const known = (this.chrome.readPosts ??= new Set()); // ekranın kendisi açılırken de atılan POST okuma sayılır
        const path = normalizePath(url);
        if (method === 'POST' && !this.clicked && p.resourceType !== 'Document') known.add(path);
        const unsure = this.strict && method === 'POST' && !known.has(path) && !readsOnly(p.request);
        const deny = !this.allowWrites && (unsure || isWrite(method) || (p.resourceType === 'Document' && method !== 'GET')) && !this.cfg.allowUrls.some((s) => new RegExp(s, 'i').test(url));
        if (deny) {
          (this.strict ? this.guarded : this.blocked).push({ method, url: normalizePath(url) });
          this.send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }).catch(() => {});
        } else this.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {});
        break;
      }
      case 'Network.requestWillBeSent':
        if (p.type === 'Preflight' || !/^https?:/.test(p.request.url)) break;
        // Yeni sayfa başladı: eski ekranın kalıntıları yenisine yazılmasın.
        if (p.type === 'Document' && p.requestId === p.loaderId && p.frameId === this.targetId) {
          this.loaderId = p.loaderId;
          this.requests.clear();
        }
        this.requests.set(p.requestId, { id: p.requestId, url: p.request.url, method: p.request.method, type: p.type, loaderId: p.loaderId, start: p.timestamp, wall: p.wallTime * 1000 });
        this.lastActivity = Date.now();
        break;
      case 'Network.responseReceived': {
        const r = this.requests.get(p.requestId);
        if (!r) break;
        const h = Object.fromEntries(Object.entries(p.response.headers).map(([k, v]) => [k.toLowerCase(), v]));
        Object.assign(r, { status: p.response.status, mime: p.response.mimeType, type: p.type, trace: TRACE_HEADERS.map((k) => h[k]).find(Boolean), ttfb: (p.timestamp - r.start) * 1000 });
        if (r.trace?.startsWith('00-')) r.trace = r.trace.split('-')[1];
        if (r.mime === 'text/event-stream') r.done = r.stream = true;
        r.lastData = Date.now();
        break;
      }
      case 'Network.dataReceived': {
        const r = this.requests.get(p.requestId);
        if (r) r.lastData = Date.now();
        break;
      }
      case 'Network.loadingFinished':
      case 'Network.loadingFailed': {
        const r = this.requests.get(p.requestId);
        if (!r) break;
        r.done = true;
        r.ms = Math.round((p.timestamp - r.start) * 1000);
        r.size = p.encodedDataLength ?? 0;
        if (m === 'Network.loadingFailed') Object.assign(r, { failed: !p.canceled && !p.blockedReason && p.errorText !== 'net::ERR_BLOCKED_BY_CLIENT', canceled: !!p.canceled, error: p.errorText });
        this.lastActivity = Date.now();
        break;
      }
      case 'Runtime.exceptionThrown': {
        const d = p.exceptionDetails;
        const frame = d.stackTrace?.callFrames?.[0];
        this.errors.push({ kind: 'page_exception', text: (d.exception?.description ?? d.text).split('\n')[0].slice(0, 300), at: frame ? `${frame.url.split('/').pop()}:${frame.lineNumber + 1} ${frame.functionName}` : null });
        break;
      }
      case 'Runtime.consoleAPICalled':
        // React'te hata sınırı çökmeyi yakalar, geriye yalnız konsola yazılan hata nesnesi kalır; ekranın o parçası yine de boştur.
        const caught = p.type === 'error' && p.args.find((a) => a.subtype === 'error' && /^(TypeError|ReferenceError|RangeError)$/.test(a.className) && !/fetch|network|load failed/i.test(a.description ?? ''));
        if (caught) this.errors.push({ kind: 'page_exception', text: caught.description.split('\n')[0].slice(0, 300) });
        else if (p.type === 'error') this.errors.push({ kind: 'console_error', text: p.args.map((a) => a.description ?? a.value ?? a.type).join(' ').split('\n')[0].slice(0, 300) });
        break;
      case 'Log.entryAdded':
        if (p.entry.level === 'error' && p.entry.source !== 'network') this.errors.push({ kind: 'console_error', text: p.entry.text.slice(0, 300) });
        break;
      case 'Page.frameNavigated':
        if (p.frame.parentId || p.frame.id !== this.targetId) break;
        for (const [id, r] of this.requests) if (r.loaderId !== p.frame.loaderId) this.requests.delete(id);
        this.errors = [];
        this.loaded = false;
        break;
      case 'Page.loadEventFired':
        this.loaded = true;
        this.lastActivity = Date.now();
        break;
      case 'Page.javascriptDialogOpening':
        if (p.type !== 'beforeunload') this.dialogs.push(p.message.slice(0, 200));
        this.send('Page.handleJavaScriptDialog', { accept: p.type === 'beforeunload' }).catch(() => {});
        break;
      case 'Page.downloadWillBegin':
        this.downloaded = true;
        break;
      case 'Inspector.targetCrashed':
        this.crashed = true;
        break;
    }
  }

  /** Fonksiyonu sayfada çalıştırır. */
  async eval(fn, args = [], timeout = 10000) {
    const r = await this.send('Runtime.evaluate', {
      expression: `(${fn})(${args.map((a) => JSON.stringify(a ?? null)).join(',')})`,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    }, timeout);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }

  inflight() {
    // Uygulama gövdeyi okumazsa (ör. hatada `if (!res.ok) throw`) Chrome isteği bitmiş saymaz.
    const unread = (r) => r.lastData && Date.now() - r.lastData > 800;
    return [...this.requests.values()].filter((r) => !r.done && !unread(r) && !['WebSocket', 'EventSource', 'Ping', 'Media'].includes(r.type) && !STREAM_URL.test(r.url) && !this.isIgnored(r.url));
  }

  /** Aynı sekmede ilerler. Araya boş sayfa koymak her ekranda yeni süreç açtırır ve taramayı yavaşlatır. */
  async goto(url, timeout = this.cfg.settleTimeoutMs + 5000) {
    const [page, hash] = url.split('#');
    const sameDocument = hash !== undefined && page === this.lastPage;
    this.lastPage = page;
    this.reset();
    this.navStart = Date.now();
    const r = await this.send('Page.navigate', { url }, timeout);
    if (sameDocument) {
      // Yalnız # sonrası değişince sayfa yeniden yüklenmez; temiz ölçüm için yenile.
      this.reset();
      this.navStart = Date.now();
      await this.send('Page.reload', {}, timeout);
    }
    if (r.errorText && r.errorText !== 'net::ERR_ABORTED') throw Object.assign(new Error(r.errorText), { code: 'NAV' });
  }

  /** İlk sayfa açılışı (süreç başlatma, soğuk önbellek) ekranların süresine yazılmasın diye ölçümden önce yapılır. */
  async warmUp(url) {
    try {
      if (url) {
        await this.goto(url, 60000);
        await this.settle(30000);
      }
      await this.send('Page.captureScreenshot', { format: 'jpeg', quality: 10 }, 60000);
    } catch (e) {
      if (this.chrome.cdp.closed) throw e;
    }
    return this;
  }

  /**
   * Ağ susana, spinner kaybolana ve çizim durulana kadar bekler.
   * Yüklü makinede yanıt gelir ama ekran henüz çizilmemiş olur; ağın susması tek başına yetmez.
   */
  async settle(timeout = this.cfg.settleTimeoutMs) {
    const start = Date.now();
    let busy = null;
    let busyUntil = 0;
    let quietFrom = 0;
    let firstQuiet = 0;
    let nodes = -1;
    let stalled = false;
    while (Date.now() - start < timeout) {
      if (this.crashed) throw Object.assign(new Error('Sekme çöktü'), { code: 'CRASH' });
      if (this.loaded && !this.inflight().length && Date.now() - Math.max(this.lastActivity, quietFrom) > 350) {
        const asked = Date.now();
        busy = await this.eval(busyIndicator, [this.cfg.spinnerSelector], Math.max(10000, timeout));
        if (!busy) {
          const count = await this.eval(() => document.getElementsByTagName('*').length, [], Math.max(10000, timeout));
          const now = Date.now();
          stalled = now - asked > 250; // sayfa yanıt vermekte gecikti, hâlâ çiziyor
          const steady = !stalled && count === nodes && !this.inflight().length && this.lastActivity <= asked;
          firstQuiet ||= now;
          // Sürekli değişen ekranlar (canlı izleme) için üst sınır.
          if (steady || (!stalled && now - firstQuiet > 2500)) return { ok: true, endedAt: Math.max(this.lastActivity, busyUntil) };
          if (stalled) quietFrom = now;
          nodes = count;
        } else busyUntil = Date.now();
      }
      await sleep(80);
    }
    // Sayfa yüklenmediyse ya da hâlâ takılıyorsa ölçüm güvenilmez; sürekli istek atan canlı ekran ise normaldir.
    return { ok: false, busy, pending: this.inflight(), unfinished: !this.loaded || stalled, endedAt: Date.now() };
  }

  async body(r) {
    const { body, base64Encoded } = await this.send('Network.getResponseBody', { requestId: r.id }, 5000);
    return base64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body;
  }

  async screenshot(quality = 60) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'jpeg', quality, optimizeForSpeed: true }, 15000);
    return Buffer.from(data, 'base64');
  }

  /** Kaydırmadan görünmeyen kısmı da alır. Ekran zaten sığıyorsa null döner. */
  async tallScreenshot() {
    const need = await this.eval(() => {
      const extra = [document.scrollingElement, ...document.querySelectorAll('body *')]
        .filter((e) => e.scrollHeight - e.clientHeight > 20 && e.clientWidth > innerWidth * 0.5 && (e === document.scrollingElement || /auto|scroll/.test(getComputedStyle(e).overflowY)))
        .map((e) => e.scrollHeight - e.clientHeight);
      return innerHeight + Math.max(0, ...extra);
    });
    const { width, height } = this.cfg.viewport;
    if (need <= height + 20) return null;
    const size = (h) => this.send('Emulation.setDeviceMetricsOverride', { width, height: h, deviceScaleFactor: 1, mobile: false });
    await size(Math.min(need, 3000));
    try {
      await new Promise((r) => setTimeout(r, 300));
      return await this.screenshot(70);
    } finally {
      await size(height);
    }
  }

  url() {
    return this.eval(() => location.href);
  }

  async close() {
    this.off();
    await this.chrome.cdp.send('Target.closeTarget', { targetId: this.targetId }, undefined, 3000).catch(() => {});
  }
}
