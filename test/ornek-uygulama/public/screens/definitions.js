// Menüden gelen tanım ekranları: liste + detay, tipine göre kolonlar.
import { chip, facts, fmt, h, listPage, loading, page, primary, screen, screens, table } from '../ui.js';

const COLUMNS = {
  def: [{ key: 'code', title: 'Kod' }, { key: 'name', title: 'Ad' }, { key: 'note', title: 'Açıklama' }, { key: 'updatedAt', title: 'Güncelleme', type: 'date' }, { key: 'status', title: 'Durum', type: 'status' }],
  doc: [{ key: 'no', title: 'Belge No' }, { key: 'firm', title: 'Cari' }, { key: 'date', title: 'Tarih', type: 'date' }, { key: 'amount', title: 'Tutar', type: 'money' }, { key: 'status', title: 'Durum', type: 'status' }],
  move: [{ key: 'code', title: 'Stok Kodu' }, { key: 'product', title: 'Ürün' }, { key: 'depot', title: 'Depo' }, { key: 'quantity', title: 'Miktar', type: 'number' }, { key: 'unit', title: 'Birim' }, { key: 'date', title: 'Tarih', type: 'date' }],
  person: [{ key: 'code', title: 'Sicil No' }, { key: 'name', title: 'Ad Soyad' }, { key: 'department', title: 'Departman' }, { key: 'city', title: 'Şehir' }, { key: 'date', title: 'Başlangıç', type: 'date' }, { key: 'status', title: 'Durum', type: 'status' }],
  plan: [{ key: 'no', title: 'Plan No' }, { key: 'subject', title: 'Konu' }, { key: 'owner', title: 'Sorumlu' }, { key: 'start', title: 'Başlangıç', type: 'date' }, { key: 'end', title: 'Bitiş', type: 'date' }, { key: 'status', title: 'Durum', type: 'status' }],
};
const show = { date: fmt.date, money: fmt.money, number: fmt.number, status: chip };

export function registerDefinitions(groups) {
  const known = new Set(screens.map((s) => s.path));
  for (const { path, name, type } of groups.flatMap((g) => g.items)) {
    if (!type || known.has(path)) continue;
    const [first, ...rest] = COLUMNS[type];
    screen(path, { title: name }, (ctx) => listPage(ctx, {
      title: name, url: path, cols: [{ ...first, link: (r) => `${path}/${r.id}` }, ...rest],
    }));
    screen(`${path}/:id`, { title: `${name} Detayı` }, async (ctx) => {
      const body = page(ctx, `${name} Detayı`, h('a', { href: path }, 'Listeye dön'), primary('Düzenle'));
      const { data } = await loading(body, ctx.get(`${path}/${ctx.params.id}`));
      body.append(
        h('div.panel', null, h('h2', null, 'Bilgiler'), facts(COLUMNS[type].map((c) => [c.title, (show[c.type] ?? String)(data[c.key])]))),
        h('div.panel', null, h('h2', null, 'Son İşlemler'), table([{ key: 'date', title: 'Tarih', type: 'dateTime' }, { key: 'owner', title: 'Kullanıcı' }, { key: 'action', title: 'İşlem' }], data.moves)));
    });
  }
}
