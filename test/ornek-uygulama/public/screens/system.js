import { api, button, empty, facts, fmt, h, listPage, loading, page, primary, screen, session, table, tabs } from '../ui.js';

const DATE = { key: 'date', title: 'Tarih', type: 'date' };

screen('/', { title: 'Gösterge Paneli' }, async (ctx) => {
  const body = page(ctx, 'Gösterge Paneli', button('Yenile', ctx.reload));
  const { data } = await loading(body, ctx.get('/ozet'));
  const bars = data.months.map((m, i) => {
    const x = 50 + i * 90;
    return `<rect x="${x}" y="${170 - m.value * 1.4}" width="46" height="${m.value * 1.4}" rx="3" fill="#1f5fbf"/><text x="${x + 23}" y="190" text-anchor="middle">${m.label}</text><text x="${x + 23}" y="${162 - m.value * 1.4}" text-anchor="middle">${m.value}</text>`;
  }).join('');
  body.append(h('div.stack', null,
    h('div.cards', null, data.cards.map((c) => h('div.card', null, h('small', null, c.label), h('b', null, fmt.number(c.value)), h('small', null, c.hint)))),
    h('div.panel', null, h('h2', null, 'Aylık Sipariş (bin ₺)'), h('div', { html: `<svg viewBox="0 0 600 200" style="width:100%;max-width:760px;display:block" font-size="12" fill="#3c4858" role="img" aria-label="Son altı ayın sipariş tutarı"><line x1="30" y1="170" x2="580" y2="170" stroke="#c7d0dd"/>${bars}</svg>` }))));
});

screen('/denetim-kayitlari', { title: 'Denetim Kayıtları' }, (ctx) => listPage(ctx, {
  title: 'Denetim Kayıtları', url: '/denetim-kayitlari', action: null,
  cols: [{ key: 'date', title: 'Zaman', type: 'dateTime' }, { key: 'owner', title: 'Kullanıcı' }, { key: 'action', title: 'İşlem' }, { key: 'screen', title: 'Ekran' }],
}));

screen('/sistem/bildirimler', { title: 'Bildirim Merkezi' }, async (ctx) => {
  const body = page(ctx, 'Bildirim Merkezi', button('Yenile', ctx.reload));
  const rows = await loading(body, ctx.items('/bildirimler'));
  const item = (n) => h('div.card', null, h('strong', null, n.text), h('div', null, h('small', null, fmt.dateTime(n.date))));
  const list = h('div.stack', null, rows.map(item));
  body.append(list);
  const stream = new EventSource(`/api/bildirimler/akis?access_token=${encodeURIComponent(session.token)}`);
  stream.onmessage = (e) => {
    list.prepend(item(JSON.parse(e.data)));
    if (list.children.length > 12) list.lastChild.remove();
  };
  ctx.signal.addEventListener('abort', () => stream.close());
});

screen('/entegrasyon/servis-kayitlari', { title: 'Servis Kayıtları' }, (ctx) => listPage(ctx, {
  title: 'Servis Kayıtları', url: '/entegrasyon/servis-kayitlari', action: null,
  cols: [{ key: 'date', title: 'Zaman', type: 'dateTime' }, { key: 'firm', title: 'Firma' }, { key: 'host', title: 'Sunucu' }, { key: 'version', title: 'Sürüm' }, { key: 'file', title: 'Dosya' }, { key: 'payload', title: 'İçerik', render: (r) => h('pre.payload', null, JSON.stringify(r.payload, null, 1)) }],
}));

screen('/entegrasyon/banka-hareketleri', { title: 'Banka Hareketleri' }, (ctx) => listPage(ctx, {
  title: 'Banka Hareketleri', url: '/entegrasyon/banka-hareketleri', action: 'Eşleştir',
  cols: [{ key: 'no', title: 'Hareket No' }, { key: 'bank', title: 'Banka' }, { key: 'description', title: 'Açıklama' }, { key: 'bookedAt', title: 'İşlem Zamanı' }, { key: 'amount', title: 'Tutar', type: 'money' }],
}));

screen('/entegrasyon/e-fatura-kuyrugu', { title: 'e-Fatura Kuyruğu' }, (ctx) => listPage(ctx, {
  title: 'e-Fatura Kuyruğu', url: '/entegrasyon/e-fatura-kuyrugu', action: 'Tekrar Gönder',
  cols: [{ key: 'no', title: 'Fatura No' }, { key: 'firm', title: 'Alıcı' }, DATE, { key: 'status', title: 'Durum', type: 'status' }],
}));

screen('/ayarlar/kullanicilar', { title: 'Kullanıcılar' }, (ctx) => listPage(ctx, {
  title: 'Kullanıcılar', url: '/ayarlar/kullanicilar', action: 'Yeni Kullanıcı',
  cols: [{ key: 'code', title: 'Kod' }, { key: 'name', title: 'Ad Soyad' }, { key: 'email', title: 'E-posta' }, { key: 'department', title: 'Departman' }, { ...DATE, title: 'Kayıt Tarihi' }, { key: 'status', title: 'Durum', type: 'status' }],
}));

