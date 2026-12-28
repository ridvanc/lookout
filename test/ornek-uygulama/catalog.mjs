// Ekran kataloğu: menü, üretilen ekranlar ve beklenen.json tek yerden çıkar.
// `node catalog.mjs` beklenen.json dosyasını yeniden yazar.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RATE_NOTE = 'GET /api/kur/guncel 500 dönüyor (aynı uç 6 ekranda kullanılıyor)';

// [yol, ad, menü grubu, { kind, note, tab, expectData, from }] — kind yoksa ekran temizdir.
const HANDMADE = [
  ['/', 'Gösterge Paneli', 'Genel'],
  ['/siparisler', 'Siparişler', 'Satış', { expectData: true }],
  ['/siparisler/:id', 'Sipariş Detayı', null, { from: '/siparisler' }],
  ['/musteriler', 'Müşteriler', 'Satış', { expectData: true }],
  ['/musteriler/:id', 'Müşteri Detayı', null, { from: '/musteriler' }],
  ['/satis/teklifler', 'Teklifler', 'Satış', { expectData: true }],
  ['/satis/fatura-kalemleri', 'Fatura Kalemleri', 'Satış', {
    expectData: true, kind: 'header_misalign',
    note: 'Başlık ve gövde ayrı tablo; uzun ürün adı gövde kolonunu genişletiyor, kaydırma çubuğu payı da yok' }],
  ['/satis/kampanyalar', 'Kampanyalar', 'Satış', {
    kind: 'low_contrast', note: '"Kampanya Başlat" düğmesinin yazısı zeminle neredeyse aynı renk (düğme etkin)' }],
  ['/satis/iadeler', 'İadeler', 'Satış', {
    kind: 'date_outlier', note: 'Tarihler yyyy-MM-dd; diğer bütün ekranlar dd.MM.yyyy' }],
  ['/satis/ihracat-teklifleri', 'İhracat Teklifleri', 'Satış', {
    kind: 'api_500', note: `${RATE_NOTE}; kısa süreli bildirim çıkıyor` }],
  ['/satis/musteri-segmentleri', 'Müşteri Segmentleri', 'Satış', {
    kind: 'raw_i18n', note: 'Başlıkta musteri.segment.baslik, düğmede musteri.segment.yeniEkle görünüyor' }],
  ['/satin-alma/talepler', 'Satın Alma Talepleri', 'Satın Alma', {
    kind: 'header_transparent', note: 'Yapışkan başlığın zemini tanımsız CSS değişkeni; satırlar başlığın altından okunuyor' }],
  ['/satin-alma/ithalat-dosyalari', 'İthalat Dosyaları', 'Satın Alma', {
    kind: 'api_500', note: `${RATE_NOTE}; kur şeridi sessizce kayboluyor` }],
  ['/stok/urunler', 'Ürünler', 'Stok', { expectData: true }],
  ['/stok/depo-durumu', 'Depo Durumu', 'Stok', { expectData: true }],
  ['/stok/hareketler', 'Stok Hareketleri', 'Stok', {
    kind: 'header_hscroll', note: 'Gövde yatay kayınca ayrı duran başlık tablosu yerinde kalıyor' }],
  ['/stok/sayim', 'Sayım Fişleri', 'Stok', {
    kind: 'empty_render', note: 'API 25 satır dönüyor (data.items), istemci data.content okuduğu için tablo boş' }],
  ['/depo/raf-yerlesimi', 'Raf Yerleşimi', 'Stok', {
    kind: 'dup_calls', note: 'GET /api/depo/raflar açılışta 5 kez çağrılıyor' }],
  ['/lojistik/sevkiyatlar', 'Sevkiyatlar', 'Lojistik', {
    kind: 'stuck_spinner', note: 'Veri geldikten sonra da "Yükleniyor" katmanı kalkmıyor' }],
  ['/cari/ekstre', 'Cari Ekstre', 'Finans', {
    expectData: true, kind: 'header_lost', note: '120 satırlık kutuda başlık satırlarla birlikte kayıp gidiyor' }],
  ['/finans/odemeler', 'Ödemeler', 'Finans', {
    kind: 'header_covered', note: 'Yapışkan başlık, yapışkan filtre çubuğunun altında kalıyor' }],
  ['/finans/onay-bekleyenler', 'Onay Bekleyenler', 'Finans', { expectData: true }],
  ['/finans/kur-takibi', 'Kur Takibi', 'Finans', {
    kind: 'api_500', note: `${RATE_NOTE}; ekranda hata kutusu var` }],
  ['/finans/doviz-hesaplari', 'Döviz Hesapları', 'Finans', {
    kind: 'api_500', note: `${RATE_NOTE}; TL karşılığı kolonu "—" kalıyor` }],
  ['/muhasebe/mizan', 'Mizan', 'Muhasebe', {
    kind: 'style_outlier', note: 'Ana düğme ve tablo stili diğer ekranlardan farklı' }],
  ['/muhasebe/degerleme', 'Kur Değerleme', 'Muhasebe', {
    kind: 'api_500', note: `${RATE_NOTE}; şeritte "Kur bilgisi alınamadı" yazıyor` }],
  ['/muhasebe/donem-kapanis', 'Dönem Kapanışı', 'Muhasebe'],
  ['/uretim/is-emirleri', 'İş Emirleri', 'Üretim', {
    kind: 'header_drift', note: 'Başlık scroll olayında yanlış satır yüksekliğiyle taşınıyor, kaydırdıkça yukarı kaçıyor' }],
  ['/uretim/canli-hat', 'Canlı Hat İzleme', 'Üretim'],
  ['/bakim/planli-bakim', 'Planlı Bakım', 'Bakım', {
    kind: 'page_exception', note: 'Sorumlusu olmayan kayıtta TypeError; tablo hiç çizilmiyor' }],
  ['/bakim/acik-arizalar', 'Açık Arızalar', 'Bakım'],
  ['/kalite/uygunsuzluklar', 'Uygunsuzluklar', 'Kalite', {
    kind: 'body_error', note: 'HTTP 200 ama gövde {"success": false}; ekran boş liste gösteriyor' }],
  ['/ik/personel', 'Personel', 'İnsan Kaynakları', {
    kind: 'covered_control', note: 'Kapalı "Sütunlar" paneli saydam halde "Yeni Personel" düğmesinin üstünde duruyor' }],
  ['/ik/izin-bakiyeleri', 'İzin Bakiyeleri', 'İnsan Kaynakları', {
    kind: 'api_404', note: 'GET /api/ik/izin-bakiye 404 (doğru uç: /api/ik/izin-bakiyeleri)' }],
  ['/ik/organizasyon', 'Organizasyon', 'İnsan Kaynakları', {
    kind: 'broken_image', note: 'İki fotoğraf yüklenmiyor; sunucu resim yerine 200 ile index.html dönüyor' }],
  ['/crm/firsatlar', 'Fırsatlar', 'CRM', {
    kind: 'overflow_x', note: 'Pano sayfadan taşıyor, bütün belge yatay kayıyor' }],
  ['/crm/ziyaretler', 'Ziyaretler', 'CRM', {
    kind: 'junk_text', note: 'Bazı hücrelerde undefined, Invalid Date ve [object Object] yazıyor' }],
  ['/crm/notlar', 'Görüşme Notları', 'CRM'],
  ['/raporlar/satis-analizi', 'Satış Analizi', 'Raporlar', {
    kind: 'slow_api', note: 'GET /api/raporlar/satis-analizi 4,5 saniyede dönüyor' }],
  ['/raporlar/butce', 'Bütçe Gerçekleşen', 'Raporlar', { expectData: true }],
  ['/raporlar/stok-yaslandirma', 'Stok Yaşlandırma', 'Raporlar', { expectData: true }],
  ['/raporlar/kur-farki', 'Kur Farkı Raporu', 'Raporlar', {
    kind: 'api_500', note: `${RATE_NOTE}; rapor hiç oluşmuyor, konsolda yakalanmamış ApiError var` }],
  ['/entegrasyon/servis-kayitlari', 'Servis Kayıtları', 'Entegrasyon', { expectData: true }],
  ['/entegrasyon/banka-hareketleri', 'Banka Hareketleri', 'Entegrasyon', {
    kind: 'raw_date', note: 'İşlem zamanı 2026-12-29T08:00:00.000Z biçiminde ham yazılıyor' }],
  ['/entegrasyon/e-fatura-kuyrugu', 'e-Fatura Kuyruğu', 'Entegrasyon', {
    kind: 'api_hang', note: 'GET /api/entegrasyon/e-fatura-kuyrugu hiç cevap vermiyor' }],
  ['/denetim-kayitlari', 'Denetim Kayıtları', 'Sistem', {
    expectData: true, kind: 'empty_expected', note: 'API 200 ve boş liste; ekranda "Kayıt bulunamadı"' }],
  ['/sistem/bildirimler', 'Bildirim Merkezi', 'Sistem'],
  ['/ayarlar/kullanicilar', 'Kullanıcılar', 'Sistem', { expectData: true }],
  ['/ayarlar/sirket-bilgileri', 'Şirket Bilgileri', 'Sistem', {
    kind: 'tab_error', tab: 'Banka Hesapları', note: 'İkinci sekmenin ucu 500: GET /api/ayarlar/sirket/banka-hesaplari' }],
  ['/ayarlar/tercihler', 'Tercihlerim', 'Sistem', {
    kind: 'write_on_load', note: 'Ekran açılır açılmaz PUT /api/kullanici/tercihler gönderiyor' }],
  ['/cari/kart-tanimi', 'Cari Kart Tanımı', 'Finans', {
    kind: 'field_misaligned', note: '"Vergi No" 9 px içeride, "İlçe" yanındaki "İl" alanından 6 px aşağıda' }],
  ['/satis/hizli-siparis', 'Hızlı Sipariş', 'Satış', {
    kind: 'form_layout', note: '12 alan 420 px genişlikte tek sütunda; sağ taraf boş, forma sığmak için kaydırmak gerekiyor' }],
  ['/sistem/sms-ayarlari', 'SMS Ayarları', 'Sistem', {
    kind: 'form_layout', note: 'Port, zaman aşımı gibi kısa alanlar ekran boyunca uzanıyor' }],
  ['/depo/depo-karti', 'Depo Kartı', 'Stok', {
    kind: 'empty_space', note: 'İki satırlık bilgi kutusu 460 px yüksek; altındaki tabloya kadar boşluk' }],
  ['/bakim/ekipman-ozeti', 'Ekipman Özeti', 'Bakım', {
    kind: 'empty_space', note: 'Sağ sütunda durum ile not arasında 300 px boşluk; sol sütun dolu' }],
  ['/ik/personel-karti', 'Personel Kartı', 'İnsan Kaynakları'],
  ['/crm/gorusme-girisi', 'Görüşme Girişi', 'CRM'],
  ['/uretim/hat-ozeti', 'Hat Özeti', 'Üretim'],
];

