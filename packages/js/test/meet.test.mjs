/**
 * Canlı görüşme testi — çağrılar doğru yola, doğru başlık ve gövdeyle gidiyor mu?
 *
 * Gerçek bir HTTP sunucusu kurulur, SDK'nın attığı istekler kaydedilir.
 * Derlenmiş paketi kullanır: önce `npm run build` (bkz. `npm test`).
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { SubmitCms, SubmitError, MEET_KEY_HEADER, meetAudioVersion } from '../dist/index.mjs'

const CALL_ID = '6f1c1c9e-0000-4000-8000-000000000001'
const KEY = 'test-call-key'
/** UTF-8 olarak çözülemeyen baytlar: metne çevrilirse bozulur. */
const AUDIO = Buffer.from([0xff, 0xfb, 0x90, 0x00, 0x80, 0xfe, 0x00, 0x01])

/** Sunucunun gördüğü istekler. */
const seen = []
/** Yola göre hazır yanıt: `{ status, body }`. Yoksa 200 ve boş `data`. */
const replies = new Map()

const server = createServer((req, res) => {
  let raw = ''
  req.on('data', (chunk) => (raw += chunk))
  req.on('end', () => {
    const url = new URL(req.url, 'http://x')
    seen.push({
      method: req.method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      headers: req.headers,
      raw,
      body: raw ? JSON.parse(raw) : null,
    })

    if (url.pathname === '/api/public/batch') {
      res.setHeader('Content-Type', 'application/json')
      const data = JSON.parse(raw).requests.map((r) => ({ id: r.id, status: 200, body: { status: true, data: {} } }))
      return res.end(JSON.stringify({ status: true, data }))
    }

    if (url.pathname.endsWith('/audio') && !replies.has(url.pathname)) {
      res.setHeader('Content-Type', 'audio/mpeg')
      return res.end(AUDIO)
    }

    const reply = replies.get(url.pathname) ?? { status: 200, body: { status: true, data: {} } }
    res.statusCode = reply.status
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(reply.body))
  })
})
await new Promise((resolve) => server.listen(0, resolve))
const baseUrl = `http://127.0.0.1:${server.address().port}`
after(() => server.close())

const sdk = (config = {}) => new SubmitCms({ mode: 'test', baseUrl, token: 't', locale: 'tr', retry: false, ...config })

const refusal = (status, code, data = null) => ({
  status,
  body: { status: false, message: 'Ret', data, error: { code, message: 'Ret' }, errors: 'Ret' },
})

test('arama okuması anahtar başlığıyla tek başına gider, toplu isteğe girmez', async () => {
  seen.length = 0
  const cms = sdk()
  await Promise.all([
    cms.delivery.record('page', 'a'),
    cms.delivery.record('page', 'b'),
    cms.delivery.meet.call(CALL_ID, KEY, { after: 7 }),
  ])

  const poll = seen.find((r) => r.path === `/api/public/meet/calls/${CALL_ID}`)
  assert.ok(poll, 'arama okuması kendi GET isteğiyle gitmeli')
  assert.equal(poll.method, 'GET')
  assert.equal(poll.headers['x-meet-key'], KEY)
  assert.deepEqual(poll.query, { after: '7' })

  // Diğer iki okuma yine tek toplu istekte; anahtar oraya sızmaz.
  const batch = seen.filter((r) => r.path === '/api/public/batch')
  assert.equal(batch.length, 1)
  assert.equal(batch[0].body.requests.length, 2)
  assert.equal(batch[0].headers['x-meet-key'], undefined)
  assert.equal(seen.length, 2)
})

test('art arda iki arama okuması tekilleştirilmez', async () => {
  seen.length = 0
  const cms = sdk()
  await Promise.all([cms.delivery.meet.call(CALL_ID, KEY), cms.delivery.meet.call(CALL_ID, KEY)])

  assert.equal(seen.length, 2)
})

