// React uygulamasına özgü sorular. Fonksiyonlar metne çevrilip taranan sayfanın içinde çalışır,
// bu yüzden dışarıdan hiçbir değişkene erişemezler.

/**
 * React Router'a tanımlı ekran yolları. Menü bağlantı yerine onClick kullanıyorsa ya da ekran menüde yoksa
 * adresi yalnız buradan öğrenilir. `probe`: altındaki yollar ancak o ekran açılınca tanımlanır (`finans/*`).
 */
export function reactRoutes() {
  const host = [document.body, ...document.querySelectorAll('body > *, body > * > *')];
  let root = null;
  for (const el of host) {
    const key = Object.keys(el).find((k) => k.startsWith('__reactContainer$'));
    const old = el._reactRootContainer;
    root = key ? el[key].stateNode?.current ?? el[key] : old && (old._internalRoot?.current ?? old.current);
    if (root) break;
  }
  if (!root) return [];

  const out = new Map();
  const joinPath = (a, b) => ('/' + a + '/' + b).replace(/\/+/g, '/').replace(/(.)\/$/, '$1');
  const isRoute = (p) => p && (typeof p.path === 'string' || Array.isArray(p.path) || p.index === true || p.children) && (p.element || p.component || p.Component || p.render || p.lazy || p.children);
  // En dıştaki <Route> çoğu zaman yolsuz bir çerçevedir; yol içeridekilerdedir.
  const hasPath = (p, depth = 0) => isRoute(p) && (typeof p.path === 'string' || Array.isArray(p.path) || (depth < 4 && [p.children].flat(9).some((c) => c?.props && hasPath(c.props, depth + 1))));
  const hrefOf = (nav, path) => {
    try {
      const u = new URL(nav.createHref({ pathname: path, search: '', hash: '' }), location.origin);
      return decodeURI(u.pathname + (u.hash.startsWith('#/') ? u.hash : ''));
    } catch { return path; }
  };
  const save = (path, probe, at) => {
    // "/a/:id?" iki ekrandır; seçimlik parça olmadan da açılır.
    for (const p of path.includes('?') ? [path.replace(/\/[^/]*\?/g, ''), path.replace(/\?/g, '')] : [path]) {
      if (p.includes('*')) continue;
      const full = hrefOf(at.nav, at.prefix === '/' ? p || '/' : joinPath(at.prefix, p));
      if (!out.has(full) || !probe) out.set(full, probe);
    }
  };
  /** Rota nesneleri ve <Route> öğeleri aynı alanları taşır; ikisi de buradan geçer. */
  const read = (list, base, at) => {
    for (const item of [list].flat(9)) {
      const p = item && typeof item === 'object' ? item.props ?? item : null;
      if (!isRoute(p)) continue;
      for (const path of [p.path ?? ''].flat()) {
        const here = path.startsWith('/') ? joinPath('', path) : joinPath(base, path);
        const isPage = p.index || p.element || p.component || p.Component || p.render || p.lazy;
        const kids = p.children && typeof p.children === 'object' ? [p.children].flat(9).filter((c) => c && typeof c === 'object' && isRoute(c.props ?? c)) : [];
        if (path === '*' || path === '/*') continue;
        if (/\/\*$/.test(path)) save(joinPath('', here.slice(0, -2)), true, at);
        else if (kids.length) read(kids, here, at);
        else if (isPage && (path || p.index)) save(here, false, at);
      }
    }
  };

  const stack = [[root, { nav: null, prefix: '/', base: '/' }]];
  for (let n = 0; stack.length && n < 300000; n++) {
    let [fiber, at] = stack.pop();
    if (fiber.sibling) stack.push([fiber.sibling, at]);
    const props = fiber.memoizedProps;
    if (props && typeof props === 'object') {
      const v = props.value;
      if (v?.navigator?.createHref) at = { ...at, nav: v.navigator, prefix: v.basename ?? '/' };
      else if (v?.history?.createHref) at = { ...at, nav: v.history, prefix: '/' };
      if (Array.isArray(v?.matches)) {
        const base = v.matches.map((m) => m.route?.path ?? '').reduce((a, b) => (b.startsWith('/') ? b : joinPath(a, b)), '/');
        at = { ...at, base: base.replace(/\/?\*$/, '') || '/' };
      }
      if (Array.isArray(props.router?.routes)) read(props.router.routes, '/', { nav: props.router, prefix: props.router.basename ?? '/' });
      else if (at.nav && typeof fiber.type !== 'string' && props.children && typeof props.children === 'object') {
        const kids = [props.children].flat(9).filter((c) => c && typeof c === 'object' && c.props);
        if (kids.some((c) => typeof c.type !== 'string' && hasPath(c.props))) read(kids, at.base, at);
      }
    }
    if (fiber.child) stack.push([fiber.child, at]);
  }
  return [...out].map(([path, probe]) => ({ path, ...(probe && { probe }) }));
}

/** Listedeki ilk kaydı açar. Yalnız satıra ya da adı "detay" olan düğmeye basar. `how`: tek tık, çift tık, düğme. */
export function openFirstRow(how) {
  const visible = (e) => e.getBoundingClientRect().height > 1 && e.checkVisibility({ checkVisibilityCSS: true });
  const row = [...document.querySelectorAll('tbody tr,[role=row],.ant-table-tbody-virtual .ant-table-row')]
    .find((r) => visible(r) && !r.closest('thead') && r.querySelectorAll('td,[role=gridcell],[role=cell],.ant-table-cell').length > 1);
  if (!row) return false;
  const CONTROL = 'a,button,input,select,label,[role=button],[role=checkbox],[role=switch],[role=menuitem]';
  if (how === 'button') {
    const name = (e) => [e.innerText, e.title, e.getAttribute('aria-label'), ...[...e.querySelectorAll('[aria-label],[data-icon],title')].map((i) => i.getAttribute('aria-label') ?? i.getAttribute('data-icon') ?? i.textContent)].filter(Boolean).join(' ').toLocaleLowerCase('tr');
    const el = [...row.querySelectorAll('a,button,[role=button]')].find((e) => /(^|[^\p{L}])(detay|detayı|görüntüle|incele|aç|göster|detail|details|view|open|show|eye)([^\p{L}]|$)/u.test(name(e)));
    el?.click();
    return !!el;
  }
  const cell = [...row.querySelectorAll('td,[role=gridcell],[role=cell],.ant-table-cell')].find((c) => visible(c) && !c.querySelector(CONTROL) && c.textContent.trim());
  if (!cell) return false;
  cell.click();
  if (how === 'double') cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
  return true;
}
