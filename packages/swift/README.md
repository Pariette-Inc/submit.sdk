# SubmitCMS (Swift)

SubmitCMS'in resmî Swift istemcisi. iOS 15+, macOS 12+, async/await.

```swift
// Package.swift
dependencies: [
    .package(url: "https://github.com/Pariette-Inc/submit.sdk-swift", from: "1.0.0")
]
```

```swift
import SubmitCMS

let sdk = SubmitCMS(config: .init(
    mode: .production,          // ya da .test
    token: "SITE_TOKEN",
    locale: "tr"
))

// Ziyaretçiye içerik — oturum gerekmez
let posts = try await sdk.delivery.records("blog", params: ["per_page": 10])
let title = posts.data?[0]["data"]?["baslik"]?.stringValue

// Panel işlemleri — önce giriş
try await sdk.auth.console(email: email, password: password)
try await sdk.records.create("blog", payload: [
    "data": ["baslik": "Merhaba"],
    "status": "published",
])
```

## Dinamik içerik ve `JSONValue`

İçerik tiplerini kullanıcı tanımlar — bir `blog` kaydının alanları her sitede
farklıdır, dolayısıyla gövde derleme zamanında bilinemez. Yanıtlar varsayılan
olarak `JSONValue` döner ve alt-indisle okunur:

```swift
let price = record.data?["commerce"]?["price"]?.doubleValue
```

Kendi `Decodable` tipinizi biliyorsanız istemciye verin:

```swift
struct Post: Decodable { let slug: String }
let typed: SubmitResponse<[Post]> = try await sdk.client.get("/api/public/records/blog", as: [Post].self)
```

## Hatalar

```swift
do {
    try await sdk.records.create("blog", payload: payload)
} catch SubmitError.validation(let message, let errors) {
    print(message, errors)
} catch SubmitError.api(let status, let code, _) where code == "MODULE_DISABLED" {
    // ücretli modül kapalı
}
```

`SubmitClient` bir `actor`'dır; başlık ve oturum durumu eşzamanlılık altında güvenlidir.

## Medya adresleri

Yalnız `token` zorunludur. API kökü (`https://live.submitcms.com`) ve medya CDN'i
(`https://cdn.submitcms.com`, `submitCDNURL`) SDK'dan gelir. Kayıtlardaki görsel alanları
CDN'e göre yoldur; tam adres için `media(_:)` kullanın:

```swift
let url = sdk.media(record.data?["image_web"]?.stringValue)  // "site/a.webp" → "https://cdn.submitcms.com/site/a.webp"
sdk.media("")                                                // ""  (boş yol boş kalır)

SubmitConfig(token: token, cdnURL: URL(string: "http://localhost:9000"))  // yerel kopya veya kendi CDN'iniz
```

## Toplu okuma

Birden çok public okumayı tek istekte gönderin (en çok 25 parça). Her parça `{ id, status, body }` olarak döner ve ayrı gösterim sayılır.

```swift
let result = try await sdk.delivery.batch([
    ["id": "footer", "path": "records/page/item/footer"],
    ["id": "news", "path": "records/blog", "query": ["per_page": 3]],
])
```

## Canlı görüşme

Ziyaretçi sitede hazır sorular sorar ve site sahibini görüntülü arar; sahip aramayı paneldeki
masadan açar. API cevapları, kayıtları ve WebRTC sinyalini taşır; ses ve görüntü iki tarayıcı
arasında gider. Websocket yoktur: iki taraf 1-2 saniyede bir sorar. Sitede `meet` modülü açık olmalıdır.

