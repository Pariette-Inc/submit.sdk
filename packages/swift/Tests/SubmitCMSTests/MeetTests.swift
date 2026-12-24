import XCTest

@testable import SubmitCMS

#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Ağa çıkmadan istekleri yakalar: SDK'nın attığı her istek kaydedilir ve
/// yola göre hazır yanıt döner.
final class StubProtocol: URLProtocol {
    struct Seen {
        let method: String
        let path: String
        let query: String?
        let headers: [String: String]
        let body: Data
    }

    struct Reply {
        var status = 200
        var body = Data(#"{"status":true,"message":"ok","data":{}}"#.utf8)
        var contentType = "application/json"
    }

    private static let lock = NSLock()
    private static var _seen: [Seen] = []
    private static var _replies: [String: Reply] = [:]

    static var seen: [Seen] { lock.withLock { _seen } }

    static func reset(replies: [String: Reply] = [:]) {
        lock.withLock {
            _seen = []
            _replies = replies
        }
    }

    static func session() -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return URLSession(configuration: config)
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let url = request.url!
        let seen = Seen(
            method: request.httpMethod ?? "GET",
            path: url.path,
            query: url.query,
            headers: request.allHTTPHeaderFields ?? [:],
            body: Self.readBody(request)
        )
        let reply = Self.lock.withLock { () -> Reply in
            Self._seen.append(seen)
            return Self._replies[url.path] ?? Reply()
        }

        let response = HTTPURLResponse(
            url: url, statusCode: reply.status, httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type": reply.contentType])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: reply.body)
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}

    /// URLSession gövdeyi protokole akış olarak verir; `httpBody` boş gelir.
    private static func readBody(_ request: URLRequest) -> Data {
        if let body = request.httpBody { return body }
        guard let stream = request.httpBodyStream else { return Data() }

        stream.open()
        defer { stream.close() }

        var data = Data()
        var buffer = [UInt8](repeating: 0, count: 4096)
        while stream.hasBytesAvailable {
            let read = stream.read(&buffer, maxLength: buffer.count)
            if read <= 0 { break }
            data.append(buffer, count: read)
        }
        return data
    }
}

final class MeetTests: XCTestCase {
    private let callId = "6f1c1c9e-0000-4000-8000-000000000001"
    private let key = "test-call-key"

    private func makeSDK() -> SubmitCMS {
        SubmitCMS(
            config: .init(token: "t", locale: "tr", baseURL: URL(string: "http://sdk.test")!, retries: 0),
            session: StubProtocol.session())
    }

    private func json(_ data: Data) throws -> NSDictionary {
        try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? NSDictionary)
    }

    private func refusal(_ status: Int, _ code: String) -> StubProtocol.Reply {
        .init(
            status: status,
            body: Data(
                #"{"status":false,"message":"Ret","data":null,"error":{"code":"\#(code)","message":"Ret"},"errors":"Ret"}"#
                    .utf8))
    }

    func testVisitorCallsCarryKeyHeaderAndGuestId() async throws {
        StubProtocol.reset(replies: [
            "/api/public/meet/calls": .init(
                status: 201,
                body: Data(
                    #"{"status":true,"data":{"id":"\#(callId)","key":"\#(key)","status":"ringing","ring_timeout":45,"ice_servers":[]}}"#
                        .utf8))
        ])
        let sdk = makeSDK()
        await sdk.setGuestId("guest-1")

        _ = try await sdk.delivery.meetInfo()
        _ = try await sdk.delivery.meetAsk("Fiyatlar nedir?")
        let call = try await sdk.delivery.meetStartCall()
        let id = try XCTUnwrap(call.data?["id"]?.stringValue)
        let callKey = try XCTUnwrap(call.data?["key"]?.stringValue)
        _ = try await sdk.delivery.meetCall(id, key: callKey, after: 7)
        try await sdk.delivery.meetSignal(id, key: callKey, type: "offer", data: ["type": "offer", "sdp": "v=0\r\n"])
        try await sdk.delivery.meetHangup(id, key: callKey)

        let seen = StubProtocol.seen
        XCTAssertEqual(
            seen.map { "\($0.method) \($0.path)" },
            [
                "GET /api/public/meet",
                "POST /api/public/meet/ask",
                "POST /api/public/meet/calls",
                "GET /api/public/meet/calls/\(callId)",
                "POST /api/public/meet/calls/\(callId)/signals",
                "POST /api/public/meet/calls/\(callId)/hangup",
            ])

        XCTAssertEqual(seen[0].headers["SubmitToken"], "t")
        XCTAssertEqual(seen[0].headers["Locale"], "tr")
        XCTAssertEqual(seen[0].headers["X-Guest-Id"], "guest-1")
        XCTAssertEqual(try json(seen[1].body), ["question": "Fiyatlar nedir?"])

        // Anahtar yalnız aramanın kendi çağrılarında gider.
        XCTAssertNil(seen[0].headers[MeetModule.keyHeader])
        XCTAssertNil(seen[2].headers[MeetModule.keyHeader])
        XCTAssertEqual(seen[3].headers["X-Meet-Key"], key)
        XCTAssertEqual(seen[3].query, "after=7")
        XCTAssertEqual(seen[4].headers["X-Meet-Key"], key)
        XCTAssertEqual(seen[5].headers["X-Meet-Key"], key)

        // `data` gerçek bir JSON nesnesi olarak gider; satır sonu korunur.
        XCTAssertEqual(try json(seen[4].body), ["type": "offer", "data": ["type": "offer", "sdp": "v=0\r\n"]])
    }

