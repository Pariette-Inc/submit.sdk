<?php

declare(strict_types=1);

namespace SubmitCms\Sdk\Modules;

/**
 * Genel teslimat — ziyaretçiye gösterilen her şey.
 *
 * Yalnızca site token'ı ister, oturum gerekmez. Sunucuda önbelleklenir ve
 * yalnızca yayımlanmış içeriği döner. Site önyüzü kuruyorsanız gereken bu.
 *
 * ```php
 * $sdk = new SubmitCms(['mode' => 'production', 'token' => env('SUBMIT_TOKEN')]);
 * $posts = $sdk->delivery->records('blog', ['per_page' => 10, 'locale' => 'tr']);
 * ```
 */
final class Delivery extends Module
{
    /** @param array<string,mixed> $params */
    public function records(string $typeCode, array $params = []): mixed
    {
        return $this->client->get('/api/public/records/' . $this->seg($typeCode), $params);
    }

    /**
     * Slug ile tek kayıt; her dilin kendi adresi var, `locale` verin. Adres o dilde
     * yoksa ana dil adresi (`canonical_slug`) olarak da aranır ve o dilin çevirisi döner.
     *
     * @param array<string,mixed> $params
     */
    public function record(string $typeCode, string $slug, array $params = []): mixed
    {
        return $this->client->get('/api/public/records/' . $this->seg($typeCode) . '/item/' . $this->seg($slug), $params);
    }

    /** "Bunlar da ilginizi çekebilir" — ilgili kayıtlar. */
    public function alsoRead(string $typeCode, string $slug): mixed
    {
        return $this->client->get('/api/public/records/' . $this->seg($typeCode) . '/item/' . $this->seg($slug) . '/also-read');
    }

    /** Görüntülenme kaydeder. `$duration` saniye cinsinden okuma süresi. */
    public function ping(string $typeCode, string $slug, int $duration = 0): mixed
    {
        return $this->client->post('/api/public/records/' . $this->seg($typeCode) . '/item/' . $this->seg($slug) . '/ping', compact('duration'));
    }

    public function schema(string $typeCode): mixed
    {
        return $this->client->get('/api/public/records/' . $this->seg($typeCode) . '/schema');
    }

    public function categories(): mixed
    {
        return $this->client->get('/api/public/categories');
    }

    public function category(string $slug): mixed
    {
        return $this->client->get('/api/public/categories/' . $this->seg($slug));
    }

    /** Menüyü çözülmüş ağaç olarak döner. */
    public function menu(string $code): mixed
    {
        return $this->client->get('/api/public/menus/' . $this->seg($code));
    }

    /** Önyüzün açılışta ihtiyaç duyduğu her şey tek istekte. */
    public function init(): mixed
    {
        return $this->client->get('/api/public/init');
    }

    public function environment(string $token): mixed
    {
        return $this->client->get('/api/public/environment/' . $this->seg($token));
    }

    /**
     * Birden çok public okumayı tek istekte gönderir (en fazla 25 parça).
     *
     * Her parça: id (isteğe bağlı), path (ör. records/page/item/footer), query.
     * Yanıtta her parça { id, status, body } olarak döner; hata parça başınadır.
     * Her parça ayrı gösterim sayılır.
     *
     * @param array<int,array{id?:string,path:string,query?:array<string,mixed>}> $items
     */
    public function batch(array $items): mixed
    {
        return $this->client->post('/api/public/batch', ['requests' => $items]);
    }

    public function navigation(string $slug): mixed
    {
        return $this->client->get('/api/public/navigation/' . $this->seg($slug));
    }

    public function banners(): mixed
    {
        return $this->client->get('/api/public/banners');
    }

    public function gallery(string $slug): mixed
    {
        return $this->client->get('/api/public/gallery/' . $this->seg($slug));
    }

    /** @param array<string,mixed> $params */
    public function products(array $params = []): mixed
    {
        return $this->client->get('/api/public/products', $params);
    }

    public function product(string $slug): mixed
    {
        return $this->client->get('/api/public/product/' . $this->seg($slug));
    }

    public function productCategory(string $slug): mixed
    {
        return $this->client->get('/api/public/product-categories/' . $this->seg($slug));
    }

    public function productCollection(int|string $id): mixed
    {
        return $this->client->get('/api/public/product-collection/' . $this->seg($id));
    }

    /**
     * Canvas — v2 şemasından önceki içerik modeli. Yeni projelerde `records()`
     * kullanın; bunlar eski siteler için ayakta.
     *
     * @param array<string,mixed> $params
     */
    public function canvasList(array $params = []): mixed
    {
        return $this->client->get('/api/public/canvas', $params);
    }

