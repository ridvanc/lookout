// Bir ekrandaki detayları sonuna kadar gezer: düğme, satır, akordeon, menü; açılan pencerenin içindekiler, onların içindekiler...
import { sleep } from './chrome.mjs';
import { detailStep } from './detail-checks.mjs';
import { appLinks } from './new-screens.mjs';
import { normalizePath } from './tab.mjs';

// Farklı pencere sayısı zaten sınırlıdır (aynı pencereye ikinci kez girilmez); bu, bozuk bir ekrana karşı son emniyettir.
const MAX_WINDOWS = 200;
const INLINE = new Set(['expand', 'tab', 'base-tab', 'menu']);

const id = (s) => `${s.type}|${s.key}|${s.nth ?? 0}|${s.dbl ? 2 : 1}`;
const isPrefix = (a, b) => a.length <= b.length && a.every((s, i) => id(s) === id(b[i]));
const labelOf = (steps) => steps.filter((s) => s.type !== 'menu').map((s) => s.label).join(' › ');
const linkOf = (url) => { const u = new URL(url); return u.pathname + u.search + (u.hash.startsWith('#/') ? u.hash : ''); };

// Aynı adlı iki simgeden biri boş olabilir; ötekini de atlamamak için yeri de yazılır.
const idleKey = (path) => `${labelOf(path)}|${path.at(-1).key}`;

/** `idle`: önceki günlerde basılıp pencere açmadığı görülen düğmeler. */
export const listDetails = (tab, cfg, level, steps = [], idle = new Set()) =>
  tab.eval(detailStep, [{ do: 'list', level, words: cfg.detailWords, wide: cfg.allPopups }]).then((l) => (l ?? []).map((step) => [...steps, step]).filter((path) => !path.at(-1).wide || !idle.has(idleKey(path))));

/**
 * `res.todo`: ekranın kendisinde ve sekmelerinde görülen detaylar. `from`: önceki gün kalınan sıra.
 * `tools`: openScreen(tab) ekranı baştan açar, inspect(tab, settled, ad) açılan pencereyi ölçer, newTab() donan sekmenin yerine yenisini verir.
 */
