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
    // Ant Design tıklayınca açılan balona da role=tooltip yazar; o ipucu değil, içinde alan olabilen bir penceredir.
    const NOISE = 'script,style,link,[role=tooltip]:not([class*=popover i],[class*=popover i] *),[class*=ripple i],[class*=wave i],[class*=tooltip i]';
    const clicked = window.__lookoutEl;
    const own = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim());
    const fresh = [...document.querySelectorAll('body *')].filter((e) => here(e) && !clicked?.contains(e) && !e.closest(NOISE) && (own(e) || e.matches('img,canvas,iframe,video,input,select,textarea,table')));
    if (o.do === 'gone') return !fresh.length;
    // Aynı pencere başka yerden de açılabilir (müşteri kartı > sipariş > müşteri kartı). İmza kayda değil düzene bakar.
    const pick = (sel) => fresh.filter((e) => e.matches(sel)).map((e) => norm(clean(e.innerText || e.getAttribute('aria-label'))).replace(/\d+/g, '#')).slice(0, 80);
    const shape = [...pick('th,th *,[role=columnheader]'), '|', ...pick('label,dt,legend,[class*=label i]'), '|', ...pick('button,[role=button],[role=tab],[role=menuitem]')];
    const rows = [...document.querySelectorAll('tbody tr,[role=row]')].filter((r) => here(r) && !r.closest('thead') && r.querySelectorAll('td,[role=gridcell],[role=cell]').length > 1).length;
    const text = shape.length > 2 ? '' : pick('*').slice(0, 20).join(' ');
    // Pencere: rolü ya da adı öyle diyen, yoksa sayfanın üstünde duran büyük kutu. Köşede çıkan bildirim pencere değildir.
    const POPUP = 'dialog,[role=dialog],[role=alertdialog],[aria-modal=true],[class*=modal i],[class*=drawer i],[class*=popup i],[class*=popover i],[class*=offcanvas i],[class*=dialog i]';
    const TOAST = '.ant-message,.ant-notification,[role=status],[role=alert],[class*=toast i],[class*=snackbar i],[class*=notif i]';
    const floats = (e) => {
      if (e.closest(TOAST)) return false;
      for (let p = e; p && p !== document.body; p = p.parentElement) {
        if (!here(p)) return false;
        if (p.matches(POPUP)) return true;
        const c = getComputedStyle(p);
        const r = p.getBoundingClientRect();
        if (/^(fixed|absolute)$/.test(c.position) && c.zIndex !== 'auto' && r.width * r.height > 30000) return true;
      }
      return false;
    };
    return { popup: fresh.slice(0, 200).some(floats), fresh: fresh.length, signature: `${shape.join(';')}|${rows > 0}|${text}`, url: location.href, opened: window.__lookoutOpened ?? null, changed: document.body.innerText !== window.__lookoutText };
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
  // Adı bunlardan biri olan düğmeye hiç basılmaz.
  const NEVER = ['sil', 'kaydet', 'onayla', 'onay', 'reddet', 'red', 'gönder', 'öde', 'iptal', 'temizle', 'kapat', 'başlat', 'durdur', 'çaliştir', 'aktar', 'indir', 'yükle', 'yazdir', 'kilitle', 'sifirla', 'kopyala', 'paylaş', 'taşi', 'çikar', 'kaldir', 'çikiş', 'giriş', 'kabul', 'aktifleştir', 'pasifleştir', 'gizle', 'şifre', 'şifreyi', 'parola', 'parolayi',
    'tamamla', 'tamam', 'evet', 'hayir', 'vazgeç', 'geri', 'ileri', 'önceki', 'sonraki', 'uygula', 'senkronize', 'yayinla', 'imzala', 'devret', 'birleştir',
    'delete', 'remove', 'save', 'approve', 'reject', 'submit', 'send', 'pay', 'cancel', 'clear', 'close', 'start', 'stop', 'run', 'export', 'import', 'upload', 'download', 'print', 'lock', 'unlock', 'reset', 'copy', 'share', 'move', 'accept', 'hide', 'login', 'logout', 'password',
    'ok', 'yes', 'no', 'back', 'next', 'prev', 'previous', 'apply', 'confirm', 'complete', 'publish', 'sync', 'execute', 'discard', 'undo', 'redo'];
  const BAD_ICON = ['trash', 'bin', 'garbage', 'çöp', 'cop', 'check', 'printer', 'clone', 'duplicate', 'times', 'xmark', 'cross', 'power', 'poweroff', 'refresh', 'reload', 'play', 'pause', 'ban', 'archive', 'excel', 'pdf', 'fullscreen'];
  // Popup açar ama kayıt ekler ya da değiştirir gibi de durur: istekleri denetlenerek basılır.
  const OPENS = ['düzenle', 'oluştur', 'ekle', 'yeni', 'güncelle', 'değiştir', 'edit', 'update', 'create', 'add', 'new', 'change'];
  // Alanın kendi parçaları: açılınca pencere değil seçenek listesi çıkar.
  const FIELD = 'label,[contenteditable=true],[role=checkbox],[role=radio],[role=switch],[role=slider],[role=option],[role=listbox],[role=combobox],[role=spinbutton],[role=tablist],[class*=pagination i],[class*=paginator i],[class*=breadcrumb i],.ant-select,.ant-picker,.ant-switch,.ant-radio-group,.ant-upload,.ant-segmented,.ant-steps,.ant-rate,.ant-slider,.ant-tree,.ant-tabs-nav,.ant-input-affix-wrapper,.MuiSelect-root,.MuiStepper-root,.p-dropdown,.react-select__control';
  const DATA_ROW = '.ag-row,.dx-data-row,.MuiDataGrid-row,.k-table-row,.e-row,.tabulator-row,.rdg-row';
  const SITE = 'nav,aside,[role=navigation],[role=menubar],[role=banner],.ant-layout-header,.ant-layout-sider,.ant-menu';

  const icons = (e) => [e, ...e.querySelectorAll('i,span,svg,use')].flatMap((i) => [
    i.getAttribute('data-icon') ?? '',
    /(^|[\s_-])(eye|visibility|info-circle|circle-info)(?!-?(slash|off|invisible|closed))(?![a-z])/i.test(cls(i)) || /^(visibility|info)(outlined|rounded)?icon$/i.test(i.getAttribute('data-testid') ?? '') ? 'eye' : '',
  ]).filter((x) => x && !/slash|off|invisible/.test(x));
  const spoken = (e) => clean(e.innerText || e.getAttribute('aria-label') || e.title || e.querySelector('[aria-label]')?.getAttribute('aria-label') || e.querySelector('title')?.textContent);
  const wordsOf = (s) => norm(s).split(/[^\p{L}]+/u).filter(Boolean);
  // Yazısı olmayan düğmenin ne yaptığını simgesinin adı söyler: fa-trash, DeleteIcon, lucide-trash-2.
  const iconWords = (e) => [e, ...e.querySelectorAll('i,span,svg,use,img')].slice(0, 12).flatMap((i) => {
    const src = i.getAttribute('src') ?? '';
    const raw = [...['data-icon', 'data-testid', 'aria-label', 'href', 'xlink:href', 'alt'].map((k) => i.getAttribute(k) ?? ''), src.startsWith('data:') ? '' : src.split('/').pop(), ...cls(i).split(/\s+/).filter((c) => /icon|^(fa|bi|lucide|pi|ri|mdi|ti|glyphicon|feather)-/i.test(c))];
    return wordsOf(raw.join(' ').replace(/([a-z])([A-Z])/g, '$1 $2'));
  });

  const kindOf = (e, row) => {
    if (e.matches('input,select,textarea,[role=combobox],[role=option],[role=treeitem],:disabled,[aria-disabled=true]') || e.closest('[role=combobox],[role=listbox],[role=columnheader],thead')) return null;
    if (!o.level) {
      const top = e.closest('header')?.getBoundingClientRect();
      if (e.closest(SITE) || (top && top.top < 10 && top.width > innerWidth * 0.6)) return null;
    }
    const href = e.matches('a') ? e.getAttribute('href') : null;
    if (href && !/^(#[^/]*|javascript:.*)$/i.test(href)) return null; // gerçek bağlantı ekran olarak gezilir
    const said = wordsOf([spoken(e), e.title, e.getAttribute('aria-label')].filter(Boolean).join(' '));
    const drawn = iconWords(e);
    if (said.some((w) => NEVER.includes(w)) || drawn.some((w) => (said.length ? /^(trash|delete|remove|bin|garbage)$/.test(w) : NEVER.includes(w) || BAD_ICON.includes(w)))) return null;
    const careful = said.some((w) => OPENS.includes(w));
    const popup = e.getAttribute('aria-haspopup');
    if (e.matches('[role=tab]')) return o.level && e.getAttribute('aria-selected') !== 'true' ? 'tab' : null;
    // Tarih seçici, şifre gözü gibi alanın kendi düğmesi.
    if (/^(listbox|tree|grid)$/.test(popup ?? '')) return null;
    if (e.parentElement?.querySelector(':scope > input,:scope > div > input') && !(o.wide && e.matches('button') && !e.closest(FIELD))) return null;
    if (popup === 'menu' || popup === 'true' || e.matches('.ant-dropdown-trigger,.dropdown-toggle')) return row || o.level || o.wide || said.some((w) => /^(işlem|işlemler|diğer|actions?|more)$/.test(w)) ? 'menu' : null;
    if (e.matches('summary') ? !e.parentElement.open : e.getAttribute('aria-expanded') === 'false' && !e.matches('[role=menuitem]')) return 'expand';
    const words = [...said, ...icons(e).flatMap(wordsOf)];
    const extra = (o.words ?? []).some((w) => norm(spoken(e)).includes(norm(w)));
    if (extra || (!careful && (popup === 'dialog' || words.some((w) => DETAIL.includes(w)) || (said.length === 1 && ALONE.includes(said[0]))))) return 'button';
    // Kalan her düğme popup açabilir. Pencerenin altındaki düğme ise onu kaydeder.
    if (!o.wide || e.closest(FIELD) || (!row && /^[\d\s.,]*$/.test(spoken(e)) && !drawn.length && !e.querySelector('svg,img,i'))) return null;
    if (o.level && ((e.type === 'submit' && e.form) || e.closest('footer,[class*=footer i]') || said.some((w) => /^(güncelle|update)$/.test(w)))) return null;
    return 'wide';
  };

  // --- Gruplar: listedeki yüz "Detay" düğmesi tek iştir, yan yana duran ayrı kutulardakiler ayrı ---
  const groups = new Map();
  const put = (key, type, label, el, wide) => {
    // Kayda göre değişen ad (1001, Müşteri 5) yerine kolonun başlığı yazılır; yol her gün aynı kalır.
    if (groups.has(key) && groups.get(key).wide && groups.get(key).label !== label.slice(0, 40)) groups.get(key).varies = true;
    if (!groups.has(key)) groups.set(key, { type, key, label: label.slice(0, 40), els: [], ...(wide && { wide }) });
    groups.get(key).els.push(el);
  };
  const headOf = (el) => {
    const cell = el.closest(CELL);
    const table = el.closest('.ant-table,.ag-root,[role=grid],[role=treegrid]') ?? el.closest(TABLE);
    return cell ? clean([...table.querySelectorAll('thead tr:last-child > *,[role=columnheader]')][[...cell.parentElement.children].indexOf(cell)]?.innerText) : '';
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
  const BUTTON = 'button,a,summary,[role=button],[role=link],[role=menuitem],[role=tab],[aria-expanded=false],[aria-haspopup],.ant-dropdown-trigger,.dropdown-toggle,.dropdown-item,[onclick]';
  const propsOf = (e) => e[Object.keys(e).find((k) => k.startsWith('__reactProps$'))];
  // Düğme olarak yazılmamış ama tıklanan yer: kart, hücredeki kayıt numarası, tek başına simge.
  const clickable = (e) => !e.ownerSVGElement && !e.matches(ROW) && (propsOf(e)?.onClick || (getComputedStyle(e).cursor === 'pointer' && getComputedStyle(e.parentElement).cursor !== 'pointer')) && !e.querySelector(`${BUTTON},input,select,textarea,table`);
  const rowsSeen = new Map();
  for (const e of document.querySelectorAll(o.wide ? 'body *' : BUTTON)) {
    if (!(e.matches(BUTTON) || clickable(e)) || !here(e) || taken.some((t) => t.contains(e))) continue;
    const row = e.closest(ROW);
    const found = kindOf(e, row);
    if (!found) continue;
    const wide = found === 'wide';
    const type = wide ? 'button' : found;
    if (wide && row) {
      const table = e.closest(TABLE);
      if (!rowsSeen.has(table)) rowsSeen.set(table, new Set());
      if (rowsSeen.get(table).add(row).size > 10) continue;
    }
    taken.push(e);
    if (taken.length > 1500) break;
    if (row && row.closest(TABLE)) {
      const n = inRow.get(row) ?? 0;
      inRow.set(row, n + 1);
      const cell = e.closest(CELL);
      put(`t${tableNo(row)}|${cell ? [...cell.parentElement.children].indexOf(cell) : '-'}|${n}|${type}`, type, spoken(e) || (wide ? 'Simge' : 'Detay'), e, wide);
    } else {
      let chain = type + (wide ? '+' : '');
      for (let p = e; p && p !== document.body; p = p.parentElement) chain += '>' + p.tagName;
      if (!loose.has(chain)) loose.set(chain, []);
      loose.get(chain).push([e, type, wide]);
    }
  }
  let chainNo = 0;
  for (const list of loose.values()) {
    const names = new Set(list.map(([e]) => spoken(e).replace(/\d+/g, '#')));
    list.forEach(([e, type, wide], i) => {
      const name = wide && !e.matches(BUTTON) ? clean(e.querySelector('h1,h2,h3,h4,h5,h6,[class*=title i]')?.innerText) || spoken(e).replace(/\d[\d.,]*/g, '#') : spoken(e);
      const box = e.closest('section,article,fieldset,[class*=card i],[class*=panel i]');
      const head = list.length > 1 && names.size === 1 && list.length <= 8 ? clean(box?.querySelector('h1,h2,h3,h4,h5,h6,legend,[class*=title i]')?.innerText) : '';
      const key = list.length <= 8 ? i : names.size <= 8 ? name.replace(/\d+/g, '#') : 'ilk';
      put(`g${chainNo}|${key}`, type, `${name || (wide ? 'Simge' : 'Detay')}${head && head !== name ? ` (${head.slice(0, 24)})` : ''}`, e, wide);
    });
    chainNo++;
  }
  // Düğmesi olmayan listede satırın kendisi açılır. Dinleyici çerçeveye göre başka yerde durur.
  const listens = (e) => {
    const react = propsOf(e);
    return react?.onClick || react?.onDoubleClick || e.__zone_symbol__clickfalse || e.__zone_symbol__dblclickfalse || e._vei?.onClick || e._vei?.onDblclick || e.onclick || e.ondblclick;
  };
  for (const r of document.querySelectorAll(ROW)) {
    if (!here(r) || r.closest('thead') || !r.closest(TABLE)) continue;
    const cells = [...r.children].filter((c) => c.matches(CELL));
    const cell = cells.find((c) => visible(c) && !c.querySelector(CONTROL) && c.textContent.trim());
    if (cells.length < 2 || !cell || !(r.matches(DATA_ROW) || listens(r) || listens(cell) || getComputedStyle(r).cursor === 'pointer')) continue;
    put(`t${tableNo(r)}|satir`, 'row', 'Satır', cell);
  }

  if (o.do === 'list') {
    const all = [...groups.values()].map(({ els, varies, ...g }) => ({ ...g, count: els.length, ...(g.wide && els[0].closest(ROW) && (varies || /\d/.test(g.label)) && { label: (headOf(els[0]) || 'Satır bağlantısı').slice(0, 40) }) }));
    // Adından detay olduğu belli olanlar önce gelir.
    return [...all.filter((g) => !g.wide).slice(0, 60), ...all.filter((g) => g.wide).slice(0, o.level ? 15 : 40)];
  }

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
  const fire = (type, Kind = MouseEvent) => el.dispatchEvent(new Kind(type, { bubbles: true, cancelable: true, view: window, button: 0, buttons: /down$/.test(type) ? 1 : 0, ...(Kind === PointerEvent && { pointerId: 1, pointerType: 'mouse', isPrimary: true }) }));
  // Bazı menüler tıklamayı değil, düğmeye basıldığı anı dinler.
  const press = () => {
    fire('pointerdown', PointerEvent); fire('mousedown'); fire('pointerup', PointerEvent); fire('mouseup');
    el.click ? el.click() : fire('click');
  };
  if (step.type === 'menu') ['pointerover', 'mouseover', 'mouseenter'].forEach((t) => fire(t));
  if (step.dbl) { press(); press(); fire('dblclick'); } else press();
  return { url: before };
}
