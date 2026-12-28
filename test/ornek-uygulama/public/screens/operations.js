import { button, chip, fmt, h, listPage, loading, page, primary, screen, table } from '../ui.js';

const DATE = { key: 'date', title: 'Tarih', type: 'date' };
const STATUS = { key: 'status', title: 'Durum', type: 'status' };
const PERSON = [{ key: 'code', title: 'Sicil No' }, { key: 'name', title: 'Ad Soyad' }, { key: 'department', title: 'Departman' }, { key: 'city', title: 'Şehir' }];

const ROW_HEIGHT = 34;
screen('/uretim/is-emirleri', { title: 'İş Emirleri' }, async (ctx) => {
  const { holder } = await listPage(ctx, {
    title: 'İş Emirleri', url: '/uretim/is-emirleri', action: 'Yeni İş Emri', boxed: true, className: '',
    cols: [{ key: 'no', title: 'Emir No' }, { key: 'product', title: 'Ürün' }, { key: 'station', title: 'İstasyon' }, { key: 'quantity', title: 'Planlanan', type: 'number' }, { key: 'done', title: 'Üretilen', type: 'number' }, DATE, STATUS],
  });
  // Başlığı görünen ilk satırın üstünde tut.
  holder.addEventListener('scroll', () => {
    const head = holder.querySelector('thead');
    const row = holder.querySelector('tbody tr');
    if (!row) return;
    const passed = holder.scrollTop / row.offsetHeight;
    head.style.cssText = `position:relative;z-index:2;transform:translateY(${Math.round(passed * ROW_HEIGHT)}px)`;
  });
});

screen('/uretim/canli-hat', { title: 'Canlı Hat İzleme' }, async (ctx) => {
  const body = page(ctx, 'Canlı Hat İzleme', button('Yenile', ctx.reload));
  const cards = h('div.cards');
  const draw = (lines) => cards.replaceChildren(...lines.map((l) => h('div.card', null, h('div.row', null, h('strong', null, l.name), chip(l.state)), h('b', null, fmt.number(l.produced)), h('small', null, `Hız %${l.speed}`))));
  draw(await loading(body, ctx.items('/uretim/hat-durumu')));
  body.append(cards);
  const timer = setInterval(() => ctx.items('/uretim/hat-durumu').then(draw).catch(() => {}), 2000);
  ctx.signal.addEventListener('abort', () => clearInterval(timer));
});

screen('/bakim/planli-bakim', { title: 'Planlı Bakım' }, (ctx) => listPage(ctx, {
  title: 'Planlı Bakım', url: '/bakim/planlar', action: 'Yeni Plan',
  cols: [{ key: 'no', title: 'Plan No' }, { key: 'machine', title: 'Ekipman' }, { key: 'owner', title: 'Sorumlu', render: (r) => r.owner.name }, { key: 'period', title: 'Periyot' }, DATE],
}));

screen('/bakim/acik-arizalar', { title: 'Açık Arızalar' }, async (ctx) => {
  const body = page(ctx, 'Açık Arızalar', button('Yenile', ctx.reload), primary('Arıza Bildir'));
  const rows = await loading(body, ctx.items('/bakim/arizalar'));
  body.append(rows.length
    ? table([{ key: 'machine', title: 'Ekipman' }, DATE, STATUS], rows)
    : h('div.empty.happy', null, h('span', { html: '<svg width="44" height="44" viewBox="0 0 44 44" fill="none" stroke="#2c8a57" stroke-width="3"><circle cx="22" cy="22" r="19"/><path d="M13 23l6 6 12-13"/></svg>' }), h('strong', null, 'Açık arıza yok'), 'Bütün ekipmanlar çalışıyor. Yeni bir arıza bildirildiğinde burada görünür.'));
});

screen('/kalite/uygunsuzluklar', { title: 'Uygunsuzluklar' }, (ctx) => listPage(ctx, {
  title: 'Uygunsuzluklar', url: '/kalite/uygunsuzluklar', action: 'Yeni Kayıt',
  cols: [{ key: 'no', title: 'Kayıt No' }, { key: 'product', title: 'Ürün' }, DATE, STATUS],
}));

