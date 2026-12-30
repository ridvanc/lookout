# Ayarlar

## İçindekiler

- `.lookout/ayar.json`: proje ayarı, depoya girer
- `.lookout/ayar.yerel.json`: kişisel ayar, aynı alanlar, depoya girmez, öncekini ezer
- `.lookout/ekranlar.json`: ekran listesi
- `.lookout/sorular.md`: script'in ölçemediği, Claude'un her gün sorduğu sorular; depoya girer. `.sensei/lead.md` varsa yeni sorular oraya yazılır
- Log kaynağı örnekleri
- Ne nerede saklanır

## ayar.json

```json
{
  "project": "siparis-yonetimi",
  "env": "test",
  "baseUrl": "https://test.sirket.local",
  "repos": { "ui": ".", "backend": "../siparis-api" },
  "auth": { "loginPath": "/giris", "loginPattern": "/giris([/?#]|$)" },
  "logs": [
    { "name": "api", "type": "command", "command": "kubectl logs deploy/siparis-api -n test --since={since}", "repo": "../siparis-api" }
  ],
  "routeFiles": ["src/**/*{routes,router,Routes,Router,App}.{ts,tsx,js,jsx}"]
}
```

Giriş bilgisi bu klasöre yazılmaz. Her geliştiricinin kendi `~/.lookout/giris.json` dosyasında, sunucu adıyla durur. Script dosyayı ilk çalıştırmada boş satırla oluşturur, izni yalnız sahibine açıktır:

```json
{ "test.sirket.local": { "user": "", "pass": "" } }
```

| Alan | Varsayılan | Açıklama |
|---|---|---|
| `baseUrl` | zorunlu | Taranacak adres |
| `env` | `test` | Raporda görünür. `prod` ise aynı anda en çok 3 sekme açılır, yalnız adı detay, görüntüle gibi olan düğmelere basılır |
| `repos` | `{}` | Nedeni ararken bakılacak depolar |
| `auth.type` | `elle` | `elle`: `giris.json` doluysa kendisi girer, değilse geliştirici açılan pencerede giriş yapar. `form`: yalnız kendisi girer, pencere açmaz. `yok`: giriş yok |
| `auth.form` | kendisi bulur | Giriş formundaki alanların seçicileri (`user`, `pass`, `submit`). Yalnız script alanları bulamazsa yaz |
| `auth.form.userEnv`, `passEnv` | yok | Ad ve şifreyi `giris.json` yerine bu adlı ortam değişkenlerinden okur. CI için |
| `auth.loginPattern` | `/login`, `/giris`, `/auth`, `/sso` | Giriş sayfasını tanıyan desen (regex) |
| `auth.checkPath` | `/` | Oturum açık mı diye bakılan sayfa |
| `auth.loggedInSelector` | yok | `elle` girişte bitişi kesinleştiren öğe. İki aşamalı girişte yaz |
| `budgetMinutes` | `5` | Ekran taramasının süresi. Yetişmeyen ekran ertesi gün ilk sıraya geçer |
| `setupChunk` | `100` | Kurulum sürerken bir çalıştırmada kaç ekranın detaylarına inileceği |
| `detailMinutes` | `3` | Kurulum bittikten sonra detaylara ayrılan süre. Dün detayında sorun çıkan ekran önce gelir, sonra en uzun süredir inilmeyenler. `0` detayları kapatır |
| `allPopups` | `prod` dışında `true` | Pencere açabilecek her düğmeye basılır: Düzenle, Yeni, simge, kart, hücredeki bağlantı. Kaydet, sil, onayla, gönder gibi olanlara basılmaz. `false` ise yalnız adı detay, görüntüle, incele gibi olanlara basılır |
| `detailWords` | `[]` | `allPopups` kapalıyken de basılacak düğme adları, ör. `["Kart", "Ekstre"]`. Yalnız pencere açan düğmeleri yaz |
| `workers` | `5` | Aynı anda açılan sekme |
| `thresholds.pageMs` | `5000` | Bundan uzun açılan ekran yavaş |
| `thresholds.apiMs` | `2000` | Bundan uzun süren API çağrısı yavaş |
| `thresholds.logSlowMs` | `3000` | Logda bundan uzun işlem yavaş |
| `settleTimeoutMs` | `12000` | Ekranın durulması için en uzun bekleme |
| `logSince` | `auto` | `auto`: son kontrolden beri, en çok 4 gün. Ya da `16h` gibi sabit süre |
| `logs` | `[]` | Aşağıda |
| `routeFiles` | `[]` | Değişince "ekran listesi eskidi" uyarısı verir |
| `visualPerDay` | `18` | Her gün gözle bakılacak ekran sayısı, 9'arlı resim olur. O gün eklenen yeni ekranlar bunun üstüne gelir |
| `ignoreScreens` | `[]` | Listeye kendiliğinden eklenmeyecek adresler (regex). `["."]` yeni ekran aramayı kapatır |
| `ignore` | `[]` | Susturulan bulgular: `{ "id", "reason", "until" }` ya da `{ "match", "screen", "reason", "until" }` |
| `ignoreUrls` | `[]` | Hiç sayılmayacak istekler (regex): analitik, uzun yoklama |
| `ignoreConsole` | `[]` | Sayılmayacak konsol mesajları (regex) |
| `allowUrls` | `[]` | Engellenmeyecek istekler (regex): PUT, PATCH, DELETE ve düğmeye basınca giden, okuma gibi görünmeyen POST. Yalnız veri değiştirmediğinden eminsen |
| `spinnerSelector` | yok | Projeye özel yükleniyor göstergesi |
| `ignoreHttpsErrors` | `false` | Kendi imzalı sertifikalı test ortamı |
| `chromePath` | otomatik | Chrome ya da Edge yolu |
| `chromeArgs` | `[]` | Ek Chrome seçeneği, ör. `--auth-server-allowlist=*.sirket.local` |
| `viewport` | 1440x900 | Ekran boyutu |