screen('/ayarlar/sirket-bilgileri', { title: 'Şirket Bilgileri' }, async (ctx) => {
  const body = page(ctx, 'Şirket Bilgileri', primary('Düzenle'));
  const { data } = await loading(body, ctx.get('/ayarlar/sirket'));
  body.append(h('div.panel', null, tabs([
    { label: 'Genel', render: (box) => box.append(facts([['Unvan', data.title], ['Vergi Dairesi', data.taxOffice], ['Vergi No', data.taxNo], ['Şehir', data.city], ['Kuruluş', fmt.date(data.foundedAt)]])) },
    { label: 'Banka Hesapları', render: async (box) => {
      try {
        const rows = await loading(box, ctx.items('/ayarlar/sirket/banka-hesaplari'));
        box.append(table([{ key: 'bank', title: 'Banka' }, { key: 'iban', title: 'IBAN' }], rows));
      } catch (e) {
        if (e.name !== 'AbortError') box.append(empty('Hesap bilgileri görüntülenemiyor'));
      }
    } },
    { label: 'Belgeler', render: (box) => box.append(facts([['İmza Sirküleri', 'imza-sirkuleri.pdf'], ['Faaliyet Belgesi', 'faaliyet-belgesi.pdf']])) },
  ])));
});

screen('/ayarlar/tercihler', { title: 'Tercihlerim' }, async (ctx) => {
  const body = page(ctx, 'Tercihlerim');
  const select = (name, label, options) => h('label', null, label, h('select.input', { name }, Object.entries(options).map(([value, text]) => h('option', { value }, text))));
  const saved = h('small');
  const form = h('form.form.panel', { onchange: () => save() },
    select('language', 'Dil', { tr: 'Türkçe', en: 'English' }),
    select('pageSize', 'Sayfa başına kayıt', { 20: '20', 50: '50', 100: '100' }),
    select('theme', 'Tema', { light: 'Açık', dark: 'Koyu' }), saved);
  async function save() {
    try {
      await api('/kullanici/tercihler', { method: 'PUT', body: Object.fromEntries(new FormData(form)) });
      saved.textContent = 'Kaydedildi';
    } catch { saved.textContent = ''; }
  }
  const { data } = await loading(body, ctx.get('/kullanici/tercihler'));
  body.append(form);
  for (const [name, value] of Object.entries(data)) form.elements[name].value = value;
  form.dispatchEvent(new Event('change'));
});

screen('/raporlar/satis-analizi', { title: 'Satış Analizi' }, (ctx) => listPage(ctx, {
  title: 'Satış Analizi', url: '/raporlar/satis-analizi', action: 'Excel İndir',
  cols: [{ key: 'city', title: 'Bölge' }, { key: 'channel', title: 'Kanal' }, { key: 'count', title: 'Sipariş', type: 'number' }, { key: 'amount', title: 'Ciro', type: 'money' }],
}));

screen('/raporlar/butce', { title: 'Bütçe Gerçekleşen' }, async (ctx) => {
  const body = page(ctx, 'Bütçe Gerçekleşen', button('Yenile', ctx.reload), primary('Excel İndir'));
  const rows = await loading(body, ctx.items('/raporlar/butce'));
  const quarters = [0, 1, 2];
  const parts = [['Plan', (q) => q.plan], ['Gerçekleşen', (q) => q.actual], ['Fark', (q) => q.actual - q.plan]];
  const cols = [{ key: 'name', title: 'Gider Kalemi' }, ...quarters.flatMap((n) => parts.map(([title, value]) => ({ title, type: 'number', value: (r) => value(r.quarters[n]), render: (r) => fmt.number(value(r.quarters[n])) })))];
  const head = [
    h('tr', null, h('th', { rowspan: 2 }, 'Gider Kalemi'), quarters.map((n) => h('th.group', { colspan: 3 }, `${n + 1}. Çeyrek`))),
    h('tr', null, quarters.flatMap(() => parts.map(([title]) => h('th.num', null, title)))),
  ];
  const foot = h('tr', null, h('td', null, 'Genel Toplam'), cols.slice(1).map((c) => h('td.num', null, fmt.number(rows.reduce((sum, r) => sum + c.value(r), 0)))));
  body.append(table(cols, rows, { head, foot }));
});

screen('/raporlar/stok-yaslandirma', { title: 'Stok Yaşlandırma' }, async (ctx) => {
  const body = page(ctx, 'Stok Yaşlandırma', button('Yenile', ctx.reload), primary('Excel İndir'));
  const skeleton = h('div.panel', { 'aria-busy': 'true' }, Array.from({ length: 8 }, () => h('div.skeleton')));
  body.append(skeleton);
  const rows = await ctx.items('/raporlar/stok-yaslandirma');
  skeleton.replaceWith(table([{ key: 'code', title: 'Stok Kodu' }, { key: 'product', title: 'Ürün' }, { key: 'd30', title: '0-30 Gün', type: 'number' }, { key: 'd60', title: '31-60 Gün', type: 'number' }, { key: 'd90', title: '61-90 Gün', type: 'number' }, { key: 'older', title: '90+ Gün', type: 'number' }], rows));
});
