# Lookout

**Türkçe** · [English](README.en.md)

Sorunu kullanıcı arayıp söylemeden önce bulmak için bir Claude Code plugin'i. Her sabah tek komutla tüm ekranları ve backend loglarını tarar, bozuk yerleri önem sırasıyla gösterir, seçtiklerinizi UI ve backend kodunda birlikte düzeltir.

```
/lookout:check
```

## Neleri yakalar

**Görünüm:** kaydırınca kayan, kaybolan ya da üstü örtülen tablo başlığı, kolonla hizasız başlık, yatay taşma, kesik ya da okunmayan yazı, tıklanamayan düğme, `undefined` ve `Invalid Date` gibi ham değerler, çevrilmemiş metin.

**Detaylar:** her ekrandaki popup'ı ve yandan açılan paneli (drawer) açar. Adı Detay olsun, Düzenle ya da Yeni olsun fark etmez; simgeye, karta, satıra, hücredeki kayıt numarasına, akordeona ve ⋮ menüsüne de basar. Açılan pencerenin içindeki detayları da, onların içindekileri de açar; yeni bir şey kalmayana kadar iner. En dipteki hatayı `Detay › Kalemler › Geçmiş` gibi yoluyla yazar. Basınca hiçbir şey açmayan detay düğmesini de bildirir.

**Veri:** boş gelen denetim kaydı, API kayıt döndürdüğü hâlde boş kalan tablo, dün dolu bugün boş ekran, çöken ekran, "Sayfa bulunamadı"ya çıkan bağlantı.

**Hız:** yavaş ekran, yavaş ya da yanıt vermeyen API, kaybolmayan yükleniyor göstergesi, aynı isteğin tekrar tekrar atılması.

**Tutarsızlık:** düğmesi, tablosu ya da tarih biçimi diğer ekranlardan farklı olan ekran.

**Tasarım:** içeriğin ortasında kalan gereksiz boşluk, hizası ya da boyu tutmayan form alanı, dar sütuna sıkışmış ya da ekran boyu uzayan form. Claude ekran görüntülerine de bakıp somut yerleşim önerisi yazar. Tek ekranı ayrıntılı değerlendirmek için `/lookout:check tasarım /ekran/yolu`.

**Log:** timeout, deadlock, tükenen bağlantı havuzu, bellek hatası, 5xx, yavaş sorgu. Aynı hatalar tek satırda toplanır ve ilgili ekrana bağlanır.

Her bulgu "yeni", "devam ediyor" ya da "düzeldi" diye işaretlenir. Hatalı ve yavaş ekranlara ikinci kez bakılır, böylece anlık takılma ile kalıcı sorun ayrılır.

## Gerekenler

Node 22 ya da üstü ve Chrome ya da Edge. Başka paket kurulmaz.

## Kurulum

**1. Projede ilk kişi.** Claude Code'u projenin klasöründe açar ve sırayla yazar:

```
/plugin marketplace add ridvanc/lookout
/plugin install lookout@lookout
/lookout:setup
```

`/lookout:setup` ekranları, giriş yöntemini ve logları bulur, `.lookout/` klasörüne yazar, ilk taramayı yapar. Plugin'i ekibe tanıtan ayarı da `.claude/settings.json` dosyasına ekler. İkisi de depoya girer.

Kurulum 100'er ekranlık parçalarla ilerler, her parça kendi raporunu verir. Sıradaki parça için `/lookout:setup devam` yazın. Yazmasanız da her sabahki `/lookout:check` 100 ekran daha ilerletir. Kurulum sürerken sabah kontrolü 20 dakikayı bulabilir, kurulum bitince detaylara ayrılan süre 3 dakikaya iner.

**2. Diğer geliştiriciler.** Depoyu güncelleyip projeyi Claude Code'da açar. Plugin'i kurma önerisini kabul eder, `/lookout:check` yazar. Öneri çıkmazsa yukarıdaki ilk iki komutu yazar. Setup'ı tekrar çalıştırmaz. Giriş bilgisini bir kez kendi `~/.lookout/giris.json` dosyasına yazar. Backend deposu başka klasördeyse yolunu `.lookout/ayar.yerel.json` dosyasına yazar, bu dosya depoya girmez.

