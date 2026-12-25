import { BaseModule } from './base'
import type { ApiResponse } from '../types/common'
import type { PageMeta } from './records'

/** Aramanın anahtarını taşıyan başlık. Anahtar arama başlatılırken bir kez verilir. */
export const MEET_KEY_HEADER = 'X-Meet-Key' as const

/**
 * Canlı görüşme retlerinin makine kodu (`SubmitError.errorCode`).
 *
 * Metin dile göre değişir, kod değişmez. HTTP durumları: `*_NOT_FOUND`,
 * `NO_ANSWERS`, `AUDIO_NOT_READY` 404 · `SIGNAL_LIMIT` 429 · `TRY_AGAIN` 503 ·
 * diğerleri 409.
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

/**
 * Canlı görüşme masası (panel tarafı): aramaları açmak, kayıtlar ve cevaplar.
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
}
