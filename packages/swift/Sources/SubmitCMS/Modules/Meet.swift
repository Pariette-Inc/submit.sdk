import Foundation

/// Canlı görüşme masası (panel tarafı): aramaları açmak, kayıtlar ve cevaplar.
///
/// **Oturum ister**; kullanıcı sitenin üyesi ve `meet` modülü açık olmalıdır.
/// Ziyaretçi tarafı oturumsuzdur ve `sdk.delivery` altındadır: `meetInfo`,
/// `meetAsk`, `meetAnswerAudio`, `meetStartCall`, `meetCall`, `meetSignal`,
/// `meetHangup`.
///
/// Masa bir sandalyedir: aynı anda bir kişi oturur ve aramayı yalnız o açar.
/// Websocket yoktur; masadaki kişi `desk()` çağrısını kısa aralıklarla yineler
/// (1-2 saniye). İstek kesilirse masa kendiliğinden boşalır ve site "müsait
/// değil" görünür. Ses ve görüntü API'den geçmez; `signal` yalnız WebRTC
/// sinyalini (teklif, cevap, ICE adayı) taşır.
///
/// Retler `SubmitError.api(status:code:message:)` fırlatır; `code` makine
/// kodudur. Metin dile göre değişir, kod değişmez:
///
/// | Kod | HTTP | Anlamı |
/// |---|---|---|
/// | `MEET_DESK_AWAY` | 409 | masada kimse yok |
/// | `MEET_BUSY` | 409 | hat meşgul |
/// | `MEET_DESK_TAKEN` | 409 | masada başkası oturuyor |
/// | `MEET_NOT_SEATED` | 409 | önce masaya oturmak gerekir |
/// | `MEET_CALL_STATE` | 409 | arama bu işleme izin veren durumda değil |
/// | `MEET_NOT_FOUND` | 404 | arama ya da cevap yok; ziyaretçi tarafında anahtar yanlış |
/// | `MEET_NO_ANSWERS` | 404 | sitede hiç cevap tanımlı değil |
/// | `MEET_AUDIO_NOT_READY` | 404 | cevabın sesi henüz hazır değil |
/// | `MEET_SIGNAL_LIMIT` | 429 | bu aramada çok fazla sinyal gönderildi (`SubmitError.rateLimited` olarak gelir) |
/// | `MEET_TRY_AGAIN` | 503 | istek şu an işlenemedi, yeniden deneyin |
///
/// ```swift
/// try await sdk.meet.sit()
///
/// let desk = try await sdk.meet.desk(after: after)
/// if desk.data?["call"]?["status"]?.stringValue == "ringing",
///    let id = desk.data?["call"]?["id"]?.stringValue {
///     let accepted = try await sdk.meet.accept(id)
/// }
/// ```
public struct MeetModule: Sendable {
    /// Aramanın anahtarını taşıyan başlık. Anahtar arama başlatılırken bir kez verilir.
    public static let keyHeader = "X-Meet-Key"

    /// Cevaptaki `audio.url` adresinden sesin sürümünü (`v`) okur; yoksa nil.
    public static func audioVersion(in url: String?) -> String? {
        guard let url, let items = URLComponents(string: url)?.queryItems else { return nil }
        guard let value = items.first(where: { $0.name == "v" })?.value, !value.isEmpty else { return nil }
        // Yalnız adreste kaçış gerektirmeyen karakterler: beklenmeyen değer gönderilmez.
        let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._~-")
        return value.unicodeScalars.allSatisfy(allowed.contains) ? value : nil
    }

    let client: SubmitClient

    /// Masaya oturur ya da süreyi uzatır. Masada başkası varsa 409 `MEET_DESK_TAKEN`.
    @discardableResult
    public func sit() async throws -> SubmitResponse<JSONValue> {
        try await client.put("/api/meet/desk")
    }

    /// Masadan kalkar. Açık arama varsa `desk` nedeniyle biter.
    @discardableResult
    public func leave() async throws -> SubmitResponse<JSONValue> {
        try await client.delete("/api/meet/desk")
    }

