// Bu dosyadaki fonksiyonlar metne çevrilip taranan sayfanın içinde çalışır.
// Bu yüzden dışarıdan hiçbir değişkene erişemezler.

/** Sayfa hâlâ yükleniyor mu? Görünür spinner/iskelet varsa kısa bir tarif döner. */
export function busyIndicator(extraSelector) {
  const known =
    '[aria-busy=true],.ant-spin-spinning,.p-progress-spinner,.p-datatable-loading-overlay,mat-spinner,' +
    '.mat-mdc-progress-spinner,.MuiCircularProgress-root,.MuiSkeleton-root,.ant-skeleton-active,.spinner-border,' +
    '.spinner-grow,.dx-loadpanel-content,.dx-loadindicator,.ag-overlay-loading-center,.k-loading-mask,.blockUI';
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  };
  const label = (el) => el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
  for (const el of document.querySelectorAll(known + (extraSelector ? ',' + extraSelector : ''))) {
    if (el !== document.body && el !== document.documentElement && visible(el)) return label(el);
  }
  // Tanınmayan kütüphaneler: sınıf adından anla. İçi dolu sarmalayıcılar (loading-wrapper gibi) sayılmaz.
  const guess = /(^|[-_ ])(spinner|skeleton|loader|loading|yukleniyor)([-_ ]|$)/i;
  for (const el of document.querySelectorAll('[class*=spinner i],[class*=skeleton i],[class*=loader i],[class*=loading i],[class*=yukleniyor i]')) {
    if (el === document.body || el === document.documentElement || typeof el.className !== 'string') continue;
    // İçinde tablo ya da alan varsa gösterge değil, onu saran kutudur (ant-spin-nested-loading her tabloda durur).
    if (guess.test(el.className) && !/nested-loading/.test(el.className) && el.textContent.trim().length < 40 && !el.querySelector('table,[role=grid],[role=table],form,input') && visible(el)) return label(el);
  }
  return null;
}

/** Giriş ekranında mıyız? */
export function hasPasswordField() {
  return [...document.querySelectorAll('input[type=password]')].some((el) => el.checkVisibility());
}

