import { api, h, screens, session } from './ui.js';
import { registerDefinitions } from './screens/definitions.js';
import './screens/sales.js';
import './screens/stock.js';
import './screens/finance.js';
import './screens/operations.js';
import './screens/system.js';
import './screens/forms.js';

const root = document.getElementById('root');
let content, leaving;

function showLogin() {
  document.title = 'Giriş · Demo ERP';
  document.body.className = '';
  const error = h('div.error-box', { role: 'alert', hidden: true });
  const form = h('form.form', { onsubmit: async (e) => {
    e.preventDefault();
    error.hidden = true;
    try {
      const { data } = await api('/auth/giris', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      session.token = data.token;
      const target = new URLSearchParams(location.search).get('donus');
      history.replaceState(null, '', target?.startsWith('/') && !target.startsWith('//') ? target : '/');
      boot();
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    }
  } },
  h('label', null, 'Kullanıcı adı', h('input.input', { name: 'kullanici', autocomplete: 'username', required: true })),
  h('label', null, 'Şifre', h('input.input', { name: 'sifre', type: 'password', autocomplete: 'current-password', required: true })),
  error,
  h('button.btn.primary', { type: 'submit' }, 'Giriş Yap'));
  root.replaceChildren(h('div.login', null, h('div.panel', null, h('h1', null, 'Demo ERP'), form)));
}

function buildShell(user, groups) {
  content = h('main.content');
  const menu = h('nav.side', { 'aria-label': 'Ana menü' }, groups.map((g) =>
    h('details', null, h('summary', null, g.name), g.items.map((i) => h('a', { href: i.path }, i.name)))));
  const logout = () => { session.token = null; location.assign('/giris'); };
  root.replaceChildren(h('div.app', null,
    h('header.topbar', null, h('strong', null, 'Demo ERP'), h('span.who', null, user.name), h('button.btn', { type: 'button', onclick: logout }, 'Çıkış')),
    menu, content));
}

function markMenu(path) {
  for (const a of root.querySelectorAll('.side a')) {
    const current = a.getAttribute('href') === path;
    a.classList.toggle('current', current);
    if (current) a.closest('details').open = true;
  }
}

async function show() {
  leaving?.abort();
  leaving = new AbortController();
  const { signal } = leaving;
  const path = location.pathname;
  const route = screens.find((s) => s.pattern.test(path));
  document.body.className = `layout-${route?.layout ?? 'main'}`;
  document.title = `${route?.title ?? 'Sayfa bulunamadı'} · Demo ERP`;
  markMenu(path);
  content.replaceChildren();
  content.scrollTo(0, 0);
  window.scrollTo(0, 0);
  if (!route) return content.append(h('div.page', null, h('h1', null, 'Sayfa bulunamadı')));
  const get = (url) => api(url, { signal });
  const ctx = { root: content, signal, get, items: async (url) => (await get(url)).data.items, params: path.match(route.pattern).groups ?? {}, reload: show };
  try {
    await route.render(ctx);
  } catch (err) {
    if (err.name !== 'AbortError') throw err;
  }
}

async function boot() {
  if (location.pathname === '/giris') return showLogin();
  if (!session.token) {
    history.replaceState(null, '', `/giris?donus=${encodeURIComponent(location.pathname)}`);
    return showLogin();
  }
  const [user, menu] = await Promise.all([api('/ben'), api('/menu')]);
  registerDefinitions(menu.data.groups);
  buildShell(user.data, menu.data.groups);
  show();
}

document.addEventListener('click', (e) => {
  const link = e.target.closest('a[href^="/"]');
  if (!link || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  history.pushState(null, '', link.getAttribute('href'));
  show();
});
window.addEventListener('popstate', () => (content?.isConnected ? show() : boot()));
boot();
