# Kaçan sorundan öğrenme

Bir kullanıcı, yönetici ya da geliştirici, taramanın göstermediği bir sorunu fark etti. Amaç aynı türden sorunu bir daha onlardan önce görmek.

## 1. Neden kaçtı

Son `ozet.md` dosyasına ve `ekranlar.json` içindeki satıra bak, tek cümleyle söyle. İlk uyan:

- **Raporda vardı**, öne çıkmadı ya da susturulmuştu. Bulgunun numarasını söyle, `ignore` kaydını göster.
- **Ekrana ya da detaya bakılmamış**: listede yok, süre yetmemiş, giriş ya da örnek kayıt eksik, istek engellenmiş.
- **Ayar eksik**: script ölçebilirdi ama ne bekleyeceğini bilmiyordu.
- **Ölçülemez**: iş bilgisi ya da göz gerekiyordu.

## 2. Bir daha kaçmasın

Script'in her gün kendisinin yakalayabildiğini soruya çevirme; ayar daha sağlamdır.

| Neden | Yapılacak |
|---|---|
| Boş gelmemesi gereken liste | `expectData: true` |
| Ekran listede yok | `ekranlar.json` dosyasına ekle |
| "Listele"ye basmadan dolmuyor | `steps` |
| Log kaynağı, eşik, susturma, `allowUrls` | `ayar.json` değişikliğini öner, onay al |
| Ölçülemez | Soru listesine ekle |

Script'in genel olarak yakalaması gereken ama yakalamadığı bir kusursa bunu lookout'un eksiği diye söyle.

## 3. Soruyu yaz

Projede `.sensei/lead.md` varsa oraya, o dosyanın kendi biçimiyle yaz: sensei aynı soruları iş yapılırken sorar, liste tek kalır. Yoksa `.lookout/sorular.md`:

```markdown
# Taramanın ölçemediği sorular

## İşin kuralları
- İtiraz edilmiş faturaya gecikme faizi işlemez. (2026-12)

## Sorular
- Tutar kalan borçtan mı hesaplanıyor, faturanın toplamından mı? Ne zaman: faiz, hatırlatma, bakiye gösteren ekran. Bak: kısmi ödenmiş kayıt. Nereden: ödenmiş faturaya faiz (2026-12).
```

Soru olaydan bir basamak genel olsun:

- "Gecikme faizinde kısmi ödeme düşünüldü mü?" dar: yalnız o ekranı yakalar.
- "Her durum düşünüldü mü?" hiçbir şey yakalamaz.
- "Tutar kalan borçtan mı hesaplanıyor?" doğru: bu sorunu bulurdu, sistemde en az iki başka yere daha uyar.

Benzer soru zaten varsa yenisini ekleme, onu keskinleştir. En çok 15 soru, 20 kural; dolunca birleştir ya da artık bir şey yakalamayanı çıkar. Kişi adı, müşteri adı, kayıt numarası ve alıntı yazma: dosya depoya girer.

Kullanıcı olayı bunun için getirdi, yazmak için ayrıca sorma; yazdığını göster.

## 4. Bugün başka nerede var

Aynı soruya uyan yerlerde tek hedefli arama yap. En çok 3 yer, dosya ve satırıyla; düzeltme. Bildirilen sorunun kendisi için `duzeltme.md` adımlarını öner.

En çok 8 satırda bitir: neden kaçtı, ne eklendi, başka nerede var, hangi dosyanın depoya girmesi gerekiyor.