    public function canvas(string $slug): mixed
    {
        return $this->client->get('/api/public/canvas/' . $this->seg($slug));
    }

    public function canvasCollection(int|string $id): mixed
    {
        return $this->client->get('/api/public/collection/' . $this->seg($id));
    }

    /** @param array<string,mixed> $params */
    public function documents(array $params = []): mixed
    {
        return $this->client->get('/api/documents', $params);
    }

    public function document(string $slug): mixed
    {
        return $this->client->get('/api/documents/' . $this->seg($slug));
    }

    public function documentCollection(int|string $id): mixed
    {
        return $this->client->get('/api/documents/collection/' . $this->seg($id));
    }

    /** @param array<string,mixed> $params */
    public function documentProducts(array $params = []): mixed
    {
        return $this->client->get('/api/documents/products', $params);
    }

    /**
     * Mevcut bir ticket'a mesaj ekler.
     *
     * Adı yanıltıcıdır ve sürüm uyumu için korunuyor: bu uç form şeması dönmez
     * (`NotificationController@setTicketContent`), `ticket` ve `message`
     * alanlarını zorunlu tutar. Yeni talep açmak için submitTicket() kullanın.
     *
     * @param array{ticket:int|string,message:string} $payload
     */
    public function ticketForm(array $payload = []): mixed
    {
        return $this->client->post('/api/public/ticket-content', $payload);
    }

    /**
     * Yeni iletişim/destek talebi açar.
     *
     * Zorunlu alanlar: type, subject, user, name, email, gdpr, advertising, drp.
     * Eksik gönderimde 422 döner ve errors içinde alan adları listelenir.
     *
     * @param array<string,mixed> $payload
     */
    public function submitTicket(array $payload): mixed
    {
        return $this->client->post('/api/public/ticket-submit', $payload);
    }

    public function notifications(string $token): mixed
    {
        return $this->client->get('/api/public/notification/' . $this->seg($token));
    }

    /**
     * Bu tarihler müsait mi, kaça? Oturum GEREKMEZ.
     *
     * Yanıt bilerek DARDIR: kalan kapasite ve kapasite tavanı DÖNMEZ ("3 oda
     * kaldı" rakibin envanterini okuması demektir). `reason` reddin makine
     * okunur gerekçesidir (`full`, `outside_season`, `too_soon`…), `message`
     * ziyaretçiye gösterilecek metindir.
     *
     * @param array{starts_at:string,ends_at:string,quantity?:int} $params
     */
    public function reservationAvailability(string $typeCode, string $slug, array $params): mixed
    {
        return $this->client->get(
            '/api/public/reservations/' . $this->seg($typeCode) . '/' . $this->seg($slug) . '/availability',
            $params
        );
    }

    /**
     * Takvim: hangi günler müsait ve o günün fiyatı. Kalan adet dönmez.
     *
     * Gece sayan içeriklerde ÇIKIŞ GÜNÜ müsait görünür — 12'sinde öğlen çıkan
     * misafir 12 gecesini tutmaz.
     *
     * @param array{from:string,to:string} $params
     */
    public function reservationCalendar(string $typeCode, string $slug, array $params): mixed
    {
        return $this->client->get(
            '/api/public/reservations/' . $this->seg($typeCode) . '/' . $this->seg($slug) . '/calendar',
            $params
        );
    }

    /**
     * Rezervasyon talebi. Yalnız YAYIMLANMIŞ kayıtlar için çalışır.
     *
     * Çakışma ve kural ihlalleri 422 döner; `error.reason` hangi kuralın
     * takıldığını söyler. Otomatik onay kapalıysa talep `pending` durumunda
     * personelin önüne düşer. Dakikada en çok 10 istek.
     *
     * @param array{starts_at:string,ends_at:string,guest_name:string,guest_email:string,quantity?:int,guests?:int,guest_phone?:string,note?:string} $payload
     */
    public function book(string $typeCode, string $slug, array $payload): mixed
    {
        return $this->client->post(
            '/api/public/reservations/' . $this->seg($typeCode) . '/' . $this->seg($slug),
            $payload
        );
    }