**Giriş bilgisi.** İlk çalıştırma `~/.lookout/giris.json` dosyasını oluşturur. Kullanıcı adınızı ve şifrenizi bir kez yazın, oturum düşünce lookout kendisi girer:

```json
{ "test.sirket.local": { "user": "", "pass": "" } }
```

Boş bırakırsanız tarayıcı penceresi açılır, girişi siz yaparsınız.

**3. Başka projeler.** Plugin bilgisayara bir kez kurulur. Her projede yalnız `/lookout:setup` çalıştırılır.

**Her gün ne olur.** Günün ilk `/lookout:check` komutu bütün ekranları açar, çünkü dün sağlam olan ekran bugün bozulmuş olabilir; süre `budgetMinutes` ile sınırlıdır, yetişmeyen ekran ertesi gün ilk sıraya geçer. Aynı gün yeniden çalıştırınca yalnız arızası açık, öncelikli ve o gün bakılmamış ekranlara bakar. Hepsine baştan baksın isterseniz `/lookout:check hepsine baştan bak` yazın.

**Kaçan sorun.** Bir kullanıcı ya da yönetici sorunu sizden önce fark ettiyse `/lookout:check kaçan <sorun>` yazın. Claude neden kaçtığını bulur; ölçülebiliyorsa ayara, ölçülemiyorsa `.lookout/sorular.md` listesine yazar ve her gün sorar. Projede [sensei](https://github.com/ridvanc/sensei) varsa ikisi aynı listeyi kullanır.

Sonradan gelen ekranları günlük tarama kendisi bulur, bakar ve listeye ekler. React Router kullanan projede menüde olmayan ekranları da bulur.

Setup'ın eklediği ekip ayarı şudur:

```json
{
  "extraKnownMarketplaces": {
    "lookout": {
      "source": { "source": "github", "repo": "ridvanc/lookout" },
      "autoUpdate": true
    }
  },
  "enabledPlugins": { "lookout@lookout": true }
}
```

`plugin.json` içinde sürüm numarası bilerek yok: her commit yeni sürüm sayılır.

## Güvenlik

- Tarama ekranlarda gezer, sekmeleri açar. Detay ekranının adresini bağlantıdan öğrenemezse listedeki ilk satıra tıklar. Popup ararken düğmelere, simgelere, kartlara, satırlara ve menülere basar; adı ya da simgesi kaydet, sil, onayla, gönder gibi olanlara basmaz. Düzenle ve Yeni düğmelerinin açtığı forma bakar, kaydetmeden kapatır. Bilgisayara dosya indirmez.
- PUT, PATCH ve DELETE istekleri tarayıcıdan çıkmadan engellenir. POST ekran açılırken engellenmez, çünkü birçok sistem aramayı POST ile yapar. Ne yaptığı adından belli olmayan bir düğmeye basınca, adresi okuma gibi görünmeyen POST da engellenir; engellenen adresler raporda yazar.
- Bu ayrım adlara bakar, kesin değildir. Test ortamında çalıştırın. `env` ayarı `prod` ise yalnız adı detay, görüntüle, incele gibi olan düğmelere basılır.
- Giriş bilgisi ve oturum proje klasöründe değil, `~/.lookout/` altında, yalnız sizin okuyabileceğiniz izinle durur. Şifre `giris.json` içinde düz metindir: test kullanıcısı kullanın, başka yerde kullandığınız şifreyi yazmayın. Şifre rapora ve çıktıya yazılmaz, yalnız yanında yazan sunucunun giriş sayfasında kullanılır.
- Log örneklerinde şifre, token, TCKN, IBAN, kart, telefon ve e-posta maskelenir. Ekran görüntüleri maskelenmez.
- Log komutları `.lookout/ayar.json` içinden çalışır. Bu dosyadaki değişikliği kod gibi inceleyin.

## Geliştirme

`plugins/lookout` plugin'in kendisi, `test/ornek-uygulama` bilerek bozulmuş örnek sistemdir. Kural eklerken önce örnek uygulamaya hatalı bir ekran ve benzeyen doğru bir ekran ekleyin.

```bash
node --test "test/*.test.mjs"
```
