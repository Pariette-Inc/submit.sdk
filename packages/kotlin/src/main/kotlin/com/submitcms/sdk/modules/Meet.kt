package com.submitcms.sdk.modules

import com.submitcms.sdk.SubmitClient
import kotlinx.serialization.json.JsonObject

/**
 * Canlı görüşme masası (panel tarafı): aramaları açmak, kayıtlar, cevaplar ve
 * takvimden randevu ayarları.
 *
 * **Oturum ister**; kullanıcı sitenin üyesi ve `meet` modülü açık olmalıdır.
 * Ziyaretçi tarafı oturumsuzdur ve [Delivery] altındadır: [Delivery.meetInfo],
 * [Delivery.meetAsk], [Delivery.meetAnswerAudio], [Delivery.meetStartCall],
 * [Delivery.meetCall], [Delivery.meetSignal], [Delivery.meetHangup],
 * [Delivery.meetSlots], [Delivery.meetBook], [Delivery.meetBooking],
 * [Delivery.meetCancelBooking].
 *
 * Masa bir sandalyedir: aynı anda bir kişi oturur ve aramayı yalnız o açar.
 * Websocket yoktur; masadaki kişi [desk] çağrısını kısa aralıklarla yineler
 * (1-2 saniye). İstek kesilirse masa kendiliğinden boşalır ve site "müsait
 * değil" görünür. Ses ve görüntü API'den geçmez; [signal] yalnız WebRTC
 * sinyalini (teklif, cevap, ICE adayı) taşır.
 *
 * Takvimden randevu: ziyaretçi sitede gün ve saat seçer, randevu site sahibinin
 * Google takvimine yazılır ve daveti Google gönderir. Ayarlar [calendar] /
 * [updateCalendar], Google bağlantısı [connectGoogle] → [exchangeGoogle],
 * alınan randevular [bookings] iledir.
 *
 * Retler [com.submitcms.sdk.SubmitApiException] fırlatır; `code` makine
 * kodudur. Metin dile göre değişir, kod değişmez:
 *
 * | Kod | HTTP | Anlamı |
 * |---|---|---|
 * | `MEET_DESK_AWAY` | 409 | masada kimse yok |
 * | `MEET_BUSY` | 409 | hat meşgul |
 * | `MEET_DESK_TAKEN` | 409 | masada başkası oturuyor (`payload.data.seated_by`) |
 * | `MEET_NOT_SEATED` | 409 | önce masaya oturmak gerekir |
 * | `MEET_CALL_STATE` | 409 | arama bu işleme izin veren durumda değil (`payload.data` güncel durum) |
 * | `MEET_NOT_FOUND` | 404 | arama ya da cevap yok; ziyaretçi tarafında anahtar yanlış |
 * | `MEET_NO_ANSWERS` | 404 | sitede hiç cevap tanımlı değil |
 * | `MEET_AUDIO_NOT_READY` | 404 | cevabın sesi henüz hazır değil |
 * | `MEET_SIGNAL_LIMIT` | 429 | bu aramada çok fazla sinyal gönderildi (`SubmitRateLimitException` olarak gelir) |
 * | `MEET_TRY_AGAIN` | 503 | istek şu an işlenemedi, yeniden deneyin |
 * | `MEET_SLOT_TAKEN` | 409 | seçilen randevu saati artık boş değil |
 * | `MEET_BOOKING_UNAVAILABLE` | 503 | randevu şu anda alınamıyor: takvim bağlı değil ya da Google'a ulaşılamadı |
 * | `MEET_BOOKING_STATE` | 409 | randevu bu işleme izin veren durumda değil (`payload.data` güncel durum) |
 * | `MEET_GOOGLE_NOT_CONFIGURED` | 503 | sunucuda Google bağlantısı tanımlı değil |
 * | `MEET_GOOGLE_STATE` | 409 | bağlanma isteği geçersiz, süresi dolmuş ya da başkasına ait |
 * | `MEET_GOOGLE_REFUSED` | 503 | Google bağlantıyı tamamlamadı (kod geçersiz, takvim yetkisi verilmedi) |
 *
 * ```kotlin
 * sdk.meet.sit()
 *
 * val call = sdk.meet.desk(after)["data"]?.jsonObject?.get("call") as? JsonObject
 * if (call?.get("status")?.jsonPrimitive?.content == "ringing") {
 *     val accepted = sdk.meet.accept(call.getValue("id").jsonPrimitive.content)
 * }
 * ```
 */
class Meet(private val client: SubmitClient) {

