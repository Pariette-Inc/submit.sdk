import { BaseModule } from './base'
import type { ApiResponse } from '../types/common'
import type { PageMeta } from './records'

/**
 * Aramanın ya da randevunun anahtarını taşıyan başlık. Anahtar, arama
 * başlatılırken ya da randevu alınırken bir kez verilir.
 */
export const MEET_KEY_HEADER = 'X-Meet-Key' as const

/**
 * Canlı görüşme retlerinin makine kodu (`SubmitError.errorCode`).
 *
 * Metin dile göre değişir, kod değişmez. HTTP durumları: `*_NOT_FOUND`,
 * `NO_ANSWERS`, `AUDIO_NOT_READY` 404 · `SIGNAL_LIMIT` 429 · `TRY_AGAIN`,
 * `BOOKING_UNAVAILABLE`, `GOOGLE_NOT_CONFIGURED`, `GOOGLE_REFUSED` 503 ·
 * diğerleri 409.
 *
 * Randevu kodları: `MEET_SLOT_TAKEN` seçilen saat artık boş değil ·
 * `MEET_BOOKING_UNAVAILABLE` randevu şu anda alınamıyor (takvim bağlı değil ya
 * da Google'a ulaşılamadı) · `MEET_BOOKING_STATE` randevu bu işleme izin veren
 * durumda değil · `MEET_GOOGLE_NOT_CONFIGURED` sunucuda Google bağlantısı
 * tanımlı değil · `MEET_GOOGLE_STATE` bağlanma isteği geçersiz ya da süresi
 * dolmuş · `MEET_GOOGLE_REFUSED` Google bağlantıyı tamamlamadı.
 */
export type MeetErrorCode =
  | 'MEET_DESK_AWAY'
  | 'MEET_BUSY'
  | 'MEET_DESK_TAKEN'
  | 'MEET_NOT_SEATED'
  | 'MEET_CALL_STATE'
  | 'MEET_NOT_FOUND'
  | 'MEET_NO_ANSWERS'
  | 'MEET_AUDIO_NOT_READY'
  | 'MEET_SIGNAL_LIMIT'
  | 'MEET_TRY_AGAIN'
  | 'MEET_SLOT_TAKEN'
  | 'MEET_BOOKING_UNAVAILABLE'
  | 'MEET_BOOKING_STATE'
  | 'MEET_GOOGLE_NOT_CONFIGURED'
  | 'MEET_GOOGLE_STATE'
  | 'MEET_GOOGLE_REFUSED'

/** Aramanın durumu: çalıyor → açıldı → görüşme → bitti. */
export type MeetCallStatus = 'ringing' | 'accepted' | 'live' | 'ended'

/**
 * Aramanın neden bittiği. `declined` masa reddetti · `missed` açılmadı ·
 * `visitor` ziyaretçi kapattı ya da sustu · `desk` masa kapattı ·
 * `lost` bağlantı koptu · `busy` hat meşgulken gelen deneme (yalnız dökümde).
 */
export type MeetCallReason = 'declined' | 'missed' | 'visitor' | 'desk' | 'lost' | 'busy'

export type MeetAnswerKind = 'answer' | 'greeting' | 'unknown'

export type MeetAudioStatus = 'none' | 'queued' | 'ready' | 'failed'

/** Cevabın sesi. `url` site token'ı ister; baytlar için `delivery.meet.answerAudio()`. */
export interface MeetAudio {
  url: string
  mime: string
}

/** Sitenin gördüğü hazır cevap. */
export interface MeetAnswer {
  id: number
  slug: string
  kind: MeetAnswerKind
  question: string | null
  text: string
  /** Önyüzün kendi biçimi (hareket, vurgu…); API içine bakmaz. */
  cues: unknown | null
  /** Ses hazır değilse `null`. */
  audio: MeetAudio | null
}

