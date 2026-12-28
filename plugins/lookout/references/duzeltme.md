# Düzeltme adımları

Amaç: her düzeltme küçük, kanıtlı ve geri alınabilir olsun.

## Başlamadan

- İlgili depoda `git status` çalıştır. Kaydedilmemiş iş varsa dokunma, ne yapılacağını sor. `.lookout/ekranlar.json` hariç: oradaki fark taramanın eklediği yeni ekranlardır, ayrı commit yap.
- Güncel ana daldan yeni dal aç: `lookout/2026-12-29-denetim-kayitlari` gibi. UI ve backend ayrı depoysa ikisinde de aynı dal adını kullan.
- Bağımsız sorunları ayrı commit yap. Aynı nedenden gelenler tek commit olur.

## Her bulgu için

1. **Gör.** Sorunu düzeltmeden önce yeniden üret: ekran bulgusunda `--only`, API bulgusunda isteğin kendisi, log bulgusunda hatayı veren test.
2. **Nedeni düzelt.** Belirtiyi örtme. Timeout süresini uzatmak, hatayı `catch` ile yutmak, `overflow: hidden` ile taşmayı gizlemek düzeltme değildir. Tek çare buysa kullanıcıya söyle.
3. **Ortak yerde düzelt.** Sorun 30 ekranda görünüyorsa ortak bileşeni değiştir, sonra o ekranlardan birkaçını da doğrula.
4. **Doğrula.** Yereldeki UI'ı kaldırıp aynı ekranları tara:

   ```bash
   node "<script yolu>" --only /denetim-kayitlari --base-url http://localhost:4200
   ```

   `<script yolu>` check skill'inde kullandığın `run.mjs` yoludur. Komut geçmişi değiştirmez. Projenin kendi testlerini ve derlemesini de çalıştır.
5. **Göster.** Ne değişti, neden, önce ve sonra. Yerelde denenemeyen bir şey varsa (yalnız sunucuda çıkan timeout gibi) açıkça söyle.

## Kullanıcıya sormadan yapma

- Push, PR, birleştirme, yayına alma. Önce farkı göster, onay al.
- Veritabanı değişikliği: indeks, migration, veri düzeltme. Script'i hazırla, çalıştırmayı kullanıcıya bırak.
- Sunucuda işlem: yeniden başlatma, ayar değiştirme, log silme.
- Bağımlılık yükseltme ve bulguyla ilgisi olmayan temizlik.

## Düzeltilmeyecekler

Bilinen ya da kabul edilen bulguyu `.lookout/ayar.json` içindeki `ignore` listesine kullanıcı isterse ekle. Neden ve bitiş tarihi yaz ki sonsuza kadar susmasın:

```json
{ "id": "a1b2c3", "reason": "Yeni tablo bileşeniyle değişecek", "until": "2027-02-01" }
```

Kimlik özet dosyasında `id` olarak geçer.

## Bitince

Yapılanı, dalları, açık kalanları ve kimin bakması gerektiğini birkaç satırda yaz.
