# submitcms/sdk

SubmitCMS'in resmî PHP istemcisi. PHP 8.2+, Laravel için hazır entegrasyon.

```bash
composer require submitcms/sdk
```

```php
use SubmitCms\Sdk\SubmitCms;

$sdk = new SubmitCms([
    'mode'   => 'production',   // ya da 'test'
    'token'  => getenv('SUBMIT_TOKEN'),
    'locale' => 'tr',
]);

// Ziyaretçiye içerik — oturum gerekmez
$posts = $sdk->delivery->records('blog', ['per_page' => 10]);

// Panel işlemleri — önce giriş
$sdk->auth->console($email, $password);
$sdk->records->create('blog', [
    'data'   => ['baslik' => 'Merhaba'],
    'status' => 'published',
]);
```

## Laravel

Paket keşfiyle otomatik yüklenir.

```bash
php artisan vendor:publish --tag=submitcms-config
```

```env
SUBMITCMS_TOKEN=site_token
SUBMITCMS_MODE=production
SUBMITCMS_LOCALE=tr
```

```php
use SubmitCms\Sdk\SubmitCms;

public function index(SubmitCms $sdk)
{
    return view('blog', ['posts' => $sdk->delivery->records('blog')]);
}
```

Facade de var: `SubmitCms::delivery()->records('blog')`.

## Hatalar

API 4xx/5xx döndüğünde tipli istisna fırlatılır. `errorCode()` backend'in
makine-okunur kodudur (`MODULE_DISABLED`, `ENV_REQUIRED`…) — mesaj değişebilir,
kod değişmez.

```php
use SubmitCms\Sdk\Exception\{ValidationException, ApiException};

try {
    $sdk->records->create('blog', $payload);
} catch (ValidationException $e) {
    return back()->withErrors($e->errors());
} catch (ApiException $e) {
    report($e);
}
```

## Medya adresleri

Yalnız `token` zorunludur. API kökü (`https://live.submitcms.com`) ve medya CDN'i
(`https://cdn.submitcms.com`, `Client::CDN_URL`) SDK'dan gelir. Kayıtlardaki görsel alanları
CDN'e göre yoldur; tam adres için `media()` kullanın:

```php
$sdk->media($record['data']['image_web']);  // 'site/a.webp' → 'https://cdn.submitcms.com/site/a.webp'
$sdk->media('');                            // ''  (boş yol boş kalır)
$sdk->cdnUrl();                             // 'https://cdn.submitcms.com'

new SubmitCms(['token' => $token, 'cdnUrl' => 'http://localhost:9000']);  // Laravel: SUBMITCMS_CDN_URL
```

## Toplu okuma

Birden çok public okumayı tek istekte gönderin (en çok 25 parça). Her parça `{ id, status, body }` olarak döner ve ayrı gösterim sayılır.

```php
$result = $sdk->delivery->batch([
    ['id' => 'footer', 'path' => 'records/page/item/footer'],
    ['id' => 'news',   'path' => 'records/blog', 'query' => ['per_page' => 3]],
]);
```

## Canlı görüşme

Ziyaretçi sitede hazır sorular sorar ve site sahibini görüntülü arar; sahip aramayı paneldeki
masadan açar. API cevapları, kayıtları ve WebRTC sinyalini taşır; ses ve görüntü iki tarayıcı
arasında gider. Websocket yoktur: iki taraf 1-2 saniyede bir sorar. Sitede `meet` modülü açık olmalıdır.

