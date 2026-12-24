# com.submitcms:sdk (Kotlin)

SubmitCMS'in resmî Kotlin/Android istemcisi. Coroutines, OkHttp, kotlinx.serialization.

```kotlin
// build.gradle.kts
implementation("com.submitcms:sdk:1.0.0")
```

```kotlin
import com.submitcms.sdk.SubmitCms
import com.submitcms.sdk.SubmitConfig
import com.submitcms.sdk.SubmitMode

val sdk = SubmitCms(SubmitConfig(
    token = BuildConfig.SUBMIT_TOKEN,
    mode = SubmitMode.PRODUCTION,   // ya da TEST
    locale = "tr",
))

// Ziyaretçiye içerik — oturum gerekmez
val posts = sdk.delivery.records("blog", mapOf("per_page" to 10))

// Panel işlemleri — önce giriş
sdk.auth.console(email, password)
sdk.records.create("blog", mapOf(
    "data" to mapOf("baslik" to "Merhaba"),
    "status" to "published",
))
```

Tüm çağrılar `suspend`'dir ve içeride `Dispatchers.IO`'ya geçer — ana iş
parçacığından güvenle çağrılabilir, ayrıca `withContext` sarmanız gerekmez.

## Yanıtlar

İçerik tiplerini kullanıcı tanımladığı için yanıtlar `JsonObject` döner:

```kotlin
val title = posts["data"]?.jsonArray?.get(0)
    ?.jsonObject?.get("data")?.jsonObject?.get("baslik")?.jsonPrimitive?.content
```

## Hatalar

```kotlin
try {
    sdk.records.create("blog", payload)
} catch (e: SubmitValidationException) {
    e.payload?.get("errors")
} catch (e: SubmitApiException) {
    if (e.code == "MODULE_DISABLED") { /* ücretli modül kapalı */ }
}
```

## ProGuard

kotlinx.serialization kuralları kütüphaneyle birlikte gelir; ek yapılandırma gerekmez.

## Medya adresleri

Yalnız `token` zorunludur. API kökü (`https://live.submitcms.com`) ve medya CDN'i
(`https://cdn.submitcms.com`, `SubmitClient.CDN_URL`) SDK'dan gelir. Kayıtlardaki görsel alanları
CDN'e göre yoldur; tam adres için `media()` kullanın:

```kotlin
val url = sdk.media(imageWeb)   // "site/a.webp" → "https://cdn.submitcms.com/site/a.webp"
sdk.media("")                   // ""  (boş yol boş kalır)

SubmitConfig(token = token, cdnUrl = "http://localhost:9000")  // yerel kopya veya kendi CDN'iniz
```

## Toplu okuma

Birden çok public okumayı tek istekte gönderin (en çok 25 parça). Her parça `{ id, status, body }` olarak döner ve ayrı gösterim sayılır.

```kotlin
val result = sdk.delivery.batch(listOf(
    mapOf("id" to "footer", "path" to "records/page/item/footer"),
    mapOf("id" to "news", "path" to "records/blog", "query" to mapOf("per_page" to 3)),
))
```

## Canlı görüşme

Ziyaretçi sitede hazır sorular sorar ve site sahibini görüntülü arar; sahip aramayı paneldeki
masadan açar. API cevapları, kayıtları ve WebRTC sinyalini taşır; ses ve görüntü iki tarayıcı
arasında gider. Websocket yoktur: iki taraf 1-2 saniyede bir sorar. Sitede `meet` modülü açık olmalıdır.

