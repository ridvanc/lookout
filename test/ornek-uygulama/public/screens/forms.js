// Form ve kart ekranları: yerleşimi bilerek bozulanlar ile düzgün benzerleri yan yana.
import { chip, facts, h, page, primary, screen, table } from '../ui.js';

const input = (name, props) => h('input.input', { name, ...props });
const select = (name, ...options) => h('select.input', { name }, options.map((o) => h('option', null, o)));
const cell = (cls, label, control, hint) => h(`label${cls}`, null, label, control, hint && h('small', null, hint));

screen('/cari/kart-tanimi', { title: 'Cari Kart Tanımı' }, (ctx) => {
  const body = page(ctx, 'Cari Kart Tanımı', primary('Kaydet'));
  body.append(h('form.panel.grid-form', null,
    cell('.half', 'Unvan', input('unvan')), cell('.half', 'Kısa Ad', input('kisaAd')),
    cell('.half.shifted', 'Vergi No', input('vergiNo')), cell('.half', 'Vergi Dairesi', input('vergiDairesi')),
    cell('.half', 'Telefon', input('telefon')), cell('.half', 'E-posta', input('eposta')),
    cell('.half', 'İl', select('il', 'Ankara', 'Bursa', 'İzmir')), cell('.half.lower', 'İlçe', select('ilce', 'Merkez', 'Nilüfer')),
    cell('.full', 'Adres', h('textarea.input', { name: 'adres', rows: 3 }))));
});

screen('/satis/hizli-siparis', { title: 'Hızlı Sipariş' }, (ctx) => {
  const body = page(ctx, 'Hızlı Sipariş', primary('Siparişi Aç'));
  body.append(h('div.panel', null, h('form.form', null,
    ['Müşteri', 'Teslim Adresi', 'Sipariş Tarihi', 'Teslim Tarihi', 'Ürün', 'Miktar', 'Birim', 'Birim Fiyat', 'İskonto', 'Ödeme Vadesi', 'Sevkiyat Tipi', 'Açıklama']
      .map((label, i) => cell('', label, input(`alan${i}`))))));
});

screen('/sistem/sms-ayarlari', { title: 'SMS Ayarları' }, (ctx) => {
  const body = page(ctx, 'SMS Ayarları', primary('Kaydet'));
  body.append(h('form.panel.stretched', null,
    cell('', 'Sunucu', input('sunucu', { value: 'sms.demo-erp.test' })), cell('', 'Port', input('port', { value: '8443' })),
    cell('', 'Zaman aşımı (sn)', input('zamanAsimi', { value: '30' })), cell('', 'Günlük sınır', input('sinir', { value: '5000' }))));
});

const SHELVES = Array.from({ length: 8 }, (_, i) => ({ code: `A-${String(i + 1).padStart(2, '0')}`, area: i < 4 ? 'Hammadde' : 'Mamul', capacity: 120 + i * 10 }));
const SHELF_COLS = [{ key: 'code', title: 'Raf' }, { key: 'area', title: 'Bölüm' }, { key: 'capacity', title: 'Kapasite', type: 'number' }];

screen('/depo/depo-karti', { title: 'Depo Kartı' }, (ctx) => {
  const body = page(ctx, 'Depo Kartı', primary('Düzenle'));
  body.append(
    h('div.panel.tall-panel', null, h('h2', null, 'Bilgiler'), facts([['Depo', 'Gebze Ana Depo'], ['Sorumlu', 'Elif Şahin']])),
    h('div.panel', null, h('h2', null, 'Raflar'), table(SHELF_COLS, SHELVES)));
});

// Düzgün: farklı genişlikte sütunlar, ipucu satırı ve çok satırlı alan bir arada.
screen('/ik/personel-karti', { title: 'Personel Kartı' }, (ctx) => {
  const body = page(ctx, 'Personel Kartı', primary('Kaydet'));
  body.append(h('form.panel.grid-form', null,
    cell('', 'Sicil No', input('sicil')), cell('', 'Ad', input('ad')), cell('', 'Soyad', input('soyad')),
    cell('.half', 'Departman', select('departman', 'Üretim', 'Kalite', 'Satış')), cell('.half', 'Görev', input('gorev')),
    cell('', 'İşe Giriş', input('giris', { placeholder: 'gg.aa.yyyy' }), 'Deneme süresi bu tarihten başlar'), cell('', 'Cep Telefonu', input('cep')), cell('', 'Dahili', input('dahili')),
    cell('.half', 'Notlar', h('textarea.input', { name: 'notlar', rows: 4 })), cell('.half', 'Yönetici', input('yonetici')),
    cell('.full', 'Adres', input('adres'))));
});

// Düzgün: etiket solda, bir alanda simge var; kısa form olduğu için sağın boş kalması normal.
screen('/crm/gorusme-girisi', { title: 'Görüşme Girişi' }, (ctx) => {
  const body = page(ctx, 'Görüşme Girişi', primary('Kaydet'));
  const row = (id, label, control) => [h('label', { for: id }, label), control];
  body.append(h('form.panel.side-labels', null,
    row('musteri', 'Müşteri', h('div.with-icon', null, h('span', { 'aria-hidden': 'true' }, '⌕'), h('input.input', { id: 'musteri' }))),
    row('kisi', 'Görüşülen Kişi', h('input.input', { id: 'kisi' })),
    row('kanal', 'Kanal', h('select.input', { id: 'kanal' }, h('option', null, 'Telefon'), h('option', null, 'Ziyaret'))),
    row('konu', 'Konu', h('input.input', { id: 'konu' })),
    row('ozet', 'Özet', h('textarea.input', { id: 'ozet', rows: 5 }))));
});

screen('/bakim/ekipman-ozeti', { title: 'Ekipman Özeti' }, (ctx) => {
  const body = page(ctx, 'Ekipman Özeti', primary('Düzenle'));
  body.append(h('div.columns', null,
    h('div.panel', null, h('h2', null, 'Parçalar'), table(SHELF_COLS, [...SHELVES, ...SHELVES], { className: '' })),
    h('div.panel', null, h('h2', null, 'Durum'), facts([['Son bakım', '12.11.2026'], ['Durum', chip('Çalışıyor')]]), h('p.far-note', null, 'Yedek motor depoda, değişim için hattı durdurmak gerekiyor.'))));
});

// Düzgün: yan yana kutuların boyu farklı ama aralarında kopukluk yok.
screen('/uretim/hat-ozeti', { title: 'Hat Özeti' }, (ctx) => {
  const body = page(ctx, 'Hat Özeti');
  const stat = (label, value) => h('div.card', null, h('small', null, label), h('b', null, value));
  body.append(h('div.stack', null,
    h('div.cards', null, stat('Çalışan hat', '7'), stat('Duran hat', '1'), stat('Bugünkü üretim', '12.480'), stat('Fire', '%1,2')),
    h('div.columns', null,
      h('div.panel', null, h('h2', null, 'Hatlar'), table([{ key: 'code', title: 'Hat' }, { key: 'area', title: 'Bölüm' }], SHELVES.slice(0, 6), { className: '' })),
      h('div.panel', null, h('h2', null, 'Vardiya'), facts([['Vardiya', '08:00 - 16:00'], ['Sorumlu', 'Emre Arslan'], ['Durum', chip('Çalışıyor')]]))),
    h('div.panel', null, h('h2', null, 'Son duruşlar'), table(SHELF_COLS, SHELVES.slice(0, 3), { className: '' }))));
});