    // ── Canlı görüşme (ziyaretçi tarafı) ──────────────────────────────────
    //
    // Oturum GEREKMEZ, yalnız site token'ı; sitede `meet` modülü açık olmalıdır.
    // Masa tarafı (aramayı açan kişi) `$sdk->meet` altındadır.
    //
    // Cevaplar `Locale` başlığındaki dilde döner (`setLocale()`). Ziyaretçiyi
    // kayıtlarda ayırt etmek isterseniz `setGuestId()` verin; zorunlu değildir.
    //
    // Arama, başlatılırken BİR KEZ verilen anahtarla (`key`) yönetilir: sonraki
    // çağrılara siz verirsiniz, SDK onu `X-Meet-Key` başlığıyla gönderir.
    // Retler ApiException fırlatır; `errorCode()` `MEET_*` kodunu verir.
    //
    // Takvimden randevu: `meetInfo()` cevabında `booking.enabled` açıksa ziyaretçi
    // `meetSlots()` ile boş saatleri görür ve `meetBook()` ile birini alır.
    // Randevu da alınırken BİR KEZ verilen anahtarla görülür ve iptal edilir.

    /**
     * Açılış: masa müsait mi (`available`), karşılama cevabı, hazır sorular ve
     * randevu özeti (`booking`: `enabled`, `timezone`, `duration`, `horizon_days`).
     */
    public function meetInfo(): mixed
    {
        return $this->client->get('/api/public/meet');
    }

    /**
     * Soruya karşılık gelen hazır cevap. Cevap üretilmez: panelde girilenlerden
     * biri seçilir, eşleşme yoksa "bilmiyorum" cevabı döner. Sitede hiç cevap
     * tanımlı değilse 404 `MEET_NO_ANSWERS`.
     *
     * `$question` en çok 300 karakter. Dakikada en çok 30 soru.
     */
    public function meetAsk(string $question): mixed
    {
        return $this->client->post('/api/public/meet/ask', ['question' => $question]);
    }

    /**
     * Cevabın sesi, ham bayt olarak (türü cevaptaki `audio.mime`). Ses henüz
     * hazır değilse 404 `MEET_AUDIO_NOT_READY`; cevapta `audio` zaten null gelir.
     *
     * `$url`: cevaptaki `audio.url`. Yanıt uzun süre önbelleklenir; adresteki
     * sürüm (`v`) metin değişince eski sesin gelmesini önler. SDK adresten
     * yalnız sürümü okur; istek yine SDK'nın kendi API adresine gider.
     */
    public function meetAnswerAudio(int $id, ?string $url = null): string
    {
        $query = [];
        if ($url !== null && preg_match('/[?&]v=([A-Za-z0-9._~-]+)/', $url, $match) === 1) {
            $query['v'] = $match[1];
        }

        return $this->client->raw('/api/public/meet/answers/' . $id . '/audio', $query);
    }

    /**
     * Arama başlatır. Yanıttaki `id` ve `key` sonraki çağrılar içindir; `key`
     * bir daha gösterilmez. Masa boşsa 409 `MEET_DESK_AWAY`, hat doluysa
     * `MEET_BUSY`. 10 dakikada en çok 6 arama.
     */
    public function meetStartCall(): mixed
    {
        return $this->client->post('/api/public/meet/calls');
    }

    /**
     * Aramanın durumu (`status`, `reason`) ve ziyaretçiye gelen sinyaller.
     *
     * Websocket yoktur: kısa aralıklarla yinelenir (1-2 saniye; arama başına
     * dakikada en çok 180 okuma). Her okuma "buradayım" sayılır; çalarken
     * yaklaşık 10, görüşmede 15 saniye okuma gelmezse arama biter.
     *
     * `$after`: en son alınan sinyalin `id` değeri; yalnız sonrakiler döner.
     * Anahtar yanlışsa 404 `MEET_NOT_FOUND`.
     */
    public function meetCall(string $id, string $key, int $after = 0): mixed
    {
        return $this->client->get(
            '/api/public/meet/calls/' . $this->seg($id),
            ['after' => $after],
            [Meet::KEY_HEADER => $key]
        );
    }

    /**
     * Masaya sinyal bırakır (WebRTC teklifi, cevabı, ICE adayı). Yalnız açılmış
     * ya da görüşmedeki aramada; değilse 409 `MEET_CALL_STATE`.
     *
     * `$data` JSON nesnesi ya da dizisi olarak gider (düz metin 422 döner),
     * gövde en çok 16 KB. Yanıttaki `id` sinyalin sıra numarasıdır.
     *
     * @param array<mixed> $data
     */
    public function meetSignal(string $id, string $key, string $type, array $data): mixed
    {
        return $this->client->post(
            '/api/public/meet/calls/' . $this->seg($id) . '/signals',
            ['type' => $type, 'data' => $data],
            [Meet::KEY_HEADER => $key]
        );
    }

