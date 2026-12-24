<?php

declare(strict_types=1);

namespace SubmitCms\Sdk\Modules;

/**
 * Canlı görüşme masası (panel tarafı): aramaları açmak, kayıtlar, cevaplar ve
 * takvimden randevu ayarları.
 *
 * **Oturum ister**; kullanıcı sitenin üyesi ve `meet` modülü açık olmalıdır.
 * Ziyaretçi tarafı oturumsuzdur ve `$sdk->delivery->meetInfo()` / `meetAsk()` /
 * `meetStartCall()` / `meetCall()` / `meetSignal()` / `meetHangup()` /
 * `meetSlots()` / `meetBook()` / `meetBooking()` / `meetCancelBooking()` altındadır.
 *
 * Masa bir sandalyedir: aynı anda bir kişi oturur ve aramayı yalnız o açar.
 * Websocket yoktur; masadaki kişi `desk()` çağrısını kısa aralıklarla yineler
 * (1-2 saniye). İstek kesilirse masa kendiliğinden boşalır ve site "müsait
 * değil" görünür. Ses ve görüntü API'den geçmez; `signal()` yalnız WebRTC
 * sinyalini (teklif, cevap, ICE adayı) taşır.
 *
 * Takvimden randevu: ziyaretçi sitede gün ve saat seçer, randevu site sahibinin
 * Google takvimine yazılır ve daveti Google gönderir. Ayarlar `calendar()` /
 * `updateCalendar()`, Google bağlantısı `connectGoogle()` → `exchangeGoogle()`,
 * alınan randevular `bookings()` iledir.
 *
 * Retler ApiException fırlatır; `errorCode()` makine kodunu verir. Metin dile
 * göre değişir, kod değişmez:
 *
 * | Kod | HTTP | Anlamı |
 * |---|---|---|
 * | `MEET_DESK_AWAY` | 409 | masada kimse yok |
 * | `MEET_BUSY` | 409 | hat meşgul |
 * | `MEET_DESK_TAKEN` | 409 | masada başkası oturuyor (`data()['seated_by']`) |
 * | `MEET_NOT_SEATED` | 409 | önce masaya oturmak gerekir |
 * | `MEET_CALL_STATE` | 409 | arama bu işleme izin veren durumda değil (`data()` güncel durum) |
 * | `MEET_NOT_FOUND` | 404 | arama ya da cevap yok; ziyaretçi tarafında anahtar yanlış |
 * | `MEET_NO_ANSWERS` | 404 | sitede hiç cevap tanımlı değil |
 * | `MEET_AUDIO_NOT_READY` | 404 | cevabın sesi henüz hazır değil |
 * | `MEET_SIGNAL_LIMIT` | 429 | bu aramada çok fazla sinyal gönderildi |
 * | `MEET_TRY_AGAIN` | 503 | istek şu an işlenemedi, yeniden deneyin |
 * | `MEET_SLOT_TAKEN` | 409 | seçilen randevu saati artık boş değil |
 * | `MEET_BOOKING_UNAVAILABLE` | 503 | randevu şu anda alınamıyor: takvim bağlı değil ya da Google'a ulaşılamadı |
 * | `MEET_BOOKING_STATE` | 409 | randevu bu işleme izin veren durumda değil (`data()` güncel durum) |
 * | `MEET_GOOGLE_NOT_CONFIGURED` | 503 | sunucuda Google bağlantısı tanımlı değil |
 * | `MEET_GOOGLE_STATE` | 409 | bağlanma isteği geçersiz, süresi dolmuş ya da başkasına ait |
 * | `MEET_GOOGLE_REFUSED` | 503 | Google bağlantıyı tamamlamadı (kod geçersiz, takvim yetkisi verilmedi) |
 *
 * ```php
 * $sdk->meet->sit();
 *
 * $desk = $sdk->meet->desk($after);
 * if (($desk['data']['call']['status'] ?? null) === 'ringing') {
 *     $accepted = $sdk->meet->accept($desk['data']['call']['id']);
 * }
 * ```
 */
final class Meet extends Module
{
    /**
     * Aramanın ya da randevunun anahtarını taşıyan başlık. Anahtar, arama
     * başlatılırken ya da randevu alınırken bir kez verilir.
     */
    public const KEY_HEADER = 'X-Meet-Key';

    /**
     * Masaya oturur ya da süreyi uzatır. Masada başkası varsa 409 `MEET_DESK_TAKEN`.
     */
    public function sit(): mixed
    {
        return $this->client->put('/api/meet/desk');
    }

    /** Masadan kalkar. Açık arama varsa `desk` nedeniyle biter. */
    public function leave(): mixed
    {
        return $this->client->delete('/api/meet/desk');
    }

    /**
     * Masanın durumu (`seated`, `seated_by`, `mine`), arama ve masaya gelen
     * sinyaller. Masadaki kişinin her çağrısı süreyi uzatır ve görüşmede
     * "buradayım" sayılır.
     *
     * `$after`: en son alınan sinyalin `id` değeri; yalnız sonrakiler döner.
     */
    public function desk(int $after = 0): mixed
    {
        return $this->client->get('/api/meet/desk', ['after' => $after]);
    }