test('arama başlatma misafir kimliğini ve dili taşır; anahtar sonraki çağrılara verilir', async () => {
  seen.length = 0
  replies.set('/api/public/meet/calls', {
    status: 201,
    body: { status: true, data: { id: CALL_ID, key: KEY, status: 'ringing', ring_timeout: 45, ice_servers: [] } },
  })
  const cms = sdk()
  cms.setGuestId('guest-1')

  const { data: call } = await cms.delivery.meet.startCall()
  await cms.delivery.meet.signal(call.id, call.key, 'offer', { type: 'offer', sdp: 'v=0\r\n' })
  await cms.delivery.meet.hangup(call.id, call.key)

  const [start, signal, hangup] = seen
  assert.equal(start.method, 'POST')
  assert.equal(start.path, '/api/public/meet/calls')
  assert.equal(start.headers['x-guest-id'], 'guest-1')
  assert.equal(start.headers['locale'], 'tr')
  assert.equal(start.headers['submittoken'], 't')
  assert.equal(start.headers['x-meet-key'], undefined)

  assert.equal(signal.path, `/api/public/meet/calls/${CALL_ID}/signals`)
  assert.equal(signal.headers['x-meet-key'], KEY)
  // `data` gerçek bir JSON nesnesi olarak gider; satır sonu korunur.
  assert.deepEqual(signal.body, { type: 'offer', data: { type: 'offer', sdp: 'v=0\r\n' } })
  assert.ok(signal.raw.includes('"data":{'))

  assert.equal(hangup.method, 'POST')
  assert.equal(hangup.path, `/api/public/meet/calls/${CALL_ID}/hangup`)
  assert.equal(hangup.headers['x-meet-key'], KEY)
  assert.equal(MEET_KEY_HEADER, 'X-Meet-Key')
})

test('soru gövdede gider; açılış bilgisi düz okumadır', async () => {
  seen.length = 0
  const cms = sdk()
  await cms.delivery.meet.info()
  await cms.delivery.meet.ask('Fiyatlar nedir?')

  assert.deepEqual(
    seen.map((r) => `${r.method} ${r.path}`),
    ['GET /api/public/meet', 'POST /api/public/meet/ask']
  )
  assert.deepEqual(seen[1].body, { question: 'Fiyatlar nedir?' })
})

test('cevabın sesi bayt olarak, bozulmadan döner ve toplu isteğe girmez', async () => {
  seen.length = 0
  const cms = sdk()
  const [bytes] = await Promise.all([cms.delivery.meet.answerAudio(12), cms.delivery.meet.info()])

  assert.ok(bytes instanceof ArrayBuffer)
  assert.deepEqual([...new Uint8Array(bytes)], [...AUDIO])
  assert.ok(seen.some((r) => r.method === 'GET' && r.path === '/api/public/meet/answers/12/audio'))
  assert.ok(seen.every((r) => r.path !== '/api/public/batch'))
})

test('sesin sürümü cevaptaki adresten alınır; istek SDK adresine gider', async () => {
  seen.length = 0
  const cms = sdk()
  // Adresin sunucusu bilerek başka: SDK ondan yalnız `v` değerini okur.
  await cms.delivery.meet.answerAudio(12, 'https://example.com/api/public/meet/answers/12/audio?v=0a1b2c3d4e5f')
  await cms.delivery.meet.answerAudio(12, 'https://example.com/api/public/meet/answers/12/audio')
  await cms.delivery.meet.answerAudio(12, null)

  const audio = seen.filter((r) => r.path === '/api/public/meet/answers/12/audio')
  assert.equal(audio.length, 3)
  assert.deepEqual(audio.map((r) => r.query), [{ v: '0a1b2c3d4e5f' }, {}, {}])

  assert.equal(meetAudioVersion('/x/audio?a=1&v=abc-1.2_3~'), 'abc-1.2_3~')
  assert.equal(meetAudioVersion('/x/audio?v=a%20b'), 'a')
  assert.equal(meetAudioVersion('/x/audio?dev=1'), undefined)
  assert.equal(meetAudioVersion(undefined), undefined)
})

