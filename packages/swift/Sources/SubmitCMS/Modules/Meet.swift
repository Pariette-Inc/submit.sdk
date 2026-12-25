import Foundation

/// Canlı görüşme masası (panel tarafı): aramaları açmak, kayıtlar, cevaplar ve
/// takvimden randevu ayarları.
///
/// **Oturum ister**; kullanıcı sitenin üyesi ve `meet` modülü açık olmalıdır.
/// Ziyaretçi tarafı oturumsuzdur ve `sdk.delivery` altındadır: `meetInfo`,
/// `meetAsk`, `meetAnswerAudio`, `meetStartCall`, `meetCall`, `meetSignal`,
/// `meetHangup`, `meetSlots`, `meetBook`, `meetBooking`, `meetCancelBooking`.
///
/// Masa bir sandalyedir: aynı anda bir kişi oturur ve aramayı yalnız o açar.
/// Websocket yoktur; masadaki kişi `desk()` çağrısını kısa aralıklarla yineler
/// (1-2 saniye). İstek kesilirse masa kendiliğinden boşalır ve site "müsait
/// değil" görünür. Ses ve görüntü API'den geçmez; `signal` yalnız WebRTC
/// sinyalini (teklif, cevap, ICE adayı) taşır.
///
/// Takvimden randevu: ziyaretçi sitede gün ve saat seçer, randevu site sahibinin
/// Google takvimine yazılır ve daveti Google gönderir. Ayarlar `calendar` /
/// `updateCalendar`, Google bağlantısı `connectGoogle` → `exchangeGoogle`,
/// alınan randevular `bookings` iledir.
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
/// | `MEET_SLOT_TAKEN` | 409 | seçilen randevu saati artık boş değil |
/// | `MEET_BOOKING_UNAVAILABLE` | 503 | randevu şu anda alınamıyor: takvim bağlı değil ya da Google'a ulaşılamadı |
/// | `MEET_BOOKING_STATE` | 409 | randevu bu işleme izin veren durumda değil |
/// | `MEET_GOOGLE_NOT_CONFIGURED` | 503 | sunucuda Google bağlantısı tanımlı değil |
/// | `MEET_GOOGLE_STATE` | 409 | bağlanma isteği geçersiz, süresi dolmuş ya da başkasına ait |
/// | `MEET_GOOGLE_REFUSED` | 503 | Google bağlantıyı tamamlamadı (kod geçersiz, takvim yetkisi verilmedi) |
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
    /// Aramanın ya da randevunun anahtarını taşıyan başlık. Anahtar, arama
    /// başlatılırken ya da randevu alınırken bir kez verilir.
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

    // MARK: - Takvimden randevu

    /// Takvim bağlantısı ve randevu ayarları: `connected`, `account` (bağlı Google
    /// hesabı), `configured` (sunucuda Google bağlantısı tanımlı mı) ve `settings`
    /// (`timezone`, `duration`, `buffer`, `notice_hours`, `horizon_days`,
    /// `page_url`, `desk_url`, `hours`). Hiç kaydedilmemişse başlangıç değerleri
    /// ve boş hafta döner; randevu o hâlde kapalıdır.
    public func calendar() async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/meet/calendar")
    }

    /// Randevu ayarlarını kaydeder. Gönderilmeyen alan olduğu gibi kalır; `hours`
    /// gönderilirse haftanın TAMAMI onunla değişir (yazılmayan gün boşalır).
    ///
    /// `duration` dakika (15-120, beşin katı) · `buffer` dolu aralığın iki yanına
    /// eklenen boşluk, dakika (0-120) · `notice_hours` en erken randevu şimdiden
    /// kaç saat sonra (0-168) · `horizon_days` en geç randevu bugünden kaç gün
    /// sonra (1-180) · `page_url` sitedeki görüşme sayfası, `{locale}` yer
    /// tutucusu ziyaretçinin diliyle doldurulur · `desk_url` site sahibinin masayı
    /// açtığı adres.
    ///
    /// Saat kuralları: günler `mon`…`sun`; aralık `["HH:MM", "HH:MM"]`, bitiş
    /// başlangıçtan sonra ve en az bir görüşme kadar uzun; aynı günün aralıkları
    /// çakışmaz; günde en çok 6 aralık. Kurala uymayan gövde 422 döner.
    ///
    /// ```swift
    /// try await sdk.meet.updateCalendar([
    ///     "timezone": "Europe/Istanbul",
    ///     "duration": 30,
    ///     "page_url": "https://site.com/{locale}/meet",
    ///     "hours": ["mon": [["09:00", "12:00"], ["13:00", "17:00"]], "tue": [["09:00", "17:00"]]],
    /// ])
    /// ```
    @discardableResult
    public func updateCalendar(_ settings: [String: Any]) async throws -> SubmitResponse<JSONValue> {
        try await client.put("/api/meet/calendar", body: settings)
    }

    /// Google'a bağlanmanın ilk adımı: izin ekranının adresini verir (`data.url`);
    /// tarayıcıyı oraya yollayın. Google izinden sonra tarayıcıyı `returnUrl`
    /// adresine döndürür ve sorguya `calendar` ekler: `granted` (`code` ve
    /// `state` ile), `denied` (izin verilmedi) ya da `expired` (istek geçersiz).
    ///
    /// `returnUrl` yalnız panelin kendi adresi olabilir; başka adres yok sayılır
    /// ve panelin görüşme sayfasına dönülür. Sunucuda Google bağlantısı tanımlı
    /// değilse 503 `MEET_GOOGLE_NOT_CONFIGURED`.
    public func connectGoogle(returnUrl: String? = nil) async throws -> SubmitResponse<JSONValue> {
        try await client.post("/api/meet/calendar/google", body: returnUrl.map { ["return_url": $0] } ?? [:])
    }

    /// Google'a bağlanmanın son adımı: dönüş adresindeki `code` ve `state` ile
    /// bağlantıyı tamamlar. İzni başlatan kişinin oturumuyla ve aynı sitede
    /// çağrılmalıdır; `state` tek kullanımlıktır ve 10 dakika geçerlidir.
    /// Değilse 409 `MEET_GOOGLE_STATE`. Google kodu kabul etmezse ya da takvim
    /// yetkisi verilmediyse 503 `MEET_GOOGLE_REFUSED`.
    @discardableResult
    public func exchangeGoogle(code: String, state: String) async throws -> SubmitResponse<JSONValue> {
        try await client.post("/api/meet/calendar/google/exchange", body: ["code": code, "state": state])
    }

    /// Google bağlantısını koparır; Google'daki izin de geri alınır. Randevu
    /// kapanır; ayarlar ve alınmış randevular kalır.
    @discardableResult
    public func disconnectGoogle() async throws -> SubmitResponse<JSONValue> {
        try await client.delete("/api/meet/calendar/google")
    }

    /// Alınan randevular; `meta` sayfalama taşır. `from` verilirse o andan sonra
    /// başlayanlar yakından uzağa (yaklaşan randevular); verilmezse bütün kayıt,
    /// yeniden eskiye.
    ///
    /// Filtreler: `status` (pending, confirmed, cancelled, failed), `from` (tarih
    /// ya da an), `page`, `per_page` (en çok 100, varsayılan 20).
    public func bookings(params: [String: Any] = [:]) async throws -> SubmitResponse<[JSONValue]> {
        try await client.get("/api/meet/bookings", query: params, as: [JSONValue].self)
    }

    /// Site sahibi randevuyu iptal eder; takvimdeki etkinlik silinir ve iptal
    /// postasını Google gönderir. Zaten iptalse aynı randevu döner. Onaylı
    /// olmayan randevuda 409 `MEET_BOOKING_STATE`; Google etkinliği silemezse 503
    /// `MEET_BOOKING_UNAVAILABLE` ve randevu onaylı kalır.
    @discardableResult
    public func cancelBooking(_ id: String) async throws -> SubmitResponse<JSONValue> {
        try await client.post("/api/meet/bookings/\(esc(id))/cancel")
    }
}
