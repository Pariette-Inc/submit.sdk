# submitcms

SubmitCMS'in resmî JavaScript/TypeScript istemcisi. Node.js 18+ ve tarayıcı.

```bash
npm i submitcms
```

```ts
import { SubmitCms } from 'submitcms'

const sdk = new SubmitCms({
  mode: 'production',           // isteğe bağlı: varsayılan 'production', ya da 'test'
  token: process.env.SUBMIT_TOKEN!,
  locale: 'tr',
})

// Ziyaretçiye içerik — oturum gerekmez
const { data, meta } = await sdk.delivery.records('blog', { per_page: 10 })

// Panel işlemleri — önce giriş
await sdk.auth.console({ email, password })
await sdk.records.create('blog', {
  data: { baslik: 'Merhaba' },
  status: 'published',
})
```

## Diller

`locale` her yazımda kabul edilir: `tr`, `tr-TR`, `tr_TR`; `en`, `en-US`, `us`. API onu sitenin
kayıtlı koduna çevirir (sitede `en` varsa `en-US` → `en`). Doğru kodlar ve bayraklar için katalog:

```ts
const { data } = await sdk.locales.catalog()      // [{ code: 'tr_TR', bcp47: 'tr-TR', short: 'tr', flag: '🇹🇷', native: 'Türkçe', aliases: [...] }, ...]
await sdk.locales.add('en_US')                     // sitede "en" olarak kaydedilir, adı "English"
```

## İki tür kimlik

**Site token'ı** hangi siteye bağlandığınızı söyler; gizli değildir, her istekte
`SubmitToken` başlığıyla gider. **Oturum (JWT)** kullanıcının kim olduğunu söyler;
`auth.login()` sonrası SDK bunu kendisi yazar.

Çok siteli panellerde `sdk.setEnvironment(token)` ile aktif siteyi değiştirin —
`EnvToken` başlığı yapılandırmadaki token'ı ezer.

## Taşıma katmanı

- 401'de otomatik JWT yenileme (`onTokenRefresh` verirseniz), eşzamanlı istekler kuyruğa alınır
- Ağ ve 5xx hatalarında üstel bekleyerek yeniden deneme
- 429'da `Retry-After` süresine saygı — üstel geri çekilme uygulanmaz
- Aynı GET'in paralel çağrılarını tekilleştirme
- `sdk.client.on('auth:expired' | 'error:rate-limit' | …)` olayları
- `mock: true` ile ağa çıkmadan fixture yanıt

## Medya adresleri

Yalnız `token` zorunludur. API kökü (`https://live.submitcms.com`) ve medya CDN'i
(`https://cdn.submitcms.com`) SDK'dan gelir. Kayıtlardaki görsel alanları CDN'e göre yoldur;
tam adres için `media()` kullanın:

```ts
sdk.media(record.data.image_web)   // 'site/a.webp' → 'https://cdn.submitcms.com/site/a.webp'
sdk.media('')                      // ''  (boş yol boş kalır)
sdk.media('https://x.test/a.png')  // tam adres aynen döner
sdk.cdnUrl                         // 'https://cdn.submitcms.com'  (CDN_URL sabiti de dışa açık)

new SubmitCms({ token, cdnUrl: 'http://localhost:9000' })  // yerel kopya veya kendi CDN'iniz
```

## Toplu okuma

Aynı anda yapılan `sdk.delivery` okumaları kendiliğinden gruplanır: 50 çağrı 50 istek değil, en çok 25 parçalık birkaç `POST /api/public/batch` isteği olur. Kod değişmez.

```ts
const [footer, news] = await Promise.all([
  sdk.delivery.record('page', 'footer'),     // ikisi tek istekte gider
  sdk.delivery.records('blog', { per_page: 3 }),
])
```

- Her çağrı kendi sonucunu alır; bulunamayan kayıt yalnız kendi çağrısında `SubmitError` (404) verir.
- Her parça ayrı gösterim sayılır.
- Ayar: `batch: { wait: 5, max: 25 }` (varsayılan), `batch: false` kapatır. `signal` verilen istek tek başına gider.
- Elle: `sdk.delivery.batch([{ id, path, query }])` → `{ id, status, body }[]`.

## Canlı görüşme

Ziyaretçi sitede hazır sorular sorar ve site sahibini görüntülü arar; sahip aramayı paneldeki
masadan açar. API cevapları, kayıtları ve WebRTC sinyalini taşır; ses ve görüntü iki tarayıcı
arasında gider. Websocket yoktur: iki taraf 1-2 saniyede bir sorar. Sitede `meet` modülü açık olmalıdır.