    /**
     * Arama dökümü, yeniden eskiye; `meta` sayfalama taşır.
     *
     * @param array{page?:int,per_page?:int} $params `per_page` en çok 100, varsayılan 20
     */
    public function calls(array $params = []): mixed
    {
        return $this->client->get('/api/meet/calls', $params);
    }

    /**
     * Çalan aramayı açar. Yanıttaki `ice_servers` bağlantı kurulurken kullanılır.
     * Arama artık çalmıyorsa 409 `MEET_CALL_STATE`; masada değilseniz `MEET_NOT_SEATED`.
     */
    public function accept(string $id): mixed
    {
        return $this->client->post('/api/meet/calls/' . $this->seg($id) . '/accept');
    }

    /** Çalan aramayı reddeder. Açılmış arama reddedilmez; onun yolu `hangup()`. */
    public function decline(string $id): mixed
    {
        return $this->client->post('/api/meet/calls/' . $this->seg($id) . '/decline');
    }

    /**
     * Ziyaretçiye sinyal bırakır. Yalnız açılmış ya da görüşmedeki aramada.
     * `$data` JSON nesnesi ya da dizisi olarak gider, gövde en çok 16 KB.
     * Yanıttaki `id` sinyalin sıra numarasıdır.
     *
     * @param array<mixed> $data
     */
    public function signal(string $id, string $type, array $data): mixed
    {
        return $this->client->post('/api/meet/calls/' . $this->seg($id) . '/signals', ['type' => $type, 'data' => $data]);
    }

    /** Görüntü bağlandı. İkinci kez çağrılırsa aynı sonucu verir. */
    public function live(string $id): mixed
    {
        return $this->client->post('/api/meet/calls/' . $this->seg($id) . '/live');
    }

    /** Masadaki kişi aramayı kapatır. Zaten bitmişse ilk neden kalır. */
    public function hangup(string $id): mixed
    {
        return $this->client->post('/api/meet/calls/' . $this->seg($id) . '/hangup');
    }

    /**
     * Ziyaretçilerin sorduğu sorular, yeniden eskiye; eşleşen cevapla.
     *
     * @param array{page?:int,per_page?:int} $params `per_page` en çok 100, varsayılan 20
     */
    public function questions(array $params = []): mixed
    {
        return $this->client->get('/api/meet/questions', $params);
    }

    /**
     * Kayıtlı cevaplar ve ses durumu (`audio_status`: none, queued, ready, failed).
     * `$locale` verilmezse bütün diller döner; `meta.locales` cevabı olan dilleri listeler.
     */
    public function answers(?string $locale = null): mixed
    {
        return $this->client->get('/api/meet/answers', ['locale' => $locale]);
    }

    /**
     * Bir dilin cevap takımını DEĞİŞTİRİR: gönderilen liste o dilin yeni hâlidir,
     * listede olmayan cevap silinir. Metni değişmeyen cevabın sesi kalır;
     * diğerleri seslendirme kuyruğuna girer.
     *
     * `$locale` iki harfli dil kodudur (`tr`, `en`). `kind`: `greeting` karşılama,
     * `unknown` eşleşme yokken söylenen, `answer` diğerleri. `listed` açıksa
     * `question` zorunludur.
     *
     * ```php
     * $sdk->meet->saveAnswers('tr', [
     *     ['slug' => 'merhaba', 'kind' => 'greeting', 'text' => 'Merhaba, nasıl yardımcı olabilirim?'],
     *     ['slug' => 'fiyat', 'kind' => 'answer', 'listed' => true, 'question' => 'Fiyatlar nedir?',
     *      'keys' => ['fiyat', 'ücret'], 'text' => 'Fiyatlarımız…'],
     * ]);
     * ```
     *
     * @param list<array{slug:string,kind:string,text:string,listed?:bool,question?:string|null,keys?:list<string>,priority?:int,cues?:mixed,sort?:int}> $answers
     */
    public function saveAnswers(string $locale, array $answers): mixed
    {
        return $this->client->put('/api/meet/answers', ['locale' => $locale, 'answers' => array_values($answers)]);
    }

    /** Bir cevabı yeniden seslendirme kuyruğuna bırakır. */
    public function speech(int $id): mixed
    {
        return $this->client->post('/api/meet/answers/' . $id . '/speech');
    }

    // ── Takvimden randevu ─────────────────────────────────────────────────

    /**
     * Takvim bağlantısı ve randevu ayarları: `connected`, `account` (bağlı Google
     * hesabı), `configured` (sunucuda Google bağlantısı tanımlı mı) ve `settings`
     * (`timezone`, `duration`, `buffer`, `notice_hours`, `horizon_days`,
     * `page_url`, `desk_url`, `hours`). Hiç kaydedilmemişse başlangıç değerleri
     * ve boş hafta döner; randevu o hâlde kapalıdır.
     */
    public function calendar(): mixed
    {
        return $this->client->get('/api/meet/calendar');
    }