// Üretilen ekranlar: grup -> ad:tip listesi. Tipler data.mjs ve screens/definitions.js içinde.
const GENERATED = {
  'Satış': 'Fiyat Listeleri:def|İrsaliyeler:doc|Satış Faturaları:doc|Bayi Tanımları:def|Prim Planları:plan|Satış Hedefleri:plan',
  'Satın Alma': 'Tedarikçiler:def|Alış Faturaları:doc|Teklif Toplama:plan|Alış Siparişleri:doc|Sözleşmeler:doc|Tedarikçi Ziyaretleri:plan',
  'Stok': 'Depo Tanımları:def|Birim Tanımları:def|Transfer Fişleri:move|Seri Numaraları:move|Lot Takibi:move|Fire Kayıtları:move',
  'Lojistik': 'Araç Kartları:def|Sürücüler:person|Rota Planları:plan|Yükleme Listeleri:move|Nakliye Faturaları:doc',
  'Finans': 'Çek Senet:doc|Kasa Hareketleri:doc|Kredi Kartları:def|Tahsilatlar:doc|Teminat Mektupları:doc|Nakit Akışı:plan',
  'Muhasebe': 'Hesap Planı:def|Yevmiye Fişleri:doc|Masraf Merkezleri:def|Sabit Kıymetler:move|KDV Beyannameleri:doc|Amortisman Planı:plan',
  'Üretim': 'Ürün Ağaçları:def|İş İstasyonları:def|Vardiya Planı:plan|Üretim Fişleri:move|Duruş Kayıtları:move|Kapasite Planı:plan',
  'Kalite': 'Kontrol Planları:plan|Ölçüm Cihazları:def|Giriş Kontrol:move|Düzeltici Faaliyetler:plan|Kalite Belgeleri:doc',
  'Bakım': 'Ekipman Kartları:def|Yedek Parçalar:move|Bakım Ekipleri:person|Kalibrasyon Takvimi:plan|Servis Faturaları:doc',
  'İnsan Kaynakları': 'Adaylar:person|Eğitimler:plan|Bordro Kayıtları:person|Zimmetler:move|Performans Dönemleri:plan|Departmanlar:def|Vardiya Listesi:person',
  'CRM': 'Kişiler:person|Aktiviteler:plan|Kampanya Listeleri:def|Şikayetler:plan|Anketler:def',
  'Entegrasyon': 'Web Servisleri:def|Aktarım Kuralları:def|Pazaryeri Siparişleri:doc|Kargo Takip:move|EDI Mesajları:doc',
  'Raporlar': 'Rapor Tanımları:def|Zamanlanmış Raporlar:plan|Ciro Listesi:doc|Stok Devir Listesi:move|Personel Listesi:person',
  'Sistem': 'Roller:def|Yetki Grupları:def|Parametreler:def|Şubeler:def|Yazıcılar:def|İş Takvimi:plan|Numara Serileri:def',
};