**Ziyaretçi** (yalnız site token'ı) `sdk.delivery.meet` altındadır. Arama, başlatılırken bir kez
verilen anahtarla (`key`) yönetilir; sonraki çağrılara siz verirsiniz, SDK `X-Meet-Key` başlığıyla gönderir.

```ts
sdk.setGuestId(guestId)                                   // isteğe bağlı: kayıtlarda ziyaretçiyi ayırt eder

const { data: info } = await sdk.delivery.meet.info()     // { available, locale, greeting, questions }
const { data: answer } = await sdk.delivery.meet.ask('Fiyatlar nedir?')
if (answer.audio) {
  const bytes = await sdk.delivery.meet.answerAudio(answer.id, answer.audio.url)   // ArrayBuffer (answer.audio.mime)
}

const { data: call } = await sdk.delivery.meet.startCall()       // { id, key, status, ring_timeout, ice_servers }

let after = 0
const { data } = await sdk.delivery.meet.call(call.id, call.key, { after })   // 1-2 saniyede bir
for (const signal of data.signals) after = signal.id             // { id, type, data }
// data.status: 'ringing' | 'accepted' | 'live' | 'ended'; bittiyse data.reason

// Sinyal ancak masa aramayı açınca (status 'accepted') gönderilir; çalarken 409 MEET_CALL_STATE döner.
await sdk.delivery.meet.signal(call.id, call.key, 'offer', { type: 'offer', sdp })

await sdk.delivery.meet.hangup(call.id, call.key)
```

**Masa** (oturum + site üyeliği) `sdk.meet` altındadır. Aynı anda bir kişi oturur; `desk()` çağrısı
kesilirse masa kendiliğinden boşalır.

```ts
await sdk.meet.sit()
const { data: desk } = await sdk.meet.desk({ after })            // { seated, seated_by, mine, call }
if (desk.call?.status === 'ringing') {
  const { data } = await sdk.meet.accept(desk.call.id)           // data.ice_servers
  await sdk.meet.signal(desk.call.id, 'answer', { type: 'answer', sdp })
  await sdk.meet.live(desk.call.id)                              // görüntü bağlandı
}
await sdk.meet.hangup(callId)                                    // ya da decline(callId)
await sdk.meet.leave()

await sdk.meet.saveAnswers('tr', [                               // dilin cevap takımını değiştirir
  { slug: 'merhaba', kind: 'greeting', text: 'Merhaba, nasıl yardımcı olabilirim?' },
  { slug: 'fiyat', kind: 'answer', listed: true, question: 'Fiyatlar nedir?', keys: ['fiyat'], text: '…' },
  { slug: 'bilmiyorum', kind: 'unknown', text: 'Bunu bilmiyorum.' },
])
await sdk.meet.answers({ locale: 'tr' })                         // ses durumu: audio_status
await sdk.meet.calls({ per_page: 20 })                           // arama dökümü
await sdk.meet.questions()                                       // sorulan sorular
```

Sinyalin `data` alanı JSON nesnesi ya da dizisi olmalıdır; düz metin 422 döner. Retlerde
`SubmitError.errorCode` makine kodunu, `SubmitError.data` varsa durumu taşır:

```ts
try {
  await sdk.delivery.meet.startCall()
} catch (error) {
  if (error instanceof SubmitError && error.errorCode === 'MEET_DESK_AWAY') showOffline()
}
```

Ret kodları: `MEET_DESK_AWAY` (masada kimse yok), `MEET_BUSY` (hat meşgul), `MEET_DESK_TAKEN`,
`MEET_NOT_SEATED`, `MEET_CALL_STATE` 409 · `MEET_NOT_FOUND`, `MEET_NO_ANSWERS`,
`MEET_AUDIO_NOT_READY` 404 · `MEET_SIGNAL_LIMIT` 429 · `MEET_TRY_AGAIN` 503.

**Takvimden randevu.** Ziyaretçi sitede gün ve saat seçer; randevu site sahibinin Google takvimine yazılır ve daveti Google
gönderir. Boş saatler: site sahibinin haftalık saatleri, eksi takvimdeki dolu aralıklar, eksi alınmış
randevular. Randevu, alınırken bir kez verilen anahtarla (`key`) görülür ve iptal edilir.

```ts
const { data: info } = await sdk.delivery.meet.info()
if (info.booking.enabled) {                                      // { enabled, timezone, duration, horizon_days }
  const { data: free } = await sdk.delivery.meet.slots({ from: '2026-12-28', to: '2027-01-03' })
  // free.slots: ['2026-12-28T06:00:00Z', …] UTC; günler site sahibinin saat diliminde, en çok 31 gün

  const { data: booking } = await sdk.delivery.meet.book({       // { id, key, start, end, status, join_url }
    start: free.slots[0],
    name: 'Deniz Kaya',
    email: 'deniz@example.com',
    note: 'Fiyatlar hakkında',                                   // isteğe bağlı: company, note, timezone
  })

  await sdk.delivery.meet.booking(booking.id, booking.key)       // { id, start, end, status, name }
  await sdk.delivery.meet.cancelBooking(booking.id, booking.key)
}
```

Seçilen saat o arada dolduysa `book()` 409 `MEET_SLOT_TAKEN` döner; `slots()` ile listeyi tazeleyin.

**Ayarlar ve Google bağlantısı** (oturum + site üyeliği) `sdk.meet` altındadır. Bağlanma iki çağrıdır:
`connectGoogle()` izin ekranının adresini verir; Google tarayıcıyı panele `calendar=granted`, `code`
ve `state` ile döndürür; `exchangeGoogle()` bağlantıyı tamamlar.

```ts
const { data: calendar } = await sdk.meet.calendar()             // { connected, account, configured, settings }
await sdk.meet.updateCalendar({                                  // gönderilmeyen alan olduğu gibi kalır
  timezone: 'Europe/Istanbul',
  duration: 30,                                                  // dakika; ayrıca buffer, notice_hours, horizon_days
  page_url: 'https://site.com/{locale}/meet',                    // katılma adresi buradan üretilir
  hours: { mon: [['09:00', '12:00'], ['13:00', '17:00']], tue: [['09:00', '17:00']] },   // haftanın tamamını değiştirir
})

const { data } = await sdk.meet.connectGoogle(location.href)     // data.url → tarayıcıyı buraya yollayın
// Dönüşte: ?calendar=granted&code=…&state=…  (izin verilmediyse denied, istek geçersizse expired)
await sdk.meet.exchangeGoogle(code, state)
await sdk.meet.disconnectGoogle()

await sdk.meet.bookings({ status: 'confirmed', from: new Date().toISOString() })   // yaklaşan randevular
await sdk.meet.cancelBooking(bookingId)                          // site sahibi iptal eder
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