/** Açılış bilgisi: müsaitlik, karşılama ve hazır sorular. */
export interface MeetInfo {
  /** Masada biri var ve hat boş. */
  available: boolean
  /** Cevapların dili: istenen dil yoksa `en`, o da yoksa cevabı olan ilk dil. */
  locale: string
  greeting: MeetAnswer | null
  questions: Array<{ id: number; question: string }>
  /** Takvimden randevu: açık mı, hangi saat diliminde, kaç dakikalık. */
  booking: MeetBookingInfo
}

/**
 * Sitede görünen randevu özeti. `enabled`: Google takvimi bağlı ve en az bir
 * saat aralığı tanımlı. Boş saatler `delivery.meet.slots()` ile okunur.
 */
export interface MeetBookingInfo {
  enabled: boolean
  /** Site sahibinin saat dilimi (IANA, ör. `Europe/Istanbul`). */
  timezone: string
  /** Görüşme süresi, dakika. */
  duration: number
  /** En geç randevu bugünden kaç gün sonra alınabilir. */
  horizon_days: number
}

/** Boş saat sorgusu. Günler site sahibinin saat dilimindedir (`YYYY-MM-DD`). */
export interface MeetSlotsParams {
  /** İlk gün. Verilmezse alınabilen en erken gün. */
  from?: string
  /** Son gün. Tek istekte en çok 31 gün döner. */
  to?: string
}

/** Boş randevu saatleri. */
export interface MeetSlots {
  timezone: string
  /** Görüşme süresi, dakika. */
  duration: number
  /** İstenen aralığın izin verilen pencereye sıkıştırılmış hâli; pencere boşsa `null`. */
  from: string | null
  to: string | null
  /** Başlangıç anları, UTC ve artan sırada (`2026-12-28T06:00:00Z`). */
  slots: string[]
}

/**
 * Randevunun durumu. `pending` yazılıyor · `confirmed` onaylı · `cancelled`
 * iptal · `failed` takvime yazılamadı (saat boşalır). Ziyaretçi yalnız
 * `confirmed` ve `cancelled` görür.
 */
export type MeetBookingStatus = 'pending' | 'confirmed' | 'cancelled' | 'failed'

/** Randevu isteği. */
export interface MeetBookingInput {
  /**
   * Seçilen saat: `slots()` cevabındaki değerlerden biri. Saat dilimi belirtilmiş
   * ISO-8601 olmalı (`…Z` ya da `…+03:00`); dilimsiz tarih 422 döner.
   */
  start: string
  /** 2-120 karakter. */
  name: string
  /** Davet bu adrese gider. */
  email: string
  company?: string | null
  /** En çok 2000 karakter. */
  note?: string | null
  /** Ziyaretçinin saat dilimi (IANA); yalnız bilgi içindir. */
  timezone?: string | null
}

/** Alınan randevu. `key` yalnız burada görünür; saklayın. */
export interface MeetBookingCreated {
  id: string
  key: string
  /** UTC, ISO-8601. */
  start: string
  end: string
  status: MeetBookingStatus
  /**
   * Ziyaretçinin görüşmeye katılacağı adres (anahtarı içerir). Site sahibi
   * görüşme sayfasının adresini girmediyse `null`.
   */
  join_url: string | null
}

/** Ziyaretçinin gördüğü randevu. */
export interface MeetBookingState {
  id: string
  /** UTC, ISO-8601. */
  start: string
  end: string
  status: MeetBookingStatus
  name: string
}

export type MeetWeekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'

/** Saat aralığı: `['09:00', '12:00']` (başlangıç, bitiş; 24 saat biçimi). */
export type MeetHourRange = [string, string]

/** Haftalık saatler, site sahibinin saat diliminde. Boş gün boş listedir. */
export type MeetWeeklyHours = Record<MeetWeekday, MeetHourRange[]>