**Ziyaretçi** (yalnız site token'ı) `sdk.delivery` altındadır. Arama, başlatılırken bir kez
verilen anahtarla (`key`) yönetilir; sonraki çağrılara siz verirsiniz, SDK `X-Meet-Key` başlığıyla gönderir.

```kotlin
sdk.setGuestId(guestId)                                        // isteğe bağlı: kayıtlarda ziyaretçiyi ayırt eder

val info = sdk.delivery.meetInfo()                             // available, locale, greeting, questions
val answer = sdk.delivery.meetAsk("Fiyatlar nedir?")
// Cevapta `audio` null değilse: audioUrl = audio.url
val audio: ByteArray = sdk.delivery.meetAnswerAudio(answerId, audioUrl)  // ham bayt (audio.mime)

val call = sdk.delivery.meetStartCall()                        // id, key, status, ring_timeout, ice_servers
val state = sdk.delivery.meetCall(id, key, after)              // status, reason, signals
// Sinyal ancak masa aramayı açınca (status "accepted") gönderilir; çalarken 409 MEET_CALL_STATE döner.
sdk.delivery.meetSignal(id, key, "offer", mapOf("type" to "offer", "sdp" to sdp))
sdk.delivery.meetHangup(id, key)
```

**Masa** (oturum + site üyeliği) `sdk.meet` altındadır. Aynı anda bir kişi oturur; `desk()` çağrısı
kesilirse masa kendiliğinden boşalır.

```kotlin
sdk.meet.sit()
val desk = sdk.meet.desk(after)                                // seated, seated_by, mine, call
val accepted = sdk.meet.accept(callId)                         // data.ice_servers
sdk.meet.signal(callId, "answer", mapOf("type" to "answer", "sdp" to sdp))
sdk.meet.live(callId)                                          // görüntü bağlandı
sdk.meet.hangup(callId)                                        // ya da decline(callId)
sdk.meet.leave()

sdk.meet.saveAnswers("tr", listOf(                             // dilin cevap takımını değiştirir
    mapOf("slug" to "merhaba", "kind" to "greeting", "text" to "Merhaba, nasıl yardımcı olabilirim?"),
))
sdk.meet.answers("tr");  sdk.meet.calls();  sdk.meet.questions()
```

Sinyalin `data` alanı JSON nesnesi olarak gider. Retlerde `SubmitApiException.code` makine
kodunu, `payload` yanıtın tamamını verir:

```kotlin
try {
    sdk.delivery.meetStartCall()
} catch (e: SubmitApiException) {
    if (e.code == "MEET_DESK_AWAY") { /* masada kimse yok */ }
}
```

Ret kodları: `MEET_DESK_AWAY` (masada kimse yok), `MEET_BUSY` (hat meşgul), `MEET_DESK_TAKEN`,
`MEET_NOT_SEATED`, `MEET_CALL_STATE` 409 · `MEET_NOT_FOUND`, `MEET_NO_ANSWERS`,
`MEET_AUDIO_NOT_READY` 404 · `MEET_SIGNAL_LIMIT` 429 · `MEET_TRY_AGAIN` 503.

`MEET_SIGNAL_LIMIT` 429 olduğu için `SubmitRateLimitException` olarak gelir (`code` = `RATE_LIMITED`).

**Takvimden randevu.** Ziyaretçi sitede gün ve saat seçer; randevu site sahibinin Google takvimine yazılır ve daveti Google
gönderir. Boş saatler: site sahibinin haftalık saatleri, eksi takvimdeki dolu aralıklar, eksi alınmış
randevular. Randevu, alınırken bir kez verilen anahtarla (`key`) görülür ve iptal edilir.

```kotlin
val info = sdk.delivery.meetInfo()                             // data.booking: enabled, timezone, duration, horizon_days
val free = sdk.delivery.meetSlots("2026-12-28", "2027-01-03")
// data.slots: ["2026-12-28T06:00:00Z", …] UTC; günler site sahibinin saat diliminde, en çok 31 gün

val booking = sdk.delivery.meetBook(mapOf(                     // id, key, start, end, status, join_url
    "start" to "2026-12-28T06:00:00Z",
    "name" to "Deniz Kaya",
    "email" to "deniz@example.com",
    "note" to "Fiyatlar hakkında",                             // isteğe bağlı: company, note, timezone
))

val state = sdk.delivery.meetBooking(id, key)                  // id, start, end, status, name
sdk.delivery.meetCancelBooking(id, key)
```

Seçilen saat o arada dolduysa `meetBook` 409 `MEET_SLOT_TAKEN` döner; `meetSlots` ile listeyi tazeleyin.

**Ayarlar ve Google bağlantısı** (oturum + site üyeliği) `sdk.meet` altındadır. Bağlanma iki çağrıdır:
`connectGoogle` izin ekranının adresini verir; Google tarayıcıyı panele `calendar=granted`, `code`
ve `state` ile döndürür; `exchangeGoogle` bağlantıyı tamamlar.

```kotlin
val calendar = sdk.meet.calendar()                             // connected, account, configured, settings
sdk.meet.updateCalendar(mapOf(                                 // gönderilmeyen alan olduğu gibi kalır
    "timezone" to "Europe/Istanbul",
    "duration" to 30,                                          // dakika; ayrıca buffer, notice_hours, horizon_days
    "page_url" to "https://site.com/{locale}/meet",            // katılma adresi buradan üretilir
    "hours" to mapOf("mon" to listOf(listOf("09:00", "12:00"), listOf("13:00", "17:00"))),   // haftanın tamamını değiştirir
))

val consent = sdk.meet.connectGoogle(returnUrl)                // data.url → tarayıcıyı buraya yollayın
// Dönüşte: ?calendar=granted&code=…&state=…  (izin verilmediyse denied, istek geçersizse expired)
sdk.meet.exchangeGoogle(code, state)
sdk.meet.disconnectGoogle()

val bookings = sdk.meet.bookings(mapOf("status" to "confirmed", "from" to "2026-12-24T00:00:00Z"))
sdk.meet.cancelBooking(bookingId)                              // site sahibi iptal eder
```

Randevu ret kodları: `MEET_SLOT_TAKEN` (seçilen saat artık boş değil), `MEET_BOOKING_STATE`,
`MEET_GOOGLE_STATE` (bağlanma isteği geçersiz ya da süresi dolmuş) 409 · `MEET_BOOKING_UNAVAILABLE`
(takvim bağlı değil ya da Google'a ulaşılamadı), `MEET_GOOGLE_NOT_CONFIGURED`, `MEET_GOOGLE_REFUSED` 503.

## Neler dahil değil

SDK yalnızca **canlı** uçları çağırır. submit.api'deki 507 endpoint'in 201'i
2026-07-30 panel emekliliği kararıyla kapatıldı ve 410 `PANEL_RETIRED` dönüyor;
bunların hiçbiri bu pakette yok. Kontrat testleri her derlemede bunu doğrular.

## Dokümantasyon

**https://submitcms.com/sdk** — her modülün her metodu, parametre tabloları,
kimlik gereksinimleri ve dört dilde çalışan örnekler.

## Lisans

MIT

## Diller

`locale` her yazımda kabul edilir (`tr`, `tr-TR`, `tr_TR`, `us`); API sitenin kayıtlı koduna çevirir. `locales.catalog()` dünya dillerini doğru kod (`tr_TR`), kısa kod, yerel ad ve bayrakla verir; `locales.add(code:)` her yazımı kabul eder.
