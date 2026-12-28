import { button, chip, empty, facts, fmt, h, linkHeader, listPage, loading, page, primary, screen, splitTable, t, table, tabs, toast } from '../ui.js';

const orderLink = (r) => `/siparisler/${r.id}`;
const customerLink = (r) => `/musteriler/${r.customerId}`;
const DOC = [{ key: 'date', title: 'Tarih', type: 'date' }, { key: 'amount', title: 'Tutar', type: 'money' }, { key: 'status', title: 'Durum', type: 'status' }];
const ORDERS = [{ key: 'no', title: 'Sipariş No', link: orderLink }, { key: 'firm', title: 'Müşteri', link: customerLink }, { key: 'delivery', title: 'Teslim', type: 'date' }, ...DOC];

screen('/siparisler', { title: 'Siparişler' }, (ctx) => listPage(ctx, { title: 'Siparişler', url: '/siparisler', action: 'Yeni Sipariş', cols: ORDERS, boxed: true }));

screen('/siparisler/:id', { title: 'Sipariş Detayı' }, async (ctx) => {
  const body = page(ctx, 'Sipariş Detayı', h('a', { href: '/siparisler' }, 'Listeye dön'), primary('Düzenle'));
  const url = `/siparisler/${ctx.params.id}`;
  const { data } = await loading(body, ctx.get(url));
  const part = (name, cols) => async (box) => {
    const rows = await loading(box, ctx.items(`${url}/${name}`));
    box.append(table(cols, rows));
  };
  const history = [{ key: 'date', title: 'Tarih', type: 'dateTime' }, { key: 'owner', title: 'Kullanıcı' }, { key: 'action', title: 'İşlem' }];
  body.append(
    h('div.panel', null, facts([['Sipariş No', data.no], ['Müşteri', h('a', { href: customerLink(data) }, data.firm)], ['Tarih', fmt.date(data.date)], ['Teslim', fmt.date(data.delivery)], ['Tutar', fmt.money(data.amount)], ['Durum', chip(data.status)]])),
    h('div.panel', null, tabs([
      { label: 'Kalemler', render: part('kalemler', [{ key: 'line', title: 'Sıra', type: 'number' }, { key: 'product', title: 'Ürün' }, { key: 'quantity', title: 'Miktar', type: 'number' }, { key: 'unit', title: 'Birim' }, { key: 'amount', title: 'Tutar', type: 'money' }]) },
      { label: 'Sevkiyat', render: part('sevkiyat', [{ key: 'no', title: 'Sevkiyat No' }, { key: 'depot', title: 'Depo' }, { key: 'date', title: 'Tarih', type: 'date' }, { key: 'status', title: 'Durum', type: 'status' }]) },
      { label: 'Tarihçe', render: (box) => box.append(tabs([
        { label: 'Durum Değişiklikleri', render: part('durumlar', history) },
        { label: 'Belge Hareketleri', render: part('belgeler', history) },
      ])) },
    ])));
});

screen('/musteriler', { title: 'Müşteriler', layout: 'doc' }, (ctx) => listPage(ctx, {
  title: 'Müşteriler', url: '/musteriler', action: 'Yeni Müşteri',
  cols: [{ key: 'code', title: 'Kod' }, { key: 'firm', title: 'Unvan', link: (r) => `/musteriler/${r.id}` }, { key: 'city', title: 'Şehir' }, { key: 'contact', title: 'Yetkili' }, { key: 'since', title: 'Kayıt Tarihi', type: 'date' }, { key: 'balance', title: 'Bakiye', type: 'money' }, { key: 'status', title: 'Durum', type: 'status' }],
}));

screen('/musteriler/:id', { title: 'Müşteri Detayı', layout: 'doc' }, async (ctx) => {
  const body = page(ctx, 'Müşteri Detayı', h('a', { href: '/musteriler' }, 'Listeye dön'), primary('Düzenle'));
  const { data } = await loading(body, ctx.get(`/musteriler/${ctx.params.id}`));
  body.append(h('div.panel', null, tabs([
    { label: 'Genel', render: (box) => box.append(facts([['Kod', data.code], ['Unvan', data.firm], ['Şehir', data.city], ['Kayıt Tarihi', fmt.date(data.since)], ['Bakiye', fmt.money(data.balance)], ['Durum', chip(data.status)]])) },
    { label: 'Siparişler', render: async (box) => {
      const rows = await loading(box, ctx.items(`/musteriler/${ctx.params.id}/siparisler`));
      box.append(rows.length ? table(ORDERS.filter((c) => c.key !== 'firm'), rows) : empty('Bu müşterinin siparişi yok'));
    } },
    { label: 'İletişim', render: (box) => box.append(facts([['Yetkili', data.contact], ['E-posta', 'iletisim@example.com']])) },
  ])));
});