/** Randevu ayarları. */
export interface MeetCalendarSettings {
  /** IANA saat dilimi; haftalık saatler bu dilimde okunur. */
  timezone: string
  /** Görüşme süresi, dakika: 15-120, beşin katı. */
  duration: number
  /** Takvimdeki dolu aralığın iki yanına eklenen boşluk, dakika: 0-120. */
  buffer: number
  /** En erken randevu şimdiden kaç saat sonra: 0-168. */
  notice_hours: number
  /** En geç randevu bugünden kaç gün sonra: 1-180. */
  horizon_days: number
  /**
   * Sitedeki görüşme sayfası; katılma adresi buradan üretilir. `{locale}`
   * yer tutucusu ziyaretçinin diliyle doldurulur (`https://site.com/{locale}/meet`).
   */
  page_url: string | null
  /** Site sahibinin masayı açtığı adres; takvim etkinliğinin açıklamasına yazılır. */
  desk_url: string | null
  hours: MeetWeeklyHours
}

/** Takvim bağlantısı ve randevu ayarları. */
export interface MeetCalendar {
  /** Google takvimi bağlı mı? */
  connected: boolean
  /** Bağlı Google hesabının adresi; bağlı değilse `null`. */
  account: string | null
  /** Sunucuda Google bağlantısı tanımlı mı? Değilse `connectGoogle()` 503 döner. */
  configured: boolean
  settings: MeetCalendarSettings
}

/**
 * Kaydedilecek ayarlar. Gönderilmeyen alan olduğu gibi kalır. `hours`
 * gönderilirse haftanın TAMAMI onunla değişir: yazılmayan gün boşalır.
 */
export type MeetCalendarInput = Partial<Omit<MeetCalendarSettings, 'hours'>> & {
  hours?: Partial<MeetWeeklyHours>
}

/** Google izin ekranının adresi; tarayıcı buraya yollanır. */
export interface MeetGoogleConsent {
  url: string
}

/** Console'un gördüğü randevu. */
export interface MeetBooking {
  id: string
  status: MeetBookingStatus
  /** UTC, ISO-8601. */
  start: string
  end: string
  name: string
  email: string
  company: string | null
  note: string | null
  /** Ziyaretçinin bildirdiği saat dilimi. */
  timezone: string | null
  locale: string | null
  created_at: string
  cancelled_at: string | null
  /** İptal eden: `visitor` ziyaretçi, `desk` site sahibi. */
  cancelled_by: 'visitor' | 'desk' | null
}

/** `RTCPeerConnection` yapılandırmasındaki `iceServers` girdisi. */
export interface MeetIceServer {
  urls: string | string[]
  username?: string
  credential?: string
  [key: string]: unknown
}

/** Başlatılan arama. `key` yalnız burada görünür; saklayın. */
export interface MeetCallCreated {
  id: string
  key: string
  status: MeetCallStatus
  /** Arama açılmazsa kaç saniye sonra `missed` olur. */
  ring_timeout: number
  ice_servers: MeetIceServer[]
}

export interface MeetCallState {
  status: MeetCallStatus
  reason: MeetCallReason | null
}

/**
 * Cevaptaki `audio.url` adresinden sesin sürümünü (`v`) okur. Ses yanıtı uzun
 * süre önbelleklenir; sürüm dosyayla birlikte değişir ve eski sesin çalmasını önler.
 */
export function meetAudioVersion(url?: string | null): string | undefined {
  return url ? (/[?&]v=([A-Za-z0-9._~-]+)/.exec(url)?.[1] ?? undefined) : undefined
}

/** Ziyaretçinin okuduğu arama: durum ve ziyaretçiye gelen sinyaller. */
export interface MeetCallRead extends MeetCallState {
  signals: MeetSignal[]
}

/** Açılan arama: durum ve bağlantı için ICE sunucuları. */
export interface MeetCallAccepted extends MeetCallState {
  ice_servers: MeetIceServer[]
}

/** Görüntüsü bağlanan arama. */
export interface MeetCallLive extends MeetCallState {
  live_at: string | null
}

