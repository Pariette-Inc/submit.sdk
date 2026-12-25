package com.submitcms.sdk

import com.submitcms.sdk.modules.Meet
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okio.Buffer

/**
 * Canlı görüşme çağrıları doğru yola, doğru başlık ve gövdeyle gidiyor mu?
 * Yerel bir sahte sunucu kurulur; ağa çıkılmaz.
 */
class MeetTest {

    private val callId = "6f1c1c9e-0000-4000-8000-000000000001"
    private val key = "test-call-key"

    /** UTF-8 olarak çözülemeyen baytlar: metne çevrilirse bozulur. */
    private val audio = byteArrayOf(0xFF.toByte(), 0xFB.toByte(), 0x90.toByte(), 0x00, 0x80.toByte(), 0xFE.toByte(), 0x00, 0x01)

    private lateinit var server: MockWebServer
    private lateinit var sdk: SubmitCms

    /** Yola göre hazır yanıt; yoksa 200 ve boş `data`. */
    private val replies = mutableMapOf<String, () -> MockResponse>()

    @BeforeTest
    fun setUp() {
        server = MockWebServer()
        server.dispatcher =
            object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse =
                    replies[request.requestUrl!!.encodedPath]?.invoke()
                        ?: json(200, """{"status":true,"message":"ok","data":{}}""")
            }
        server.start()
        sdk = SubmitCms(SubmitConfig(token = "t", locale = "tr", baseUrl = server.url("/").toString(), retries = 0))
    }

    @AfterTest
    fun tearDown() {
        server.shutdown()
    }

    private fun json(status: Int, body: String): MockResponse =
        MockResponse().setResponseCode(status).setHeader("Content-Type", "application/json").setBody(body)

    private fun refusal(status: Int, code: String, data: String = "null"): MockResponse =
        json(status, """{"status":false,"message":"Ret","data":$data,"error":{"code":"$code","message":"Ret"},"errors":"Ret"}""")

    private fun line(request: RecordedRequest) = "${request.method} ${request.requestUrl!!.encodedPath}"

    private fun body(request: RecordedRequest) = Json.parseToJsonElement(request.body.readUtf8())

    @Test
    fun `ziyaretci cagrilari anahtar basligini ve misafir kimligini tasir`() = runBlocking {
        replies["/api/public/meet/calls"] = {
            json(201, """{"status":true,"data":{"id":"$callId","key":"$key","status":"ringing","ring_timeout":45,"ice_servers":[]}}""")
        }
        sdk.setGuestId("guest-1")

        sdk.delivery.meetInfo()
        sdk.delivery.meetAsk("Fiyatlar nedir?")
        val call = sdk.delivery.meetStartCall()["data"]!!.jsonObject
        val id = call.getValue("id").jsonPrimitive.content
        val callKey = call.getValue("key").jsonPrimitive.content
        sdk.delivery.meetCall(id, callKey, after = 7)
        sdk.delivery.meetSignal(id, callKey, "offer", mapOf("type" to "offer", "sdp" to "v=0\r\n"))
        sdk.delivery.meetHangup(id, callKey)

        val seen = List(6) { server.takeRequest() }
        assertEquals(
            listOf(
                "GET /api/public/meet",
                "POST /api/public/meet/ask",
                "POST /api/public/meet/calls",
                "GET /api/public/meet/calls/$callId",
                "POST /api/public/meet/calls/$callId/signals",
                "POST /api/public/meet/calls/$callId/hangup",
            ),
            seen.map(::line),
        )

        assertEquals("t", seen[0].getHeader("SubmitToken"))
        assertEquals("tr", seen[0].getHeader("Locale"))
        assertEquals("guest-1", seen[0].getHeader("X-Guest-Id"))
        assertEquals(Json.parseToJsonElement("""{"question":"Fiyatlar nedir?"}"""), body(seen[1]))

        // Anahtar yalnız aramanın kendi çağrılarında gider.
        assertNull(seen[0].getHeader(Meet.KEY_HEADER))
        assertNull(seen[2].getHeader(Meet.KEY_HEADER))
        assertEquals(key, seen[3].getHeader("X-Meet-Key"))
        assertEquals("7", seen[3].requestUrl!!.queryParameter("after"))
        assertEquals(key, seen[4].getHeader("X-Meet-Key"))
        assertEquals(key, seen[5].getHeader("X-Meet-Key"))

        // `data` gerçek bir JSON nesnesi olarak gider; satır sonu korunur.
        assertEquals(
            Json.parseToJsonElement("""{"type":"offer","data":{"type":"offer","sdp":"v=0\r\n"}}"""),
            body(seen[4]),
        )
    }

    @Test
    fun `cevabin sesi bayt olarak bozulmadan doner`() = runBlocking {
        replies["/api/public/meet/answers/12/audio"] = {
            MockResponse().setHeader("Content-Type", "audio/mpeg").setBody(Buffer().write(audio))
        }

        val bytes = sdk.delivery.meetAnswerAudio(12)

        assertContentEquals(audio, bytes)
        val request = server.takeRequest()
        assertEquals("GET /api/public/meet/answers/12/audio", line(request))
        assertNull(request.requestUrl!!.query)
    }

    @Test
    fun `sesin surumu cevaptaki adresten alinir`() = runBlocking {
        replies["/api/public/meet/answers/12/audio"] = {
            MockResponse().setHeader("Content-Type", "audio/mpeg").setBody(Buffer().write(audio))
        }

        // Adresin sunucusu bilerek başka: SDK ondan yalnız `v` değerini okur.
        sdk.delivery.meetAnswerAudio(12, "https://example.com/api/public/meet/answers/12/audio?v=0a1b2c3d4e5f")
        sdk.delivery.meetAnswerAudio(12, "https://example.com/api/public/meet/answers/12/audio")

        val first = server.takeRequest()
        val second = server.takeRequest()
        assertEquals("GET /api/public/meet/answers/12/audio", line(first))
        assertEquals(server.port, first.requestUrl!!.port)
        assertEquals("v=0a1b2c3d4e5f", first.requestUrl!!.query)
        assertNull(second.requestUrl!!.query)

        assertEquals("abc-1.2_3~", Meet.audioVersion("/x/audio?a=1&v=abc-1.2_3~"))
        assertEquals("a", Meet.audioVersion("/x/audio?v=a%20b"))
        assertNull(Meet.audioVersion("/x/audio?dev=1"))
        assertNull(Meet.audioVersion(null))
    }

    @Test
    fun `ret makine koduyla gelir`() = runBlocking {
        replies["/api/public/meet/calls"] = { refusal(409, "MEET_BUSY") }
        replies["/api/public/meet/answers/13/audio"] = { refusal(404, "MEET_AUDIO_NOT_READY") }
        replies["/api/meet/desk"] = { refusal(409, "MEET_DESK_TAKEN", """{"seated_by":{"id":4,"name":"Deniz"}}""") }

        val busy = assertFailsWith<SubmitApiException> { sdk.delivery.meetStartCall() }
        assertEquals(409, busy.status)
        assertEquals("MEET_BUSY", busy.code)
        assertEquals("Ret", busy.message)

        val audioError = assertFailsWith<SubmitApiException> { sdk.delivery.meetAnswerAudio(13) }
        assertEquals(404, audioError.status)
        assertEquals("MEET_AUDIO_NOT_READY", audioError.code)

        val taken = assertFailsWith<SubmitApiException> { sdk.meet.sit() }
        assertEquals("MEET_DESK_TAKEN", taken.code)
        assertEquals(
            "Deniz",
            taken.payload!!.getValue("data").jsonObject.getValue("seated_by").jsonObject.getValue("name").jsonPrimitive.content,
        )
    }

    @Test
    fun `masa cagrilari oturumla dogru yol ve fiille gider`() = runBlocking {
        sdk.setAuthToken("jwt")

        sdk.meet.sit()
        sdk.meet.desk(after = 3)
        sdk.meet.accept(callId)
        sdk.meet.signal(callId, "candidate", mapOf("candidate" to "a", "sdpMLineIndex" to 0))
        sdk.meet.live(callId)
        sdk.meet.decline(callId)
        sdk.meet.hangup(callId)
        sdk.meet.leave()
        sdk.meet.calls(mapOf("per_page" to 50))
        sdk.meet.questions(mapOf("page" to 2))
        sdk.meet.answers("tr")
        sdk.meet.answers()
        sdk.meet.saveAnswers("tr", listOf(mapOf("slug" to "merhaba", "kind" to "greeting", "text" to "Merhaba")))
        sdk.meet.speech(9)

        val seen = List(14) { server.takeRequest() }
        assertEquals(
            listOf(
                "PUT /api/meet/desk",
                "GET /api/meet/desk",
                "POST /api/meet/calls/$callId/accept",
                "POST /api/meet/calls/$callId/signals",
                "POST /api/meet/calls/$callId/live",
                "POST /api/meet/calls/$callId/decline",
                "POST /api/meet/calls/$callId/hangup",
                "DELETE /api/meet/desk",
                "GET /api/meet/calls",
                "GET /api/meet/questions",
                "GET /api/meet/answers",
                "GET /api/meet/answers",
                "PUT /api/meet/answers",
                "POST /api/meet/answers/9/speech",
            ),
            seen.map(::line),
        )
        assertTrue(seen.all { it.getHeader("Authorization") == "Bearer jwt" })
        assertTrue(seen.all { it.getHeader(Meet.KEY_HEADER) == null })
        assertEquals("3", seen[1].requestUrl!!.queryParameter("after"))
        assertEquals(
            Json.parseToJsonElement("""{"type":"candidate","data":{"candidate":"a","sdpMLineIndex":0}}"""),
            body(seen[3]),
        )
        assertEquals("50", seen[8].requestUrl!!.queryParameter("per_page"))
        assertEquals("tr", seen[10].requestUrl!!.queryParameter("locale"))
        assertNull(seen[11].requestUrl!!.query)
        assertEquals(
            Json.parseToJsonElement("""{"locale":"tr","answers":[{"slug":"merhaba","kind":"greeting","text":"Merhaba"}]}"""),
            body(seen[12]),
        )
    }

    // ── Takvimden randevu ────────────────────────────────────────────────────

    private val bookingId = "7a2d2d0f-0000-4000-8000-000000000002"
    private val bookingKey = "test-booking-key"

    @Test
    fun `randevu cagrilari anahtari yalniz gereken yerde tasir`() = runBlocking {
        replies["/api/public/meet/slots"] = {
            json(200, """{"status":true,"data":{"timezone":"Europe/Istanbul","duration":30,"from":"2026-12-28","to":"2027-01-03","slots":["2026-12-28T06:00:00Z"]}}""")
        }
        replies["/api/public/meet/bookings"] = {
            json(201, """{"status":true,"data":{"id":"$bookingId","key":"$bookingKey","start":"2026-12-28T06:00:00Z","end":"2026-12-28T06:30:00Z","status":"confirmed","join_url":null}}""")
        }
        sdk.setGuestId("guest-1")

        sdk.delivery.meetSlots("2026-12-28", "2027-01-03")
        sdk.delivery.meetSlots()
        val booking = sdk.delivery.meetBook(
            mapOf("start" to "2026-12-28T06:00:00Z", "name" to "Deniz Kaya", "email" to "deniz@example.com"),
        )["data"]!!.jsonObject
        val id = booking.getValue("id").jsonPrimitive.content
        val key = booking.getValue("key").jsonPrimitive.content
        sdk.delivery.meetBooking(id, key)
        sdk.delivery.meetCancelBooking(id, key)

        val seen = List(5) { server.takeRequest() }
        assertEquals(
            listOf(
                "GET /api/public/meet/slots",
                "GET /api/public/meet/slots",
                "POST /api/public/meet/bookings",
                "GET /api/public/meet/bookings/$bookingId",
                "POST /api/public/meet/bookings/$bookingId/cancel",
            ),
            seen.map(::line),
        )

        assertEquals("2026-12-28", seen[0].requestUrl!!.queryParameter("from"))
        assertEquals("2027-01-03", seen[0].requestUrl!!.queryParameter("to"))
        assertNull(seen[1].requestUrl!!.query)
        assertEquals("guest-1", seen[2].getHeader("X-Guest-Id"))
        assertEquals("tr", seen[2].getHeader("Locale"))
        assertEquals(
            Json.parseToJsonElement("""{"start":"2026-12-28T06:00:00Z","name":"Deniz Kaya","email":"deniz@example.com"}"""),
            body(seen[2]),
        )

        // Anahtar yalnız randevunun kendi çağrılarında gider.
        assertNull(seen[0].getHeader(Meet.KEY_HEADER))
        assertNull(seen[2].getHeader(Meet.KEY_HEADER))
        assertEquals(bookingKey, seen[3].getHeader("X-Meet-Key"))
        assertEquals(bookingKey, seen[4].getHeader("X-Meet-Key"))
    }

    @Test
    fun `randevu retleri makine koduyla gelir`() = runBlocking {
        replies["/api/public/meet/bookings"] = { refusal(409, "MEET_SLOT_TAKEN") }
        replies["/api/meet/bookings/$bookingId/cancel"] = {
            refusal(409, "MEET_BOOKING_STATE", """{"id":"$bookingId","status":"failed"}""")
        }

        val taken = assertFailsWith<SubmitApiException> {
            sdk.delivery.meetBook(mapOf("start" to "2026-12-28T06:00:00Z", "name" to "Deniz", "email" to "deniz@example.com"))
        }
        assertEquals(409, taken.status)
        assertEquals("MEET_SLOT_TAKEN", taken.code)

        val state = assertFailsWith<SubmitApiException> { sdk.meet.cancelBooking(bookingId) }
        assertEquals("MEET_BOOKING_STATE", state.code)
        assertEquals("failed", state.payload!!.getValue("data").jsonObject.getValue("status").jsonPrimitive.content)
    }

    @Test
    fun `takvim cagrilari oturumla dogru yol ve fiille gider`() = runBlocking {
        sdk.setAuthToken("jwt")

        sdk.meet.calendar()
        sdk.meet.updateCalendar(
            mapOf("duration" to 45, "page_url" to null, "hours" to mapOf("mon" to listOf(listOf("09:00", "12:00")))),
        )
        sdk.meet.connectGoogle("https://panel.test/Console/Meet?tab=calendar")
        sdk.meet.connectGoogle()
        sdk.meet.exchangeGoogle("google-code", "opaque-state")
        sdk.meet.disconnectGoogle()
        sdk.meet.bookings(mapOf("status" to "confirmed", "per_page" to 50))
        sdk.meet.cancelBooking(bookingId)

        val seen = List(8) { server.takeRequest() }
        assertEquals(
            listOf(
                "GET /api/meet/calendar",
                "PUT /api/meet/calendar",
                "POST /api/meet/calendar/google",
                "POST /api/meet/calendar/google",
                "POST /api/meet/calendar/google/exchange",
                "DELETE /api/meet/calendar/google",
                "GET /api/meet/bookings",
                "POST /api/meet/bookings/$bookingId/cancel",
            ),
            seen.map(::line),
        )
        assertTrue(seen.all { it.getHeader("Authorization") == "Bearer jwt" })
        assertTrue(seen.all { it.getHeader(Meet.KEY_HEADER) == null })
        // `null` silmek demektir; gövdede kalmalı.
        assertEquals(
            Json.parseToJsonElement("""{"duration":45,"page_url":null,"hours":{"mon":[["09:00","12:00"]]}}"""),
            body(seen[1]),
        )
        assertEquals(
            Json.parseToJsonElement("""{"return_url":"https://panel.test/Console/Meet?tab=calendar"}"""),
            body(seen[2]),
        )
        assertEquals(Json.parseToJsonElement("""{"code":"google-code","state":"opaque-state"}"""), body(seen[4]))
        assertEquals("confirmed", seen[6].requestUrl!!.queryParameter("status"))
        assertEquals("50", seen[6].requestUrl!!.queryParameter("per_page"))
    }
}