**Ziyaretçi** (yalnız site token'ı) `sdk.delivery` altındadır. Arama, başlatılırken bir kez
verilen anahtarla (`key`) yönetilir; sonraki çağrılara siz verirsiniz, SDK `X-Meet-Key` başlığıyla gönderir.

```swift
await sdk.setGuestId(guestId)                                  // isteğe bağlı: kayıtlarda ziyaretçiyi ayırt eder

let info = try await sdk.delivery.meetInfo()                   // available, locale, greeting, questions
let answer = try await sdk.delivery.meetAsk("Fiyatlar nedir?")
// Cevapta `audio` null değilse: audioUrl = audio.url
let audio: Data = try await sdk.delivery.meetAnswerAudio(answerId, url: audioUrl)   // ham bayt (audio.mime)

let call = try await sdk.delivery.meetStartCall()              // id, key, status, ring_timeout, ice_servers
let state = try await sdk.delivery.meetCall(id, key: key, after: after)   // status, reason, signals
// Sinyal ancak masa aramayı açınca (status "accepted") gönderilir; çalarken 409 MEET_CALL_STATE döner.
try await sdk.delivery.meetSignal(id, key: key, type: "offer", data: ["type": "offer", "sdp": sdp])
try await sdk.delivery.meetHangup(id, key: key)
```

**Masa** (oturum + site üyeliği) `sdk.meet` altındadır. Aynı anda bir kişi oturur; `desk()` çağrısı
kesilirse masa kendiliğinden boşalır.

```swift
try await sdk.meet.sit()
let desk = try await sdk.meet.desk(after: after)               // seated, seated_by, mine, call
let accepted = try await sdk.meet.accept(callId)               // data.ice_servers
try await sdk.meet.signal(callId, type: "answer", data: ["type": "answer", "sdp": sdp])
try await sdk.meet.live(callId)                                // görüntü bağlandı
try await sdk.meet.hangup(callId)                              // ya da decline(callId)
try await sdk.meet.leave()

try await sdk.meet.saveAnswers(locale: "tr", answers: [        // dilin cevap takımını değiştirir
    ["slug": "merhaba", "kind": "greeting", "text": "Merhaba, nasıl yardımcı olabilirim?"],
])
let answers = try await sdk.meet.answers(locale: "tr")
let calls = try await sdk.meet.calls()
let questions = try await sdk.meet.questions()
```

Sinyalin `data` alanı JSON nesnesi olarak gider. Retlerde `SubmitError.api` içindeki `code` makine kodudur:

```swift
do {
    _ = try await sdk.delivery.meetStartCall()
} catch SubmitError.api(_, let code, _) where code == "MEET_DESK_AWAY" {
    // masada kimse yok
}
```

Ret kodları: `MEET_DESK_AWAY` (masada kimse yok), `MEET_BUSY` (hat meşgul), `MEET_DESK_TAKEN`,
`MEET_NOT_SEATED`, `MEET_CALL_STATE` 409 · `MEET_NOT_FOUND`, `MEET_NO_ANSWERS`,
`MEET_AUDIO_NOT_READY` 404 · `MEET_SIGNAL_LIMIT` 429 · `MEET_TRY_AGAIN` 503.

`MEET_SIGNAL_LIMIT` 429 olduğu için `SubmitError.rateLimited` olarak gelir.

**Takvimden randevu.** Ziyaretçi sitede gün ve saat seçer; randevu site sahibinin Google takvimine yazılır ve daveti Google
gönderir. Boş saatler: site sahibinin haftalık saatleri, eksi takvimdeki dolu aralıklar, eksi alınmış
randevular. Randevu, alınırken bir kez verilen anahtarla (`key`) görülür ve iptal edilir.

```swift
let info = try await sdk.delivery.meetInfo()                   // data.booking: enabled, timezone, duration, horizon_days
let free = try await sdk.delivery.meetSlots(from: "2026-12-28", to: "2027-01-03")
// data.slots: ["2026-12-28T06:00:00Z", …] UTC; günler site sahibinin saat diliminde, en çok 31 gün

let booking = try await sdk.delivery.meetBook([                // id, key, start, end, status, join_url
    "start": "2026-12-28T06:00:00Z",
    "name": "Deniz Kaya",
    "email": "deniz@example.com",
    "note": "Fiyatlar hakkında",                               // isteğe bağlı: company, note, timezone
])

let state = try await sdk.delivery.meetBooking(id, key: key)   // id, start, end, status, name
try await sdk.delivery.meetCancelBooking(id, key: key)
```

Seçilen saat o arada dolduysa `meetBook` 409 `MEET_SLOT_TAKEN` döner; `meetSlots` ile listeyi tazeleyin.

**Ayarlar ve Google bağlantısı** (oturum + site üyeliği) `sdk.meet` altındadır. Bağlanma iki çağrıdır:
`connectGoogle` izin ekranının adresini verir; Google tarayıcıyı panele `calendar=granted`, `code`
ve `state` ile döndürür; `exchangeGoogle` bağlantıyı tamamlar.

```swift
let calendar = try await sdk.meet.calendar()                   // connected, account, configured, settings
try await sdk.meet.updateCalendar([                            // gönderilmeyen alan olduğu gibi kalır
    "timezone": "Europe/Istanbul",
    "duration": 30,                                            // dakika; ayrıca buffer, notice_hours, horizon_days
    "page_url": "https://site.com/{locale}/meet",              // katılma adresi buradan üretilir
    "hours": ["mon": [["09:00", "12:00"], ["13:00", "17:00"]], "tue": [["09:00", "17:00"]]],   // haftanın tamamını değiştirir
])

let consent = try await sdk.meet.connectGoogle(returnUrl: returnUrl)   // data.url → tarayıcıyı buraya yollayın
// Dönüşte: ?calendar=granted&code=…&state=…  (izin verilmediyse denied, istek geçersizse expired)
try await sdk.meet.exchangeGoogle(code: code, state: state)
try await sdk.meet.disconnectGoogle()

let bookings = try await sdk.meet.bookings(params: ["status": "confirmed", "from": "2026-12-24T00:00:00Z"])
try await sdk.meet.cancelBooking(bookingId)                    // site sahibi iptal eder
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