/** Bırakılan sinyalin sıra numarası. */
export interface MeetSignalReceipt {
  id: number
}

/** Sinyalin gövdesi: gerçek bir JSON nesnesi ya da dizisi (düz metin kabul edilmez). */
export type MeetSignalData = Record<string, unknown> | unknown[]

/** Karşı taraftan gelen sinyal. `id` sıra numarasıdır; sonraki okumada `after` olarak verilir. */
export interface MeetSignal {
  id: number
  type: string
  data: MeetSignalData
}

/** Masanın gördüğü arama. */
export interface MeetDeskCall extends MeetCallState {
  id: string
  locale: string | null
  guest_id: string | null
  ringing_at: string | null
  accepted_at: string | null
  live_at: string | null
  ended_at: string | null
  /** Yalnız masadaki kişiye verilir. */
  signals: MeetSignal[]
}

export interface MeetDeskState {
  seated: boolean
  seated_by: { id: number; name: string } | null
  /** İsteği atan masada mı? */
  mine: boolean
  /** Açık arama; yoksa az önce biten (neden bittiği okunsun diye birkaç saniye görünür). */
  call: MeetDeskCall | null
}

/** Arama dökümündeki satır. */
export interface MeetCallLog extends MeetCallState {
  id: string
  locale: string | null
  guest_id: string | null
  ringing_at: string | null
  accepted_at: string | null
  live_at: string | null
  ended_at: string | null
  /** Görüşme süresi (saniye): görüntünün bağlandığı andan kapanışa. */
  duration: number | null
  answered_by: { id: number; name: string } | null
}

/** Ziyaretçinin sorduğu soru ve eşleşen cevap. */
export interface MeetQuestionLog {
  id: number
  question: string
  locale: string | null
  guest_id: string | null
  created_at: string
  answer: { id: number; slug: string; kind: MeetAnswerKind; question: string | null } | null
}

/** Console'un gördüğü cevap: eşleme alanları ve ses durumu da gelir. */
export interface MeetConsoleAnswer {
  id: number
  locale: string
  slug: string
  kind: MeetAnswerKind
  listed: boolean
  question: string | null
  keys: string[]
  priority: number
  text: string
  cues: unknown | null
  sort: number
  audio_status: MeetAudioStatus
  audio: MeetAudio | null
  updated_at: string
}

/** Kaydedilecek cevap. */
export interface MeetAnswerInput {
  /** Dil içinde tekil: küçük harf, rakam, `-` ve `_`. */
  slug: string
  /** `greeting` karşılama, `unknown` eşleşme yokken söylenen, `answer` diğerleri. */
  kind: MeetAnswerKind
  /** Sitede hazır soru olarak gösterilsin mi? Açıksa `question` zorunludur. */
  listed?: boolean
  question?: string | null
  /** Soruda geçtiğinde bu cevabı seçtiren kelimeler. */
  keys?: string[]
  /** Birden çok cevap eşleşirse büyük olan kazanır. */
  priority?: number
  text: string
  cues?: unknown
  sort?: number
}

export interface MeetLogParams {
  page?: number
  /** En çok 100, varsayılan 20. */
  per_page?: number
}

export interface MeetBookingListParams extends MeetLogParams {
  status?: MeetBookingStatus
  /**
   * Tarih ya da an (`2026-12-28`, `2026-12-28T06:00:00Z`). Verilirse bu andan
   * sonra başlayanlar yakından uzağa sıralanır; verilmezse bütün kayıt yeniden eskiye.
   */
  from?: string
}

