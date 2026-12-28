// Her uç için tekrarlanabilir sahte veri. Aynı anahtar hep aynı kaydı üretir, tarihler bugüne göredir.
const FIRMS = ['Akın Tekstil A.Ş.', 'Boğaz Lojistik Ltd.', 'Çınar Gıda San.', 'Doğuş Makina', 'Ege Ambalaj A.Ş.', 'Fırat Kimya', 'Güneş Mobilya Ltd.', 'Hisar Yapı Malzemeleri', 'Işık Elektrik A.Ş.', 'Kardelen Tarım', 'Marmara Plastik San.', 'Öztürk Otomotiv', 'Pınar Kağıt Ltd.', 'Safir Cam A.Ş.', 'Toros Çelik', 'Yıldız Medikal'];
const PEOPLE = ['Ayşe Yılmaz', 'Mehmet Kaya', 'Zeynep Demir', 'Ali Çelik', 'Elif Şahin', 'Mustafa Aydın', 'Selin Öztürk', 'Emre Arslan', 'Derya Koç', 'Burak Güneş', 'Gizem Polat', 'Hakan Doğan'];
const CITIES = ['İstanbul', 'Ankara', 'İzmir', 'Bursa', 'Kocaeli', 'Gaziantep', 'Konya', 'Adana'];
const PRODUCTS = ['Rulman 6204 ZZ', 'Hidrolik Hortum 1/2"', 'Paslanmaz Vida M8x40', 'Kontaktör 25A', 'Galvaniz Sac 2 mm', 'Endüstriyel Eldiven', 'Koli Bandı 48 mm', 'Kompresör Yağı 5 L', 'Sensör Kablosu 3 m', 'Redüktör i=20'];
const LONG_PRODUCTS = ['Paslanmaz flanşlı küresel vana DN80 PN40 tam geçişli', 'Frekans kontrollü santrifüj pompa grubu 15 kW'];
const DEPOTS = ['Merkez Depo', 'Tuzla Depo', 'Gebze Depo', 'İzmir Depo'];
const UNITS = ['Adet', 'Kg', 'Metre', 'Koli'];
const DEPARTMENTS = ['Satış', 'Üretim', 'Finans', 'Kalite', 'Depo', 'Bilgi İşlem'];
const DOC_STATUS = ['Taslak', 'Onaylandı', 'Beklemede', 'Tamamlandı', 'İptal'];
const ACTIVE = ['Aktif', 'Aktif', 'Aktif', 'Pasif'];

export function rng(seed) {
  let a = 2166136261;
  for (const c of String(seed)) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min, max) => min + Math.floor(next() * (max - min + 1));
  return {
    int,
    pick: (list) => list[int(0, list.length - 1)],
    money: (max) => int(10_000, max * 100) / 100,
    // Mesai saatlerinde bir an; negatif gün ileri tarih demektir.
    date: (minAgo, maxAgo) => {
      const d = new Date();
      d.setDate(d.getDate() - int(minAgo, maxAgo));
      d.setHours(int(8, 17), int(0, 59), int(0, 59), 0);
      return d.toISOString();
    },
  };
}

const no = (prefix, n) => `${prefix}-2026-${String(n).padStart(5, '0')}`;

// Üretilen ekranların kayıt tipleri.
const TYPES = {
  def: (r, i) => ({ code: `T${String(100 + i)}`, name: `${r.pick(CITIES)} ${r.pick(['Standart', 'Genel', 'Özel', 'Yedek'])} ${i + 1}`, note: r.pick(['Merkez onaylı tanım', 'Şube kullanımı', 'Yıllık gözden geçirilir', 'Varsayılan kayıt']), status: r.pick(ACTIVE), updatedAt: r.date(1, 200) }),
  doc: (r, i) => ({ no: no('BLG', 4200 + i), firm: r.pick(FIRMS), date: r.date(0, 60), amount: r.money(90_000), status: r.pick(DOC_STATUS) }),
  move: (r, i) => ({ code: `STK-${1000 + i * 7}`, product: r.pick(PRODUCTS), depot: r.pick(DEPOTS), quantity: r.int(1, 900), unit: r.pick(UNITS), date: r.date(0, 45) }),
  person: (r, i) => ({ code: `P${String(2100 + i)}`, name: r.pick(PEOPLE), department: r.pick(DEPARTMENTS), city: r.pick(CITIES), date: r.date(100, 2500), status: r.pick(ACTIVE) }),
  plan: (r, i) => ({ no: no('PLN', 300 + i), subject: r.pick(['Aylık gözden geçirme', 'Saha çalışması', 'Yıl sonu hazırlığı', 'Bölge toplantısı', 'Pilot uygulama']), owner: r.pick(PEOPLE), start: r.date(10, 60), end: r.date(-60, -1), status: r.pick(DOC_STATUS) }),
};