const slug = (s) => s.toLocaleLowerCase('tr')
  .replace(/[çğıöşü]/g, (c) => 'cgiosu'['çğıöşü'.indexOf(c)])
  .replace(/[^a-z0-9]+/g, '-');

function generatedLists(limit) {
  const base = Object.entries(GENERATED).flatMap(([group, names]) => names.split('|').map((entry) => {
    const [name, type] = entry.split(':');
    return { group, name, type };
  }));
  // Gruplar arasında sırayla dağıt ki az ekran istenince de menü dengeli kalsın.
  const seen = {};
  base.forEach((b) => { b.order = seen[b.group] = (seen[b.group] ?? 0) + 1; });
  base.sort((a, b) => a.order - b.order);
  return Array.from({ length: limit }, (_, i) => {
    const { group, name, type } = base[i % base.length];
    const round = Math.floor(i / base.length);
    const title = round ? `${name} Arşivi${round > 1 ? ` ${round}` : ''}` : name;
    return { group, name: title, type, path: `/${slug(group)}/${slug(title)}` };
  });
}

export function buildCatalog(screenCount = 210) {
  const screens = HANDMADE.map(([path, name, group, extra = {}]) => ({ path, name, group, ...extra }));
  const room = Math.max(0, screenCount - screens.length);
  const lists = generatedLists(Math.ceil(room / 2));
  for (const list of lists) {
    screens.push({ ...list, generated: true, expectData: true });
    if (screens.length < screenCount) {
      screens.push({ path: `${list.path}/:id`, name: `${list.name} Detayı`, group: null, from: list.path, generated: true });
    }
  }
  const paths = new Set(screens.map((s) => s.path));
  if (paths.size !== screens.length) throw new Error('Katalogda aynı yol iki kez var');
  return { screens, lists };
}