/**
 * Canlı görüşme masası (panel tarafı): aramaları açmak, kayıtlar, cevaplar ve
 * takvimden randevu ayarları.
 *
 * **Oturum ister**; kullanıcı sitenin üyesi ve `meet` modülü açık olmalıdır.
 * Ziyaretçi tarafı oturumsuzdur ve `sdk.delivery.meet` altındadır.
 *
 * Masa bir sandalyedir: aynı anda bir kişi oturur ve aramayı yalnız o açar.
 * Websocket yoktur; masadaki kişi `desk()` çağrısını kısa aralıklarla
 * yineler (1-2 saniye). İstek kesilirse masa kendiliğinden boşalır ve site
 * "müsait değil" görünür. Ses ve görüntü API'den geçmez; `signal()` yalnız
 * WebRTC sinyalini (teklif, cevap, ICE adayı) taşır.
 *
 * Takvimden randevu: ziyaretçi sitede gün ve saat seçer, randevu site sahibinin
 * Google takvimine yazılır ve daveti Google gönderir. Ayarlar `calendar()` /
 * `updateCalendar()`, Google bağlantısı `connectGoogle()` → `exchangeGoogle()`,
 * alınan randevular `bookings()` iledir.
 *
 * Retler `SubmitError` fırlatır; `errorCode` alanı `MeetErrorCode` değeridir.
 *
 * @example
 *   await sdk.meet.sit()
 *
 *   let after = 0
 *   const { data } = await sdk.meet.desk({ after })
 *   if (data.call?.status === 'ringing') {
 *     const accepted = await sdk.meet.accept(data.call.id)
 *     // accepted.data.ice_servers → RTCPeerConnection
 *   }
 *   for (const signal of data.call?.signals ?? []) after = signal.id
 */
export class MeetModule extends BaseModule {
  /**
   * Masaya oturur ya da süreyi uzatır. Masada başkası varsa 409
   * `MEET_DESK_TAKEN` döner; `SubmitError.data.seated_by` kimin oturduğunu söyler.
   */
  sit(): Promise<ApiResponse<MeetDeskState>> {
    return this.client.put('/api/meet/desk')
  }

  /** Masadan kalkar. Açık arama varsa `desk` nedeniyle biter. */
  leave(): Promise<ApiResponse<MeetDeskState>> {
    return this.client.delete('/api/meet/desk')
  }

  /**
   * Masanın durumu, arama ve masaya gelen sinyaller. Masadaki kişinin her
   * çağrısı süreyi uzatır ve görüşmede "buradayım" sayılır.
   *
   * `after`: en son alınan sinyalin `id` değeri; yalnız sonrakiler döner.
   */
  desk(params: { after?: number } = {}): Promise<ApiResponse<MeetDeskState>> {
    return this.client.get('/api/meet/desk', params)
  }

  /** Arama dökümü, yeniden eskiye. */
  calls(params: MeetLogParams = {}): Promise<ApiResponse<MeetCallLog[]> & { meta?: PageMeta }> {
    return this.client.get('/api/meet/calls', params)
  }

  /**
   * Çalan aramayı açar. Yanıttaki `ice_servers` bağlantı kurulurken kullanılır.
   * Arama artık çalmıyorsa 409 `MEET_CALL_STATE`; masada değilseniz `MEET_NOT_SEATED`.
   */
  accept(id: string): Promise<ApiResponse<MeetCallAccepted>> {
    return this.client.post(`/api/meet/calls/${encodeURIComponent(id)}/accept`)
  }

  /** Çalan aramayı reddeder. Açılmış arama reddedilmez; onun yolu `hangup()`. */
  decline(id: string): Promise<ApiResponse<MeetCallState>> {
    return this.client.post(`/api/meet/calls/${encodeURIComponent(id)}/decline`)
  }

  /**
   * Ziyaretçiye sinyal bırakır. Yalnız açılmış ya da görüşmedeki aramada.
   * `data` JSON nesnesi ya da dizisi olmalı, gövde en çok 16 KB. Yanıttaki `id`
   * sinyalin sıra numarasıdır.
   *
   * @example
   *   await sdk.meet.signal(callId, 'answer', { type: 'answer', sdp })
   */
  signal(id: string, type: string, data: MeetSignalData): Promise<ApiResponse<MeetSignalReceipt>> {
    return this.client.post(`/api/meet/calls/${encodeURIComponent(id)}/signals`, { type, data })
  }

