// Boşluk ve form yerleşimi ölçümü. page-checks.mjs gibi metne çevrilip sayfanın içinde çalışır,
// dışarıdan değişkene erişemez. Yalnız gözle de kusur sayılacak farkları yazar; beğeni Claude'a kalır.
export function layoutChecks() {
  const findings = [];
  const holes = [];
  const marked = [];
  const rect = (el) => el.getBoundingClientRect();
  const visible = (el) => {
    const r = rect(el);
    return !window.__lookoutOld?.has(el) && r.width >= 1 && r.height >= 1 && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  };
  const text = (el) => (el.innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();
  const most = (list) => {
    const n = new Map();
    for (const v of list) n.set(v, (n.get(v) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  };
  const tr = (n) => Math.round(n).toLocaleString('tr-TR');

  // --- İçerik bölgesi: menü ve üst çubuk dışında kalan alan ---
  const main = [...document.querySelectorAll('main,[role=main]')].find((m) => visible(m) && rect(m).width > innerWidth * 0.5);
  const root = main ?? document.body;
  const region = { left: Math.max(0, rect(root).left), right: Math.min(innerWidth, rect(root).right), top: Math.max(0, rect(root).top) };
  for (const s of document.querySelectorAll('nav,aside,[role=navigation],[class*=sidebar i],[class*=sidenav i],[class*=side-menu i],[class*=sider i]')) {
    const r = rect(s);
    if (!visible(s) || r.height < innerHeight * 0.5 || r.width > innerWidth * 0.4) continue;
    if (r.left < innerWidth * 0.1) region.left = Math.max(region.left, r.right);
    else if (r.right > innerWidth * 0.95) region.right = Math.min(region.right, r.left);
  }
  const width = region.right - region.left;
  if (width < 400) return { findings };

  // --- Form alanları ---
  const WIDGET = '.mat-mdc-text-field-wrapper,.mat-form-field-flex,.MuiInputBase-root,.ant-input-affix-wrapper,.ant-picker,.ant-select,.ant-input-number,.p-inputwrapper,.p-dropdown,.p-multiselect,.p-calendar,.p-select,.p-datepicker,.dx-texteditor,.k-input,.k-picker,.input-group,.el-input__wrapper,.v-field,.q-field__control,.select2-selection,.choices__inner,.ng-select-container';
  const INPUT = 'input:not([type=hidden],[type=checkbox],[type=radio],[type=button],[type=submit],[type=reset],[type=image],[type=range],[type=color],[type=file]),select,textarea';
  const inDataGrid = (el) => el.closest('[role=grid],[role=treegrid],[role=table],thead') || !!el.closest('table')?.querySelector('th');
  const boxOf = (el) => {
    let box = el.closest(WIDGET) ?? el;
    for (let p = box.parentElement, i = 0; p && i < 4; p = p.parentElement, i++) {
      if (rect(p).height > 72 || p.querySelectorAll(INPUT).length > 1) break;
      const s = getComputedStyle(p);
      if (parseFloat(s.borderTopWidth) > 0 && parseFloat(s.borderLeftWidth) > 0) box = p;
    }
    return box;
  };
  const nameOf = (el) => {
    const own = el.matches(INPUT) ? el : el.querySelector(INPUT) ?? el;
    const label = own.labels?.[0] ?? own.closest('label') ?? own.closest('.ant-form-item,.MuiFormControl-root,.form-group,.form-item')?.querySelector('label');
    const id = /^(_r_|:r|«r|rc_|rc-|react-|mui-|radix-)/.test(own.id) ? '' : own.id; // React'in ürettiği kimlik her açılışta değişir
    const firstText = label && [...label.childNodes].map((n) => n.textContent.trim()).find(Boolean);
    return (firstText || own.getAttribute('aria-label') || own.placeholder || own.name || id || 'adsız alan').replace(/[\s:*]+$/, '').slice(0, 40);
  };
  const fields = [];
  const taken = new Set();
  for (const el of root.querySelectorAll(`${INPUT},${WIDGET}`)) {
    if (el.closest('nav,aside,[aria-hidden=true]') || inDataGrid(el) || !visible(el)) continue;
    const box = boxOf(el);
    const r = rect(box);
    if (taken.has(box) || [...taken].some((t) => t.contains(box) || box.contains(t)) || r.width < 24 || r.height < 16) continue;
    taken.add(box);
    fields.push({ el: box, name: nameOf(el), multi: r.height > 64 || !!box.querySelector('textarea') || box.matches('textarea,select[multiple]'), left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height, mid: (r.top + r.bottom) / 2 });
  }

  const forms = Map.groupBy(fields, (f) => f.el.closest('form,fieldset,[role=dialog],dialog,[role=tabpanel],[role=group]') ?? root);
  for (const [form, list] of forms) {
    const rows = [];
    for (const f of [...list].sort((a, b) => a.top - b.top || a.left - b.left)) {
      const row = rows.at(-1);
      const near = row && (f.multi || row[0].multi ? Math.abs(f.top - row[0].top) < 24 : Math.abs(f.mid - row[0].mid) < Math.min(f.height, row[0].height) * 0.9);
      near ? row.push(f) : rows.push([f]);
    }
    rows.forEach((r) => r.sort((a, b) => a.left - b.left));
    const notes = [];
    const note = (f, s) => { notes.push(s); marked.push(f.el); };

    // Aynı satırda yan yana duran alanlar
    for (const row of rows) for (let i = 1; i < row.length; i++) {
      const [a, b] = [row[i - 1], row[i]];
      if (a.multi || b.multi || b.left < a.right - 2) continue;
      let common = a.el.parentElement;
      while (!common.contains(b.el)) common = common.parentElement;
      const cs = getComputedStyle(common);
      const oneRow = rect(common).height < 160 || /grid/.test(cs.display) || (/flex/.test(cs.display) && cs.flexWrap === 'wrap');
      if (!oneRow) continue; // birbirinden bağımsız iki sütun
      const off = Math.round(b.mid - a.mid);
      if (Math.abs(off) >= 4) note(b, `"${b.name}" yanındaki "${a.name}" alanından ${Math.abs(off)} px ${off > 0 ? 'aşağıda' : 'yukarıda'}`);
      else if (Math.abs(a.height - b.height) >= 5) note(b, `"${a.name}" ${Math.round(a.height)} px, yanındaki "${b.name}" ${Math.round(b.height)} px yüksek`);
    }

    // Alt alta duran alanların sol ve sağ kenarı
    const firsts = rows.map((r) => r[0]);
    if (rows.length >= 3) {
      const [edge, votes] = most(firsts.map((f) => Math.round(f.left)));
      const lefts = new Set(firsts.map((f) => Math.round(f.left / 3)));
      const spread = Math.max(...firsts.map((f) => f.left)) - Math.min(...firsts.map((f) => f.left));
      if (votes === 1 && lefts.size === rows.length && spread > 6 && spread < 200) {
        note(firsts[1], `alt alta ${rows.length} alanın hiçbiri aynı hizada başlamıyor, sol kenarlar ${Math.round(spread)} px oynuyor`);
      } else if (votes >= 2) {
        for (const f of firsts) {
          const off = Math.round(f.left - edge);
          if (Math.abs(off) >= 3 && Math.abs(off) <= 40) note(f, `"${f.name}" alttaki ve üstteki alanlardan ${Math.abs(off)} px ${off > 0 ? 'içeride' : 'dışarıda'}`);
        }
      }
    }
    for (const [n, same] of Map.groupBy(rows, (r) => r.length)) {
      if (same.length < 3) continue;
      for (let c = 0; c < n; c++) {
        const col = same.map((r) => r[c]);
        const [edge, votes] = most(col.map((f) => Math.round(f.left)));
        if (votes < 2) continue;
        const [end, endVotes] = most(col.filter((f) => Math.abs(f.left - edge) < 2).map((f) => Math.round(f.right)));
        for (const f of col) {
          const off = Math.round(f.left - edge);
          if (c > 0 && Math.abs(off) >= 3 && Math.abs(off) <= 14) note(f, `"${f.name}" kendi sütunundan ${Math.abs(off)} px kaymış`);
          const wide = Math.round(f.right - end);
          if (endVotes >= 2 && Math.abs(off) < 2 && Math.abs(wide) >= 3 && Math.abs(wide) <= 16) note(f, `"${f.name}" sütundaki diğer alanlardan ${Math.abs(wide)} px ${wide > 0 ? 'geniş' : 'dar'}`);
        }
      }
    }

    // Etiketi ekranın öbür ucunda kalan alan
    for (const f of list) {
      const label = (f.el.matches(INPUT) ? f.el : f.el.querySelector(INPUT))?.labels?.[0];
      if (!label || label.contains(f.el) || !visible(label)) continue;
      const range = document.createRange();
      range.selectNodeContents(label);
      const l = range.getBoundingClientRect();
      if (l.bottom > f.top && l.top < f.bottom && f.left - l.right > 300) note(f, `"${f.name}" etiketi alandan ${Math.round(f.left - l.right)} px uzakta`);
    }
    if (notes.length) findings.push({ kind: 'field_misaligned', detail: notes.slice(0, 3).join('; ') + (notes.length > 3 ? ` (+${notes.length - 3})` : ''), el: marked.at(-notes.length) });

    // Formun ekranı kullanışı
    const lines = list.filter((f) => !f.multi);
    const wide = lines.filter((f) => f.width >= 900 && rows.some((r) => r.length === 1 && r[0] === f));
    if (wide.length >= 3) {
      marked.push(wide[0].el);
      findings.push({ kind: 'form_layout', detail: `${wide.length} tek satırlık alan ekran boyunca uzanıyor (${tr(wide[0].width)} px): ${wide.slice(0, 3).map((f) => `"${f.name}"`).join(', ')}`, el: wide[0].el });
    }
    const box = { left: Math.min(...list.map((f) => f.left)), right: Math.max(...list.map((f) => f.right)), top: rows[0][0].top, bottom: Math.max(...list.map((f) => f.bottom)) };
    const free = region.right - box.right;
    if (list.length >= 6 && rows.length === list.length && box.bottom > innerHeight && free > width * 0.45) {
      const beside = [...root.querySelectorAll('*')].some((e) => {
        const r = rect(e);
        return r.left > box.right + 20 && r.width > 40 && r.height > 20 && r.top < box.bottom - 60 && r.bottom > box.top + 60 && visible(e) && (e.childElementCount === 0 || e.matches('table,svg'));
      });
      if (!beside) {
        marked.push(form === root ? rows[0][0].el : form);
        findings.push({ kind: 'form_layout', detail: `${list.length} alan tek sütunda alt alta, sağdaki ${tr(free)} px boş duruyor ve forma sığmak için aşağı kaydırmak gerekiyor`, el: rows[0][0].el });
      }
    }
  }

  // --- İçeriğin ortasında kalan boşluk ---
  const modal = [...document.querySelectorAll('[role=dialog],dialog[open]')].some(visible);
  if (!modal && !window.__lookoutOld) {
    const SOLID = 'img,svg,canvas,video,iframe,object,input,select,textarea,button,table,[role=grid],[role=treegrid],[role=table],[contenteditable=true],.dx-datagrid,.ag-root';
    const SKIP = 'script,style,noscript,nav,aside,footer,[role=navigation],[role=contentinfo],[aria-hidden=true],[class*=footer i]';
    const EMPTY = /(kay[ıi]t|veri|sonuç|data)\s+(bulunamad[ıi]|bulunmuyor|yok|mevcut değil)|no (data|records?|results?|rows)\b|nothing to show/i;
    const NAMELESS = '[class*=empty i],[class*=no-data i],[class*=nodata i],[class*=placeholder i]';
    const items = [];
    const push = (r, name) => {
      const box = { left: Math.max(r.left, region.left), right: Math.min(r.right, region.right), top: Math.max(r.top, region.top), bottom: r.bottom, name };
      if (box.right - box.left > 2 && box.bottom - box.top > 2) items.push(box);
    };
    const pageScroller = (el) => rect(el).width * rect(el).height > innerWidth * innerHeight * 0.5;
    const walk = (el, depth) => {
      if (items.length > 4000 || depth > 60) return;
      if (el.matches(SKIP) || (!main && el.matches('header,[role=banner]'))) return;
      const s = getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0' || s.position === 'fixed') return;
      const r = rect(el);
      const isLayoutTable = el.matches('table') && !el.querySelector('th') && el.querySelector(INPUT);
      if (el.matches(SOLID) && !isLayoutTable) return push(r, el.matches('table,[role=grid]') ? 'tablo' : text(el).slice(0, 30));
      if (el.matches(NAMELESS) || (r.height > 60 && el.textContent.length < 160 && EMPTY.test(el.textContent))) return push(r, text(el).slice(0, 30));
      const scrolls = /auto|scroll/.test(s.overflowY) && el.scrollHeight - el.clientHeight > 8;
      if (scrolls && el !== root && !pageScroller(el)) return push(r, text(el).slice(0, 30));
      if (/url\(/.test(s.backgroundImage) && r.height > 60 && !pageScroller(el)) return push(r, '');
      for (const n of el.childNodes) {
        if (n.nodeType === 1) walk(n, depth + 1);
        else if (n.nodeType === 3 && n.nodeValue.trim() && !/©|copyright/i.test(n.nodeValue)) {
          const range = document.createRange();
          range.selectNodeContents(n);
          push(range.getBoundingClientRect(), n.nodeValue.replace(/\s+/g, ' ').trim().slice(0, 30));
        }
      }
    };
    walk(root, 0);

    // Boydan boya boş kalan şerit aranır, hem üstünde hem altında içerik olmalı. Kısa satırların sağında ya da
    // sayfanın sonunda boş yer kalması kusur değildir. Yan yana duran sütunlara ayrıca, kendi içinde bakılır.
    const areas = [{ left: region.left, right: region.right, top: region.top, bottom: Infinity }];
    for (const el of root.querySelectorAll('*')) {
      if (areas.length > 12) break;
      if (el.childElementCount < 2 || el.childElementCount > 6 || rect(el).height < 400 || !/grid|flex/.test(getComputedStyle(el).display)) continue;
      const kids = [...el.children].filter((k) => visible(k) && rect(k).width >= 320);
      if (kids.length >= 2 && kids.every((k) => Math.abs(rect(k).top - rect(kids[0]).top) < 40)) areas.push(...kids.map(rect));
    }
    let best = null;
    for (const area of areas) {
      const inside = items.filter((i) => i.left >= area.left - 2 && i.right <= area.right + 2 && i.top >= area.top - 2 && i.bottom <= area.bottom + 2).sort((x, y) => x.top - y.top);
      let above = inside[0];
      for (const i of inside.slice(1)) {
        const gap = i.top - above.bottom;
        if (gap >= 180 && gap * (area.right - area.left) >= 1e5 && gap > (best?.gap ?? 0)) best = { gap, above, below: i, area };
        if (i.bottom > above.bottom) above = i;
      }
    }
    if (best) {
      holes.push({ left: best.area.left, right: best.area.right, top: best.above.bottom, bottom: best.below.top });
      const between = best.above.name && best.below.name ? `"${best.above.name}" ile "${best.below.name}" arasında ` : '';
      findings.push({ kind: 'empty_space', detail: `${between}${tr(best.gap)} px boş alan var`, el: null });
    }
  }

  // Kanıt görüntüsüne boş alanı ve kaymış alanları ekle.
  const before = window.__lookoutKanit;
  const anchor = root.firstElementChild ?? root;
  const anchorTop = rect(anchor).top;
  const scrolled = [];
  window.__lookoutKanit = async (on, layoutOnly) => {
    document.querySelectorAll('[data-lookout-isaret]').forEach((e) => e.remove());
    for (const [el, top] of scrolled.splice(0)) el.scrollTo({ top, behavior: 'instant' });
    if (!layoutOnly) await before?.(on);
    for (const el of marked) el.style.setProperty('outline', on ? '3px solid #e5002b' : '', on ? 'important' : '');
    if (!on) return;
    if (layoutOnly) {
      const target = holes[0] ?? rect(marked[0]);
      for (let p = anchor; p; p = p.parentElement) {
        const el = p === document.documentElement ? document.scrollingElement : p;
        const scrolls = p === document.documentElement || /auto|scroll/.test(getComputedStyle(p).overflowY);
        if (!scrolls || el.scrollHeight - el.clientHeight < 8) continue;
        scrolled.push([el, el.scrollTop]);
        el.scrollTo({ top: el.scrollTop + Math.max(0, target.top - 260), behavior: 'instant' });
        break;
      }
    }
    const dy = rect(anchor).top - anchorTop;
    for (const h of holes) {
      const d = document.createElement('div');
      d.dataset.lookoutIsaret = '';
      d.style.cssText = `position:fixed;left:${h.left}px;top:${h.top + dy}px;width:${h.right - h.left}px;height:${h.bottom - h.top}px;background:repeating-linear-gradient(45deg,#e5002b22 0 10px,#e5002b0a 10px 20px);outline:2px dashed #e5002b;z-index:2147483647;pointer-events:none`;
      document.body.append(d);
    }
  };
  const describe = (el) => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 3) : [];
    const s = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + cls.map((c) => '.' + c).join('') + (el.getAttribute('name') ? `[name=${el.getAttribute('name')}]` : '');
    for (let p = el; p; p = p.parentElement) if (p.tagName.includes('-')) return `${s} (${p.tagName.toLowerCase()})`;
    return s;
  };
  return { findings: findings.map((f) => ({ ...f, el: f.el ? describe(f.el) : 'içerik alanı' })) };
}