    /** Ziyaretçi aramayı kapatır. Zaten bitmişse ilk neden kalır. */
    public function meetHangup(string $id, string $key): mixed
    {
        return $this->client->post(
            '/api/public/meet/calls/' . $this->seg($id) . '/hangup',
            [],
            [Meet::KEY_HEADER => $key]
        );
    }

    /**
     * Boş randevu saatleri: `slots` UTC ve artan sıradadır (`2026-12-28T06:00:00Z`).
     * `$from` ve `$to` site sahibinin saat dilimindeki günlerdir (`YYYY-MM-DD`);
     * tek istekte en çok 31 gün. Verilmezse alınabilen en erken günden başlar.
     * Yanıttaki `from` ve `to` gerçekten taranan aralıktır; pencere boşsa ikisi
     * de null, `slots` boştur. Yanıt ayrıca `timezone` ve `duration` taşır.
     *
     * Randevu kapalıysa (takvim bağlı değil ya da saat tanımlı değil) ya da
     * Google'a ulaşılamadıysa 503 `MEET_BOOKING_UNAVAILABLE`: doğrulanmamış saat
     * sunulmaz. Dakikada en çok 60 sorgu.
     */
    public function meetSlots(?string $from = null, ?string $to = null): mixed
    {
        return $this->client->get('/api/public/meet/slots', ['from' => $from, 'to' => $to]);
    }

    /**
     * Seçilen saate randevu alır. Randevu site sahibinin takvimine yazılır;
     * daveti ziyaretçinin e-postasına Google gönderir. Yanıt: `id`, `key`,
     * `start`, `end`, `status`, `join_url` (katılma adresi; site sahibi görüşme
     * sayfasını girmediyse null). `key` bir daha gösterilmez; saklayın.
     *
     * `start`: `meetSlots()` cevabındaki değerlerden biri; saat dilimi belirtilmiş
     * ISO-8601 olmalı (`…Z` ya da `…+03:00`). `name` 2-120 karakter, `note` en
     * çok 2000. `timezone` ziyaretçinin saat dilimidir, yalnız bilgi içindir.
     *
     * Saat artık boş değilse (ya da hiç sunulmadıysa) 409 `MEET_SLOT_TAKEN`;
     * takvime yazılamadıysa 503 `MEET_BOOKING_UNAVAILABLE`. 10 dakikada en çok
     * 5, günde en çok 20 randevu.
     *
     * ```php
     * $booking = $sdk->delivery->meetBook([
     *     'start' => '2026-12-28T06:00:00Z',
     *     'name' => 'Deniz Kaya',
     *     'email' => 'deniz@example.com',
     * ])['data'];
     * ```
     *
     * @param array{start:string,name:string,email:string,company?:string|null,note?:string|null,timezone?:string|null} $input
     */
    public function meetBook(array $input): mixed
    {
        return $this->client->post('/api/public/meet/bookings', $input);
    }

    /**
     * Randevunun durumu: `id`, `start`, `end`, `status`, `name`. Anahtar yanlışsa
     * 404 `MEET_NOT_FOUND`.
     */
    public function meetBooking(string $id, string $key): mixed
    {
        return $this->client->get(
            '/api/public/meet/bookings/' . $this->seg($id),
            [],
            [Meet::KEY_HEADER => $key]
        );
    }

    /**
     * Ziyaretçi randevuyu iptal eder; takvimdeki etkinlik silinir. Zaten iptalse
     * aynı durum döner. Google etkinliği silemezse 503 `MEET_BOOKING_UNAVAILABLE`
     * ve randevu onaylı kalır.
     */
    public function meetCancelBooking(string $id, string $key): mixed
    {
        return $this->client->post(
            '/api/public/meet/bookings/' . $this->seg($id) . '/cancel',
            [],
            [Meet::KEY_HEADER => $key]
        );
    }

    /**
     * Sitemap adresi. XML olduğu için ayrıştırılmaz — Search Console'a verin
     * ya da `robots.txt`'e yazın. Token sorguda taşınır ki başlık ekleyemeyen
     * araçlar da kullanabilsin.
     */
    public function sitemapUrl(string $envToken): string
    {
        return $this->client->baseUrl() . '/api/public/sitemap.xml?env=' . rawurlencode($envToken);
    }

    /** Siteye özel, her zaman güncel entegrasyon rehberi. */
    public function manifest(): mixed
    {
        return $this->client->get('/api/public/manifest');
    }

    /** `llms.txt` — yapay zekâ araçları için düz metin (JSON zarfı yok). */
    public function llmsTxt(): string
    {
        return $this->client->raw('/api/public/llms.txt');
    }
}