  /** Görüntü bağlandı. İkinci kez çağrılırsa aynı sonucu verir. */
  live(id: string): Promise<ApiResponse<MeetCallLive>> {
    return this.client.post(`/api/meet/calls/${encodeURIComponent(id)}/live`)
  }

  /** Masadaki kişi aramayı kapatır. Zaten bitmişse ilk neden kalır. */
  hangup(id: string): Promise<ApiResponse<MeetCallState>> {
    return this.client.post(`/api/meet/calls/${encodeURIComponent(id)}/hangup`)
  }

  /** Ziyaretçilerin sorduğu sorular, yeniden eskiye; eşleşen cevapla. */
  questions(params: MeetLogParams = {}): Promise<ApiResponse<MeetQuestionLog[]> & { meta?: PageMeta }> {
    return this.client.get('/api/meet/questions', params)
  }

  /**
   * Kayıtlı cevaplar ve ses durumu. `locale` verilmezse bütün diller döner;
   * `meta.locales` cevabı olan dilleri listeler.
   */
  answers(params: { locale?: string } = {}): Promise<
    ApiResponse<MeetConsoleAnswer[]> & { meta?: { locales: string[] } }
  > {
    return this.client.get('/api/meet/answers', params)
  }

  /**
   * Bir dilin cevap takımını DEĞİŞTİRİR: gönderilen liste o dilin yeni hâlidir,
   * listede olmayan cevap silinir. Metni değişmeyen cevabın sesi kalır;
   * diğerleri seslendirme kuyruğuna girer (`audio_status: 'queued'`).
   *
   * `locale` iki harfli dil kodudur (`tr`, `en`).
   *
   * @example
   *   await sdk.meet.saveAnswers('tr', [
   *     { slug: 'merhaba', kind: 'greeting', text: 'Merhaba, nasıl yardımcı olabilirim?' },
   *     { slug: 'fiyat', kind: 'answer', listed: true, question: 'Fiyatlar nedir?', keys: ['fiyat', 'ücret'], text: 'Fiyatlarımız…' },
   *     { slug: 'bilmiyorum', kind: 'unknown', text: 'Bunu bilmiyorum; isterseniz arayın.' },
   *   ])
   */
  saveAnswers(locale: string, answers: MeetAnswerInput[]): Promise<ApiResponse<MeetConsoleAnswer[]>> {
    return this.client.put('/api/meet/answers', { locale, answers })
  }

  /** Bir cevabı yeniden seslendirme kuyruğuna bırakır. */
  speech(id: number): Promise<ApiResponse<MeetConsoleAnswer>> {
    return this.client.post(`/api/meet/answers/${id}/speech`)
  }

  // ── Takvimden randevu ─────────────────────────────────────────────────────

  /**
   * Takvim bağlantısı ve randevu ayarları. Hiç kaydedilmemişse başlangıç
   * değerleri ve boş hafta döner; randevu o hâlde kapalıdır.
   */
  calendar(): Promise<ApiResponse<MeetCalendar>> {
    return this.client.get('/api/meet/calendar')
  }

  /**
   * Randevu ayarlarını kaydeder. Gönderilmeyen alan olduğu gibi kalır; `hours`
   * gönderilirse haftanın tamamı onunla değişir.
   *
   * Saat kuralları: günler `mon`…`sun`; aralık `['HH:MM', 'HH:MM']`, bitiş
   * başlangıçtan sonra ve en az bir görüşme kadar uzun; aynı günün aralıkları
   * çakışmaz; günde en çok 6 aralık. Kurala uymayan gövde 422 döner.
   *
   * @example
   *   await sdk.meet.updateCalendar({
   *     timezone: 'Europe/Istanbul',
   *     duration: 30,
   *     page_url: 'https://site.com/{locale}/meet',
   *     hours: { mon: [['09:00', '12:00'], ['13:00', '17:00']], tue: [['09:00', '17:00']] },
   *   })
   */
  updateCalendar(settings: MeetCalendarInput): Promise<ApiResponse<MeetCalendar>> {
    return this.client.put('/api/meet/calendar', settings)
  }

