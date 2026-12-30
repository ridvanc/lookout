# Düzeltme adımları

Amaç: her düzeltme küçük, kanıtlı ve geri alınabilir olsun.

## Başlamadan

- İlgili depoda `git status` çalıştır. Kaydedilmemiş iş varsa dokunma, ne yapılacağını sor. `.lookout/ekranlar.json` hariç: oradaki fark taramanın eklediği yeni ekranlardır, ayrı commit yap.
- Güncel ana daldan yeni dal aç: `lookout/2026-12-29-denetim-kayitlari` gibi. UI ve backend ayrı depoysa ikisinde de aynı dal adını kullan.
- Bağımsız sorunları ayrı commit yap. Aynı nedenden gelenler tek commit olur.

## Her bulgu için

1. **Gör.** Sorunu düzeltmeden önce yeniden üret: ekran bulgusunda `--only`, API bulgusunda isteğin kendisi, log bulgusunda hatayı veren test. Test yazılabiliyorsa önce kırmızı olduğunu gör. Üretemiyorsan dur, ne denediğini söyle; tahminle düzeltme.
2. **Nedeni düzelt.** Belirtiyi örtme. Timeout süresini uzatmak, hatayı `catch` ile yutmak, `overflow: hidden` ile taşmayı gizlemek düzeltme değildir. Boş değeri göründüğü yerde kapatma, oluştuğu yerde düzelt. Tek çare belirtiyi örtmekse kullanıcıya söyle. Yalnız nedenin gerektirdiğini değiştir.
3. **Ortak yerde düzelt.** Sorun 30 ekranda görünüyorsa ortak bileşeni değiştir, sonra o ekranlardan birkaçını da doğrula.
4. **Doğrula.** Yereldeki UI'ı kaldırıp aynı ekranları tara:

   ```bash
   node "<script yolu>" --only /denetim-kayitlari --base-url http://localhost:4200
   ```

   `<script yolu>` check skill'inde kullandığın `run.mjs` yoludur. Komut geçmişi değiştirmez. Adres zaten yanıt veriyorsa yeni sunucu açma. Dokunduğun dosyaların testlerini ve derlemeyi tek komutta çalıştır; testlerin tamamı CI'ın işi.
5. **Benzerlerini ara.** Aynı yanlış başka yerde de olabilir: tek hedefli arama yap, bulduklarını dosya ve satırıyla yaz, düzeltme. Hatanın yanlış kaydettiği eski kayıtlar kaldıysa onları da söyle.
6. **Göster.** Ne değişti, neden, neden bugüne kadar görülmedi, önce ve sonra. Yerelde denenemeyen bir şey varsa (yalnız sunucuda çıkan timeout gibi) açıkça söyle.

## Dışarıdan göz

Düzeltme bir iş kuralını (hesap, onay ya da durum akışı, yetki) ya da 3'ten çok dosyayı değiştirdiyse ve `sensei:fresh-eyes` ajanı kuruluysa bir kez çalıştır. Yalnız kullanıcının isteğini kelimesi kelimesine, `git diff` komutunu, yeni dosyaların yolunu, soru listesinin yolunu ve cevap dilini ver; kendi gerekçeni yazma. Açık kusuru düzelt, gerisini "Dışarıdan göz:" diye aktar. Ajan yoksa atla.

## Kullanıcıya sormadan yapma

- Kimsenin karar vermediği iş kuralı, bugünkü sonuç yanlış görünse ve değişiklik tek satır olsa bile. Örneği ve bugün ne olduğunu yazıp sor ("Onaylayan izinde: talep bekliyor. Vekile düşsün mü?"). Cevabı soru listesindeki kurallara ekle ki bir daha sorulmasın.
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