const LISTS = {
  siparisler: [60, (r, i) => ({ id: 1001 + i, no: no('SIP', 1001 + i), customerId: 1 + (i * 7) % 80, firm: FIRMS[((i * 7) % 80) % FIRMS.length], date: r.date(0, 40), delivery: r.date(-30, -1), amount: r.money(250_000), status: r.pick(DOC_STATUS) })],
  musteriler: [80, (r, i) => ({ id: i + 1, code: `M${String(i + 1).padStart(4, '0')}`, firm: `${FIRMS[i % FIRMS.length]}${i >= FIRMS.length ? ` ${r.pick(CITIES)} Şb.` : ''}`, city: r.pick(CITIES), contact: r.pick(PEOPLE), since: r.date(200, 3000), balance: r.money(400_000), status: r.pick(ACTIVE) })],
  'satis/teklifler': [45, (r, i) => ({ no: no('TKL', 700 + i), firm: r.pick(FIRMS), owner: r.pick(PEOPLE), date: r.date(0, 30), amount: r.money(180_000), status: r.pick(DOC_STATUS) })],
  'satis/fatura-kalemleri': [50, (r, i) => ({ no: no('FTR', 9000 + (i >> 1)), product: i % 9 === 4 ? r.pick(LONG_PRODUCTS) : r.pick(PRODUCTS), quantity: r.int(1, 400), unit: r.pick(UNITS), price: r.money(900), amount: r.money(120_000), date: r.date(0, 20) })],
  'satis/kampanyalar': [9, (r, i) => ({ name: ['Yılbaşı İndirimi', 'Bayi Prim Kampanyası', 'Toplu Alım Avantajı'][i % 3] + (i > 2 ? ` ${2026 - (i % 4)}` : ''), start: r.date(20, 80), end: r.date(-50, -2), discount: r.int(5, 30), status: r.pick(DOC_STATUS) })],
  'satis/iadeler': [16, (r, i) => ({ no: no('IAD', 80 + i), firm: r.pick(FIRMS), reason: r.pick(['Hasarlı ürün', 'Yanlış ürün', 'Geç teslimat']), date: r.date(0, 60), amount: r.money(15_000), status: r.pick(DOC_STATUS) })],
  'satis/ihracat-teklifleri': [14, (r, i) => ({ no: no('EXP', 40 + i), firm: r.pick(['Nordwind GmbH', 'Balkan Trade Group', 'Atlas Imports SARL', 'Delta Parts B.V.']), currency: r.pick(['USD', 'EUR']), date: r.date(0, 40), amount: r.int(2_000, 90_000), status: r.pick(DOC_STATUS) })],
  'satis/musteri-segmentleri': [6, (r, i) => ({ code: `SG${i + 1}`, name: ['Kurumsal', 'Bayi', 'Perakende', 'Kamu', 'İhracat', 'Yeni Müşteri'][i], count: r.int(4, 300), updatedAt: r.date(5, 90) })],
  'satin-alma/talepler': [70, (r, i) => ({ no: no('TLP', 500 + i), product: r.pick(PRODUCTS), owner: r.pick(PEOPLE), department: r.pick(DEPARTMENTS), quantity: r.int(1, 300), date: r.date(0, 25), status: r.pick(DOC_STATUS) })],
  'satin-alma/ithalat-dosyalari': [15, (r, i) => ({ no: no('ITH', 20 + i), firm: r.pick(['Shenzhen Tools Co.', 'Rhein Stahl GmbH', 'Milano Motori S.p.A.']), currency: r.pick(['USD', 'EUR']), amount: r.int(5_000, 200_000), date: r.date(1, 90), status: r.pick(DOC_STATUS) })],
  'stok/urunler': [65, (r, i) => ({ code: `STK-${1000 + i}`, product: r.pick(PRODUCTS), group: r.pick(['Yedek Parça', 'Sarf', 'Hammadde', 'Mamul']), quantity: r.int(0, 5000), unit: r.pick(UNITS), price: r.money(2_000), updatedAt: r.date(0, 90) })],
  'stok/depo-durumu': [55, (r, i) => ({ code: `STK-${1000 + i}`, product: r.pick(PRODUCTS), months: Array.from({ length: 18 }, () => r.int(0, 4000)) })],
  'stok/hareketler': [48, (r, i) => ({ no: no('HRK', 3000 + i), date: r.date(0, 15), product: r.pick(PRODUCTS), type: r.pick(['Giriş', 'Çıkış', 'Transfer']), from: r.pick(DEPOTS), to: r.pick(DEPOTS), quantity: r.int(1, 500), unit: r.pick(UNITS), lot: `L${r.int(10000, 99999)}`, owner: r.pick(PEOPLE), document: no('IRS', r.int(1, 9000)), amount: r.money(60_000), status: r.pick(DOC_STATUS) })],
  'stok/sayim': [25, (r, i) => ({ no: no('SYM', 60 + i), depot: r.pick(DEPOTS), owner: r.pick(PEOPLE), date: r.date(0, 120), difference: r.int(-40, 40), status: r.pick(DOC_STATUS) })],
  'depo/raflar': [30, (r, i) => ({ code: `${'ABCDE'[i % 5]}-${String(1 + Math.floor(i / 5)).padStart(2, '0')}`, zone: 'ABCDE'[i % 5], fill: r.int(10, 100) })],
  'lojistik/depolar': [1, () => ({ id: 1, name: 'Merkez Depo' })],
  'lojistik/sevkiyatlar': [18, (r, i) => ({ no: no('SVK', 110 + i), plate: `34 ${r.pick(['ABC', 'KLM', 'TRZ'])} ${r.int(100, 999)}`, driver: r.pick(PEOPLE), city: r.pick(CITIES), date: r.date(-3, 10), status: r.pick(DOC_STATUS) })],
  'cari/ekstre': [120, (r, i) => ({ no: no('CRH', 7000 + i), date: r.date(0, 180), description: r.pick(['Satış faturası', 'Banka tahsilatı', 'Çek girişi', 'Virman', 'İade faturası']), debit: i % 2 ? 0 : r.money(50_000), credit: i % 2 ? r.money(50_000) : 0, balance: r.money(300_000) })],
  'finans/odemeler': [64, (r, i) => ({ no: no('ODM', 310 + i), firm: r.pick(FIRMS), bank: r.pick(['Ziraat', 'Vakıf', 'Halk']), date: r.date(-20, 30), amount: r.money(140_000), status: r.pick(DOC_STATUS) })],
  'finans/onay-bekleyenler': [14, (r, i) => ({ no: no('ONY', 90 + i), firm: r.pick(FIRMS), owner: r.pick(PEOPLE), date: r.date(0, 6), amount: r.money(75_000) })],
  'finans/doviz-hesaplari': [8, (r, i) => ({ bank: r.pick(['Ziraat', 'Vakıf', 'Halk']), name: `Döviz Hesabı ${i + 1}`, currency: ['USD', 'EUR', 'GBP'][i % 3], amount: r.int(1_000, 400_000), date: r.date(0, 5) })],
  'muhasebe/mizan': [14, (r, i) => ({ code: String(100 + i * 20), name: ['Kasa', 'Bankalar', 'Alıcılar', 'Stoklar', 'Demirbaşlar', 'Satıcılar', 'Sermaye'][i % 7], debit: r.money(900_000), credit: r.money(900_000) })],
  'muhasebe/degerleme': [10, (r, i) => ({ code: `${120 + i}.01`, name: r.pick(FIRMS), currency: r.pick(['USD', 'EUR']), amount: r.int(500, 80_000), date: r.date(1, 28) })],
  'muhasebe/donemler': [12, (r, i) => ({ name: ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'][i], entries: r.int(200, 4000), closedAt: i < 10 ? new Date(2026, i + 1, 5, 18).toISOString() : null, status: i < 10 ? 'Kapalı' : 'Açık' })],
  'uretim/is-emirleri': [90, (r, i) => ({ no: no('ISE', 2000 + i), product: r.pick(PRODUCTS), station: `Hat ${r.int(1, 6)}`, quantity: r.int(50, 5000), done: r.int(0, 50), date: r.date(-10, 20), status: r.pick(DOC_STATUS) })],
  'bakim/planlar': [22, (r, i) => ({ no: no('BKM', 70 + i), machine: r.pick(['CNC Torna 2', 'Pres 400T', 'Kompresör 1', 'Paketleme Hattı']), owner: i === 13 ? null : { id: i, name: r.pick(PEOPLE) }, date: r.date(-40, -1), period: r.pick(['Aylık', 'Üç aylık', 'Yıllık']) })],
  'bakim/arizalar': [0],
  'denetim-kayitlari': [0],
  'ik/personel': [24, TYPES.person],
  'ik/izin-bakiyeleri': [20, (r, i) => ({ ...TYPES.person(r, i), total: 20, used: r.int(0, 20) })],
  'ik/organizasyon': [8, (r, i) => ({ name: PEOPLE[i], title: ['Genel Müdür', 'Satış Müdürü', 'Üretim Müdürü', 'Finans Müdürü', 'Kalite Şefi', 'Depo Şefi', 'İK Uzmanı', 'BT Yöneticisi'][i], photo: `/photos/${i === 3 || i === 6 ? `p${i + 1}_yeni.jpg` : `p${(i % 3) + 1}.svg`}` })],
  'crm/firsatlar': [21, (r, i) => ({ stage: i % 7, firm: r.pick(FIRMS), owner: r.pick(PEOPLE), amount: r.money(300_000), date: r.date(-30, -1) })],
  'crm/ziyaretler': [20, (r, i) => ({ firm: r.pick(FIRMS), owner: r.pick(PEOPLE), ...(i % 6 === 2 ? {} : { phone: `0212 555 ${r.int(10, 99)} ${r.int(10, 99)}` }), address: i % 7 === 3 ? { city: r.pick(CITIES), district: 'Merkez' } : `${r.pick(CITIES)} / Merkez`, date: i % 8 === 5 ? '29.12.2026 14:30' : r.date(0, 30) })],
  'crm/notlar': [18, (r, i) => ({ firm: r.pick(FIRMS), owner: r.pick(PEOPLE), date: r.date(0, 30), note: r.pick(['Yıl sonu fiyat revizyonu görüşüldü; yeni liste ocak ayının ilk haftasında gönderilecek ve müşteri bütçe onayından sonra dönüş yapacak.', 'Numune teslim edildi.', 'Teslimat süreleriyle ilgili şikayet alındı, lojistik ekibiyle ortak toplantı planlandı, sonuç müşteriye yazılı bildirilecek.']) })],
  'raporlar/satis-analizi': [12, (r, i) => ({ city: CITIES[i % CITIES.length], channel: i < 8 ? 'Doğrudan' : 'Bayi', count: r.int(20, 900), amount: r.money(2_000_000) })],
  'raporlar/butce': [22, (r, i) => ({ name: `${['Personel', 'Enerji', 'Pazarlama', 'Nakliye', 'Bakım', 'Kira'][i % 6]} Giderleri ${DEPARTMENTS[i % 4]}`, quarters: Array.from({ length: 3 }, () => ({ plan: r.int(20, 900) * 1000, actual: r.int(20, 900) * 1000 })) })],
  'raporlar/stok-yaslandirma': [16, (r, i) => ({ code: `STK-${1000 + i}`, product: r.pick(PRODUCTS), d30: r.int(0, 900), d60: r.int(0, 500), d90: r.int(0, 200), older: r.int(0, 90) })],
  'raporlar/kur-farki': [12, (r) => ({ firm: r.pick(FIRMS), currency: r.pick(['USD', 'EUR']), amount: r.int(500, 40_000), date: r.date(1, 30) })],
  'entegrasyon/servis-kayitlari': [6, (r, i) => ({ date: r.date(0, 3), firm: ['Null Islands Ltd', 'Akın Tekstil A.Ş.', 'Undefined Labs Inc.', 'Toros Çelik', 'Null Islands Ltd', 'Safir Cam A.Ş.'][i], host: i % 2 ? 'api.example.com' : 'example.com', version: ['v1.2.3', 'v1.2.3', 'v2.0.0', 'v1.2.3', 'v2.0.1', 'v1.3.0'][i], file: ['rapor.pdf', 'siparis.liste.xlsx', 'irsaliye.xml', 'rapor.pdf', 'mutabakat.csv', 'stok.json'][i], payload: { requestId: 9000 + i, customer: null, discount: null, error: null, rawType: 'undefined', sentAt: r.date(0, 3), lines: [{ sku: `STK-${1000 + i}`, qty: r.int(1, 9), note: null }] } })],
  'entegrasyon/banka-hareketleri': [20, (r, i) => ({ no: `BNK${77000 + i}`, bank: r.pick(['Ziraat', 'Vakıf', 'Halk']), description: r.pick(['Gelen havale', 'EFT', 'POS tahsilatı', 'Masraf']), amount: r.money(60_000), bookedAt: r.date(0, 4) })],
  bildirimler: [6, (r) => ({ date: r.date(0, 2), text: r.pick(['Onay bekleyen ödeme var', 'Stok kritik seviyeye indi', 'Yeni sipariş alındı']) })],
  'ayarlar/kullanicilar': [18, (r, i) => ({ ...TYPES.person(r, i), email: `kullanici${i + 1}@example.com` })],
};

export function build(key, count, make) {
  return Array.from({ length: count }, (_, i) => make(rng(`${key}#${i}`), i));
}

export const listOf = (key) => (LISTS[key] ? build(key, ...LISTS[key]) : null);

export function generatedList({ path, type }) {
  return build(path, rng(path).int(8, 45), (r, i) => ({ id: i + 1, ...TYPES[type](r, i) }));
}

export const recentMoves = (seed) => build(`${seed}/son`, 5, (r) => ({ date: r.date(0, 30), owner: r.pick(PEOPLE), action: r.pick(['Kayıt güncellendi', 'Onaya gönderildi', 'Not eklendi']) }));

export const orderLines = (id) => build(`kalem${id}`, rng(id).int(3, 8), (r, i) => ({ line: i + 1, product: r.pick(PRODUCTS), quantity: r.int(1, 200), unit: r.pick(UNITS), amount: r.money(40_000) }));
export const orderShipments = (id) => build(`sevk${id}`, 2, (r, i) => ({ no: no('SVK', 200 + Number(id) + i), date: r.date(0, 10), depot: r.pick(DEPOTS), status: r.pick(DOC_STATUS) }));
export const lineStates = () => build(`hat${Date.now() >> 11}`, 6, (r, i) => ({ name: `Hat ${i + 1}`, speed: r.int(80, 120), produced: r.int(1000, 9000), state: i === 4 ? 'Duruş' : 'Çalışıyor' }));

export function summary() {
  const r = rng('ozet');
  return {
    cards: [
      { label: 'Bugünkü Sipariş', value: 48, hint: 'Düne göre +6' },
      { label: 'Açık Teklif', value: 127, hint: '14 tanesi bu hafta doluyor' },
      { label: 'Kritik Stok', value: 9, hint: '3 depoda' },
      { label: 'Geciken Tahsilat', value: 0, hint: 'Gecikme yok' },
    ],
    months: ['Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'].map((label) => ({ label, value: r.int(40, 100) })),
  };
}