export async function walkDetails({ cfg, holder, res, from, until, idle, tools }) {
  const start = from < res.todo.length ? from : 0;
  const stack = res.todo.slice(start).map((path, i) => ({ path, root: i })).reverse();
  const seen = new Set();
  let at = null; // sekmenin şu an durduğu yer
  let opened = 0;
  let broken = 0;
  res.looked ??= [];

  const click = async (step, level, strict) => {
    const { tab } = holder;
    Object.assign(tab, { clicked: true, strict });
    const go = (s) => tab.eval(detailStep, [{ do: 'click', step: s, level, words: cfg.detailWords, wide: cfg.allPopups }]);
    let hit = await go(step);
    // İç içe sekmenin adı üsttekini söylemiyorsa sekmeler ilk gezildikleri sırayla açılır.
    if (!hit && step.before) {
      for (const key of step.before) if (await go({ ...step, key })) await tab.settle();
      hit = await go(step);
    }
    if (!hit) return null;
    tab.lastActivity = Date.now();
    await sleep(200);
    return { ...hit, settled: await tab.settle() };
  };
  const clean = () => Object.assign(holder.tab, { requests: new Map(), errors: [], blocked: [], guarded: [], dialogs: [], downloaded: false });
  const gone = async (level) => {
    for (let i = 0; i < 6; i++) {
      await sleep(100);
      if (await holder.tab.eval(detailStep, [{ do: 'gone', level }])) return true;
    }
    return false;
  };
  /** Pencereyi kapatıp bir kat yukarı çıkar. Kapandığından emin değilse ekran baştan açılır. */
  const back = async () => {
    const { tab } = holder;
    if (INLINE.has(at.at(-1).type)) return false;
    for (const type of ['rawKeyDown', 'keyUp']) await tab.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    if (!(await gone(at.length)) && !((await tab.eval(detailStep, [{ do: 'close', level: at.length }])) && (await gone(at.length)))) return false;
    if (tab.inflight().length) await tab.settle();
    at = at.slice(0, -1);
    return true;
  };
  const goTo = async (steps) => {
    while (at && at.length > steps.length && isPrefix(steps, at)) if (!(await back())) at = null;
    if (at && at.length === steps.length && isPrefix(steps, at)) return true;
    at = null;
    await tools.openScreen(holder.tab);
    for (const [i, s] of steps.entries()) if (!(await click(s, i, steps.slice(0, i + 1).some((x) => x.wide)))) return false;
    at = steps;
    return true;
  };

  while (stack.length && opened < MAX_WINDOWS && Date.now() < until()) {
    const item = stack.pop();
    const step = item.path.at(-1);
    const parent = item.path.slice(0, -1);
    const label = labelOf(item.path);
    try {
      if (!(await goTo(parent))) continue;
      clean();
      const strict = item.path.some((s) => s.wide);
      const hit = await click(step, parent.length, strict);
      if (!hit) continue;
      const { tab } = holder;
      const now = await tab.eval(detailStep, [{ do: 'look', level: item.path.length }]);
      const looked = () => step.type !== 'menu' && !res.looked.includes(label) && res.looked.push(label);
      if (!step.wide) looked();

      // Başka ekrana giden düğme: adresi yeni ekran aramasına verilir, orada kendi detaylarıyla gezilir.
      const url = now?.opened || (tab.lastUrl = await tab.url());
      const left = !now || normalizePath(url) !== normalizePath(hit.url);
      if (left) {
        if (/^https?:/.test(url) && new URL(url).origin === new URL(cfg.baseUrl).origin) {
          const links = appLinks(cfg, [linkOf(url)]);
          res.links.push(...links);
          if (step.key.startsWith('t')) res.rowLinks.push(...links);
        }
        at = now?.opened ? parent : null;
        continue;
      }
      for (const g of tab.guarded) if (!res.guarded?.includes(g.url)) (res.guarded ??= []).push(g.url);
      if (step.wide && !now.popup) {
        (res.idle ??= []).push(idleKey(item.path));
        at = !now.fresh && !now.changed ? parent : null;
        continue;
      }
      looked();
      const silent = !tab.requests.size && !tab.errors.length && !tab.blocked.length && !tab.dialogs.length;
      if (!now.fresh && silent) {
        at = parent;
        if (step.type === 'row' && !step.dbl) stack.push({ ...item, path: [...parent, { ...step, dbl: true }] });
        else if (step.type === 'button' && !now.changed && !tab.downloaded && now.opened === null) {
          if (step.again) res.findings.push({ kind: 'dead_button', sig: step.label, detail: `"${step.label}" düğmesine basınca hiçbir şey açılmıyor`, tab: labelOf(parent) || undefined, layer: true, at: label });
          else { at = null; stack.push({ ...item, path: [...parent, { ...step, again: true }] }); }
        }
        continue;
      }
      at = item.path;
      const next = (children) => stack.push(...children.reverse().map((path) => ({ path, root: item.root })));
      if (step.type === 'menu') { next(await listDetails(tab, cfg, item.path.length, item.path, idle)); continue; }
      if (seen.has(now.signature)) continue;
      seen.add(now.signature);
      opened++;
      // İsteği engellenen pencere eksik görünür; içindekini hata sanmamak için ölçülmez, altındaki detaylara yine bakılır.
      const page = tab.guarded.length ? {} : (await tools.inspect(tab, hit.settled, label)).page;
      // İlk kaydın içi boşsa altındaki detaylar hiç görülmez; sonraki iki kayda da bakılır.
      if (page.rows === 0 && step.count > (step.nth ?? 0) + 1 && (step.nth ?? 0) < 2) stack.push({ ...item, path: [...parent, { ...step, nth: (step.nth ?? 0) + 1 }] });
      next(await listDetails(tab, cfg, item.path.length, item.path, idle));
    } catch (e) {
      if (e.code === 'LOGIN') throw e;
      if (e.code === 'CDP_TIMEOUT' || e.code === 'CRASH') res.findings.push({ kind: e.code === 'CRASH' ? 'crash' : 'frozen', sig: '', detail: e.code === 'CRASH' ? 'Detay açılınca sekme çöktü' : 'Detay açılınca ekran dondu', tab: label, layer: true, at: label });
      at = null;
      if (++broken > 2) break;
      await holder.tab.close();
      holder.tab = await tools.newTab();
    }
  }
  res.windows = (res.windows ?? 0) + opened;
  const done = !stack.length;
  // Tek başına süreyi dolduran bir detay her gün baştan başlayıp ötekilerin sırasını yemesin.
  res.detailFrom = done ? 0 : start + Math.max(stack.at(-1).root, 1);
  if (res.detailFrom >= res.todo.length) res.detailFrom = 0;
  res.detailsDone = done;
  res.detailsWhole = done && start === 0;
}