## ekranlar.json

Tarama, bağlantısını gördüğü yeni ekranları sona ekler. Bir ekranı kalıcı çıkarmak için satırı sil ve adresini `ignoreScreens` alanına yaz.

```json
[
  { "path": "/siparisler", "name": "Siparişler", "priority": true, "expectData": true },
  { "path": "/siparisler/:id", "name": "Sipariş detayı", "from": "/siparisler" },
  { "path": "/raporlar/satis", "name": "Satış raporu", "steps": [{ "click": "text=Listele" }], "expectData": true },
  { "path": "/musteriler/:id", "name": "Müşteri detayı", "start": "/musteriler", "steps": [{ "dblclick": "table tbody tr" }] }
]
```

| Alan | Açıklama |
|---|---|
| `path` | Adres. Değişken parça `:id` gibi yazılır. `#` kullanan uygulamada `/#/siparisler` |
| `name` | Raporda görünen ad |
| `expectData` | Boş gelirse hata say |
| `priority` | Her gün önce tara, hatasını kritik say |
| `from` | Örnek kaydın bağlantısının bulunduğu liste ekranı |
| `sample` | Sabit örnek adres: `/siparisler/1042`. Listede bağlantı yoksa kullan |
| `start`, `steps` | Bu adresten başla, adımları uygula: `click`, `dblclick`, `wait` (ms). Hedef CSS seçici ya da `text=Listele` |
| `rowSelector` | Tablo yerine kart listesi varsa satır seçicisi |
| `tabs` | `false` ise sekmeler gezilmez |
| `details` | `false` ise detay pencereleri açılmaz |

## Log kaynağı örnekleri

Komutlarda `{since}` (`16h`), `{sinceISO}`, `{untilISO}`, `{sinceEpoch}` yerine zaman yazılır. `utc: true`, saat dilimi yazmayan ama UTC tutan loglar içindir.

```json
{ "name": "api", "type": "file", "path": "../siparis-api/logs/app-*.log", "repo": "../siparis-api" }
{ "name": "api", "type": "command", "command": "docker logs siparis-api --since {since} 2>&1" }
{ "name": "api", "type": "command", "command": "ssh test-sunucu 'cat /var/log/siparis/app.log'" }
{ "name": "elastic", "type": "command", "command": "curl -sS -H \"Authorization: ApiKey $ELASTIC_KEY\" \"https://elastic.sirket.local/api-*/_search?size=5000&sort=@timestamp:desc&q=log.level:(ERROR+OR+WARN)+AND+@timestamp:>=%22{sinceISO}%22\"" }
```

Elasticsearch ve Loki yanıtı, JSON log ve düz metin kendiliğinden tanınır. Token'ı komuta yazma, ortam değişkeni kullan.

## Ne nerede saklanır

- `.lookout/cikti/`: raporlar, görüntüler ve geçmiş. Depoya girmez. Son 7 kontrol tutulur.
- `~/.lookout/`: tarayıcı oturumu. Yalnız kullanıcının okuyabileceği izinle yazılır. Oturumu silmek için klasörü sil.

Raporda ekran görüntüsü ve log örneği vardır. Şifre, token, TCKN, IBAN, kart numarası, telefon ve e-posta log örneklerinde maskelenir; ekran görüntülerinde maskelenmez. Canlı ortam raporunu paylaşırken buna dikkat et.
