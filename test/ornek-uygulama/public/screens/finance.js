import { button, chip, empty, fmt, h, listPage, loading, page, primary, screen, table, toast } from '../ui.js';

const DATE = { key: 'date', title: 'Tarih', type: 'date' };
const AMOUNT = { key: 'amount', title: 'Tutar', type: 'money' };
const STATUS = { key: 'status', title: 'Durum', type: 'status' };
const FOREIGN = [{ key: 'amount', title: 'Tutar', type: 'number' }, { key: 'currency', title: 'Döviz' }];
const rateStrip = (rates) => h('div.rates', null, rates.map((r) => h('span', null, `${r.code} ${fmt.number(r.buying)}`)));

screen('/satin-alma/talepler', { title: 'Satın Alma Talepleri' }, (ctx) => listPage(ctx, {
  title: 'Satın Alma Talepleri', url: '/satin-alma/talepler', action: 'Yeni Talep', className: 'requests',
  cols: [{ key: 'no', title: 'Talep No' }, { key: 'product', title: 'Ürün' }, { key: 'quantity', title: 'Miktar', type: 'number' }, { key: 'owner', title: 'Talep Eden' }, { key: 'department', title: 'Departman' }, DATE, STATUS],
}));

screen('/satin-alma/ithalat-dosyalari', { title: 'İthalat Dosyaları' }, async (ctx) => {
  const strip = h('div');
  ctx.get('/kur/guncel').then(({ data }) => strip.append(rateStrip(data.items))).catch(() => null);
  await listPage(ctx, {
    title: 'İthalat Dosyaları', url: '/satin-alma/ithalat-dosyalari', action: 'Yeni Dosya', before: strip,
    cols: [{ key: 'no', title: 'Dosya No' }, { key: 'firm', title: 'Tedarikçi' }, ...FOREIGN, DATE, STATUS],
  });
});

screen('/cari/ekstre', { title: 'Cari Ekstre' }, (ctx) => listPage(ctx, {
  title: 'Cari Ekstre', url: '/cari/ekstre', action: 'Mutabakat Gönder', boxed: true, className: '',
  cols: [{ key: 'no', title: 'Hareket No' }, DATE, { key: 'description', title: 'Açıklama' }, { key: 'debit', title: 'Borç', type: 'money' }, { key: 'credit', title: 'Alacak', type: 'money' }, { key: 'balance', title: 'Bakiye', type: 'money' }],
}));

screen('/finans/odemeler', { title: 'Ödemeler' }, (ctx) => listPage(ctx, {
  title: 'Ödemeler', url: '/finans/odemeler', action: 'Yeni Ödeme', stickyFilters: true, className: 'payments',
  cols: [{ key: 'no', title: 'Ödeme No' }, { key: 'firm', title: 'Cari' }, { key: 'bank', title: 'Banka' }, DATE, AMOUNT, STATUS],
}));

screen('/finans/onay-bekleyenler', { title: 'Onay Bekleyenler' }, async (ctx) => {
  const approve = primary('Seçilenleri Onayla', { onclick: () => toast('Demo ortamında onay verilemez') });
  const body = page(ctx, 'Onay Bekleyenler', button('Yenile', ctx.reload), approve);
  const rows = await loading(body, ctx.items('/finans/onay-bekleyenler'));
  const check = (label, props) => h('label.check', null, h('input', { type: 'checkbox', 'aria-label': label, ...props }), h('i'));
  const list = table([
    { title: '', width: '48px', render: (r) => check(`${r.no} seç`) }, { key: 'no', title: 'Belge No' }, { key: 'firm', title: 'Cari' }, { key: 'owner', title: 'İsteyen' }, DATE, AMOUNT,
  ], rows, {
    foot: h('tr', null, h('td', { colspan: 5 }, 'Toplam'), h('td.num.nowrap', null, fmt.money(rows.reduce((sum, r) => sum + r.amount, 0)))),
  });
  const boxes = list.querySelectorAll('tbody input');
  list.querySelector('th').append(check('Tümünü seç', { onchange: (e) => boxes.forEach((b) => { b.checked = e.target.checked; }) }));
  body.append(list);
});