    func testAnswerAudioReturnsBytesUntouched() async throws {
        // UTF-8 olarak çözülemeyen baytlar: metne çevrilirse bozulur.
        let audio = Data([0xFF, 0xFB, 0x90, 0x00, 0x80, 0xFE, 0x00, 0x01])
        StubProtocol.reset(replies: [
            "/api/public/meet/answers/12/audio": .init(body: audio, contentType: "audio/mpeg")
        ])

        let bytes = try await makeSDK().delivery.meetAnswerAudio(12)

        XCTAssertEqual(bytes, audio)
        XCTAssertEqual(StubProtocol.seen.map { "\($0.method) \($0.path)" }, ["GET /api/public/meet/answers/12/audio"])
        XCTAssertNil(StubProtocol.seen[0].query)
    }

    func testAnswerAudioSendsVersionFromAnswerUrl() async throws {
        StubProtocol.reset(replies: [
            "/api/public/meet/answers/12/audio": .init(body: Data([0x01]), contentType: "audio/mpeg")
        ])
        let sdk = makeSDK()

        // Adresin sunucusu bilerek başka: SDK ondan yalnız `v` değerini okur.
        _ = try await sdk.delivery.meetAnswerAudio(12, url: "https://example.com/api/public/meet/answers/12/audio?v=0a1b2c3d4e5f")
        _ = try await sdk.delivery.meetAnswerAudio(12, url: "https://example.com/api/public/meet/answers/12/audio")

        XCTAssertEqual(StubProtocol.seen.map(\.path), Array(repeating: "/api/public/meet/answers/12/audio", count: 2))
        XCTAssertEqual(StubProtocol.seen[0].query, "v=0a1b2c3d4e5f")
        XCTAssertNil(StubProtocol.seen[1].query)

        XCTAssertEqual(MeetModule.audioVersion(in: "/x/audio?a=1&v=abc-1.2_3~"), "abc-1.2_3~")
        XCTAssertNil(MeetModule.audioVersion(in: "/x/audio?v=a%20b"))
        XCTAssertNil(MeetModule.audioVersion(in: "/x/audio?dev=1"))
        XCTAssertNil(MeetModule.audioVersion(in: nil))
    }

    func testRefusalSurfacesMachineCode() async throws {
        StubProtocol.reset(replies: [
            "/api/public/meet/calls": refusal(409, "MEET_BUSY"),
            "/api/public/meet/answers/13/audio": refusal(404, "MEET_AUDIO_NOT_READY"),
        ])
        let sdk = makeSDK()

        do {
            _ = try await sdk.delivery.meetStartCall()
            XCTFail("ret bekleniyordu")
        } catch SubmitError.api(let status, let code, let message) {
            XCTAssertEqual(status, 409)
            XCTAssertEqual(code, "MEET_BUSY")
            XCTAssertEqual(message, "Ret")
        }

        do {
            _ = try await sdk.delivery.meetAnswerAudio(13)
            XCTFail("ret bekleniyordu")
        } catch SubmitError.api(let status, let code, _) {
            XCTAssertEqual(status, 404)
            XCTAssertEqual(code, "MEET_AUDIO_NOT_READY")
        }
    }