**Ziyaretçi** (yalnız site token'ı) `$sdk->delivery` altındadır. Arama, başlatılırken bir kez
verilen anahtarla (`key`) yönetilir; sonraki çağrılara siz verirsiniz, SDK `X-Meet-Key` başlığıyla gönderir.

```php
$sdk->setGuestId($guestId);                                   // isteğe bağlı: kayıtlarda ziyaretçiyi ayırt eder

$info = $sdk->delivery->meetInfo();                           // available, locale, greeting, questions
$answer = $sdk->delivery->meetAsk('Fiyatlar nedir?');
$audio = $answer['data']['audio'];                            // ses hazır değilse null
if ($audio !== null) {
    $bytes = $sdk->delivery->meetAnswerAudio($answer['data']['id'], $audio['url']);   // ham bayt ($audio['mime'])
}

$call = $sdk->delivery->meetStartCall()['data'];              // id, key, status, ring_timeout, ice_servers
$state = $sdk->delivery->meetCall($call['id'], $call['key'], $after);   // status, reason, signals
// Sinyal ancak masa aramayı açınca (status "accepted") gönderilir; çalarken 409 MEET_CALL_STATE döner.
$sdk->delivery->meetSignal($call['id'], $call['key'], 'offer', ['type' => 'offer', 'sdp' => $sdp]);
$sdk->delivery->meetHangup($call['id'], $call['key']);
```

**Masa** (oturum + site üyeliği) `$sdk->meet` altındadır. Aynı anda bir kişi oturur; `desk()` çağrısı
kesilirse masa kendiliğinden boşalır.

```php
$sdk->meet->sit();
$desk = $sdk->meet->desk($after);                             // seated, seated_by, mine, call
$sdk->meet->accept($callId);                                  // data.ice_servers
$sdk->meet->signal($callId, 'answer', ['type' => 'answer', 'sdp' => $sdp]);
$sdk->meet->live($callId);                                    // görüntü bağlandı
$sdk->meet->hangup($callId);                                  // ya da decline($callId)
$sdk->meet->leave();

$sdk->meet->saveAnswers('tr', [                               // dilin cevap takımını değiştirir
    ['slug' => 'merhaba', 'kind' => 'greeting', 'text' => 'Merhaba, nasıl yardımcı olabilirim?'],
    ['slug' => 'fiyat', 'kind' => 'answer', 'listed' => true, 'question' => 'Fiyatlar nedir?', 'keys' => ['fiyat'], 'text' => '…'],
]);
$sdk->meet->answers('tr');   $sdk->meet->calls();   $sdk->meet->questions();
```

Sinyalin `$data` alanı JSON nesnesi ya da dizisi olarak gider. Retlerde `errorCode()` makine
kodunu, `data()` varsa durumu verir:

```php
try {
    $sdk->delivery->meetStartCall();
} catch (ApiException $e) {
    if ($e->errorCode() === 'MEET_DESK_AWAY') { /* masada kimse yok */ }
}
```

Ret kodları: `MEET_DESK_AWAY` (masada kimse yok), `MEET_BUSY` (hat meşgul), `MEET_DESK_TAKEN`,
`MEET_NOT_SEATED`, `MEET_CALL_STATE` 409 · `MEET_NOT_FOUND`, `MEET_NO_ANSWERS`,
`MEET_AUDIO_NOT_READY` 404 · `MEET_SIGNAL_LIMIT` 429 · `MEET_TRY_AGAIN` 503.

**Takvimden randevu.** Ziyaretçi sitede gün ve saat seçer; randevu site sahibinin Google takvimine yazılır ve daveti Google
gönderir. Boş saatler: site sahibinin haftalık saatleri, eksi takvimdeki dolu aralıklar, eksi alınmış
randevular. Randevu, alınırken bir kez verilen anahtarla (`key`) görülür ve iptal edilir.

```php
$info = $sdk->delivery->meetInfo()['data'];
if ($info['booking']['enabled']) {                            // enabled, timezone, duration, horizon_days
    $free = $sdk->delivery->meetSlots('2026-12-28', '2027-01-03')['data'];
    // $free['slots']: ['2026-12-28T06:00:00Z', …] UTC; günler site sahibinin saat diliminde, en çok 31 gün

    $booking = $sdk->delivery->meetBook([                     // id, key, start, end, status, join_url
        'start' => $free['slots'][0],
        'name' => 'Deniz Kaya',
        'email' => 'deniz@example.com',
        'note' => 'Fiyatlar hakkında',                        // isteğe bağlı: company, note, timezone
    ])['data'];

    $sdk->delivery->meetBooking($booking['id'], $booking['key']);         // id, start, end, status, name
    $sdk->delivery->meetCancelBooking($booking['id'], $booking['key']);
}
```

Seçilen saat o arada dolduysa `meetBook()` 409 `MEET_SLOT_TAKEN` döner; `meetSlots()` ile listeyi tazeleyin.

**Ayarlar ve Google bağlantısı** (oturum + site üyeliği) `$sdk->meet` altındadır. Bağlanma iki çağrıdır:
`connectGoogle()` izin ekranının adresini verir; Google tarayıcıyı panele `calendar=granted`, `code`
ve `state` ile döndürür; `exchangeGoogle()` bağlantıyı tamamlar.

```php
$calendar = $sdk->meet->calendar();                           // connected, account, configured, settings
$sdk->meet->updateCalendar([                                  // gönderilmeyen alan olduğu gibi kalır
    'timezone' => 'Europe/Istanbul',
    'duration' => 30,                                         // dakika; ayrıca buffer, notice_hours, horizon_days
    'page_url' => 'https://site.com/{locale}/meet',           // katılma adresi buradan üretilir
    'hours' => ['mon' => [['09:00', '12:00'], ['13:00', '17:00']], 'tue' => [['09:00', '17:00']]],   // haftanın tamamını değiştirir
]);

$url = $sdk->meet->connectGoogle($returnUrl)['data']['url'];  // tarayıcıyı buraya yollayın
// Dönüşte: ?calendar=granted&code=…&state=…  (izin verilmediyse denied, istek geçersizse expired)
$sdk->meet->exchangeGoogle($code, $state);
$sdk->meet->disconnectGoogle();

$sdk->meet->bookings(['status' => 'confirmed', 'from' => gmdate('c')]);   // yaklaşan randevular
$sdk->meet->cancelBooking($bookingId);                        // site sahibi iptal eder
```

Randevu ret kodları: `MEET_SLOT_TAKEN` (seçilen saat artık boş değil), `MEET_BOOKING_STATE`,
`MEET_GOOGLE_STATE` (bağlanma isteği geçersiz ya da süresi dolmuş) 409 · `MEET_BOOKING_UNAVAILABLE`
(takvim bağlı değil ya da Google'a ulaşılamadı), `MEET_GOOGLE_NOT_CONFIGURED`, `MEET_GOOGLE_REFUSED` 503.

## Neler dahil değil

SDK yalnızca **canlı** uçları çağırır. submit.api'deki 507 endpoint'in 201'i
2026-07-30 panel emekliliği kararıyla kapatıldı ve 410 `PANEL_RETIRED` dönüyor;
bunların hiçbiri bu pakette yok. Kontrat testleri her derlemede bunu doğrular.

Kapsam dışı bırakılan canlı uçlar: cron tetikleyicileri, Stripe/Tami webhook
alıcıları ve OAuth yönlendirmeleri — üçü de sunucu-sunucu ya da tarayıcı
yönlendirmesiyle yürüdüğü için istemci kütüphanesine ait değil.

## Dokümantasyon

**https://submitcms.com/sdk** — her modülün her metodu, parametre tabloları,
kimlik gereksinimleri ve dört dilde çalışan örnekler.

## Lisans

MIT

## Diller

`locale` her yazımda kabul edilir: `tr`, `tr-TR`, `tr_TR`; `en`, `en-US`, `us`. API onu sitenin
kayıtlı koduna çevirir. Doğru kodlar ve bayraklar için katalog:

```php
$catalog = $sdk->locales->catalog();   // code tr_TR, bcp47 tr-TR, short tr, flag 🇹🇷, native Türkçe, aliases
$sdk->locales->add('en_US');           // sitede "en" olarak kaydedilir
```
