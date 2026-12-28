// Chrome DevTools Protocol istemcisi. Node 22+ ile gelen WebSocket yeterli, paket gerekmez.

export class Cdp {
  #ws;
  #id = 0;
  #pending = new Map();
  #listeners = new Map();
  closed = false;

  static async connect(url) {
    const c = new Cdp();
    const ws = new WebSocket(url);
    c.#ws = ws;
    await new Promise((ok, fail) => {
      // Yüklü makinede Chrome'un ilk açılışı bir dakikaya yaklaşabilir. Önce fail: close() de 'error' olayı üretir.
      const t = setTimeout(() => (fail(new Error('Chrome açıldı ama 90 sn içinde yanıt vermedi')), ws.close()), 90000);
      ws.addEventListener('open', () => (clearTimeout(t), ok()), { once: true });
      ws.addEventListener('error', () => (clearTimeout(t), fail(new Error('Chrome bağlantısı kurulamadı'))), { once: true });
    });
    ws.addEventListener('message', (e) => c.#onMessage(JSON.parse(e.data)));
    ws.addEventListener('close', () => {
      c.closed = true;
      for (const p of c.#pending.values()) p.fail(new Error('Chrome bağlantısı koptu'));
      c.#pending.clear();
    });
    return c;
  }

  #onMessage(m) {
    if (m.id) {
      const p = this.#pending.get(m.id);
      if (!p) return;
      this.#pending.delete(m.id);
      m.error ? p.fail(new Error(`${p.method}: ${m.error.message}`)) : p.ok(m.result);
      return;
    }
    const set = this.#listeners.get(m.sessionId ?? '');
    if (set) for (const fn of set) fn(m.method, m.params);
  }

  send(method, params = {}, sessionId, timeoutMs = 30000) {
    if (this.closed) return Promise.reject(new Error('Chrome bağlantısı kapalı'));
    const id = ++this.#id;
    return new Promise((ok, fail) => {
      const t = setTimeout(() => {
        this.#pending.delete(id);
        const err = new Error(`${method}: ${timeoutMs} ms içinde yanıt yok`);
        err.code = 'CDP_TIMEOUT';
        fail(err);
      }, timeoutMs);
      this.#pending.set(id, {
        method,
        ok: (r) => (clearTimeout(t), ok(r)),
        fail: (e) => (clearTimeout(t), fail(e)),
      });
      this.#ws.send(JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) }));
    });
  }

  on(sessionId, fn) {
    const key = sessionId ?? '';
    if (!this.#listeners.has(key)) this.#listeners.set(key, new Set());
    this.#listeners.get(key).add(fn);
    return () => this.#listeners.get(key)?.delete(fn);
  }

  close() {
    try { this.#ws.close(); } catch {}
  }
}
