import Foundation

/// Genel teslimat — ziyaretçiye gösterilen her şey.
///
/// Yalnızca site token'ı ister, oturum gerekmez. Sunucuda önbelleklenir ve
/// yalnızca yayımlanmış içeriği döner. Uygulamanızın içerik tarafı için gereken bu.
///
/// ```swift
/// let sdk = SubmitCMS(config: .init(token: "site_token"))
/// let posts = try await sdk.delivery.records("blog", params: ["per_page": 10])
/// ```
public struct DeliveryModule: Sendable {
    let client: SubmitClient

    public func records(_ typeCode: String, params: [String: Any] = [:]) async throws -> SubmitResponse<[JSONValue]> {
        try await client.get("/api/public/records/\(esc(typeCode))", query: params, as: [JSONValue].self)
    }

    /// Slug ile tek kayıt; her dilin kendi adresi var, `locale` verin. Adres o dilde
    /// yoksa ana dil adresi (`canonical_slug`) olarak da aranır ve o dilin çevirisi döner.
    public func record(_ typeCode: String, slug: String, params: [String: Any] = [:]) async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/public/records/\(esc(typeCode))/item/\(esc(slug))", query: params)
    }

    /// "Bunlar da ilginizi çekebilir" — ilgili kayıtlar.
    public func alsoRead(_ typeCode: String, slug: String) async throws -> SubmitResponse<[JSONValue]> {
        try await client.get("/api/public/records/\(esc(typeCode))/item/\(esc(slug))/also-read", as: [JSONValue].self)
    }

    /// Görüntülenme kaydeder. `duration` saniye cinsinden okuma süresi.
    @discardableResult
    public func ping(_ typeCode: String, slug: String, duration: Int = 0) async throws -> SubmitResponse<JSONValue> {
        try await client.post("/api/public/records/\(esc(typeCode))/item/\(esc(slug))/ping", body: ["duration": duration])
    }

    public func schema(_ typeCode: String) async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/public/records/\(esc(typeCode))/schema")
    }

    public func categories() async throws -> SubmitResponse<[JSONValue]> {
        try await client.get("/api/public/categories", as: [JSONValue].self)
    }

    public func category(_ slug: String) async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/public/categories/\(esc(slug))")
    }

    /// Menüyü çözülmüş ağaç olarak döner.
    public func menu(_ code: String) async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/public/menus/\(esc(code))")
    }

    /// Açılışta gereken her şey tek istekte: site bilgisi, tasarım, diller, menüler.
    public func initSite() async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/public/init")
    }

    public func environment(token: String) async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/public/environment/\(esc(token))")
    }

    /// Birden çok public okumayı tek istekte gönderir (en fazla 25 parça).
    ///
    /// Her parça: `id` (isteğe bağlı), `path` (ör. `records/page/item/footer`), `query`.
    /// Yanıtta her parça `{ id, status, body }` olarak döner; hata parça başınadır.
    /// Her parça ayrı gösterim sayılır.
    public func batch(_ items: [[String: Any]]) async throws -> SubmitResponse<[JSONValue]> {
        try await client.post("/api/public/batch", body: ["requests": items], as: [JSONValue].self)
    }

    public func navigation(_ slug: String) async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/public/navigation/\(esc(slug))")
    }

    public func banners() async throws -> SubmitResponse<[JSONValue]> {
        try await client.get("/api/public/banners", as: [JSONValue].self)
    }

    public func gallery(_ slug: String) async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/public/gallery/\(esc(slug))")
    }

    public func products(params: [String: Any] = [:]) async throws -> SubmitResponse<[JSONValue]> {
        try await client.get("/api/public/products", query: params, as: [JSONValue].self)
    }

    public func product(_ slug: String) async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/public/product/\(esc(slug))")
    }

    public func productCategory(_ slug: String) async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/public/product-categories/\(esc(slug))")
    }

    public func productCollection(_ id: String) async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/public/product-collection/\(esc(id))")
    }

    /// Canvas — v2 şemasından önceki içerik modeli. Yeni projelerde `records`
    /// kullanın; bunlar eski siteler için ayakta.
    public func canvasList(params: [String: Any] = [:]) async throws -> SubmitResponse<[JSONValue]> {
        try await client.get("/api/public/canvas", query: params, as: [JSONValue].self)
    }

    public func canvas(_ slug: String) async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/public/canvas/\(esc(slug))")
    }

    public func canvasCollection(_ id: String) async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/public/collection/\(esc(id))")
    }

    public func documents(params: [String: Any] = [:]) async throws -> SubmitResponse<[JSONValue]> {
        try await client.get("/api/documents", query: params, as: [JSONValue].self)
    }

    public func document(_ slug: String) async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/documents/\(esc(slug))")
    }

    public func documentCollection(_ id: String) async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/documents/collection/\(esc(id))")
    }

    public func documentProducts(params: [String: Any] = [:]) async throws -> SubmitResponse<[JSONValue]> {
        try await client.get("/api/documents/products", query: params, as: [JSONValue].self)
    }

    /// Mevcut bir ticket'a mesaj ekler.
    ///
    /// Adı yanıltıcıdır ve sürüm uyumu için korunuyor: form şeması dönmez
    /// (`setTicketContent`); `ticket` ve `message` zorunludur. Yeni talep için
    /// `submitTicket` kullanın.
    public func ticketForm(_ payload: [String: Any] = [:]) async throws -> SubmitResponse<JSONValue> {
        try await client.post("/api/public/ticket-content", body: payload)
    }

    /// Yeni iletişim/destek talebi açar.
    ///
    /// Zorunlu alanlar: type, subject, user, name, email, gdpr, advertising, drp.
    public func submitTicket(_ payload: [String: Any]) async throws -> SubmitResponse<JSONValue> {
        try await client.post("/api/public/ticket-submit", body: payload)
    }

    public func notifications(token: String) async throws -> SubmitResponse<[JSONValue]> {
        try await client.get("/api/public/notification/\(esc(token))", as: [JSONValue].self)
    }

    /// Bu tarihler müsait mi, kaça? Oturum GEREKMEZ.
    ///
    /// Yanıt bilerek DARDIR: kalan kapasite ve kapasite tavanı DÖNMEZ ("3 oda
    /// kaldı" rakibin envanterini okuması demektir). `reason` reddin makine
    /// okunur gerekçesidir (`full`, `outside_season`, `too_soon`…), `message`
    /// ziyaretçiye gösterilecek metindir.
    public func reservationAvailability(_ typeCode: String, slug: String, params: [String: Any]) async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/public/reservations/\(esc(typeCode))/\(esc(slug))/availability", query: params)
    }

    /// Takvim: hangi günler müsait ve o günün fiyatı. Kalan adet dönmez.
    ///
    /// Gece sayan içeriklerde ÇIKIŞ GÜNÜ müsait görünür — 12'sinde öğlen çıkan
    /// misafir 12 gecesini tutmaz.
    public func reservationCalendar(_ typeCode: String, slug: String, params: [String: Any]) async throws -> SubmitResponse<[JSONValue]> {
        try await client.get("/api/public/reservations/\(esc(typeCode))/\(esc(slug))/calendar", query: params, as: [JSONValue].self)
    }

    /// Rezervasyon talebi. Yalnız YAYIMLANMIŞ kayıtlar için çalışır.
    ///
    /// Çakışma ve kural ihlalleri 422 döner; `error.reason` hangi kuralın
    /// takıldığını söyler. Otomatik onay kapalıysa talep `pending` durumunda
    /// personelin önüne düşer. Dakikada en çok 10 istek.
    public func book(_ typeCode: String, slug: String, payload: [String: Any]) async throws -> SubmitResponse<JSONValue> {
        try await client.post("/api/public/reservations/\(esc(typeCode))/\(esc(slug))", body: payload)
    }

    // MARK: - Canlı görüşme (ziyaretçi tarafı)
    //
    // Oturum GEREKMEZ, yalnız site token'ı; sitede `meet` modülü açık olmalıdır.
    // Masa tarafı (aramayı açan kişi) `sdk.meet` altındadır.
    //
    // Cevaplar `Locale` başlığındaki dilde döner (`setLocale`). Ziyaretçiyi
    // kayıtlarda ayırt etmek isterseniz `setGuestId` verin; zorunlu değildir.
    //
    // Arama, başlatılırken BİR KEZ verilen anahtarla (`key`) yönetilir: sonraki
    // çağrılara siz verirsiniz, SDK onu `X-Meet-Key` başlığıyla gönderir.
    // Retler `SubmitError.api` fırlatır; `code` alanı `MEET_*` kodunu verir.
    //
    // Takvimden randevu: `meetInfo` cevabında `booking.enabled` açıksa ziyaretçi
    // `meetSlots` ile boş saatleri görür ve `meetBook` ile birini alır.
    // Randevu da alınırken BİR KEZ verilen anahtarla görülür ve iptal edilir.

    /// Açılış: masa müsait mi (`available`), karşılama cevabı, hazır sorular ve
    /// randevu özeti (`booking`: `enabled`, `timezone`, `duration`, `horizon_days`).
    public func meetInfo() async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/public/meet")
    }

    /// Soruya karşılık gelen hazır cevap. Cevap üretilmez: panelde girilenlerden
    /// biri seçilir, eşleşme yoksa "bilmiyorum" cevabı döner. Sitede hiç cevap
    /// tanımlı değilse 404 `MEET_NO_ANSWERS`.
    ///
    /// `question` en çok 300 karakter. Dakikada en çok 30 soru.
    public func meetAsk(_ question: String) async throws -> SubmitResponse<JSONValue> {
        try await client.post("/api/public/meet/ask", body: ["question": question])
    }

    /// Cevabın sesi, ham bayt olarak (türü cevaptaki `audio.mime`). Ses henüz
    /// hazır değilse 404 `MEET_AUDIO_NOT_READY`; cevapta `audio` zaten null gelir.
    ///
    /// `url`: cevaptaki `audio.url`. Verin: yanıt uzun süre önbelleklenir ve
    /// adresteki sürüm (`v`) metin değişince eski sesin çalmasını önler. SDK
    /// adresten yalnız sürümü okur; istek yine SDK'nın kendi API adresine gider.
    public func meetAnswerAudio(_ id: Int, url: String? = nil) async throws -> Data {
        var query: [String: Any] = [:]
        if let version = MeetModule.audioVersion(in: url) { query["v"] = version }
        return try await client.bytes("/api/public/meet/answers/\(id)/audio", query: query)
    }

    /// Arama başlatır. Yanıttaki `id` ve `key` sonraki çağrılar içindir; `key`
    /// bir daha gösterilmez. Masa boşsa 409 `MEET_DESK_AWAY`, hat doluysa
    /// `MEET_BUSY`. 10 dakikada en çok 6 arama.
    public func meetStartCall() async throws -> SubmitResponse<JSONValue> {
        try await client.post("/api/public/meet/calls")
    }

    /// Aramanın durumu (`status`, `reason`) ve ziyaretçiye gelen sinyaller.
    ///
    /// Websocket yoktur: kısa aralıklarla yinelenir (1-2 saniye; arama başına
    /// dakikada en çok 180 okuma). Her okuma "buradayım" sayılır; çalarken
    /// yaklaşık 10, görüşmede 15 saniye okuma gelmezse arama biter.
    ///
    /// `after`: en son alınan sinyalin `id` değeri; yalnız sonrakiler döner.
    /// Anahtar yanlışsa 404 `MEET_NOT_FOUND`.
    public func meetCall(_ id: String, key: String, after: Int = 0) async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/public/meet/calls/\(esc(id))", query: ["after": after], headers: [MeetModule.keyHeader: key])
    }

    /// Masaya sinyal bırakır (WebRTC teklifi, cevabı, ICE adayı). Yalnız açılmış
    /// ya da görüşmedeki aramada; değilse 409 `MEET_CALL_STATE`.
    ///
    /// `data` JSON nesnesi olarak gider, gövde en çok 16 KB. Yanıttaki `id`
    /// sinyalin sıra numarasıdır.
    @discardableResult
    public func meetSignal(_ id: String, key: String, type: String, data: [String: Any]) async throws -> SubmitResponse<JSONValue> {
        try await client.post(
            "/api/public/meet/calls/\(esc(id))/signals", body: ["type": type, "data": data], headers: [MeetModule.keyHeader: key])
    }

    /// Ziyaretçi aramayı kapatır. Zaten bitmişse ilk neden kalır.
    @discardableResult
    public func meetHangup(_ id: String, key: String) async throws -> SubmitResponse<JSONValue> {
        try await client.post("/api/public/meet/calls/\(esc(id))/hangup", headers: [MeetModule.keyHeader: key])
    }

    /// Boş randevu saatleri: `slots` UTC ve artan sıradadır (`2026-12-28T06:00:00Z`).
    /// `from` ve `to` site sahibinin saat dilimindeki günlerdir (`YYYY-MM-DD`);
    /// tek istekte en çok 31 gün. Verilmezse alınabilen en erken günden başlar.
    /// Yanıttaki `from` ve `to` gerçekten taranan aralıktır; pencere boşsa ikisi
    /// de null, `slots` boştur. Yanıt ayrıca `timezone` ve `duration` taşır.
    ///
    /// Randevu kapalıysa (takvim bağlı değil ya da saat tanımlı değil) ya da
    /// Google'a ulaşılamadıysa 503 `MEET_BOOKING_UNAVAILABLE`: doğrulanmamış saat
    /// sunulmaz. Dakikada en çok 60 sorgu.
    public func meetSlots(from: String? = nil, to: String? = nil) async throws -> SubmitResponse<JSONValue> {
        var query: [String: Any] = [:]
        if let from { query["from"] = from }
        if let to { query["to"] = to }
        return try await client.get("/api/public/meet/slots", query: query)
    }

    /// Seçilen saate randevu alır. Randevu site sahibinin takvimine yazılır;
    /// daveti ziyaretçinin e-postasına Google gönderir. Yanıt: `id`, `key`,
    /// `start`, `end`, `status`, `join_url` (katılma adresi; site sahibi görüşme
    /// sayfasını girmediyse null). `key` bir daha gösterilmez; saklayın.
    ///
    /// Alanlar: `start` (`meetSlots` cevabındaki değerlerden biri; saat dilimi
    /// belirtilmiş ISO-8601, `…Z` ya da `…+03:00`), `name` (2-120 karakter),
    /// `email`; isteğe bağlı `company`, `note` (en çok 2000 karakter),
    /// `timezone` (ziyaretçinin saat dilimi, yalnız bilgi içindir).
    ///
    /// Saat artık boş değilse (ya da hiç sunulmadıysa) 409 `MEET_SLOT_TAKEN`;
    /// takvime yazılamadıysa 503 `MEET_BOOKING_UNAVAILABLE`. 10 dakikada en çok
    /// 5, günde en çok 20 randevu.
    ///
    /// ```swift
    /// let booking = try await sdk.delivery.meetBook([
    ///     "start": "2026-12-28T06:00:00Z",
    ///     "name": "Deniz Kaya",
    ///     "email": "deniz@example.com",
    /// ])
    /// ```
    public func meetBook(_ input: [String: Any]) async throws -> SubmitResponse<JSONValue> {
        try await client.post("/api/public/meet/bookings", body: input)
    }

    /// Randevunun durumu: `id`, `start`, `end`, `status`, `name`. Anahtar yanlışsa
    /// 404 `MEET_NOT_FOUND`.
    public func meetBooking(_ id: String, key: String) async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/public/meet/bookings/\(esc(id))", headers: [MeetModule.keyHeader: key])
    }

    /// Ziyaretçi randevuyu iptal eder; takvimdeki etkinlik silinir. Zaten iptalse
    /// aynı durum döner. Google etkinliği silemezse 503 `MEET_BOOKING_UNAVAILABLE`
    /// ve randevu onaylı kalır.
    @discardableResult
    public func meetCancelBooking(_ id: String, key: String) async throws -> SubmitResponse<JSONValue> {
        try await client.post("/api/public/meet/bookings/\(esc(id))/cancel", headers: [MeetModule.keyHeader: key])
    }

    /// Sitemap adresi. XML olduğu için ayrıştırılmaz.
    public func sitemapURL(envToken: String) -> URL {
        var components = URLComponents(url: client.baseURL.appendingPathComponent("api/public/sitemap.xml"), resolvingAgainstBaseURL: false)!
        components.queryItems = [URLQueryItem(name: "env", value: envToken)]
        return components.url!
    }

    /// Siteye özel, her zaman güncel entegrasyon rehberi.
    public func manifest() async throws -> SubmitResponse<JSONValue> {
        try await client.get("/api/public/manifest")
    }

    /// `llms.txt` — yapay zekâ araçları için düz metin (JSON zarfı yok).
    public func llmsTxt() async throws -> String {
        try await client.raw("/api/public/llms.txt")
    }
}
