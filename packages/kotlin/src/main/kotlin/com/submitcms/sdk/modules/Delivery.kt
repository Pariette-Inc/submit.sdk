package com.submitcms.sdk.modules

import com.submitcms.sdk.SubmitClient
import kotlinx.serialization.json.JsonObject

/**
 * Genel teslimat — ziyaretçiye gösterilen her şey.
 *
 * Yalnızca site token'ı ister, oturum gerekmez. Sunucuda önbelleklenir ve
 * yalnızca yayımlanmış içeriği döner.
 *
 * ```kotlin
 * val sdk = SubmitCms(SubmitConfig(token = BuildConfig.SUBMIT_TOKEN))
 * val posts = sdk.delivery.records("blog", mapOf("per_page" to 10))
 * ```
 */
class Delivery(private val client: SubmitClient) {

    suspend fun records(typeCode: String, params: Map<String, Any?> = emptyMap()): JsonObject =
        client.get("/api/public/records/${esc(typeCode)}", params)

    /**
     * Slug ile tek kayıt; her dilin kendi adresi var, `locale` verin. Adres o dilde
     * yoksa ana dil adresi (`canonical_slug`) olarak da aranır ve o dilin çevirisi döner.
     */
    suspend fun record(typeCode: String, slug: String, params: Map<String, Any?> = emptyMap()): JsonObject =
        client.get("/api/public/records/${esc(typeCode)}/item/${esc(slug)}", params)

    /** "Bunlar da ilginizi çekebilir" — ilgili kayıtlar. */
    suspend fun alsoRead(typeCode: String, slug: String): JsonObject =
        client.get("/api/public/records/${esc(typeCode)}/item/${esc(slug)}/also-read")

    /** Görüntülenme kaydeder. [duration] saniye cinsinden okuma süresi. */
    suspend fun ping(typeCode: String, slug: String, duration: Int = 0): JsonObject =
        client.post("/api/public/records/${esc(typeCode)}/item/${esc(slug)}/ping", mapOf("duration" to duration))

    suspend fun schema(typeCode: String): JsonObject =
        client.get("/api/public/records/${esc(typeCode)}/schema")

    suspend fun categories(): JsonObject = client.get("/api/public/categories")

    suspend fun category(slug: String): JsonObject = client.get("/api/public/categories/${esc(slug)}")

    /** Menüyü çözülmüş ağaç olarak döner. */
    suspend fun menu(code: String): JsonObject = client.get("/api/public/menus/${esc(code)}")

    /** Açılışta gereken her şey tek istekte: site bilgisi, tasarım, diller, menüler. */
    suspend fun init(): JsonObject = client.get("/api/public/init")

    suspend fun environment(token: String): JsonObject = client.get("/api/public/environment/${esc(token)}")

    /**
     * Birden çok public okumayı tek istekte gönderir (en fazla 25 parça).
     *
     * Her parça: `id` (isteğe bağlı), `path` (ör. `records/page/item/footer`), `query`.
     * Yanıtta her parça `{ id, status, body }` olarak döner; hata parça başınadır.
     * Her parça ayrı gösterim sayılır.
     */
    suspend fun batch(items: List<Map<String, Any?>>): JsonObject =
        client.post("/api/public/batch", mapOf("requests" to items))

    suspend fun navigation(slug: String): JsonObject = client.get("/api/public/navigation/${esc(slug)}")

    suspend fun banners(): JsonObject = client.get("/api/public/banners")

    suspend fun gallery(slug: String): JsonObject = client.get("/api/public/gallery/${esc(slug)}")

    suspend fun products(params: Map<String, Any?> = emptyMap()): JsonObject =
        client.get("/api/public/products", params)

    suspend fun product(slug: String): JsonObject = client.get("/api/public/product/${esc(slug)}")

    suspend fun productCategory(slug: String): JsonObject =
        client.get("/api/public/product-categories/${esc(slug)}")

    suspend fun productCollection(id: String): JsonObject =
        client.get("/api/public/product-collection/${esc(id)}")