  /**
   * Google'a bağlanmanın ilk adımı: izin ekranının adresini verir; tarayıcıyı
   * oraya yollayın. Google izinden sonra tarayıcıyı `returnUrl` adresine
   * döndürür ve sorguya `calendar` ekler: `granted` (`code` ve `state` ile),
   * `denied` (izin verilmedi) ya da `expired` (istek geçersiz).
   *
   * `returnUrl` yalnız panelin kendi adresi olabilir; başka adres yok sayılır
   * ve panelin görüşme sayfasına dönülür. Sunucuda Google bağlantısı tanımlı
   * değilse 503 `MEET_GOOGLE_NOT_CONFIGURED` (bkz. `calendar().configured`).
   *
   * @example
   *   const { data } = await sdk.meet.connectGoogle(location.href)
   *   location.href = data.url
   */
  connectGoogle(returnUrl?: string): Promise<ApiResponse<MeetGoogleConsent>> {
    return this.client.post('/api/meet/calendar/google', returnUrl ? { return_url: returnUrl } : undefined)
  }

  /**
   * Google'a bağlanmanın son adımı: dönüş adresindeki `code` ve `state` ile
   * bağlantıyı tamamlar. İzni başlatan kişinin oturumuyla ve aynı sitede
   * çağrılmalıdır; `state` tek kullanımlıktır ve 10 dakika geçerlidir.
   * Değilse 409 `MEET_GOOGLE_STATE`. Google kodu kabul etmezse ya da takvim
   * yetkisi verilmediyse 503 `MEET_GOOGLE_REFUSED`.
   *
   * @example
   *   const query = new URLSearchParams(location.search)
   *   if (query.get('calendar') === 'granted') {
   *     await sdk.meet.exchangeGoogle(query.get('code')!, query.get('state')!)
   *   }
   */
  exchangeGoogle(code: string, state: string): Promise<ApiResponse<MeetCalendar>> {
    return this.client.post('/api/meet/calendar/google/exchange', { code, state })
  }

  /**
   * Google bağlantısını koparır; Google'daki izin de geri alınır. Randevu
   * kapanır (`booking.enabled: false`); ayarlar ve alınmış randevular kalır.
   */
  disconnectGoogle(): Promise<ApiResponse<MeetCalendar>> {
    return this.client.delete('/api/meet/calendar/google')
  }

  /**
   * Alınan randevular. `from` verilirse o andan sonra başlayanlar yakından
   * uzağa (yaklaşan randevular); verilmezse bütün kayıt, yeniden eskiye.
   *
   * @example
   *   await sdk.meet.bookings({ status: 'confirmed', from: new Date().toISOString() })
   */
  bookings(params: MeetBookingListParams = {}): Promise<ApiResponse<MeetBooking[]> & { meta?: PageMeta }> {
    return this.client.get('/api/meet/bookings', params)
  }

  /**
   * Site sahibi randevuyu iptal eder; takvimdeki etkinlik silinir ve iptal
   * postasını Google gönderir. Zaten iptalse aynı randevu döner. Onaylı
   * olmayan randevuda 409 `MEET_BOOKING_STATE`; Google etkinliği silemezse 503
   * `MEET_BOOKING_UNAVAILABLE` ve randevu onaylı kalır.
   */
  cancelBooking(id: string): Promise<ApiResponse<MeetBooking>> {
    return this.client.post(`/api/meet/bookings/${encodeURIComponent(id)}/cancel`)
  }
}
