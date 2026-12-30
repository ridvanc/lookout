# Tasarım değerlendirmesi

Amaç: "daha modern olsun" demek değil, geliştiricinin bugün uygulayabileceği küçük ve ölçülü değişiklikler önermek.

## İki kullanım

- **Günlük:** `Tasarım` başlığındaki bulgular ile göz kontrolü resimlerinden en çok 3 ekran seç. Her birine 2-3 satır yaz.
- **Ayrıntılı** (`/lookout:check tasarım /ekran`): ekranı `--only` ile tara, özetin `Görüntüler` bölümündeki `--tam.jpg` dosyasını (ekranın tamamı) aç, aşağıdaki bütün maddelere bak.

Önce projenin kendi düzenini öğren: aynı işi yapan ve iyi görünen bir ekran bul, onu örnek al. Öneri projedeki bileşen ve sınıflarla yapılabilir olsun. Yeni kütüphane, yeni renk, yeni yazı tipi önerme; 200 ekranın ortak dilini bir ekran için bozma.

## Neye bakılır

**Boşluk**
- Yan yana ya da alt alta kutular arasında kopukluk var mı? İçeriği az olan kutu sabit yükseklikle mi şişmiş?
- Form dar bir sütunda kalıp sağ taraf boş mu? 6'dan çok alan varsa 2-3 sütun düşün.
- Tersi: az içerik ekran boyunca yayılıp okumayı zorlaştırıyor mu?

**Alanların yeri**
- Birlikte doldurulanlar yan yana mı: il ile ilçe, başlangıç ile bitiş tarihi, miktar ile birim, tutar ile para birimi.
- Sıra işin akışına uyuyor mu? Önce kim ve ne, sonra ayrıntı, en son açıklama.
- Alan genişliği beklenen veriye uyuyor mu? Port, adet, tarih kısa; unvan, adres uzun.
- Sol kenarlar ve satır yükseklikleri aynı mı? Etiketler hep üstte ya da hep solda mı?
- Zorunlu alanlar ayırt ediliyor mu, 10'dan çok alan başlıklarla gruplanmış mı?

**İşin akışı**

Ekrandaki işi kullanıcı gibi baştan sona bir kez düşün.
- İşin bittiği ekrandan anlaşılıyor mu: ne eksik, ne boş, ne düzeltilecek? "94 / 834" değil "12 zorunlu alan eksik".
- Hangi tıklama, bekleme ya da başka ekrana bakma kalkabilir? Önizle, Uygula, Yenile düğmesi çoğu zaman sonucu kendiliğinden göstermekle kalkar.
- Seçimin başka yerde neyi değiştireceği, olmadan önce tek cümleyle yazıyor mu?
- Birden çok yerde kullanılan kayıt, listede nerede kullanıldığını söylüyor mu?
- Kod, kimlik ve kolon adı yerine kullanıcının sözcükleri mi var? Hata mesajı ne yapılacağını söylüyor mu?

**Öncelik**
- Ekranda tek bir ana düğme var mı, yeri diğer ekranlarla aynı mı? Sil düğmesi Kaydet'e yapışık mı?
- Kullanıcının en çok baktığı bilgi kaydırmadan görünüyor mu?

**Tablo**
- Sayılar sağa, metinler sola yaslı mı? En önemli kolon solda mı?
- Kolon sayısı ekrana sığıyor mu, sığmıyorsa hangileri detaya taşınabilir?
- Boş listede ne yapılacağı yazıyor mu?

## Nasıl yazılır

Her öneri dört şeyi söyler: hangi ekran, ne görünüyor (ölçüyle), ne yapılmalı, ne kazandırır. Kod yerini bulduysan ekle.

> **Hızlı Sipariş** (`/satis/hizli-siparis`): 12 alan tek sütunda, sağda 731 px boş, Kaydet için kaydırmak gerekiyor.
> Öneri: iki sütun yap. Solda Müşteri, Teslim Adresi, tarihler; sağda Ürün, Miktar ile Birim yan yana, Fiyat, İskonto. Açıklama altta tam genişlik.
> Kazanç: form kaydırmadan sığar. Yer: `order-quick.component.html:14`, `.form` yerine `.grid-form`.

Ayrıntılı istekte yeni yerleşimi metinle çiz ki kullanıcı kod yazılmadan karar verebilsin:

```
[Müşteri            ] [Ürün                ]
[Teslim Adresi      ] [Miktar  ] [Birim    ]
[Sipariş T.][Teslim ] [Fiyat   ] [İskonto  ]
[Açıklama                                  ]
```

## Dürüstlük

- Ölçülen kusur ile görüşünü ayır. "9 px kaymış" kusurdur, "iki sütun daha iyi olur" öneridir; öyle söyle.
- Ekranı iyi buluyorsan iyi de. Sayı doldurmak için öneri uydurma.
- Örnek kayıtla baktığını unutma: uzun metin, boş liste ve dar ekranda nasıl durduğunu görmediysen belirt.
- Aynı kusur çok ekrandaysa tek öneri yap ve ortak bileşeni göster.

Kullanıcı onaylamadan tasarım değiştirme. Uygularken `duzeltme.md` adımlarını izle, bitince önceki ve sonraki görüntüyü yan yana göster.