    /**
     * Canvas — v2 şemasından önceki içerik modeli. Yeni projelerde [records]
     * kullanın; bunlar eski siteler için ayakta.
     */
    suspend fun canvasList(params: Map<String, Any?> = emptyMap()): JsonObject =
        client.get("/api/public/canvas", params)

    suspend fun canvas(slug: String): JsonObject = client.get("/api/public/canvas/${esc(slug)}")

    suspend fun canvasCollection(id: String): JsonObject = client.get("/api/public/collection/${esc(id)}")

    suspend fun documents(params: Map<String, Any?> = emptyMap()): JsonObject =
        client.get("/api/documents", params)

    suspend fun document(slug: String): JsonObject = client.get("/api/documents/${esc(slug)}")

    suspend fun documentCollection(id: String): JsonObject =
        client.get("/api/documents/collection/${esc(id)}")

    suspend fun documentProducts(params: Map<String, Any?> = emptyMap()): JsonObject =
        client.get("/api/documents/products", params)

    /**
     * Mevcut bir ticket'a mesaj ekler.
     *
     * Adı yanıltıcıdır ve sürüm uyumu için korunuyor: form şeması dönmez
     * (`setTicketContent`); `ticket` ve `message` zorunludur. Yeni talep için
     * [submitTicket] kullanın.
     */
    suspend fun ticketForm(payload: Map<String, Any?> = emptyMap()): JsonObject =
        client.post("/api/public/ticket-content", payload)

    /**
     * Yeni iletişim/destek talebi açar.
     *
     * Zorunlu alanlar: type, subject, user, name, email, gdpr, advertising, drp.
     */
    suspend fun submitTicket(payload: Map<String, Any?>): JsonObject =
        client.post("/api/public/ticket-submit", payload)

    suspend fun notifications(token: String): JsonObject =
        client.get("/api/public/notification/${esc(token)}")

    /**
     * Bu tarihler müsait mi, kaça? Oturum GEREKMEZ.
     *
     * Yanıt bilerek DARDIR: kalan kapasite ve kapasite tavanı DÖNMEZ ("3 oda
     * kaldı" rakibin envanterini okuması demektir). `reason` reddin makine
     * okunur gerekçesidir (`full`, `outside_season`, `too_soon`…), `message`
     * ziyaretçiye gösterilecek metindir.
     */
    suspend fun reservationAvailability(typeCode: String, slug: String, params: Map<String, Any?>): JsonObject =
        client.get("/api/public/reservations/${esc(typeCode)}/${esc(slug)}/availability", params)

    /**
     * Takvim: hangi günler müsait ve o günün fiyatı. Kalan adet dönmez.
     *
     * Gece sayan içeriklerde ÇIKIŞ GÜNÜ müsait görünür — 12'sinde öğlen çıkan
     * misafir 12 gecesini tutmaz.
     */
    suspend fun reservationCalendar(typeCode: String, slug: String, params: Map<String, Any?>): JsonObject =
        client.get("/api/public/reservations/${esc(typeCode)}/${esc(slug)}/calendar", params)

    /**
     * Rezervasyon talebi. Yalnız YAYIMLANMIŞ kayıtlar için çalışır.
     *
     * Çakışma ve kural ihlalleri 422 döner; `error.reason` hangi kuralın
     * takıldığını söyler. Otomatik onay kapalıysa talep `pending` durumunda
     * personelin önüne düşer. Dakikada en çok 10 istek.
     */
    suspend fun book(typeCode: String, slug: String, payload: Map<String, Any?>): JsonObject =
        client.post("/api/public/reservations/${esc(typeCode)}/${esc(slug)}", payload)

    // ── Canlı görüşme (ziyaretçi tarafı) ─────────────────────────────────────
    //
    // Oturum GEREKMEZ, yalnız site token'ı; sitede `meet` modülü açık olmalıdır.
    // Masa tarafı (aramayı açan kişi) `sdk.meet` altındadır.
    //
    // Cevaplar `Locale` başlığındaki dilde döner (`setLocale`). Ziyaretçiyi
    // kayıtlarda ayırt etmek isterseniz `setGuestId` verin; zorunlu değildir.
    //
    // Arama, başlatılırken BİR KEZ verilen anahtarla (`key`) yönetilir: sonraki
    // çağrılara siz verirsiniz, SDK onu `X-Meet-Key` başlığıyla gönderir.
    // Retler SubmitApiException fırlatır; `code` alanı `MEET_*` kodunu verir.
    //
    // Takvimden randevu: `meetInfo` cevabında `booking.enabled` açıksa ziyaretçi
    // `meetSlots` ile boş saatleri görür ve `meetBook` ile birini alır.
    // Randevu da alınırken BİR KEZ verilen anahtarla görülür ve iptal edilir.