    companion object {
        /**
         * Aramanın ya da randevunun anahtarını taşıyan başlık. Anahtar, arama
         * başlatılırken ya da randevu alınırken bir kez verilir.
         */
        const val KEY_HEADER = "X-Meet-Key"

        private val AUDIO_VERSION = Regex("[?&]v=([A-Za-z0-9._~-]+)")

        /** Cevaptaki `audio.url` adresinden sesin sürümünü (`v`) okur; yoksa null. */
        fun audioVersion(url: String?): String? = url?.let { AUDIO_VERSION.find(it)?.groupValues?.get(1) }
    }

    /** Masaya oturur ya da süreyi uzatır. Masada başkası varsa 409 `MEET_DESK_TAKEN`. */
    suspend fun sit(): JsonObject = client.put("/api/meet/desk")

    /** Masadan kalkar. Açık arama varsa `desk` nedeniyle biter. */
    suspend fun leave(): JsonObject = client.delete("/api/meet/desk")

    /**
     * Masanın durumu (`seated`, `seated_by`, `mine`), arama ve masaya gelen
     * sinyaller. Masadaki kişinin her çağrısı süreyi uzatır ve görüşmede
     * "buradayım" sayılır.
     *
     * [after]: en son alınan sinyalin `id` değeri; yalnız sonrakiler döner.
     */
    suspend fun desk(after: Int = 0): JsonObject = client.get("/api/meet/desk", mapOf("after" to after))

    /**
     * Arama dökümü, yeniden eskiye; `meta` sayfalama taşır.
     *
     * Filtreler: `page`, `per_page` (en çok 100, varsayılan 20).
     */
    suspend fun calls(params: Map<String, Any?> = emptyMap()): JsonObject =
        client.get("/api/meet/calls", params)

    /**
     * Çalan aramayı açar. Yanıttaki `ice_servers` bağlantı kurulurken kullanılır.
     * Arama artık çalmıyorsa 409 `MEET_CALL_STATE`; masada değilseniz `MEET_NOT_SEATED`.
     */
    suspend fun accept(id: String): JsonObject = client.post("/api/meet/calls/${esc(id)}/accept")

    /** Çalan aramayı reddeder. Açılmış arama reddedilmez; onun yolu [hangup]. */
    suspend fun decline(id: String): JsonObject = client.post("/api/meet/calls/${esc(id)}/decline")

    /**
     * Ziyaretçiye sinyal bırakır. Yalnız açılmış ya da görüşmedeki aramada.
     * [data] JSON nesnesi olarak gider, gövde en çok 16 KB. Yanıttaki `id`
     * sinyalin sıra numarasıdır.
     */
    suspend fun signal(id: String, type: String, data: Map<String, Any?>): JsonObject =
        client.post("/api/meet/calls/${esc(id)}/signals", mapOf("type" to type, "data" to data))

    /** Görüntü bağlandı. İkinci kez çağrılırsa aynı sonucu verir. */
    suspend fun live(id: String): JsonObject = client.post("/api/meet/calls/${esc(id)}/live")

    /** Masadaki kişi aramayı kapatır. Zaten bitmişse ilk neden kalır. */
    suspend fun hangup(id: String): JsonObject = client.post("/api/meet/calls/${esc(id)}/hangup")

    /**
     * Ziyaretçilerin sorduğu sorular, yeniden eskiye; eşleşen cevapla.
     *
     * Filtreler: `page`, `per_page` (en çok 100, varsayılan 20).
     */
    suspend fun questions(params: Map<String, Any?> = emptyMap()): JsonObject =
        client.get("/api/meet/questions", params)

    /**
     * Kayıtlı cevaplar ve ses durumu (`audio_status`: none, queued, ready, failed).
     * [locale] verilmezse bütün diller döner; `meta.locales` cevabı olan dilleri listeler.
     */
    suspend fun answers(locale: String? = null): JsonObject =
        client.get("/api/meet/answers", mapOf("locale" to locale))

    /**
     * Bir dilin cevap takımını DEĞİŞTİRİR: gönderilen liste o dilin yeni hâlidir,
     * listede olmayan cevap silinir. Metni değişmeyen cevabın sesi kalır;
     * diğerleri seslendirme kuyruğuna girer.
     *
     * [locale] iki harfli dil kodudur (`tr`, `en`). Her cevap: `slug`, `kind`
     * (`greeting` karşılama, `unknown` eşleşme yokken söylenen, `answer`
     * diğerleri), `text`; isteğe bağlı `listed`, `question` (`listed` açıksa
     * zorunlu), `keys`, `priority`, `cues`, `sort`.
     *
     * ```kotlin
     * sdk.meet.saveAnswers("tr", listOf(
     *     mapOf("slug" to "merhaba", "kind" to "greeting", "text" to "Merhaba, nasıl yardımcı olabilirim?"),
     *     mapOf("slug" to "fiyat", "kind" to "answer", "listed" to true, "question" to "Fiyatlar nedir?",
     *         "keys" to listOf("fiyat", "ücret"), "text" to "Fiyatlarımız…"),
     * ))
     * ```
     */
    suspend fun saveAnswers(locale: String, answers: List<Map<String, Any?>>): JsonObject =
        client.put("/api/meet/answers", mapOf("locale" to locale, "answers" to answers))