screen('/ik/personel', { title: 'Personel' }, async (ctx) => {
  const body = page(ctx, 'Personel', button('Yenile', ctx.reload));
  const popover = h('div.popover', null, ['Sicil No', 'Ad Soyad', 'Departman', 'Şehir', 'Başlangıç'].map((x) => h('label', null, h('input', { type: 'checkbox', checked: true }), ` ${x}`)));
  body.append(
    h('div.filters', null, h('div.popover-anchor', null, button('Sütunlar', () => popover.classList.toggle('open')), popover)),
    h('div.filters', null, h('span', null, 'Aktif ve pasif personel'), h('span.count'), primary('Yeni Personel')));
  const rows = await loading(body, ctx.items('/ik/personel'));
  body.append(table([...PERSON, { key: 'date', title: 'Başlangıç', type: 'date' }, STATUS], rows));
});

screen('/ik/izin-bakiyeleri', { title: 'İzin Bakiyeleri' }, async (ctx) => {
  const body = page(ctx, 'İzin Bakiyeleri', button('Yenile', ctx.reload));
  try {
    const rows = await loading(body, ctx.items('/ik/izin-bakiye'));
    body.append(table([...PERSON, { key: 'total', title: 'Hak', type: 'number' }, { key: 'used', title: 'Kullanılan', type: 'number' }], rows));
  } catch (e) {
    if (e.name === 'AbortError') return;
    body.append(h('div.error-box', { role: 'alert' }, e.message));
  }
});

screen('/ik/organizasyon', { title: 'Organizasyon' }, async (ctx) => {
  const body = page(ctx, 'Organizasyon', button('Yenile', ctx.reload), primary('Kişi Ekle'));
  const people = await loading(body, ctx.items('/ik/organizasyon'));
  body.append(h('div.cards', null, people.map((p) => h('div.card', null, h('img', { src: p.photo, alt: p.name }), h('strong', null, p.name), h('div', null, h('small', null, p.title))))));
});

screen('/crm/firsatlar', { title: 'Fırsatlar', layout: 'doc' }, async (ctx) => {
  const body = page(ctx, 'Fırsatlar', button('Yenile', ctx.reload), primary('Yeni Fırsat'));
  const rows = await loading(body, ctx.items('/crm/firsatlar'));
  body.append(h('div.board', null, ['Aday', 'İlk Görüşme', 'İhtiyaç Analizi', 'Teklif', 'Pazarlık', 'Kazanıldı', 'Kaybedildi'].map((stage, i) =>
    h('section', null, h('strong', null, stage), rows.filter((r) => r.stage === i).map((r) => h('div.card', null, h('strong', null, r.firm), h('div', null, fmt.money(r.amount)), h('small', null, `${r.owner} · ${fmt.date(r.date)}`)))))));
});

const escape = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
screen('/crm/ziyaretler', { title: 'Ziyaretler' }, async (ctx) => {
  const body = page(ctx, 'Ziyaretler', button('Yenile', ctx.reload), primary('Yeni Ziyaret'));
  const rows = await loading(body, ctx.items('/crm/ziyaretler'));
  const day = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const text = (v) => { const d = new Date(v); return isNaN(d) ? String(d) : day.format(d); };
  body.append(h('table.list.sticky', { html: `
    <thead><tr><th>Müşteri</th><th>Temsilci</th><th>Telefon</th><th>Adres</th><th>Tarih</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${escape(r.firm)}</td><td>${escape(r.owner)}</td><td>${escape(r.phone)}</td><td>${escape(r.address)}</td><td>${text(r.date)}</td></tr>`).join('')}</tbody>` }));
});

screen('/crm/notlar', { title: 'Görüşme Notları' }, (ctx) => listPage(ctx, {
  title: 'Görüşme Notları', url: '/crm/notlar', action: 'Yeni Not', className: 'sticky.fixed',
  cols: [{ key: 'firm', title: 'Müşteri', width: '22%', clip: true }, { key: 'note', title: 'Not', width: '46%', clip: true }, { key: 'owner', title: 'Görüşen', width: '18%' }, { ...DATE, width: '14%' }],
}));