    /**
     * Açılış: masa müsait mi (`available`), karşılama cevabı, hazır sorular ve
     * randevu özeti (`booking`: `enabled`, `timezone`, `duration`, `horizon_days`).
     */
    suspend fun meetInfo(): JsonObject = client.get("/api/public/meet")

    /**
     * Soruya karşılık gelen hazır cevap. Cevap üretilmez: panelde girilenlerden
     * biri seçilir, eşleşme yoksa "bilmiyorum" cevabı döner. Sitede hiç cevap
     * tanımlı değilse 404 `MEET_NO_ANSWERS`.
     *
     * [question] en çok 300 karakter. Dakikada en çok 30 soru.
     */
    suspend fun meetAsk(question: String): JsonObject =
        client.post("/api/public/meet/ask", mapOf("question" to question))

    /**
     * Cevabın sesi, ham bayt olarak (türü cevaptaki `audio.mime`). Ses henüz
     * hazır değilse 404 `MEET_AUDIO_NOT_READY`; cevapta `audio` zaten null gelir.
     *
     * [url]: cevaptaki `audio.url`. Verin: yanıt uzun süre önbelleklenir ve
     * adresteki sürüm (`v`) metin değişince eski sesin çalmasını önler. SDK
     * adresten yalnız sürümü okur; istek yine SDK'nın kendi API adresine gider.
     */
    suspend fun meetAnswerAudio(id: Int, url: String? = null): ByteArray =
        client.bytes("/api/public/meet/answers/$id/audio", mapOf("v" to Meet.audioVersion(url)))

    /**
     * Arama başlatır. Yanıttaki `id` ve `key` sonraki çağrılar içindir; `key`
     * bir daha gösterilmez. Masa boşsa 409 `MEET_DESK_AWAY`, hat doluysa
     * `MEET_BUSY`. 10 dakikada en çok 6 arama.
     */
    suspend fun meetStartCall(): JsonObject = client.post("/api/public/meet/calls")

    /**
     * Aramanın durumu (`status`, `reason`) ve ziyaretçiye gelen sinyaller.
     *
     * Websocket yoktur: kısa aralıklarla yinelenir (1-2 saniye; arama başına
     * dakikada en çok 180 okuma). Her okuma "buradayım" sayılır; çalarken
     * yaklaşık 10, görüşmede 15 saniye okuma gelmezse arama biter.
     *
     * [after]: en son alınan sinyalin `id` değeri; yalnız sonrakiler döner.
     * Anahtar yanlışsa 404 `MEET_NOT_FOUND`.
     */
    suspend fun meetCall(id: String, key: String, after: Int = 0): JsonObject =
        client.get("/api/public/meet/calls/${esc(id)}", mapOf("after" to after), mapOf(Meet.KEY_HEADER to key))

    /**
     * Masaya sinyal bırakır (WebRTC teklifi, cevabı, ICE adayı). Yalnız açılmış
     * ya da görüşmedeki aramada; değilse 409 `MEET_CALL_STATE`.
     *
     * [data] JSON nesnesi olarak gider, gövde en çok 16 KB. Yanıttaki `id`
     * sinyalin sıra numarasıdır.
     */
    suspend fun meetSignal(id: String, key: String, type: String, data: Map<String, Any?>): JsonObject =
        client.post(
            "/api/public/meet/calls/${esc(id)}/signals",
            mapOf("type" to type, "data" to data),
            mapOf(Meet.KEY_HEADER to key),
        )