    /** Bir cevabı yeniden seslendirme kuyruğuna bırakır. */
    suspend fun speech(id: Int): JsonObject = client.post("/api/meet/answers/$id/speech")

    // ── Takvimden randevu ────────────────────────────────────────────────────

    /**
     * Takvim bağlantısı ve randevu ayarları: `connected`, `account` (bağlı Google
     * hesabı), `configured` (sunucuda Google bağlantısı tanımlı mı) ve `settings`
     * (`timezone`, `duration`, `buffer`, `notice_hours`, `horizon_days`,
     * `page_url`, `desk_url`, `hours`). Hiç kaydedilmemişse başlangıç değerleri
     * ve boş hafta döner; randevu o hâlde kapalıdır.
     */
    suspend fun calendar(): JsonObject = client.get("/api/meet/calendar")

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
     * Saat kuralları: günler `mon`…`sun`; aralık `["HH:MM", "HH:MM"]`, bitiş
     * başlangıçtan sonra ve en az bir görüşme kadar uzun; aynı günün aralıkları
     * çakışmaz; günde en çok 6 aralık. Kurala uymayan gövde 422 döner.
     *
     * ```kotlin
     * sdk.meet.updateCalendar(mapOf(
     *     "timezone" to "Europe/Istanbul",
     *     "duration" to 30,
     *     "page_url" to "https://site.com/{locale}/meet",
     *     "hours" to mapOf("mon" to listOf(listOf("09:00", "12:00"), listOf("13:00", "17:00"))),
     * ))
     * ```
     */
    suspend fun updateCalendar(settings: Map<String, Any?>): JsonObject =
        client.put("/api/meet/calendar", settings)

    /**
     * Google'a bağlanmanın ilk adımı: izin ekranının adresini verir (`data.url`);
     * tarayıcıyı oraya yollayın. Google izinden sonra tarayıcıyı [returnUrl]
     * adresine döndürür ve sorguya `calendar` ekler: `granted` (`code` ve
     * `state` ile), `denied` (izin verilmedi) ya da `expired` (istek geçersiz).
     *
     * [returnUrl] yalnız panelin kendi adresi olabilir; başka adres yok sayılır
     * ve panelin görüşme sayfasına dönülür. Sunucuda Google bağlantısı tanımlı
     * değilse 503 `MEET_GOOGLE_NOT_CONFIGURED`.
     */
    suspend fun connectGoogle(returnUrl: String? = null): JsonObject =
        client.post("/api/meet/calendar/google", if (returnUrl == null) emptyMap() else mapOf("return_url" to returnUrl))

    /**
     * Google'a bağlanmanın son adımı: dönüş adresindeki `code` ve `state` ile
     * bağlantıyı tamamlar. İzni başlatan kişinin oturumuyla ve aynı sitede
     * çağrılmalıdır; `state` tek kullanımlıktır ve 10 dakika geçerlidir.
     * Değilse 409 `MEET_GOOGLE_STATE`. Google kodu kabul etmezse ya da takvim
     * yetkisi verilmediyse 503 `MEET_GOOGLE_REFUSED`.
     */
    suspend fun exchangeGoogle(code: String, state: String): JsonObject =
        client.post("/api/meet/calendar/google/exchange", mapOf("code" to code, "state" to state))

    /**
     * Google bağlantısını koparır; Google'daki izin de geri alınır. Randevu
     * kapanır; ayarlar ve alınmış randevular kalır.
     */
    suspend fun disconnectGoogle(): JsonObject = client.delete("/api/meet/calendar/google")

    /**
     * Alınan randevular; `meta` sayfalama taşır. `from` verilirse o andan sonra
     * başlayanlar yakından uzağa (yaklaşan randevular); verilmezse bütün kayıt,
     * yeniden eskiye.
     *
     * Filtreler: `status` (pending, confirmed, cancelled, failed), `from` (tarih
     * ya da an), `page`, `per_page` (en çok 100, varsayılan 20).
     */
    suspend fun bookings(params: Map<String, Any?> = emptyMap()): JsonObject =
        client.get("/api/meet/bookings", params)

    /**
     * Site sahibi randevuyu iptal eder; takvimdeki etkinlik silinir ve iptal
     * postasını Google gönderir. Zaten iptalse aynı randevu döner. Onaylı
     * olmayan randevuda 409 `MEET_BOOKING_STATE`; Google etkinliği silemezse 503
     * `MEET_BOOKING_UNAVAILABLE` ve randevu onaylı kalır.
     */
    suspend fun cancelBooking(id: String): JsonObject = client.post("/api/meet/bookings/${esc(id)}/cancel")
}