test('ses hazır değilken ret kodu okunur (gövde bayt istense de)', async () => {
  replies.set('/api/public/meet/answers/13/audio', refusal(404, 'MEET_AUDIO_NOT_READY'))

  await assert.rejects(sdk().delivery.meet.answerAudio(13), (error) => {
    assert.ok(error instanceof SubmitError)
    assert.equal(error.code, 404)
    assert.equal(error.errorCode, 'MEET_AUDIO_NOT_READY')
    return true
  })
})

test('ret makine koduyla ve verisiyle gelir', async () => {
  replies.set('/api/public/meet/calls', refusal(409, 'MEET_BUSY'))
  await assert.rejects(sdk().delivery.meet.startCall(), (error) => {
    assert.ok(error instanceof SubmitError)
    assert.equal(error.code, 409)
    assert.equal(error.errorCode, 'MEET_BUSY')
    assert.equal(error.message, 'Ret')
    return true
  })

  replies.set('/api/meet/desk', refusal(409, 'MEET_DESK_TAKEN', { seated_by: { id: 4, name: 'Deniz' } }))
  await assert.rejects(sdk().meet.sit(), (error) => {
    assert.equal(error.errorCode, 'MEET_DESK_TAKEN')
    assert.deepEqual(error.data, { seated_by: { id: 4, name: 'Deniz' } })
    return true
  })
  replies.delete('/api/meet/desk')
})

test('masa çağrıları oturumla doğru yol ve fiille gider', async () => {
  seen.length = 0
  const cms = sdk()
  cms.setAuthToken('jwt')

  await cms.meet.sit()
  await cms.meet.desk({ after: 3 })
  await cms.meet.accept(CALL_ID)
  await cms.meet.signal(CALL_ID, 'candidate', { candidate: 'a', sdpMLineIndex: 0 })
  await cms.meet.live(CALL_ID)
  await cms.meet.decline(CALL_ID)
  await cms.meet.hangup(CALL_ID)
  await cms.meet.leave()
  await cms.meet.calls({ per_page: 50 })
  await cms.meet.questions({ page: 2 })
  await cms.meet.answers({ locale: 'tr' })
  await cms.meet.saveAnswers('tr', [{ slug: 'merhaba', kind: 'greeting', text: 'Merhaba' }])
  await cms.meet.speech(9)

  assert.deepEqual(
    seen.map((r) => `${r.method} ${r.path}`),
    [
      'PUT /api/meet/desk',
      'GET /api/meet/desk',
      `POST /api/meet/calls/${CALL_ID}/accept`,
      `POST /api/meet/calls/${CALL_ID}/signals`,
      `POST /api/meet/calls/${CALL_ID}/live`,
      `POST /api/meet/calls/${CALL_ID}/decline`,
      `POST /api/meet/calls/${CALL_ID}/hangup`,
      'DELETE /api/meet/desk',
      'GET /api/meet/calls',
      'GET /api/meet/questions',
      'GET /api/meet/answers',
      'PUT /api/meet/answers',
      'POST /api/meet/answers/9/speech',
    ]
  )
  assert.ok(seen.every((r) => r.headers['authorization'] === 'Bearer jwt'))
  assert.ok(seen.every((r) => r.headers['x-meet-key'] === undefined))
  assert.deepEqual(seen[1].query, { after: '3' })
  assert.deepEqual(seen[3].body, { type: 'candidate', data: { candidate: 'a', sdpMLineIndex: 0 } })
  assert.deepEqual(seen[8].query, { per_page: '50' })
  assert.deepEqual(seen[10].query, { locale: 'tr' })
  assert.deepEqual(seen[11].body, {
    locale: 'tr',
    answers: [{ slug: 'merhaba', kind: 'greeting', text: 'Merhaba' }],
  })
})