    func testDeskCallsUseSessionAndRightVerbs() async throws {
        StubProtocol.reset(replies: [
            "/api/meet/calls": .init(body: Data(#"{"status":true,"data":[],"meta":{"current_page":1,"last_page":1,"per_page":50,"total":0}}"#.utf8)),
            "/api/meet/questions": .init(body: Data(#"{"status":true,"data":[]}"#.utf8)),
            "/api/meet/answers": .init(body: Data(#"{"status":true,"data":[],"meta":{"locales":["tr"]}}"#.utf8)),
        ])
        let sdk = makeSDK()
        await sdk.setAuthToken("jwt")

        try await sdk.meet.sit()
        _ = try await sdk.meet.desk(after: 3)
        _ = try await sdk.meet.accept(callId)
        try await sdk.meet.signal(callId, type: "candidate", data: ["candidate": "a", "sdpMLineIndex": 0])
        try await sdk.meet.live(callId)
        try await sdk.meet.decline(callId)
        try await sdk.meet.hangup(callId)
        try await sdk.meet.leave()
        let calls = try await sdk.meet.calls(params: ["per_page": 50])
        _ = try await sdk.meet.questions(params: ["page": 2])
        _ = try await sdk.meet.answers(locale: "tr")
        try await sdk.meet.saveAnswers(locale: "tr", answers: [["slug": "merhaba", "kind": "greeting", "text": "Merhaba"]])
        try await sdk.meet.speech(9)

        let seen = StubProtocol.seen
        XCTAssertEqual(
            seen.map { "\($0.method) \($0.path)" },
            [
                "PUT /api/meet/desk",
                "GET /api/meet/desk",
                "POST /api/meet/calls/\(callId)/accept",
                "POST /api/meet/calls/\(callId)/signals",
                "POST /api/meet/calls/\(callId)/live",
                "POST /api/meet/calls/\(callId)/decline",
                "POST /api/meet/calls/\(callId)/hangup",
                "DELETE /api/meet/desk",
                "GET /api/meet/calls",
                "GET /api/meet/questions",
                "GET /api/meet/answers",
                "PUT /api/meet/answers",
                "POST /api/meet/answers/9/speech",
            ])
        XCTAssertTrue(seen.allSatisfy { $0.headers["Authorization"] == "Bearer jwt" })
        XCTAssertTrue(seen.allSatisfy { $0.headers[MeetModule.keyHeader] == nil })
        XCTAssertEqual(seen[1].query, "after=3")
        XCTAssertEqual(try json(seen[3].body), ["type": "candidate", "data": ["candidate": "a", "sdpMLineIndex": 0]])
        XCTAssertEqual(seen[8].query, "per_page=50")
        XCTAssertEqual(calls.meta?.total, 0)
        XCTAssertEqual(seen[10].query, "locale=tr")
        XCTAssertEqual(
            try json(seen[11].body),
            ["locale": "tr", "answers": [["slug": "merhaba", "kind": "greeting", "text": "Merhaba"]]])
    }

    // MARK: - Takvimden randevu

    private let bookingId = "7a2d2d0f-0000-4000-8000-000000000002"
    private let bookingKey = "test-booking-key"

    func testBookingCallsCarryKeyOnlyWhereNeeded() async throws {
        StubProtocol.reset(replies: [
            "/api/public/meet/slots": .init(
                body: Data(
                    #"{"status":true,"data":{"timezone":"Europe/Istanbul","duration":30,"from":"2026-12-28","to":"2027-01-03","slots":["2026-12-28T06:00:00Z"]}}"#
                        .utf8)),
            "/api/public/meet/bookings": .init(
                status: 201,
                body: Data(
                    #"{"status":true,"data":{"id":"\#(bookingId)","key":"\#(bookingKey)","start":"2026-12-28T06:00:00Z","end":"2026-12-28T06:30:00Z","status":"confirmed","join_url":null}}"#
                        .utf8)),
        ])
        let sdk = makeSDK()
        await sdk.setGuestId("guest-1")

        let free = try await sdk.delivery.meetSlots(from: "2026-12-28", to: "2027-01-03")
        _ = try await sdk.delivery.meetSlots()
        let start = try XCTUnwrap(free.data?["slots"]?[0]?.stringValue)
        let booking = try await sdk.delivery.meetBook(["start": start, "name": "Deniz Kaya", "email": "deniz@example.com"])
        let id = try XCTUnwrap(booking.data?["id"]?.stringValue)
        let key = try XCTUnwrap(booking.data?["key"]?.stringValue)
        _ = try await sdk.delivery.meetBooking(id, key: key)
        try await sdk.delivery.meetCancelBooking(id, key: key)

        let seen = StubProtocol.seen
        XCTAssertEqual(
            seen.map { "\($0.method) \($0.path)" },
            [
                "GET /api/public/meet/slots",
                "GET /api/public/meet/slots",
                "POST /api/public/meet/bookings",
                "GET /api/public/meet/bookings/\(bookingId)",
                "POST /api/public/meet/bookings/\(bookingId)/cancel",
            ])

        XCTAssertEqual(
            Set((seen[0].query ?? "").split(separator: "&").map(String.init)), ["from=2026-12-28", "to=2027-01-03"])
        XCTAssertNil(seen[1].query)
        XCTAssertEqual(seen[2].headers["X-Guest-Id"], "guest-1")
        XCTAssertEqual(seen[2].headers["Locale"], "tr")
        XCTAssertEqual(
            try json(seen[2].body),
            ["start": "2026-12-28T06:00:00Z", "name": "Deniz Kaya", "email": "deniz@example.com"])

        // Anahtar yalnız randevunun kendi çağrılarında gider.
        XCTAssertNil(seen[0].headers[MeetModule.keyHeader])
        XCTAssertNil(seen[2].headers[MeetModule.keyHeader])
        XCTAssertEqual(seen[3].headers["X-Meet-Key"], bookingKey)
        XCTAssertEqual(seen[4].headers["X-Meet-Key"], bookingKey)
    }

    func testBookingRefusalSurfacesMachineCode() async throws {
        StubProtocol.reset(replies: [
            "/api/public/meet/bookings": refusal(409, "MEET_SLOT_TAKEN"),
            "/api/meet/bookings/\(bookingId)/cancel": refusal(409, "MEET_BOOKING_STATE"),
        ])
        let sdk = makeSDK()

        do {
            _ = try await sdk.delivery.meetBook(["start": "2026-12-28T06:00:00Z", "name": "Deniz", "email": "deniz@example.com"])
            XCTFail("ret bekleniyordu")
        } catch SubmitError.api(let status, let code, _) {
            XCTAssertEqual(status, 409)
            XCTAssertEqual(code, "MEET_SLOT_TAKEN")
        }

        do {
            try await sdk.meet.cancelBooking(bookingId)
            XCTFail("ret bekleniyordu")
        } catch SubmitError.api(let status, let code, _) {
            XCTAssertEqual(status, 409)
            XCTAssertEqual(code, "MEET_BOOKING_STATE")
        }
    }

    func testCalendarCallsUseSessionAndRightVerbs() async throws {
        StubProtocol.reset(replies: [
            "/api/meet/bookings": .init(
                body: Data(#"{"status":true,"data":[],"meta":{"current_page":1,"last_page":1,"per_page":50,"total":0}}"#.utf8))
        ])
        let sdk = makeSDK()
        await sdk.setAuthToken("jwt")

        _ = try await sdk.meet.calendar()
        try await sdk.meet.updateCalendar(["duration": 45, "hours": ["mon": [["09:00", "12:00"]]]])
        _ = try await sdk.meet.connectGoogle(returnUrl: "https://panel.test/Console/Meet?tab=calendar")
        _ = try await sdk.meet.connectGoogle()
        try await sdk.meet.exchangeGoogle(code: "google-code", state: "opaque-state")
        try await sdk.meet.disconnectGoogle()
        let bookings = try await sdk.meet.bookings(params: ["status": "confirmed"])
        try await sdk.meet.cancelBooking(bookingId)

        let seen = StubProtocol.seen
        XCTAssertEqual(
            seen.map { "\($0.method) \($0.path)" },
            [
                "GET /api/meet/calendar",
                "PUT /api/meet/calendar",
                "POST /api/meet/calendar/google",
                "POST /api/meet/calendar/google",
                "POST /api/meet/calendar/google/exchange",
                "DELETE /api/meet/calendar/google",
                "GET /api/meet/bookings",
                "POST /api/meet/bookings/\(bookingId)/cancel",
            ])
        XCTAssertTrue(seen.allSatisfy { $0.headers["Authorization"] == "Bearer jwt" })
        XCTAssertTrue(seen.allSatisfy { $0.headers[MeetModule.keyHeader] == nil })
        XCTAssertEqual(try json(seen[1].body), ["duration": 45, "hours": ["mon": [["09:00", "12:00"]]]])
        XCTAssertEqual(try json(seen[2].body), ["return_url": "https://panel.test/Console/Meet?tab=calendar"])
        XCTAssertEqual(try json(seen[4].body), ["code": "google-code", "state": "opaque-state"])
        XCTAssertEqual(seen[6].query, "status=confirmed")
        XCTAssertEqual(bookings.meta?.total, 0)
    }
}