screen('/satis/teklifler', { title: 'Teklifler' }, async (ctx) => {
  const body = page(ctx, 'Teklifler', button('Yenile', ctx.reload), primary('Yeni Teklif'));
  const rows = await loading(body, ctx.items('/satis/teklifler'));
  const split = splitTable([{ key: 'no', title: 'Teklif No', width: '16%' }, { key: 'firm', title: 'Müşteri', width: '24%' }, { key: 'owner', title: 'Hazırlayan', width: '18%' }, { ...DOC[0], width: '13%' }, { ...DOC[1], width: '15%' }, { ...DOC[2], width: '14%' }], rows, { className: 'fixed' });
  body.append(split.el);
  linkHeader(split);
});

screen('/satis/fatura-kalemleri', { title: 'Fatura Kalemleri' }, async (ctx) => {
  const body = page(ctx, 'Fatura Kalemleri', button('Yenile', ctx.reload), primary('Yeni Kalem'));
  const rows = await loading(body, ctx.items('/satis/fatura-kalemleri'));
  const cols = [{ key: 'no', title: 'Fatura No', width: '16%' }, { key: 'product', title: 'Ürün', width: '27%', render: (r) => h('span', { style: 'white-space:nowrap' }, r.product) }, { key: 'quantity', title: 'Miktar', type: 'number', width: '9%' }, { key: 'unit', title: 'Birim', width: '8%' }, { key: 'price', title: 'Birim Fiyat', type: 'money', width: '13%' }, { key: 'amount', title: 'Tutar', type: 'money', width: '15%' }, { key: 'date', title: 'Tarih', type: 'date', width: '12%' }];
  body.append(splitTable(cols, rows).el);
});

screen('/satis/kampanyalar', { title: 'Kampanyalar' }, async (ctx) => {
  const body = page(ctx, 'Kampanyalar', button('Yenile', ctx.reload), h('button.btn.promo', { type: 'button', onclick: () => toast('Önce kampanya seçin') }, 'Kampanya Başlat'));
  const rows = await loading(body, ctx.items('/satis/kampanyalar'));
  body.append(table([{ key: 'name', title: 'Kampanya' }, { key: 'start', title: 'Başlangıç', type: 'date' }, { key: 'end', title: 'Bitiş', type: 'date' }, { key: 'discount', title: 'İndirim %', type: 'number' }, DOC[2]], rows));
});

screen('/satis/iadeler', { title: 'İadeler' }, (ctx) => listPage(ctx, {
  title: 'İadeler', url: '/satis/iadeler', action: 'Yeni İade',
  cols: [{ key: 'no', title: 'İade No' }, { key: 'firm', title: 'Müşteri' }, { key: 'reason', title: 'Neden' }, { key: 'date', title: 'Tarih', render: (r) => r.date.slice(0, 10) }, DOC[1], DOC[2]],
}));

screen('/satis/ihracat-teklifleri', { title: 'İhracat Teklifleri' }, async (ctx) => {
  ctx.get('/kur/guncel').catch((e) => e.name !== 'AbortError' && toast(e.message));
  await listPage(ctx, {
    title: 'İhracat Teklifleri', url: '/satis/ihracat-teklifleri', action: 'Yeni Teklif',
    cols: [{ key: 'no', title: 'Teklif No' }, { key: 'firm', title: 'Müşteri' }, DOC[0], { key: 'amount', title: 'Tutar', type: 'number' }, { key: 'currency', title: 'Döviz' }, DOC[2]],
  });
});

screen('/satis/musteri-segmentleri', { title: 'Müşteri Segmentleri' }, (ctx) => listPage(ctx, {
  title: t('musteri.segment.baslik'), url: '/satis/musteri-segmentleri', action: t('musteri.segment.yeniEkle'),
  cols: [{ key: 'code', title: t('musteri.segment.kod') }, { key: 'name', title: t('musteri.segment.ad') }, { key: 'count', title: t('musteri.segment.adet'), type: 'number' }, { key: 'updatedAt', title: t('musteri.segment.guncelleme'), type: 'date' }],
}));
