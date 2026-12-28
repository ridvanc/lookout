// Detay pencerelerini bulup açan fonksiyon. page-checks.mjs gibi metne çevrilip sayfanın içinde çalışır,
// dışarıdan değişkene erişemez.

/**
 * Sayfanın o anki hâline "kat" denir: ekranın kendisi 0, açılan pencere 1, onun içinden açılan 2...
 * Bir katın öğeleri, önceki kattayken görünmeyenlerdir; arkada kalan ekranın düğmeleri böylece karışmaz.
 *
 * `mark`: sekme açılmadan önce 0. katı kaydeder. `list`: kattaki detay düğmeleri. `click`: birini açar.
 * `look`: tıklamadan sonra ne açıldı. `gone`: pencere kapandı mı. `close`: kapatma düğmesine basar.
 */
export function detailStep(o) {
  const levels = (window.__lookoutLevels ??= []);
  const visible = (e) => {
    const r = e.getBoundingClientRect();
    return r.width >= 1 && r.height >= 1 && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  };
  const snapshot = () => new WeakSet([...document.querySelectorAll('body *')].filter(visible));
  if (o.do === 'mark') return void levels.splice(0, Infinity, snapshot());

  const old = o.level ? levels[o.level - 1] : null;
  if (o.level && !old) return null; // sayfa bu arada yeniden yüklendi
  const here = (e) => !old?.has(e) && visible(e);
  const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
  const norm = (s) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i');
  const cls = (e) => e.getAttribute('class') ?? '';

  if (o.do === 'look' || o.do === 'gone') {
    const NOISE = 'script,style,link,[role=tooltip],[class*=ripple i],[class*=wave i],[class*=tooltip i]';
    const clicked = window.__lookoutEl;
    const own = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim());
    const fresh = [...document.querySelectorAll('body *')].filter((e) => here(e) && !clicked?.contains(e) && !e.closest(NOISE) && (own(e) || e.matches('img,canvas,iframe,video,input,select,textarea,table')));
    if (o.do === 'gone') return !fresh.length;
    // Aynı pencere başka yerden de açılabilir (müşteri kartı > sipariş > müşteri kartı). İmza kayda değil düzene bakar.
    const pick = (sel) => fresh.filter((e) => e.matches(sel)).map((e) => norm(clean(e.innerText || e.getAttribute('aria-label'))).replace(/\d+/g, '#')).slice(0, 80);
    const shape = [...pick('th,th *,[role=columnheader]'), '|', ...pick('label,dt,legend,[class*=label i]'), '|', ...pick('button,[role=button],[role=tab],[role=menuitem]')];
    const rows = [...document.querySelectorAll('tbody tr,[role=row]')].filter((r) => here(r) && !r.closest('thead') && r.querySelectorAll('td,[role=gridcell],[role=cell]').length > 1).length;
    const text = shape.length > 2 ? '' : pick('*').slice(0, 20).join(' ');
    return { fresh: fresh.length, signature: `${shape.join(';')}|${rows > 0}|${text}`, url: location.href, opened: window.__lookoutOpened ?? null, changed: document.body.innerText !== window.__lookoutText };
  }

  if (o.do === 'close') {
    const el = [...document.querySelectorAll('.ant-modal-close,.ant-drawer-close,.btn-close,.p-dialog-header-close,.p-sidebar-close,[mat-dialog-close],[aria-label=Close i],[aria-label=Kapat i]')].filter(here).at(-1);
    el?.click();
    return !!el;
  }

  const TABLE = '.ant-table,[role=grid],[role=treegrid],[role=table],table';
  const ROW = 'tbody tr,[role=row],.ant-table-tbody-virtual .ant-table-row';
  const CELL = 'td,[role=gridcell],[role=cell],.ant-table-cell';
  const CONTROL = 'a,button,input,select,label,summary,[role=button],[role=checkbox],[role=switch],[role=menuitem]';
  const DETAIL = ['detay', 'detayi', 'detaylar', 'detaylari', 'detayli', 'ayrinti', 'ayrintilar', 'ayrintilari', 'ayrintili', 'görüntüle', 'incele', 'göster', 'gör', 'geçmiş', 'geçmişi', 'hareketler', 'hareketleri', 'kalemler', 'kalemleri', 'detail', 'details', 'view', 'show', 'history', 'eye', 'visibility'];
  // Tek başına yazılırsa pencere açar, başka kelimeyle işlem olabilir: "Aç" ile "Talep aç" gibi.
  const ALONE = ['aç', 'open', 'info', 'bilgi', 'more', 'devami', 'genişlet', 'expand'];
  const RISKY = ['sil', 'kaydet', 'onayla', 'onay', 'reddet', 'red', 'gönder', 'öde', 'iptal', 'güncelle', 'düzenle', 'oluştur', 'ekle', 'yeni', 'temizle', 'kapat', 'başlat', 'durdur', 'çaliştir', 'aktar', 'indir', 'yazdir', 'kilitle', 'sifirla', 'kopyala', 'paylaş', 'taşi', 'çikar', 'çikiş', 'kabul', 'aktifleştir', 'pasifleştir', 'gizle', 'şifre', 'şifreyi', 'parola', 'parolayi',
    'delete', 'remove', 'save', 'approve', 'reject', 'submit', 'send', 'pay', 'cancel', 'update', 'edit', 'create', 'add', 'new', 'clear', 'close', 'start', 'stop', 'run', 'export', 'download', 'print', 'lock', 'reset', 'copy', 'share', 'move', 'accept', 'hide', 'logout', 'password'];
  const SITE = 'nav,aside,[role=navigation],[role=menubar],[role=banner],.ant-layout-header,.ant-layout-sider,.ant-menu';

  const icons = (e) => [e, ...e.querySelectorAll('i,span,svg,use')].flatMap((i) => [
    i.getAttribute('data-icon') ?? '',
    /(^|[\s_-])(eye|visibility|info-circle|circle-info)(?!-?(slash|off|invisible|closed))(?![a-z])/i.test(cls(i)) || /^(visibility|info)(outlined|rounded)?icon$/i.test(i.getAttribute('data-testid') ?? '') ? 'eye' : '',
  ]).filter((x) => x && !/slash|off|invisible/.test(x));
  const spoken = (e) => clean(e.innerText || e.getAttribute('aria-label') || e.title || e.querySelector('[aria-label]')?.getAttribute('aria-label') || e.querySelector('title')?.textContent);
  const wordsOf = (s) => norm(s).split(/[^\p{L}]+/u).filter(Boolean);

  const kindOf = (e, row) => {
    if (e.matches('input,select,textarea,[role=combobox],[role=option],[role=treeitem],:disabled,[aria-disabled=true]') || e.closest('[role=combobox],[role=listbox],[role=columnheader],thead')) return null;
    if (!o.level) {
      const top = e.closest('header')?.getBoundingClientRect();
      if (e.closest(SITE) || (top && top.top < 10 && top.width > innerWidth * 0.6)) return null;
    }
    const href = e.matches('a') ? e.getAttribute('href') : null;
    if (href && !/^(#[^/]*|javascript:.*)$/i.test(href)) return null; // gerçek bağlantı ekran olarak gezilir
    const said = wordsOf([spoken(e), e.title, e.getAttribute('aria-label')].filter(Boolean).join(' '));
    if (said.some((w) => RISKY.includes(w))) return null;
    const popup = e.getAttribute('aria-haspopup');
    if (e.matches('[role=tab]')) return o.level && e.getAttribute('aria-selected') !== 'true' ? 'tab' : null;
    // Tarih seçici, şifre gözü gibi alanın kendi düğmesi.
    if (e.parentElement?.querySelector(':scope > input,:scope > div > input') || /^(listbox|tree|grid)$/.test(popup ?? '')) return null;
    if (popup === 'menu' || popup === 'true' || e.matches('.ant-dropdown-trigger,.dropdown-toggle')) return row || o.level || said.some((w) => /^(işlem|işlemler|diğer|actions?|more)$/.test(w)) ? 'menu' : null;
    if (e.matches('summary') ? !e.parentElement.open : e.getAttribute('aria-expanded') === 'false' && !e.matches('[role=menuitem]')) return 'expand';
    const words = [...said, ...icons(e).flatMap(wordsOf)];
    const extra = (o.words ?? []).some((w) => norm(spoken(e)).includes(norm(w)));
    return extra || popup === 'dialog' || words.some((w) => DETAIL.includes(w)) || (said.length === 1 && ALONE.includes(said[0])) ? 'button' : null;
  };

  // --- Gruplar: listedeki yüz "Detay" düğmesi tek iştir, yan yana duran ayrı kutulardakiler ayrı ---
  const groups = new Map();
  const put = (key, type, label, el) => {
    if (!groups.has(key)) groups.set(key, { type, key, label: label.slice(0, 40), els: [] });
    groups.get(key).els.push(el);
  };
  const tables = [];
  const tableNo = (e) => {
    const t = e.closest(TABLE);
    if (!tables.includes(t)) tables.push(t);
    return tables.indexOf(t);
  };
  const inRow = new Map();
  const loose = new Map();
  const taken = [];
  for (const e of document.querySelectorAll('button,a,summary,[role=button],[role=link],[role=menuitem],[role=tab],[aria-expanded=false],[aria-haspopup],.ant-dropdown-trigger,.dropdown-toggle,.dropdown-item,[onclick]')) {
    if (!here(e) || taken.some((t) => t.contains(e))) continue;
    const row = e.closest(ROW);
    const type = kindOf(e, row);
    if (!type) continue;
    taken.push(e);
    if (taken.length > 800) break;
    if (row && row.closest(TABLE)) {
      const n = inRow.get(row) ?? 0;
      inRow.set(row, n + 1);
      const cell = e.closest(CELL);
      put(`t${tableNo(row)}|${cell ? [...cell.parentElement.children].indexOf(cell) : '-'}|${n}|${type}`, type, spoken(e) || 'Detay', e);
    } else {
      let chain = type;
      for (let p = e; p && p !== document.body; p = p.parentElement) chain += '>' + p.tagName;
      if (!loose.has(chain)) loose.set(chain, []);
      loose.get(chain).push([e, type]);
    }
  }
  let chainNo = 0;
  for (const list of loose.values()) {
    const names = new Set(list.map(([e]) => spoken(e).replace(/\d+/g, '#')));
    list.forEach(([e, type], i) => {
      const name = spoken(e);
      const box = e.closest('section,article,fieldset,[class*=card i],[class*=panel i]');
      const head = list.length > 1 && names.size === 1 && list.length <= 8 ? clean(box?.querySelector('h1,h2,h3,h4,h5,h6,legend,[class*=title i]')?.innerText) : '';
      const key = list.length <= 8 ? i : names.size <= 8 ? name.replace(/\d+/g, '#') : 'ilk';
      put(`g${chainNo}|${key}`, type, `${name || 'Detay'}${head && head !== name ? ` (${head.slice(0, 24)})` : ''}`, e);
    });
    chainNo++;
  }
  // Düğmesi olmayan listede satırın kendisi açılır. Dinleyici çerçeveye göre başka yerde durur.
  const listens = (e) => {
    const react = e[Object.keys(e).find((k) => k.startsWith('__reactProps$'))];
    return react?.onClick || react?.onDoubleClick || e.__zone_symbol__clickfalse || e.__zone_symbol__dblclickfalse || e._vei?.onClick || e._vei?.onDblclick || e.onclick || e.ondblclick;
  };
  for (const r of document.querySelectorAll(ROW)) {
    if (!here(r) || r.closest('thead') || !r.closest(TABLE)) continue;
    const cells = [...r.children].filter((c) => c.matches(CELL));
    const cell = cells.find((c) => visible(c) && !c.querySelector(CONTROL) && c.textContent.trim());
    if (cells.length < 2 || !cell || !(listens(r) || listens(cell) || getComputedStyle(r).cursor === 'pointer')) continue;
    put(`t${tableNo(r)}|satir`, 'row', 'Satır', cell);
  }

  if (o.do === 'list') return [...groups.values()].slice(0, 60).map(({ els, ...g }) => ({ ...g, count: els.length }));

  // --- Açma ---
  const { step } = o;
  let el = groups.get(step.key)?.els[step.nth ?? 0];
  if (step.type === 'base-tab') {
    const name = (t) => clean(t.innerText || t.getAttribute('aria-label')).slice(0, 40);
    const path = (t) => {
      const out = [name(t)];
      for (let p = t.closest('[role=tabpanel]'); p; p = p.parentElement?.closest('[role=tabpanel]')) {
        const owner = document.getElementById(p.getAttribute('aria-labelledby') ?? '');
        if (owner) out.unshift(name(owner));
      }
      return out.join(' / ');
    };
    el = [...document.querySelectorAll('[role=tab]')].find((t) => visible(t) && path(t) === step.key);
  }
  if (!el) return null;
  window.__lookoutOpened = null;
  if (!window.__lookoutOpen) {
    // Yeni pencere açılmaz, adresi not edilir; o ekran listeden gezilir.
    window.__lookoutOpen = window.open;
    window.open = (u) => {
      window.__lookoutOpened = u ? new URL(u, location.href).href : '';
      return { focus() {}, blur() {}, close() {}, postMessage() {}, addEventListener() {}, closed: false, location: {}, document: { write() {}, close() {}, open() {} } };
    };
  }
  el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  levels.splice(o.level, Infinity, snapshot());
  window.__lookoutOld = levels.at(-1);
  window.__lookoutText = document.body.innerText;
  window.__lookoutEl = el;
  const before = location.href; // tıklama adresi hemen değiştirebilir
  const fire = (type) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
  if (step.type === 'menu') ['pointerover', 'mouseover', 'mouseenter'].forEach(fire);
  if (step.dbl) { el.click(); el.click(); fire('dblclick'); } else el.click();
  return { url: before };
}