    /** Ziyaretçi aramayı kapatır. Zaten bitmişse ilk neden kalır. */
    suspend fun meetHangup(id: String, key: String): JsonObject =
        client.post("/api/public/meet/calls/${esc(id)}/hangup", emptyMap(), mapOf(Meet.KEY_HEADER to key))

    /**
     * Boş randevu saatleri: `slots` UTC ve artan sıradadır (`2026-12-28T06:00:00Z`).
     * [from] ve [to] site sahibinin saat dilimindeki günlerdir (`YYYY-MM-DD`);
     * tek istekte en çok 31 gün. Verilmezse alınabilen en erken günden başlar.
     * Yanıttaki `from` ve `to` gerçekten taranan aralıktır; pencere boşsa ikisi
     * de null, `slots` boştur. Yanıt ayrıca `timezone` ve `duration` taşır.
     *
     * Randevu kapalıysa (takvim bağlı değil ya da saat tanımlı değil) ya da
     * Google'a ulaşılamadıysa 503 `MEET_BOOKING_UNAVAILABLE`: doğrulanmamış saat
     * sunulmaz. Dakikada en çok 60 sorgu.
     */
    suspend fun meetSlots(from: String? = null, to: String? = null): JsonObject =
        client.get("/api/public/meet/slots", mapOf("from" to from, "to" to to))

    /**
     * Seçilen saate randevu alır. Randevu site sahibinin takvimine yazılır;
     * daveti ziyaretçinin e-postasına Google gönderir. Yanıt: `id`, `key`,
     * `start`, `end`, `status`, `join_url` (katılma adresi; site sahibi görüşme
     * sayfasını girmediyse null). `key` bir daha gösterilmez; saklayın.
     *
     * Alanlar: `start` ([meetSlots] cevabındaki değerlerden biri; saat dilimi
     * belirtilmiş ISO-8601, `…Z` ya da `…+03:00`), `name` (2-120 karakter),
     * `email`; isteğe bağlı `company`, `note` (en çok 2000 karakter),
     * `timezone` (ziyaretçinin saat dilimi, yalnız bilgi içindir).
     *
     * Saat artık boş değilse (ya da hiç sunulmadıysa) 409 `MEET_SLOT_TAKEN`;
     * takvime yazılamadıysa 503 `MEET_BOOKING_UNAVAILABLE`. 10 dakikada en çok
     * 5, günde en çok 20 randevu.
     *
     * ```kotlin
     * val booking = sdk.delivery.meetBook(mapOf(
     *     "start" to "2026-12-28T06:00:00Z",
     *     "name" to "Deniz Kaya",
     *     "email" to "deniz@example.com",
     * ))
     * ```
     */
    suspend fun meetBook(input: Map<String, Any?>): JsonObject =
        client.post("/api/public/meet/bookings", input)

    /**
     * Randevunun durumu: `id`, `start`, `end`, `status`, `name`. Anahtar yanlışsa
     * 404 `MEET_NOT_FOUND`.
     */
    suspend fun meetBooking(id: String, key: String): JsonObject =
        client.get("/api/public/meet/bookings/${esc(id)}", emptyMap(), mapOf(Meet.KEY_HEADER to key))

    /**
     * Ziyaretçi randevuyu iptal eder; takvimdeki etkinlik silinir. Zaten iptalse
     * aynı durum döner. Google etkinliği silemezse 503 `MEET_BOOKING_UNAVAILABLE`
     * ve randevu onaylı kalır.
     */
    suspend fun meetCancelBooking(id: String, key: String): JsonObject =
        client.post("/api/public/meet/bookings/${esc(id)}/cancel", emptyMap(), mapOf(Meet.KEY_HEADER to key))

    /** Sitemap adresi. XML olduğu için ayrıştırılmaz. */
    fun sitemapUrl(envToken: String): String =
        "${client.baseUrl}/api/public/sitemap.xml?env=${esc(envToken)}"

    /** Siteye özel, her zaman güncel entegrasyon rehberi. */
    suspend fun manifest(): JsonObject = client.get("/api/public/manifest")

    /** `llms.txt` — yapay zekâ araçları için düz metin (JSON zarfı yok). */
    suspend fun llmsTxt(): String = client.raw("/api/public/llms.txt")
}
