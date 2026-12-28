import { button, empty, h, linkHeader, listPage, loading, page, primary, screen, spinner, splitTable, table } from '../ui.js';

screen('/stok/urunler', { title: 'Ürünler' }, (ctx) => listPage(ctx, {
  title: 'Ürünler', url: '/stok/urunler', action: 'Yeni Ürün', stickyFilters: true,
  cols: [{ key: 'code', title: 'Stok Kodu' }, { key: 'product', title: 'Ürün' }, { key: 'group', title: 'Grup' }, { key: 'quantity', title: 'Miktar', type: 'number' }, { key: 'unit', title: 'Birim' }, { key: 'price', title: 'Fiyat', type: 'money' }, { key: 'updatedAt', title: 'Güncelleme', type: 'date' }],
}));

screen('/stok/depo-durumu', { title: 'Depo Durumu' }, async (ctx) => {
  const body = page(ctx, 'Depo Durumu', button('Yenile', ctx.reload), primary('Transfer Başlat'));
  const rows = await loading(body, ctx.items('/stok/depo-durumu'));
  const names = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  const months = Array.from({ length: 18 }, (_, i) => ({ title: `${names[(i + 6) % 12]} ${i < 6 ? 2025 : 2026}`, width: '110px', type: 'number', render: (r) => r.months[i].toLocaleString('tr-TR') }));
  const split = splitTable([{ key: 'code', title: 'Stok Kodu', width: '120px' }, { key: 'product', title: 'Ürün', width: '220px' }, ...months], rows, { className: 'fixed', width: '2320px' });
  body.append(split.el);
  linkHeader(split);
});

screen('/stok/hareketler', { title: 'Stok Hareketleri' }, async (ctx) => {
  const body = page(ctx, 'Stok Hareketleri', button('Yenile', ctx.reload), primary('Yeni Fiş'));
  const rows = await loading(body, ctx.items('/stok/hareketler'));
  const cols = [['no', 'Fiş No', 170], ['date', 'Tarih', 130, 'dateTime'], ['type', 'İşlem', 120], ['product', 'Ürün', 240], ['from', 'Çıkış Deposu', 160], ['to', 'Giriş Deposu', 160], ['quantity', 'Miktar', 110, 'number'], ['unit', 'Birim', 100], ['lot', 'Lot No', 130], ['document', 'Belge No', 180], ['amount', 'Tutar', 160, 'money'], ['owner', 'Kullanıcı', 170], ['status', 'Durum', 140, 'status']]
    .map(([key, title, width, type]) => ({ key, title, type, width: `${width + 40}px` }));
  body.append(splitTable(cols, rows, { className: 'fixed', width: `${cols.reduce((sum, c) => sum + parseInt(c.width), 0)}px` }).el);
});

screen('/stok/sayim', { title: 'Sayım Fişleri' }, async (ctx) => {
  const body = page(ctx, 'Sayım Fişleri', button('Yenile', ctx.reload), primary('Yeni Sayım'));
  const { data } = await loading(body, ctx.get('/stok/sayim'));
  const rows = data.content ?? [];
  body.append(table([{ key: 'no', title: 'Fiş No' }, { key: 'depot', title: 'Depo' }, { key: 'owner', title: 'Sayan' }, { key: 'date', title: 'Tarih', type: 'date' }, { key: 'difference', title: 'Fark', type: 'number' }, { key: 'status', title: 'Durum', type: 'status' }], rows));
});

screen('/depo/raf-yerlesimi', { title: 'Raf Yerleşimi' }, async (ctx) => {
  const body = page(ctx, 'Raf Yerleşimi', button('Yenile', ctx.reload), primary('Raf Ekle'));
  const zoneCard = (zone) => {
    const card = h('div.card', null, h('h2', null, `Bölge ${zone}`));
    ctx.items('/depo/raflar').then((all) => {
      const shelves = all.filter((s) => s.zone === zone);
      card.append(h('b', null, `%${Math.round(shelves.reduce((sum, s) => sum + s.fill, 0) / shelves.length)}`), h('small', null, `${shelves.length} raf dolu`));
    }).catch((e) => { if (e.name !== 'AbortError') throw e; });
    return card;
  };
  body.append(h('div.cards', null, ['A', 'B', 'C', 'D', 'E'].map(zoneCard)));
});

screen('/lojistik/sevkiyatlar', { title: 'Sevkiyatlar' }, async (ctx) => {
  const body = page(ctx, 'Sevkiyatlar', button('Yenile', ctx.reload), primary('Yeni Sevkiyat'));
  const overlay = spinner();
  const depotSelect = h('select.input', { 'aria-label': 'Depo' });
  const list = h('div');
  body.append(h('div.filters', null, depotSelect), h('div.busy-area', { style: 'min-height:160px' }, overlay, list));
  let pending = 0;
  const busy = (n) => { pending += n; overlay.hidden = pending <= 0; };

  async function loadDepots() {
    busy(1);
    const depots = await ctx.items('/lojistik/depolar');
    depotSelect.append(...depots.map((d) => h('option', { value: d.id }, d.name)));
    if (depots.length === 1) return;
    depotSelect.prepend(h('option', { value: '', selected: true }, 'Tüm depolar'));
    busy(-1);
  }
  async function loadShipments() {
    busy(1);
    const rows = await ctx.items('/lojistik/sevkiyatlar');
    list.replaceChildren(rows.length ? table([{ key: 'no', title: 'Sevkiyat No' }, { key: 'plate', title: 'Plaka' }, { key: 'driver', title: 'Sürücü' }, { key: 'city', title: 'Varış' }, { key: 'date', title: 'Tarih', type: 'date' }, { key: 'status', title: 'Durum', type: 'status' }], rows) : empty());
    busy(-1);
  }
  await Promise.all([loadDepots(), loadShipments()]);
});