export const LOG_COUNTS = { sqlTimeout: 18, deadlock: 3, pool: 5, oom: 1, slowQuery: 14, old: 1, harmless: 40 };

function expected() {
  const { screens } = buildCatalog();
  const c = LOG_COUNTS;
  return {
    planted: screens.filter((s) => s.kind).map(({ path, kind, note, tab }) => ({ path, kind, note, tab })),
    clean: screens.filter((s) => !s.kind).map((s) => s.path),
    screens: screens.map(({ path, name, expectData, from }) => ({ path, name, expectData, from })),
    logs: [
      { category: 'sql_timeout', count: c.sqlTimeout, note: 'QueryTimeoutException / SQLTimeoutException; her birinde sipariş ve istek numarası farklı, tek sorun sayılmalı' },
      { category: 'deadlock', count: c.deadlock, note: 'CannotAcquireLockException, "was deadlocked on lock resources"' },
      { category: 'pool_exhausted', count: c.pool, note: 'HikariPool-1 "Connection is not available, request timed out"; SQL zaman aşımıyla karıştırılmamalı' },
      { category: 'out_of_memory', count: c.oom, note: 'java.lang.OutOfMemoryError: Java heap space' },
      { category: 'slow_query', count: c.slowQuery, note: 'WARN "Query took N ms"; biri tam 8423 ms' },
      { category: 'old_error', count: c.old, note: '24 saatten eski ERROR (31 saat önce, SMTP bağlantısı); günlük taramada raporlanmamalı' },
      { category: 'harmless', count: c.harmless, note: 'İçinde timeout/error geçen zararsız INFO satırları; raporlanmamalı' },
    ],
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL('./beklenen.json', import.meta.url), `${JSON.stringify(expected(), null, 2)}\n`);
}
