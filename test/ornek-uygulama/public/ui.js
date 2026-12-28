// Ortak yapı taşları: oturum, API istemcisi, ekran kaydı ve arayüz parçaları.
export const session = {
  get token() { return sessionStorage.getItem('oturum_token'); },
  set token(v) { v ? sessionStorage.setItem('oturum_token', v) : sessionStorage.removeItem('oturum_token'); },
};

export class ApiError extends Error {
  constructor(status, message) { super(message ?? `HTTP ${status}`); this.status = status; }
}

export async function api(path, { method = 'GET', body, signal } = {}) {
  const res = await fetch(`/api${path}`, {
    method, signal,
    headers: { ...(session.token && { authorization: `Bearer ${session.token}` }), ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (res.status === 401 && session.token) {
    session.token = null;
    location.replace(`/giris?donus=${encodeURIComponent(location.pathname)}`);
    throw new DOMException('Oturum kapandı', 'AbortError');
  }
  if (!res.ok) throw new ApiError(res.status, json?.message);
  return json;
}

export const screens = [];
export const screen = (path, options, render) => {
  const pattern = new RegExp(`^${path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`);
  screens.push({ path, pattern, layout: 'main', ...options, render });
};

export function h(tag, props, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'html') el.innerHTML = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}

const dateFormat = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' });
export const fmt = {
  date: (v) => (v ? dateFormat.format(new Date(v)) : '—'),
  dateTime: (v) => (v ? `${dateFormat.format(new Date(v))} ${timeFormat.format(new Date(v))}` : '—'),
  number: (v) => v.toLocaleString('tr-TR'),
  money: (v) => `${v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺`,
};

const TONES = { Aktif: 'good', Onaylandı: 'good', Tamamlandı: 'good', Çalışıyor: 'good', Beklemede: 'warn', Açık: 'warn', Duruş: 'bad', İptal: 'bad' };
export const chip = (text) => h(`span.chip${TONES[text] ? `.${TONES[text]}` : ''}`, null, text);
export const button = (label, onclick, props) => h('button.btn', { type: 'button', onclick, ...props }, label);
export const primary = (label, props) => h('button.btn.primary', { type: 'button', onclick: () => toast('Demo ortamında yeni kayıt açılamaz'), ...props }, label);

export function toast(text) {
  const el = h('div.toast', { role: 'status' }, text);
  document.body.append(el);
  setTimeout(() => el.remove(), 4000);
}

export function page(ctx, title, ...actions) {
  const body = h('div.page', null, h('div.page-head', null, h('h1', null, title), h('div.row', null, actions)));
  ctx.root.replaceChildren(body);
  return body;
}

const SEARCH_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="#566273" stroke-width="1.6"><circle cx="6" cy="6" r="4.5"/><path d="M9.5 9.5L13 13"/></svg>';
export function searchInput(oninput) {
  const box = h('span.search', { html: SEARCH_ICON });
  box.append(h('input.input', { type: 'search', placeholder: 'Listede ara', 'aria-label': 'Listede ara', oninput: (e) => oninput?.(e.target.value) }));
  return box;
}

export const spinner = (text = 'Yükleniyor…') => h('div.loading', { role: 'status' }, h('span.spinner'), text);
export async function loading(box, promise) {
  const el = spinner();
  box.append(el);
  try { return await promise; } finally { el.remove(); }
}

const CELLS = {
  date: (v) => fmt.date(v),
  dateTime: (v) => fmt.dateTime(v),
  money: (v) => fmt.money(v),
  number: (v) => fmt.number(v),
  status: (v) => chip(v),
};
const ALIGN = { money: '.num.nowrap', number: '.num', date: '.nowrap', dateTime: '.nowrap' };
const cellClass = (c) => `${ALIGN[c.type] ?? ''}${c.clip ? '.clip' : ''}`;

// Kolon: { key, title, type, link: row => adres, render: row => düğüm, clip, width }
export const headRow = (cols) => h('tr', null, cols.map((c) => h(`th${c.type === 'money' || c.type === 'number' ? '.num' : ''}`, null, c.title)));
export const bodyRow = (cols) => (row) => h('tr', null, cols.map((c) => {
  const value = c.render ? c.render(row) : (CELLS[c.type] ?? String)(row[c.key]);
  return h(`td${cellClass(c)}`, { title: c.clip && row[c.key] }, c.link ? h('a', { href: c.link(row) }, value) : value);
}));
export const colgroup = (cols) => h('colgroup', null, cols.map((c) => h('col', { style: c.width && `width:${c.width}` })));
export function table(cols, rows, { className = 'sticky', head, foot } = {}) {
  return h(`table.list${className ? `.${className}` : ''}`, null,
    cols.some((c) => c.width) && colgroup(cols),
    h('thead', null, head ?? headRow(cols)),
    h('tbody', null, rows.map(bodyRow(cols))),
    foot && h('tfoot', null, foot));
}

export const empty = (text = 'Kayıt bulunamadı') => h('div.empty', null, text);

export async function listPage(ctx, { title, url, cols, action = 'Yeni Ekle', boxed, className, stickyFilters, before }) {
  const body = page(ctx, title, button('Yenile', ctx.reload), action && primary(action));
  if (before) body.append(before);
  const rows = (await loading(body, ctx.get(url))).data?.items ?? [];
  const count = h('span.count');
  const holder = h(boxed ? 'div.scroll-box' : 'div.table-wrap');
  const draw = (query = '') => {
    const needle = query.toLocaleLowerCase('tr');
    const shown = rows.filter((r) => JSON.stringify(r).toLocaleLowerCase('tr').includes(needle));
    count.textContent = shown.length ? `Toplam ${shown.length} kayıt` : '';
    holder.replaceChildren(shown.length ? table(cols, shown, { className }) : empty());
  };
  draw();
  body.append(h(`div.filters${stickyFilters ? '.sticky' : ''}`, null, searchInput(draw), count), holder);
  return { body, rows, holder };
}

export function tabs(items) {
  const panel = h('div', { role: 'tabpanel' });
  const buttons = items.map(({ label }, i) => h('button.tab', { type: 'button', role: 'tab', onclick: () => select(i) }, label));
  function select(i) {
    buttons.forEach((b, n) => b.setAttribute('aria-selected', n === i));
    const box = h('div');
    panel.replaceChildren(box);
    return items[i].render(box);
  }
  select(0);
  return h('div', null, h('div.tabs', { role: 'tablist' }, buttons), panel);
}

export const facts = (pairs) => h('dl.facts', null, pairs.map(([k, v]) => [h('dt', null, k), h('dd', null, v)]));

const messages = { 'musteri.segment.kod': 'Kod', 'musteri.segment.ad': 'Segment', 'musteri.segment.adet': 'Müşteri Sayısı', 'musteri.segment.guncelleme': 'Güncelleme' };
export const t = (key) => messages[key] ?? key;

// Başlığı ve gövdesi ayrı tablolar; gövde kendi içinde kayar.
export function splitTable(cols, rows, { className = '', width } = {}) {
  const part = (...kids) => h(`table.list${className ? `.${className}` : ''}`, { style: width && `width:${width}` }, colgroup(cols), kids);
  const head = h('div.split-head', null, part(h('thead', null, headRow(cols))));
  const body = h('div.split-body', null, part(h('tbody', null, rows.map(bodyRow(cols)))));
  return { el: h('div.split', null, head, body), head, body };
}
// Kaydırma çubuğu payını başlıktan düşer, yatay kaymayı başlığa taşır.
export function linkHeader({ head, body }) {
  const sync = () => { head.scrollLeft = body.scrollLeft; };
  body.addEventListener('scroll', sync);
  new ResizeObserver(() => { head.style.width = `${body.clientWidth}px`; sync(); }).observe(body);
}