    /**
     * Randevu ayarlarını kaydeder. Gönderilmeyen alan olduğu gibi kalır; `hours`
     * gönderilirse haftanın TAMAMI onunla değişir (yazılmayan gün boşalır).
     *
     * `duration` dakika (15-120, beşin katı) · `buffer` dolu aralığın iki yanına
     * eklenen boşluk, dakika (0-120) · `notice_hours` en erken randevu şimdiden
     * kaç saat sonra (0-168) · `horizon_days` en geç randevu bugünden kaç gün
     * sonra (1-180) · `page_url` sitedeki görüşme sayfası, `{locale}` yer
     * tutucusu ziyaretçinin diliyle doldurulur · `desk_url` site sahibinin masayı
     * açtığı adres.
     *
     * Saat kuralları: günler `mon`…`sun`; aralık `['HH:MM', 'HH:MM']`, bitiş
     * başlangıçtan sonra ve en az bir görüşme kadar uzun; aynı günün aralıkları
     * çakışmaz; günde en çok 6 aralık. Kurala uymayan gövde 422 döner.
     *
     * ```php
     * $sdk->meet->updateCalendar([
     *     'timezone' => 'Europe/Istanbul',
     *     'duration' => 30,
     *     'page_url' => 'https://site.com/{locale}/meet',
     *     'hours' => ['mon' => [['09:00', '12:00'], ['13:00', '17:00']], 'tue' => [['09:00', '17:00']]],
     * ]);
     * ```
     *
     * @param array{timezone?:string,duration?:int,buffer?:int,notice_hours?:int,horizon_days?:int,page_url?:string|null,desk_url?:string|null,hours?:array<string,list<array{0:string,1:string}>>} $settings
     */
    public function updateCalendar(array $settings): mixed
    {
        return $this->client->put('/api/meet/calendar', $settings);
    }

    /**
     * Google'a bağlanmanın ilk adımı: izin ekranının adresini verir (`data.url`);
     * tarayıcıyı oraya yollayın. Google izinden sonra tarayıcıyı `$returnUrl`
     * adresine döndürür ve sorguya `calendar` ekler: `granted` (`code` ve
     * `state` ile), `denied` (izin verilmedi) ya da `expired` (istek geçersiz).
     *
     * `$returnUrl` yalnız panelin kendi adresi olabilir; başka adres yok sayılır
     * ve panelin görüşme sayfasına dönülür. Sunucuda Google bağlantısı tanımlı
     * değilse 503 `MEET_GOOGLE_NOT_CONFIGURED`.
     */
    public function connectGoogle(?string $returnUrl = null): mixed
    {
        return $this->client->post('/api/meet/calendar/google', $returnUrl === null ? [] : ['return_url' => $returnUrl]);
    }

    /**
     * Google'a bağlanmanın son adımı: dönüş adresindeki `code` ve `state` ile
     * bağlantıyı tamamlar. İzni başlatan kişinin oturumuyla ve aynı sitede
     * çağrılmalıdır; `state` tek kullanımlıktır ve 10 dakika geçerlidir.
     * Değilse 409 `MEET_GOOGLE_STATE`. Google kodu kabul etmezse ya da takvim
     * yetkisi verilmediyse 503 `MEET_GOOGLE_REFUSED`.
     */
    public function exchangeGoogle(string $code, string $state): mixed
    {
        return $this->client->post('/api/meet/calendar/google/exchange', ['code' => $code, 'state' => $state]);
    }

    /**
     * Google bağlantısını koparır; Google'daki izin de geri alınır. Randevu
     * kapanır; ayarlar ve alınmış randevular kalır.
     */
    public function disconnectGoogle(): mixed
    {
        return $this->client->delete('/api/meet/calendar/google');
    }

    /**
     * Alınan randevular; `meta` sayfalama taşır. `from` verilirse o andan sonra
     * başlayanlar yakından uzağa (yaklaşan randevular); verilmezse bütün kayıt,
     * yeniden eskiye.
     *
     * @param array{status?:string,from?:string,page?:int,per_page?:int} $params `status`: pending, confirmed, cancelled, failed; `from`: tarih ya da an; `per_page` en çok 100, varsayılan 20
     */
    public function bookings(array $params = []): mixed
    {
        return $this->client->get('/api/meet/bookings', $params);
    }

    /**
     * Site sahibi randevuyu iptal eder; takvimdeki etkinlik silinir ve iptal
     * postasını Google gönderir. Zaten iptalse aynı randevu döner. Onaylı
     * olmayan randevuda 409 `MEET_BOOKING_STATE`; Google etkinliği silemezse 503
     * `MEET_BOOKING_UNAVAILABLE` ve randevu onaylı kalır.
     */
    public function cancelBooking(string $id): mixed
    {
        return $this->client->post('/api/meet/bookings/' . $this->seg($id) . '/cancel');
    }
}