/** Ekranı ölçer, bulguları ve ekranın "stil imzasını" döner. */
export async function pageChecks(o) {
  const findings = [];
  const marked = [];
  let evidenceScroll = null;

  // Detay penceresi açıkken arkada kalan ekran ikinci kez ölçülmez.
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return !window.__lookoutOld?.has(el) && r.width >= 1 && r.height >= 1 && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  };
  const text = (el) => (el.innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();
  const describe = (el) => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 3) : [];
    let s = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + cls.map((c) => '.' + c).join('');
    const t = text(el).slice(0, 40);
    if (t) s += ` "${t}"`;
    // Angular/web component etiketi, kaynak dosyayı bulmayı kolaylaştırır.
    for (let p = el; p; p = p.parentElement) if (p.tagName.includes('-')) return `${s} (${p.tagName.toLowerCase()})`;
    return s;
  };
  const add = (kind, detail, el, extra = {}) => {
    findings.push({ kind, detail, el: el ? describe(el) : null, ...extra });
    if (el) marked.push(el);
  };
  const settle = () =>
    Promise.race([
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 60)))),
      new Promise((r) => setTimeout(r, 250)),
    ]);

  // --- Renk ---
  const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const colorCache = new Map();
  const rgba = (css) => {
    if (!colorCache.has(css)) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      colorCache.set(css, [r, g, b, a / 255]);
    }
    return colorCache.get(css);
  };
  const luminance = ([r, g, b]) => {
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };

  // --- Tablolar ---
  // Ant Design'ın sanal tablosu satırları rol yazmadan div olarak çizer.
  const ROW = 'tr,[role=row],.ant-table-tbody-virtual .ant-table-row';
  const CELL = 'td,th,[role=gridcell],[role=cell],[role=rowheader],.ant-table-tbody-virtual .ant-table-cell';
  const isHeaderCell = (c) => c.matches('thead *') || !c.closest('tr,[role=row]')?.querySelector('td,[role=gridcell],[role=cell]');
  const headerRoot = (c) => {
    const thead = c.closest('thead');
    if (thead) return thead;
    const group = c.closest('[role=rowgroup]');
    if (group && !group.querySelector('td,[role=gridcell],[role=cell]')) return group;
    return c.closest('tr,[role=row]') ?? c.parentElement;
  };
  const roots = new Set();
  for (const c of document.querySelectorAll('th,[role=columnheader],.dx-header-row>td')) {
    if (visible(c) && (c.matches('.dx-header-row>td') || isHeaderCell(c))) roots.add(headerRoot(c));
  }
  const span = (c) => c.colSpan > 1 ? c.colSpan : Number(c.getAttribute('aria-colspan') ?? 1);
  const byLeft = (a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left;

  const leafHeaders = (root) => {
    const cells = [...root.querySelectorAll('th,td,[role=columnheader]')].filter((c) => visible(c) && span(c) <= 1).sort(byLeft);
    // Filtre satırı gibi aynı kolona denk gelen ikinci başlık satırını ele.
    return cells.filter((c, i) => {
      if (!i) return true;
      const a = cells[i - 1].getBoundingClientRect();
      const b = c.getBoundingClientRect();
      return Math.abs(a.left - b.left) > 1 || Math.abs(a.width - b.width) > 1;
    });
  };
  const rowCells = (row, scope) => {
    const idx = row.getAttribute('aria-rowindex') ?? row.getAttribute('row-index');
    const attr = row.hasAttribute('aria-rowindex') ? 'aria-rowindex' : 'row-index';
    const parts = idx ? [...scope.querySelectorAll(`[${attr}="${CSS.escape(idx)}"]`)] : [row];
    return parts.flatMap((p) => [...p.children].flatMap((c) => (c.matches(CELL) ? [c] : [...c.querySelectorAll(':scope > [role=gridcell], :scope > [role=cell]')]))).filter(visible).sort(byLeft);
  };
  const bodyRowsIn = (scope) =>
    [...scope.querySelectorAll(ROW)].filter(
      (r) => visible(r) && ![...roots].some((h) => h.contains(r) || r.contains(h)) && !r.closest('tfoot') && r.querySelector(CELL),
    );

  const findGrid = (root) => {
    const own = root.closest('table,[role=grid],[role=treegrid],[role=table]');
    const heads = leafHeaders(root);
    if (heads.length < 2) return null;
    let scope = own ?? root.parentElement;
    for (let i = 0; scope && i < 7; i++, scope = scope.parentElement) {
      if (scope === document.documentElement) break;
      if (i > 0 && [...roots].some((h) => h !== root && scope.contains(h))) break;
      const rows = bodyRowsIn(scope);
      const isOwn = own?.contains(rows[0] ?? null);
      const data = rows.filter((r) => {
        const n = rowCells(r, scope).length;
        return n >= 2 && (isOwn || Math.abs(n - heads.length) <= 1);
      });
      if (data.length) return { root, heads, scope, rows: data };
      if (rows.length && isOwn) break; // tek hücreli "kayıt yok" satırı
    }
    return { root, heads, scope: own ?? root.parentElement, rows: [] };
  };

  const measure = (g) => {
    let heads = leafHeaders(g.root);
    for (const row of bodyRowsIn(g.scope).slice(0, 40)) {
      const cells = rowCells(row, g.scope);
      if (cells.some((c) => span(c) > 1)) continue;
      const last = heads.at(-1);
      if (heads.length === cells.length + 1 && last && last.getBoundingClientRect().width <= 24) heads = heads.slice(0, -1);
      if (cells.length !== heads.length) continue;
      let worst = { px: 0, col: null };
      heads.forEach((h, i) => {
        const px = Math.abs(h.getBoundingClientRect().left - cells[i].getBoundingClientRect().left);
        if (px > worst.px) worst = { px: Math.round(px), col: h };
      });
      return worst;
    }
    return null;
  };
  const headRect = (g) => {
    const rs = leafHeaders(g.root).map((h) => h.getBoundingClientRect());
    return rs.length ? { top: Math.min(...rs.map((r) => r.top)), bottom: Math.max(...rs.map((r) => r.bottom)) } : { top: -1e6, bottom: -1e6 };
  };
  const scrollerOf = (el, axis) => {
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const s = getComputedStyle(p);
      const mode = axis === 'y' ? s.overflowY : s.overflowX;
      const room = axis === 'y' ? p.scrollHeight - p.clientHeight : p.scrollWidth - p.clientWidth;
      if (/auto|scroll|overlay/.test(mode) && room > 8 && p !== document.body) return p;
    }
    const d = document.scrollingElement;
    const room = axis === 'y' ? d.scrollHeight - innerHeight : d.scrollWidth - innerWidth;
    return room > 8 ? d : null;
  };
  const colName = (h) => (h && text(h)) || 'adsız kolon';

  const stickyIsTransparent = (cell) => {
    let el = cell;
    for (let i = 0; el && i < 6; i++, el = el.parentElement) {
      const s = getComputedStyle(el);
      if (s.backgroundImage !== 'none' || rgba(s.backgroundColor)[3] > 0.85) return false;
      if (s.position === 'sticky' || s.position === 'fixed') return s.backdropFilter === 'none';
    }
    return false; // sabitleyen öğe bulunamadı, karar verme
  };

  const testGrid = async (g) => {
    const before = measure(g);
    let misaligned = false;
    if (before && before.px > 3) {
      misaligned = true;
      add('header_misalign', `"${colName(before.col)}" başlığı kolonundan ${before.px} px kaymış`, before.col, { px: before.px });
    }

    const v = scrollerOf(g.rows[0], 'y');
    if (v) {
      const doc = v === document.scrollingElement;
      const start = v.scrollTop;
      const max = v.scrollHeight - (doc ? innerHeight : v.clientHeight);
      const viewTop = () => (doc ? 0 : v.getBoundingClientRect().top + v.clientTop);
      const viewH = doc ? innerHeight : v.clientHeight;
      const inside = doc || v.contains(g.root);
      v.scrollTo({ top: 0, behavior: 'instant' });
      await settle();
      const h0 = headRect(g);
      const offset = inside ? h0.top - viewTop() : 0;
      const p1 = Math.min(max, Math.max(offset + 120, 300));
      const p2 = Math.min(max, p1 + 333);
      const goto = async (y) => (v.scrollTo({ top: y, behavior: 'instant' }), await settle());
      const bodyBottom = () => Math.max(...bodyRowsIn(g.scope).map((r) => r.getBoundingClientRect().bottom), -1e6);
      const keepScroll = (y) => (evidenceScroll ??= { el: v, top: y, left: 0 });

      await goto(p1);
      const h1 = headRect(g);
      const after = measure(g);
      if (!misaligned && after && after.px > 3) {
        misaligned = true;
        keepScroll(p1);
        add('header_misalign', `Aşağı kaydırınca "${colName(after.col)}" başlığı kolonundan ${after.px} px kayıyor`, after.col, { px: after.px });
      }

      const passed = !inside || p1 > offset + 10;
      const moreRows = bodyBottom() > h1.bottom + 60 && bodyBottom() > viewTop() + 60;
      if (passed && moreRows) {
        const shown = h1.bottom > viewTop() + 4;
        const moved = h0.top - h1.top;
        if (inside && !shown && moved > 2 && Math.abs(moved - p1) > 8) {
          // Başlık satırlardan farklı hızla gidiyor: script'le taşınan başlık yanlış hesaplanıyor.
          keepScroll(p1);
          add('header_drift', `Kaydırırken başlık yerinde durmuyor, ${p1} px inince ${Math.round(moved)} px kaçıyor`, g.root, { px: Math.round(moved) });
        } else if (inside && !shown) {
          const tableH = bodyRowsIn(g.scope).reduce((n, r) => n + r.getBoundingClientRect().height, 0);
          const ownBox = !doc && v.scrollHeight - tableH < 140;
          if (ownBox || tableH > viewH * 1.5) {
            keepScroll(p1);
            add('header_lost', ownBox ? 'Liste kendi kutusunda kayıyor ama başlık yukarıda kalıp kayboluyor' : 'Uzun listede aşağı inince kolon başlıkları görünmüyor', g.root.closest('table') ?? g.root, { ownBox });
          }
        } else if (shown) {
          const covered = leafHeaders(g.root).slice(0, 6).map((h) => {
            const r = h.getBoundingClientRect();
            const x = r.left + r.width / 2;
            const hit = [0.3, 0.5].map((k) => [r.top + r.height * k]).filter(([y]) => x > 0 && x < innerWidth && y > 0 && y < innerHeight).map(([y]) => document.elementFromPoint(x, y));
            return hit.find((e) => e && !g.root.contains(e) && !e.contains(h));
          });
          const cover = covered.filter(Boolean);
          if (cover.length && cover.length >= covered.length / 2) {
            keepScroll(p1);
            add('header_covered', `Kaydırınca başlığın üstüne ${describe(cover[0])} biniyor`, g.root);
          }
          const first = leafHeaders(g.root)[0];
          if (inside && first && stickyIsTransparent(first)) {
            keepScroll(p1);
            add('header_transparent', 'Sabit başlığın zemini saydam, satırlar altından görünüyor', g.root);
          }
          if (inside ? p2 - p1 > 30 : true) {
            await goto(p2);
            const h2 = headRect(g);
            const drift = inside ? Math.abs(h2.top - h1.top) : Math.abs(h1.top - h0.top);
            if (drift > 2 && bodyBottom() > h2.bottom + 60) {
              keepScroll(p2);
              add('header_drift', `Kaydırırken başlık yerinde durmuyor, ${Math.round(drift)} px oynuyor`, g.root, { px: Math.round(drift) });
            }
          }
        }
      }
      await goto(start);
    }

    const hs = scrollerOf(g.rows[0], 'x');
    if (hs && hs !== document.scrollingElement && !misaligned) {
      const start = hs.scrollLeft;
      hs.scrollTo({ left: Math.min(150, hs.scrollWidth - hs.clientWidth), behavior: 'instant' });
      await settle();
      const m = measure(g);
      if (m && m.px > 3) {
        evidenceScroll ??= { el: hs, top: hs.scrollTop, left: hs.scrollLeft };
        add('header_hscroll', `Sağa kaydırınca başlık gövdeyle gitmiyor, "${colName(m.col)}" ${m.px} px geride`, m.col, { px: m.px });
      }
      hs.scrollTo({ left: start, behavior: 'instant' });
      await settle();
    }
  };

  const grids = [...roots].filter((r) => r.isConnected).map(findGrid).filter(Boolean).slice(0, 5);
  for (const g of grids) if (g.rows.length) await testGrid(g);

  // --- Taşma ---
  const docEl = document.documentElement;
  const clipX = (el) => /hidden|clip/.test(getComputedStyle(el).overflowX);
  const overflow = docEl.scrollWidth - docEl.clientWidth;
  if (overflow > 2 && !clipX(docEl) && !clipX(document.body)) {
    let worst = null;
    for (const el of document.body.querySelectorAll('*')) {
      const right = el.getBoundingClientRect().right;
      if (right > docEl.clientWidth + 2 && (!worst || right >= worst.right) && !scrollsInside(el)) worst = { el, right };
    }
    add('overflow_x', `Sayfa yatayda ${overflow} px taşıyor`, worst?.el, { px: overflow });
  }
  function scrollsInside(el) {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return true;
    return false;
  }

  // --- Bozuk metin ---
  const JUNK_WHOLE = /^(undefined|null|NaN|Invalid Date)$/;
  const JUNK_PART = /\[object Object\]|\bInvalid Date\b|(^|[\s:(])(undefined|NaN)($|[\s.,)%₺])|\{\{\s*[\w.]+\s*\}\}/;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const junk = [];
  for (let n = walker.nextNode(), i = 0; n && i < 8000 && junk.length < 3; n = walker.nextNode(), i++) {
    const t = n.nodeValue.trim();
    if (!t || t.length > 300 || !(JUNK_WHOLE.test(t) || JUNK_PART.test(t))) continue;
    const p = n.parentElement;
    if (p && !p.closest('script,style,noscript,pre,code,textarea,[contenteditable=true]') && visible(p)) junk.push([t.slice(0, 60), p]);
  }
  if (junk.length) add('junk_text', `Ekranda ham değer görünüyor: ${junk.map(([t]) => `"${t}"`).join(', ')}`, junk[0][1]);

  // --- Çevrilmemiş anahtar ---
  const KEY = /^[a-z][a-z0-9_-]*(\.[a-z_][a-z0-9_-]*)+$/i;
  const NOT_KEY = /\.(com|net|org|tr|io|gov|edu|pdf|xlsx?|docx?|csv|png|jpe?g|svg|zip|json|xml|txt|js|ts|html?)$/i;
  const keys = [...document.querySelectorAll('h1,h2,h3,h4,button,label,th,legend,[role=tab],[role=menuitem],[role=columnheader],nav a,aside a')]
    .filter((el) => KEY.test(text(el)) && !NOT_KEY.test(text(el)) && visible(el));
  if (keys.length) add('raw_i18n', `Çevrilmemiş metin anahtarı: ${[...new Set(keys.map(text))].slice(0, 4).join(', ')}`, keys[0]);

  // --- Resim ---
  const broken = [...document.images].filter((i) => i.complete && !i.naturalWidth && i.getAttribute('src') && i.checkVisibility());
  if (broken.length) add('broken_image', `${broken.length} resim yüklenmiyor: ${broken[0].getAttribute('src').slice(0, 80)}`, broken[0]);

  // --- Kesik metin, okunmayan metin, üstü örtülen düğme ---
  const isDisabled = (el) => el.matches(':disabled,[aria-disabled=true],.disabled') || !!el.closest('[aria-disabled=true],fieldset:disabled');
  const clippedAway = (el, x, y) => {
    for (let p = el.parentElement; p && p !== docEl; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      const r = p.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) return true;
    }
    return false;
  };
  const clipped = [];
  const faint = [];
  for (const el of document.querySelectorAll('button,th,label,h1,h2,h3,[role=tab],[role=button],[role=columnheader],a[class*=btn],a[class*=button]')) {
    const t = text(el);
    if (!t || !visible(el)) continue;
    const s = getComputedStyle(el);
    if (/hidden|clip/.test(s.overflowX) && s.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 3 && !el.querySelector('*')) clipped.push(el);
    if (isDisabled(el)) continue;
    const fg = rgba(s.color);
    let bg = null;
    for (let p = el; p; p = p.parentElement) {
      const ps = getComputedStyle(p);
      if (ps.backgroundImage !== 'none' || Number(ps.opacity) < 1) { bg = undefined; break; }
      const c = rgba(ps.backgroundColor);
      if (c[3] > 0.95) { bg = c; break; }
      if (c[3] > 0.05) { bg = undefined; break; }
    }
    if (bg === undefined) continue;
    const l1 = luminance(fg);
    const l2 = luminance(bg ?? [255, 255, 255]);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    if (ratio < 2.2 && fg[3] > 0.05) faint.push([el, ratio]);
  }
  if (clipped.length) add('clipped_text', `${clipped.length} yerde yazı kesiliyor: "${text(clipped[0]).slice(0, 50)}"`, clipped[0]);
  if (faint.length) add('low_contrast', `Yazı zemine çok yakın renkte, okunmuyor: "${text(faint[0][0]).slice(0, 40)}" (kontrast ${faint[0][1].toFixed(1)})`, faint[0][0]);

  const covered = [];
  for (const el of document.querySelectorAll('button,input:not([type=hidden]),select,textarea,a[href],[role=button]')) {
    if (covered.length >= 3 || !visible(el) || el.closest('td,[role=gridcell],[role=cell],[aria-hidden=true]') || getComputedStyle(el).pointerEvents === 'none') continue;
    const r = el.getClientRects()[0];
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (r.width < 6 || r.height < 6 || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight || clippedAway(el, x, y)) continue;
    const top = document.elementFromPoint(x, y);
    if (!top || el.contains(top) || top.contains(el) || top.closest('label')?.control === el) continue;
    // Aynı bileşenin parçaları (kutu içindeki ikon, özel seçim kutusu) örtme sayılmaz.
    if (el.matches('input,select,textarea') && (el.parentElement.contains(top) || el.parentElement.parentElement?.contains(top))) continue;
    covered.push([el, top]);
  }
  if (covered.length) add('covered_control', `"${text(covered[0][0]).slice(0, 40) || covered[0][0].tagName.toLowerCase()}" tıklanamıyor, üstünü ${describe(covered[0][1])} örtüyor`, covered[0][0]);

  // --- Ekranlar arası tutarlılık için imza ---
  const most = (list) => {
    const n = new Map();
    for (const v of list) n.set(v, (n.get(v) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  };
  const px = (v) => Math.round(parseFloat(v) || 0);
  const css = (el) => getComputedStyle(el);
  const filled = [...document.querySelectorAll('main button,main [role=button],button,[type=submit]')].filter((b) => text(b) && visible(b) && !isDisabled(b) && !b.closest('nav,header,aside,[role=tablist],td') && rgba(css(b).backgroundColor)[3] > 0.9 && luminance(rgba(css(b).backgroundColor)) < 0.6);
  const cells = grids.flatMap((g) => g.rows.slice(0, 5).flatMap((r) => [...r.querySelectorAll('td,[role=gridcell],[role=cell]')])).slice(0, 150);
  const DATES = [
    [/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/, 'ham'],
    [/^\d{2}\.\d{2}\.\d{4}/, 'gg.aa.yyyy'],
    [/^\d{2}\/\d{2}\/\d{4}/, 'gg/aa/yyyy'],
    [/^\d{4}-\d{2}-\d{2}/, 'yyyy-aa-gg'],
    [/^\d{2}-\d{2}-\d{4}/, 'gg-aa-yyyy'],
  ];
  const dateCells = cells.map((c) => [c, DATES.find(([re]) => re.test(text(c)))?.[1]]).filter(([, f]) => f);
  const raw = dateCells.find(([, f]) => f === 'ham');
  if (raw) add('raw_date', `Tarih ham biçimde görünüyor: "${text(raw[0]).slice(0, 30)}"`, raw[0]);
  const heading = [...document.querySelectorAll('h1,h2')].find((h) => visible(h) && !h.closest('nav,header,aside'));
  const headCell = grids[0]?.heads.find((h) => text(h));
  const style = {
    baslik: heading && `${px(css(heading).fontSize)}px/${css(heading).fontWeight}`,
    birincil_dugme: most(filled.map((b) => `zemin ${css(b).backgroundColor}, köşe ${px(css(b).borderRadius)}px, yazı ${px(css(b).fontSize)}px`)),
    tablo_basligi: headCell && `zemin ${css(headCell).backgroundColor}, yazı ${px(css(headCell).fontSize)}px/${css(headCell).fontWeight}`,
    tablo_hucresi: most(cells.map((c) => `${px(css(c).fontSize)}px`)),
    tarih_bicimi: most(dateCells.map(([, f]) => f).filter((f) => f !== 'ham')),
  };

  const EMPTY = /(kay[ıi]t|veri|sonuç|data)\s+(bulunamad[ıi]|bulunmuyor|yok|mevcut değil)|no (data|records?|results?|rows)\b|nothing to show/i;
  const emptyText = [...document.querySelectorAll('td,p,span,div,h2,h3,h4')].some((el) => el.childElementCount <= 1 && el.textContent.length < 120 && EMPTY.test(el.textContent) && visible(el));
  const custom = o.rowSelector ? [...document.querySelectorAll(o.rowSelector)].filter(visible).length : null;

  // Kanıt görüntüsü için sorunlu öğeleri işaretleyip kaydırma durumunu geri getirir.
  window.__lookoutKanit = async (on) => {
    for (const el of marked) {
      el.style.setProperty('outline', on ? '3px solid #e5002b' : '', on ? 'important' : '');
      el.style.setProperty('outline-offset', on ? '-2px' : '');
    }
    if (evidenceScroll) evidenceScroll.el.scrollTo({ top: on ? evidenceScroll.top : 0, left: on ? evidenceScroll.left : 0, behavior: 'instant' });
    else if (on) marked[0]?.scrollIntoView({ block: 'center', behavior: 'instant' });
    await settle();
  };

  const links = new Set();
  const rowLinks = new Set(); // tablo satırındaki bağlantı kayda gider, menüdeki ekrana
  for (const a of document.querySelectorAll('a[href]')) {
    if (a.origin === location.origin && !a.hasAttribute('download') && a.target !== '_blank') {
      const link = a.pathname + a.search + (a.hash.startsWith('#/') ? a.hash : '');
      links.add(link);
      if (a.closest('tbody tr,[role=row]')) rowLinks.add(link);
    }
    if (links.size >= 600) break;
  }
  return {
    findings,
    style,
    title: heading ? text(heading).slice(0, 80) : document.title.slice(0, 80),
    hasGrid: grids.length > 0 || custom !== null,
    rows: custom ?? (grids.length ? Math.max(...grids.map((g) => g.rows.length)) : null),
    emptyText,
    links: [...links],
    rowLinks: [...rowLinks],
  };
}

/** Henüz gezilmemiş sekmelerden birini açar, adını döner. En içteki sekme grubu önce gezilir. */
export function openNextTab(seen) {
  const lists = [...new Set([...document.querySelectorAll('[role=tab]')].map((t) => t.closest('[role=tablist]') ?? t.parentElement))];
  const name = (t) => (t.innerText || t.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const path = (t) => {
    const out = [name(t)];
    for (let p = t.closest('[role=tabpanel]'); p; p = p.parentElement?.closest('[role=tabpanel]')) {
      const owner = document.getElementById(p.getAttribute('aria-labelledby') ?? '');
      if (owner) out.unshift(name(owner));
    }
    return out.join(' / ');
  };
  const opened = [];
  for (const list of lists.reverse()) {
    for (const t of list.querySelectorAll('[role=tab]')) {
      if ((t.closest('[role=tablist]') ?? t.parentElement) !== list || !t.checkVisibility() || t.matches(':disabled,[aria-disabled=true]')) continue;
      const key = path(t);
      if (!key || seen.includes(key)) continue;
      if (t.getAttribute('aria-selected') === 'true') { opened.push(key); continue; }
      t.click();
      return { opened, tab: key };
    }
  }
  return { opened, tab: null };
}

/** Ayardaki adımı uygular. Veri değiştirebilecek düğmelere basmaz. */
export function runStep(step) {
  const target = step.click ?? step.dblclick;
  const label = (e) => (e.innerText || e.value || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
  const el = target.startsWith('text=')
    ? [...document.querySelectorAll('button,a,[role=button],[role=tab],input[type=submit],input[type=button]')].find((e) => label(e) === target.slice(5) && e.checkVisibility())
    : document.querySelector(target);
  if (!el) return `"${target}" bulunamadı`;
  const words = label(el).toLocaleLowerCase('tr').split(/[^\p{L}]+/u);
  const risky = ['sil', 'kaydet', 'onayla', 'reddet', 'gönder', 'öde', 'iptal', 'güncelle', 'oluştur', 'delete', 'remove', 'save', 'approve', 'reject', 'submit', 'send', 'pay'];
  const hit = words.find((w) => risky.includes(w));
  if (hit) return `"${label(el).slice(0, 40)}" düğmesine basılmadı: veri değiştirebilir`;
  el.click();
  if (step.dblclick) el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
  return null;
}
