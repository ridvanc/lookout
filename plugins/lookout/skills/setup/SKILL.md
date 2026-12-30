---
name: setup
description: Lookout günlük kontrolünü bir projeye kurar ya da ekran listesini günceller. Projenin ekranlarını, giriş yöntemini ve log kaynaklarını bulup .lookout/ klasörüne yazar, ilk taramayı yapar. Kullanıcı "sabah kontrolünü kur", "ekran listesini güncelle", "log kaynağı ekle" dediğinde ya da .lookout/ayar.json olmadan sabah kontrolü istendiğinde kullan.
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/run.mjs" *), Read, Grep, Glob
---

# Lookout kurulumu

Bir kez yapılır, sonucu depoya girer ve tüm ekip kullanır. Bütün ayar alanları: `${CLAUDE_PLUGIN_ROOT}/references/ayarlar.md`. Yazmaya başlamadan oku.

`.lookout/` zaten varsa baştan kurma. Neyin eksik ya da eski olduğuna bak, yalnız onu güncelle. Kullanıcı "devam" dediyse bunlara bakmadan 4. adımdaki `--setup` komutunu çalıştır: kurulum kaldığı yerden sürer.

## 1. Projeyi tanı

Kodda kendin bul: UI ve backend depoları (yan klasörlere de bak), UI çatısı, yönlendirme dosyaları, backend'in log ayarı (`logback.xml`, `appsettings.json`, `docker-compose.yml`, k8s dosyaları).

Bulamadıklarını tek seferde sor:

- Hangi ortam taranacak? Test ya da staging öner. Canlı da olur, tarama veri değiştirmez, ama yük bindirir.
- Loglara nasıl ulaşılıyor? Dosya, `kubectl`, `docker`, Elasticsearch, Loki. Okuma izni varsa canlı ortamın logunu öner, ekranlar testte taransa bile: gerçek kullanıcının yaşadığı hata yalnız orada görünür. Kaynağın adına ortamı yaz, ör. `api-canli`.
- Kullanıcıların ya da yöneticinizin sizden önce fark ettiği son iki üç sorun neydi? Kendi cümleleriyle yeter; hatırlamıyorlarsa geç.
- Giriş nasıl? Kullanıcı adı ve şifreyle giriliyorsa kontrol her sabah kendisi girer. SMS kodu gibi ek adım varsa oturum düştükçe geliştirici açılan pencerede giriş yapar.

Şifre ve token isteme, dosyaya yazma. Giriş bilgisi her geliştiricinin kendi `~/.lookout/giris.json` dosyasında durur. Script ilk çalıştırmada boş satırını ekler; kullanıcıya yolu söyle, kendisi doldursun. O dosyayı açma, içeriğini okuma: şifre sohbete girer.

## 2. Ayarı yaz

`.lookout/ayar.json` oluştur. Geliştiriciden geliştiriciye değişen yollar `.lookout/ayar.yerel.json` dosyasına gider, o dosya depoya girmez.

Log komutları her sabah kendiliğinden çalışır. Yalnız okuyan komut yaz ve kullanıcıya göster.

## 3. Ekran listesini çıkar

En önemli adım bu: listede olmayan ekrana kimse bakmaz.

1. Yönlendirme dosyalarını oku. İç içe ve sonradan yüklenen (lazy) modülleri takip et, tam yolları çıkar.
2. Çalışan sistemden doğrula:
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/run.mjs" --discover
   ```
   Sonuç `.lookout/cikti/kesif.json` dosyasına yazılır. Bu adım için `ayar.json` yeterli.
   React Router kullanan projede keşif, menüde olmayan ekranları da bulur. `useRoutes` ile yazılmış rotaları göremez, onları koddan oku.
3. İkisini birleştirip `.lookout/ekranlar.json` yaz. Yalnız kodda olan menüsüz ekrandır, ekle. Yalnız keşifte olan kodda gözden kaçmıştır, ekle.

Her ekran için düşün:

- `expectData: true`: her gün kayıt olması gereken ekranlar. Denetim kaydı, işlem geçmişi, sipariş listesi. Boş gelirse hata sayılır. Boş olması doğal ekrana koyma, her sabah yanlış alarm verir.
- `priority: true`: durursa iş duran en çok 10-15 ekran. Her gün ilk sırada taranır.
- `from`: `/siparisler/:id` gibi detay ekranında örnek kaydın bulunacağı liste ekranı.
- `start` ve `steps`: "Listele" düğmesine basmadan dolmayan ya da satıra tıklayınca açılan ekranlar. Kaydet, sil, onayla gibi düğmeleri yazma; script zaten basmaz.

Kullanıcının 1. adımda anlattığı sorunlar için `${CLAUDE_PLUGIN_ROOT}/references/kacan.md` dosyasının 2. ve 3. bölümünü uygula: ölçülebileni ekran ayarına, ölçülemeyeni soru listesine yaz.

Çıkış, dosya indirme ve yazdırma adreslerini listeye alma.

## 4. Dene

Önce 5 farklı ekranla başla: bir liste, bir detay, bir form, denetim kaydı, sekmeli bir ekran.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/run.mjs" --only /siparisler,/denetim-kayitlari
```

`ekran/` klasöründeki görüntülere bak: gerçekten doğru ekran mı, veri yüklenmiş mi, yoksa giriş sayfası mı? Sonra kurulumun ilk parçasını arka planda (`run_in_background`) çalıştır:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/run.mjs" --setup
```

Her parça, detayına hiç inilmemiş 100 ekranı alır, önce `priority` olanları. Detay düğmelerini, onların açtığı pencerelerin içindekileri de sonuna kadar açar. Özetteki "Kurulum sürüyor" satırı kalanı söyler. Kalan varsa hepsini bir oturumda bitirmeye çalışma: ilk parçanın sonucunu göster, kullanıcı isterse sıradakini çalıştır. İstemezse her sabahki kontrol 100 ekran daha ilerletir.

İlk taramada çok bulgu çıkar. Kullanıcıyla geç:

- Yanlış alarmı kaynağında kes: sürekli açık istek `ignoreUrls`, tanınmayan yükleniyor göstergesi `spinnerSelector`, gürültülü konsol mesajı `ignoreConsole`.
- Sistem genelde yavaşsa eşikleri yükselt. Her ekran "yavaş" çıkarsa kimse listeyi okumaz.
- Bir parça 20 dakikayı aşıyorsa `workers` değerini artır ya da `setupChunk` değerini küçült; test sunucusu zorlanırsa azalt.

## 5. Bitir

Ekipteki herkes aynı kontrolü çalıştırabilsin diye plugin'i projeye tanıt. `.claude/settings.json` dosyasına şunları ekle, içindeki diğer ayarları koru:

```json
{
  "extraKnownMarketplaces": {
    "lookout": { "source": { "source": "github", "repo": "ridvanc/lookout" }, "autoUpdate": true }
  },
  "enabledPlugins": { "lookout@lookout": true }
}
```

Projeyi açan geliştiriciye Claude Code plugin'i kurmayı kendisi önerir.

Kullanıcıya özetle: kaç ekran, hangi log kaynakları, ne kadar sürdü, neye bakılamıyor, diğer geliştiricilerin kendi bilgisayarında ne tanımlaması gerekiyor (`~/.lookout/giris.json` içindeki kullanıcı adı ve şifre, farklıysa `ayar.yerel.json`). `.lookout/ayar.json`, `.lookout/ekranlar.json`, `.lookout/.gitignore`, varsa soru listesi (`.lookout/sorular.md` ya da `.sensei/lead.md`) ve `.claude/settings.json` depoya girecek; commit için onay al.