    /// Masanın durumu (`seated`, `seated_by`, `mine`), arama ve masaya gelen
    /// sinyaller. Masadaki kişinin her çağrısı süreyi uzatır ve görüşmede
    /// "buradayım" sayılır.
    ///
    /// `after`: en son alınan sinyalin `id` değeri; yalnız sonrakiler döner.
    public func desk(after: Int = 0) async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/meet/desk", query: ["after": after])
    }

    /// Arama dökümü, yeniden eskiye; `meta` sayfalama taşır.
    ///
    /// Filtreler: `page`, `per_page` (en çok 100, varsayılan 20).
    public func calls(params: [String: Any] = [:]) async throws -> SubmitResponse<[JSONValue]> {
        try await client.get("/api/meet/calls", query: params, as: [JSONValue].self)
    }

    /// Çalan aramayı açar. Yanıttaki `ice_servers` bağlantı kurulurken kullanılır.
    /// Arama artık çalmıyorsa 409 `MEET_CALL_STATE`; masada değilseniz `MEET_NOT_SEATED`.
    public func accept(_ id: String) async throws -> SubmitResponse<JSONValue> {
        try await client.post("/api/meet/calls/\(esc(id))/accept")
    }

    /// Çalan aramayı reddeder. Açılmış arama reddedilmez; onun yolu `hangup`.
    @discardableResult
    public func decline(_ id: String) async throws -> SubmitResponse<JSONValue> {
        try await client.post("/api/meet/calls/\(esc(id))/decline")
    }

    /// Ziyaretçiye sinyal bırakır. Yalnız açılmış ya da görüşmedeki aramada.
    /// `data` JSON nesnesi olarak gider, gövde en çok 16 KB. Yanıttaki `id`
    /// sinyalin sıra numarasıdır.
    @discardableResult
    public func signal(_ id: String, type: String, data: [String: Any]) async throws -> SubmitResponse<JSONValue> {
        try await client.post("/api/meet/calls/\(esc(id))/signals", body: ["type": type, "data": data])
    }

    /// Görüntü bağlandı. İkinci kez çağrılırsa aynı sonucu verir.
    @discardableResult
    public func live(_ id: String) async throws -> SubmitResponse<JSONValue> {
        try await client.post("/api/meet/calls/\(esc(id))/live")
    }

    /// Masadaki kişi aramayı kapatır. Zaten bitmişse ilk neden kalır.
    @discardableResult
    public func hangup(_ id: String) async throws -> SubmitResponse<JSONValue> {
        try await client.post("/api/meet/calls/\(esc(id))/hangup")
    }

    /// Ziyaretçilerin sorduğu sorular, yeniden eskiye; eşleşen cevapla.
    ///
    /// Filtreler: `page`, `per_page` (en çok 100, varsayılan 20).
    public func questions(params: [String: Any] = [:]) async throws -> SubmitResponse<[JSONValue]> {
        try await client.get("/api/meet/questions", query: params, as: [JSONValue].self)
    }

    /// Kayıtlı cevaplar ve ses durumu (`audio_status`: none, queued, ready, failed).
    /// `locale` verilmezse bütün diller döner.
    public func answers(locale: String? = nil) async throws -> SubmitResponse<[JSONValue]> {
        try await client.get("/api/meet/answers", query: locale.map { ["locale": $0] } ?? [:], as: [JSONValue].self)
    }

    /// Bir dilin cevap takımını DEĞİŞTİRİR: gönderilen liste o dilin yeni hâlidir,
    /// listede olmayan cevap silinir. Metni değişmeyen cevabın sesi kalır;
    /// diğerleri seslendirme kuyruğuna girer.
    ///
    /// `locale` iki harfli dil kodudur (`tr`, `en`). Her cevap: `slug`, `kind`
    /// (`greeting` karşılama, `unknown` eşleşme yokken söylenen, `answer`
    /// diğerleri), `text`; isteğe bağlı `listed`, `question` (`listed` açıksa
    /// zorunlu), `keys`, `priority`, `cues`, `sort`.
    ///
    /// ```swift
    /// try await sdk.meet.saveAnswers(locale: "tr", answers: [
    ///     ["slug": "merhaba", "kind": "greeting", "text": "Merhaba, nasıl yardımcı olabilirim?"],
    ///     ["slug": "fiyat", "kind": "answer", "listed": true, "question": "Fiyatlar nedir?",
    ///      "keys": ["fiyat", "ücret"], "text": "Fiyatlarımız…"],
    /// ])
    /// ```
    @discardableResult
    public func saveAnswers(locale: String, answers: [[String: Any]]) async throws -> SubmitResponse<[JSONValue]> {
        try await client.put("/api/meet/answers", body: ["locale": locale, "answers": answers], as: [JSONValue].self)
    }

    /// Bir cevabı yeniden seslendirme kuyruğuna bırakır.
    @discardableResult
    public func speech(_ id: Int) async throws -> SubmitResponse<JSONValue> {
        try await client.post("/api/meet/answers/\(id)/speech")
    }
}
