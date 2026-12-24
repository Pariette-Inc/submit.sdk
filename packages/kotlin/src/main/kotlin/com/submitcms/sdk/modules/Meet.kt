package com.submitcms.sdk.modules

import com.submitcms.sdk.SubmitClient
import kotlinx.serialization.json.JsonObject

/**
 * Canlı görüşme masası (panel tarafı): aramaları açmak, kayıtlar ve cevaplar.
 *
 * **Oturum ister**; kullanıcı sitenin üyesi ve `meet` modülü açık olmalıdır.
 * Ziyaretçi tarafı oturumsuzdur ve [Delivery] altındadır: [Delivery.meetInfo],
 * [Delivery.meetAsk], [Delivery.meetAnswerAudio], [Delivery.meetStartCall],
 * [Delivery.meetCall], [Delivery.meetSignal], [Delivery.meetHangup].
 *
 * Masa bir sandalyedir: aynı anda bir kişi oturur ve aramayı yalnız o açar.
 * Websocket yoktur; masadaki kişi [desk] çağrısını kısa aralıklarla yineler
 * (1-2 saniye). İstek kesilirse masa kendiliğinden boşalır ve site "müsait
 * değil" görünür. Ses ve görüntü API'den geçmez; [signal] yalnız WebRTC
 * sinyalini (teklif, cevap, ICE adayı) taşır.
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
        /** Aramanın anahtarını taşıyan başlık. Anahtar arama başlatılırken bir kez verilir. */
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
}