screen('/finans/kur-takibi', { title: 'Kur Takibi' }, async (ctx) => {
  const body = page(ctx, 'Kur Takibi', button('Yenile', ctx.reload));
  try {
    const rows = await loading(body, ctx.items('/kur/guncel'));
    body.append(table([{ key: 'code', title: 'Döviz' }, { key: 'buying', title: 'Alış', type: 'number' }, { key: 'selling', title: 'Satış', type: 'number' }], rows));
  } catch (e) {
    if (e.name === 'AbortError') return;
    body.append(h('div.error-box', { role: 'alert' }, 'Kurlar yüklenemedi. Lütfen daha sonra tekrar deneyin.'));
  }
});

screen('/finans/doviz-hesaplari', { title: 'Döviz Hesapları' }, async (ctx) => {
  const rates = {};
  await ctx.items('/kur/guncel').then((list) => list.forEach((r) => { rates[r.code] = r.buying; })).catch((e) => console.warn('Kur alınamadı', e.message));
  await listPage(ctx, {
    title: 'Döviz Hesapları', url: '/finans/doviz-hesaplari', action: 'Hesap Ekle',
    cols: [{ key: 'bank', title: 'Banka' }, { key: 'name', title: 'Hesap' }, ...FOREIGN, { key: 'local', title: 'TL Karşılığı', render: (r) => (rates[r.currency] ? fmt.money(r.amount * rates[r.currency]) : '—') }, DATE],
  });
});

screen('/muhasebe/mizan', { title: 'Mizan' }, async (ctx) => {
  const body = page(ctx, 'Mizan', h('button.rpt-btn', { type: 'button', onclick: ctx.reload }, 'Listele'));
  const rows = await loading(body, ctx.items('/muhasebe/mizan'));
  body.append(h('table.rpt-grid', null,
    h('thead', null, h('tr', null, ['Hesap', 'Hesap Adı', 'Borç', 'Alacak'].map((x) => h('th', null, x)))),
    h('tbody', null, rows.map((r) => h('tr', null, h('td', null, r.code), h('td', null, r.name), h('td.num', null, fmt.money(r.debit)), h('td.num', null, fmt.money(r.credit)))))));
});

screen('/muhasebe/degerleme', { title: 'Kur Değerleme' }, async (ctx) => {
  const strip = h('div.rates', null, 'Kurlar alınıyor…');
  ctx.items('/kur/guncel').then((r) => strip.replaceWith(rateStrip(r)), () => strip.replaceChildren('Kur bilgisi alınamadı'));
  await listPage(ctx, {
    title: 'Kur Değerleme', url: '/muhasebe/degerleme', action: 'Değerleme Fişi Oluştur', before: strip,
    cols: [{ key: 'code', title: 'Hesap' }, { key: 'name', title: 'Hesap Adı' }, ...FOREIGN, DATE],
  });
});

screen('/muhasebe/donem-kapanis', { title: 'Dönem Kapanışı' }, async (ctx) => {
  const close = primary('Dönemi Kapat', { disabled: true, title: 'Önce açık fişleri tamamlayın' });
  const body = page(ctx, 'Dönem Kapanışı', button('Yenile', ctx.reload), close);
  const rows = await loading(body, ctx.items('/muhasebe/donemler'));
  body.append(rows.length ? table([{ key: 'name', title: 'Dönem' }, { key: 'entries', title: 'Fiş Sayısı', type: 'number' }, { key: 'closedAt', title: 'Kapanış Tarihi', type: 'date' }, { key: 'status', title: 'Durum', render: (r) => chip(r.status) }], rows) : empty());
});

screen('/raporlar/kur-farki', { title: 'Kur Farkı Raporu' }, async (ctx) => {
  const body = page(ctx, 'Kur Farkı Raporu', button('Yenile', ctx.reload), primary('Excel İndir'));
  const [rates, rows] = await loading(body, Promise.all([ctx.items('/kur/guncel'), ctx.items('/raporlar/kur-farki')]));
  body.append(rateStrip(rates), table([{ key: 'firm', title: 'Cari' }, ...FOREIGN, DATE], rows));
});
