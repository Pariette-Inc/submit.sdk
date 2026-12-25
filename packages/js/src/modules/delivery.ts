import { BaseModule } from './base'
import type { ApiResponse } from '../types/common'
import type { RecordListParams, SubmitRecord, PageMeta } from './records'
import type { BatchItem, BatchItemResult } from '../client'
import { MEET_KEY_HEADER, meetAudioVersion } from './meet'
import type {
  MeetAnswer,
  MeetBookingCreated,
  MeetBookingInput,
  MeetBookingState,
  MeetCallCreated,
  MeetCallRead,
  MeetCallState,
  MeetInfo,
  MeetSignalData,
  MeetSignalReceipt,
  MeetSlots,
  MeetSlotsParams,
} from './meet'

/**
 * Yeni ticket açarken gönderilen gövde (`submitTicket`).
 *
 * Alanların tamamı submit.api tarafından **zorunlu** tutulur; boş gövde
 * gönderildiğinde dönen 422 tam olarak bu listeyi verir.
 */
export interface TicketPayload {
  /** Talep türü — panelde tanımlı iletişim/destek türünün kodu. */
  type: string
  subject: string
  /** Gönderen kimliği. Misafir gönderimlerinde de zorunludur. */
  user: string | number
  name: string
  email: string
  /** KVKK/GDPR aydınlatma onayı. */
  gdpr: boolean
  /** Ticari ileti (reklam) izni. */
  advertising: boolean
  /** Veri işleme onayı. */
  drp: boolean
  /** Talebin metni. Zorunlu alanlar arasında sayılmaz ama formlarda beklenir. */
  message?: string
  phone?: string
  [key: string]: unknown
}

/** Mevcut bir ticket'a mesaj eklerken gönderilen gövde (`ticketForm`). */
export interface TicketMessagePayload {
  /** Mesajın ekleneceği ticket. */
  ticket: string | number
  message: string
  [key: string]: unknown
}

/**
 * Genel teslimat — sitenizin ziyaretçilere gösterdiği her şey.
 *
 * Bu modülün tamamı **yalnızca site token'ı** ister; oturum gerekmez. Sunucuda
 * önbelleklenir ve **yalnızca yayımlanmış** içeriği döndürür. Bir sitenin
 * önyüzünü kuruyorsanız neredeyse tek ihtiyacınız budur.
 *
 * @example
 *   const sdk = new SubmitCms({ mode: 'production', token: process.env.SUBMIT_TOKEN! })
 *   const { data } = await sdk.delivery.records('blog', { per_page: 10, locale: 'tr' })
 */
export class DeliveryModule extends BaseModule {
  // ── İçerik ────────────────────────────────────────────────────────────────

  /**
   * Yayımlanmış kayıtları listeler. Filtre/sıralama seçenekleri panel tarafıyla
   * aynıdır; `status` gönderilse bile taslak dönmez.
   */
  records(
    typeCode: string,
    params: Omit<RecordListParams, 'status'> = {}
  ): Promise<ApiResponse<SubmitRecord[]> & { meta?: PageMeta }> {
    return this.client.get(`/api/public/records/${encodeURIComponent(typeCode)}`, params)
  }

  /**
   * Slug ile tek kayıt. Her dilin kendi adresi vardır (SUBMIT-6); `locale` verin.
   *
   * Adres o dilde yoksa ana dil adresi (`canonical_slug`) olarak da aranır ve o
   * dilin çevirisi döner: ortak adresle paylaşılmış eski bağlantılar kırılmaz.
   * Yanıttaki `slug` dilin kendi adresidir; farklıysa sayfayı oraya yönlendirin.
   *
   * @example
   *   const { data } = await sdk.delivery.record('page', 'hakkimizda', { locale: 'en' })
   *   // data.slug === 'about-us', data.canonical_slug === 'hakkimizda'
   */
  record(typeCode: string, slug: string, params: { locale?: string } = {}): Promise<ApiResponse<SubmitRecord>> {
    return this.client.get(
      `/api/public/records/${encodeURIComponent(typeCode)}/item/${encodeURIComponent(slug)}`, params)
  }

  /** "Bunlar da ilginizi çekebilir" — aynı kategoriden ilgili kayıtlar. */
  alsoRead(typeCode: string, slug: string): Promise<ApiResponse<SubmitRecord[]>> {
    return this.client.get(
      `/api/public/records/${encodeURIComponent(typeCode)}/item/${encodeURIComponent(slug)}/also-read`
    )
  }

  /**
   * Görüntülenme kaydeder. `duration` saniye cinsinden okuma süresidir.
   * Sayfa kapanırken göndermek için `navigator.sendBeacon` da kullanılabilir.
   */
  ping(typeCode: string, slug: string, duration = 0): Promise<ApiResponse<null>> {
    return this.client.post(
      `/api/public/records/${encodeURIComponent(typeCode)}/item/${encodeURIComponent(slug)}/ping`,
      { duration }
    )
  }

  /** Tipin genel şeması — alan adları ve tipleri. Kendi arayüzünüzü kurarken. */
  schema(typeCode: string): Promise<ApiResponse<Record<string, unknown>>> {
    return this.client.get(`/api/public/records/${encodeURIComponent(typeCode)}/schema`)
  }

  categories(): Promise<ApiResponse<Array<{ id: number; name: string; slug: string }>>> {
    return this.client.get('/api/public/categories')
  }

  category(slug: string): Promise<ApiResponse<Record<string, unknown>>> {
    return this.client.get(`/api/public/categories/${encodeURIComponent(slug)}`)
  }

  /** Menüyü çözülmüş ağaç olarak döner — bağlantı hedefleri hesaplanmıştır. */
  menu(code: string): Promise<ApiResponse<Record<string, unknown>>> {
    return this.client.get(`/api/public/menus/${encodeURIComponent(code)}`)
  }

  // ── Site ──────────────────────────────────────────────────────────────────

  /**
   * Önyüzün açılışta ihtiyaç duyduğu her şey tek istekte: site bilgileri,
   * tasarım, diller, menüler. İlk yüklemede bunu çağırmak birkaç isteği birleştirir.
   */
  init(): Promise<ApiResponse<Record<string, unknown>>> {
    return this.client.get('/api/public/init')
  }

  environment(token: string): Promise<ApiResponse<Record<string, unknown>>> {
    return this.client.get(`/api/public/environment/${encodeURIComponent(token)}`)
  }

  /**
   * Birden çok public okumayı tek istekte gönderir (`POST /api/public/batch`, en fazla 25 parça).
   *
   * Çoğu durumda gerek yok: SDK aynı anda yapılan `records`, `record`,
   * `environment`… çağrılarını kendiliğinden gruplar (`batch` ayarı).
   * Her parça ayrı gösterim sayılır; hata parça başınadır, istisna atılmaz.
   *
   * @example
   *   const { data } = await sdk.delivery.batch([
   *     { id: 'footer', path: 'records/page/item/footer', query: { locale: 'tr' } },
   *     { id: 'news', path: 'records/blog', query: { per_page: 3 } },
   *   ])
   *   const footer = data.find((r) => r.id === 'footer')
   */
  batch(items: BatchItem[]): Promise<ApiResponse<BatchItemResult[]>> {
    return this.client.post('/api/public/batch', { requests: items })
  }

  navigation(slug: string): Promise<ApiResponse<Record<string, unknown>>> {
    return this.client.get(`/api/public/navigation/${encodeURIComponent(slug)}`)
  }

  banners(): Promise<ApiResponse<Array<Record<string, unknown>>>> {
    return this.client.get('/api/public/banners')
  }

  gallery(slug: string): Promise<ApiResponse<Record<string, unknown>>> {
    return this.client.get(`/api/public/gallery/${encodeURIComponent(slug)}`)
  }

  // ── Katalog (okuma) ───────────────────────────────────────────────────────

  products(params: Record<string, unknown> = {}): Promise<ApiResponse<Array<Record<string, unknown>>>> {
    return this.client.get('/api/public/products', params)
  }

  product(slug: string): Promise<ApiResponse<Record<string, unknown>>> {
    return this.client.get(`/api/public/product/${encodeURIComponent(slug)}`)
  }

  productCategory(slug: string): Promise<ApiResponse<Record<string, unknown>>> {
    return this.client.get(`/api/public/product-categories/${encodeURIComponent(slug)}`)
  }

  productCollection(id: number | string): Promise<ApiResponse<Record<string, unknown>>> {
    return this.client.get(`/api/public/product-collection/${encodeURIComponent(String(id))}`)
  }

  // ── Eski içerik (canvas) ──────────────────────────────────────────────────

  /**
   * Canvas, v2 şema sisteminden önceki içerik modelidir. Yeni projelerde
   * `records()` kullanın; bunlar yalnızca eski siteler için ayakta.
   */
  readonly canvas = {
    list: (params: Record<string, unknown> = {}): Promise<ApiResponse<Array<Record<string, unknown>>>> =>
      this.client.get('/api/public/canvas', params),

    show: (slug: string): Promise<ApiResponse<Record<string, unknown>>> =>
      this.client.get(`/api/public/canvas/${encodeURIComponent(slug)}`),

    collection: (id: number | string): Promise<ApiResponse<Record<string, unknown>>> =>
      this.client.get(`/api/public/collection/${encodeURIComponent(String(id))}`),
  }

  // ── İletişim ──────────────────────────────────────────────────────────────

  /**
   * Mevcut bir ticket'a mesaj ekler.
   *
   * **Adı yanıltıcıdır ve sürüm uyumu için korunuyor:** bu uç form şeması
   * *dönmez*. Arkasındaki denetleyici `NotificationController@setTicketContent`,
   * yani yazma tarafıdır ve `ticket` ile `message` alanlarını zorunlu tutar.
   * Yeni ticket açmak için `submitTicket()` kullanın.
   *
   * @example
   *   await sdk.delivery.ticketForm({ ticket: 42, message: 'Ek bilgi: uçuşum ertelendi.' })
   */
  ticketForm(payload: TicketMessagePayload): Promise<ApiResponse<Record<string, unknown>>> {
    return this.client.post('/api/public/ticket-content', payload)
  }

  /**
   * Yeni iletişim/destek talebi açar.
   *
   * Zorunlu alanlar submit.api tarafından uygulanır; eksik gönderimde 422 döner
   * ve `errors` içinde alan adları listelenir. Onay alanları (`gdpr`,
   * `advertising`, `drp`) formda kullanıcıya sorulmalıdır — sunucu üçünü de bekler.
   *
   * @example
   *   await sdk.delivery.submitTicket({
   *     type: 'iletisim',
   *     subject: 'Ulaşım',
   *     message: 'Havalimanından transfer var mı?',
   *     user: 'guest',
   *     name: 'Deniz Aydın',
   *     email: 'deniz@example.com',
   *     gdpr: true,
   *     advertising: false,
   *     drp: true,
   *   })
   */
  submitTicket(payload: TicketPayload): Promise<ApiResponse<Record<string, unknown>>> {
    return this.client.post('/api/public/ticket-submit', payload)
  }

  notifications(token: string): Promise<ApiResponse<Array<Record<string, unknown>>>> {
    return this.client.get(`/api/public/notification/${encodeURIComponent(token)}`)
  }

  // ── Dokümanlar ────────────────────────────────────────────────────────────

  /** Yayımlanmış dokümanlar (katalog, kılavuz, PDF eki vb.). */
  readonly documents = {
    list: (params: Record<string, unknown> = {}): Promise<ApiResponse<Array<Record<string, unknown>>>> =>
      this.client.get('/api/documents', params),

    show: (slug: string): Promise<ApiResponse<Record<string, unknown>>> =>
      this.client.get(`/api/documents/${encodeURIComponent(slug)}`),

    collection: (id: number | string): Promise<ApiResponse<Record<string, unknown>>> =>
      this.client.get(`/api/documents/collection/${encodeURIComponent(String(id))}`),

    products: (params: Record<string, unknown> = {}): Promise<ApiResponse<Array<Record<string, unknown>>>> =>
      this.client.get('/api/documents/products', params),
  }

  // ── Rezervasyon (ziyaretçi tarafı) ────────────────────────────────────────

  /**
   * Sitenin rezervasyon yüzü — oturum GEREKMEZ, yalnız site token'ı.
   *
   * Teslim edilen veri bilerek DARDIR: kalan kapasite ve kapasite tavanı
   * DÖNMEZ ("3 oda kaldı" rakibin envanterini okuması demektir). Ziyaretçi
   * yalnız müsait olup olmadığını ve fiyatı görür. Panel tarafı için
   * `sdk.reservations` kullanın.
   *
   * @example
   *   const { data } = await sdk.delivery.reservations.availability('otel_odasi', 'deniz-manzarali', {
   *     starts_at: '2027-08-10', ends_at: '2027-08-14',
   *   })
   *
   *   if (data.available) {
   *     await sdk.delivery.reservations.book('otel_odasi', 'deniz-manzarali', {
   *       starts_at: '2027-08-10 14:00',
   *       ends_at: '2027-08-14 12:00',
   *       guest_name: 'Ayşe Yılmaz',
   *       guest_email: 'ayse@ornek.com',
   *     })
   *   }
   */
  readonly reservations = {
    /**
     * Bu tarihler müsait mi, kaça? `reason` reddin makine okunur gerekçesidir
     * (`full`, `outside_season`, `too_soon`…), `message` gösterilecek metindir.
     */
    availability: (
      typeCode: string,
      slug: string,
      params: { starts_at: string; ends_at: string; quantity?: number }
    ): Promise<
      ApiResponse<{
        available: boolean
        reason: string | null
        message: string | null
        units: number
        price: number
        currency: string
        breakdown: Array<{ date: string; price: number }>
      }>
    > =>
      this.client.get(
        `/api/public/reservations/${encodeURIComponent(typeCode)}/${encodeURIComponent(slug)}/availability`, params),

    /**
     * Takvim: hangi günler müsait ve o günün fiyatı. Kalan adet dönmez.
     *
     * Gece sayan içeriklerde ÇIKIŞ GÜNÜ müsait görünür — 12'sinde öğlen çıkan
     * misafir 12 gecesini tutmaz.
     */
    calendar: (
      typeCode: string,
      slug: string,
      params: { from: string; to: string }
    ): Promise<ApiResponse<Array<{ date: string; available: boolean; price: number }>>> =>
      this.client.get(
        `/api/public/reservations/${encodeURIComponent(typeCode)}/${encodeURIComponent(slug)}/calendar`, params),

    /**
     * Rezervasyon talebi. Yalnız YAYIMLANMIŞ kayıtlar için çalışır.
     *
     * Çakışma ve kural ihlalleri 422 döner; `error.reason` ile hangi kuralın
     * takıldığı ayırt edilebilir. Otomatik onay kapalıysa talep `pending`
     * durumunda personelin önüne düşer.
     *
     * Dakikada en çok 10 istek.
     */
    book: (
      typeCode: string,
      slug: string,
      payload: {
        starts_at: string
        ends_at: string
        guest_name: string
        guest_email: string
        quantity?: number
        guests?: number
        guest_phone?: string
        note?: string
      }
    ): Promise<
      ApiResponse<{
        code: string
        status: string
        starts_at: string
        ends_at: string
        quantity: number
        price: number
        currency: string
      }>
    > =>
      this.client.post(
        `/api/public/reservations/${encodeURIComponent(typeCode)}/${encodeURIComponent(slug)}`,
        payload
      ),
  }

  // ── Canlı görüşme (ziyaretçi tarafı) ──────────────────────────────────────

  /**
   * Sitenin canlı görüşme yüzü: hazır sorular ve site sahibini görüntülü arama.
   * Oturum GEREKMEZ, yalnız site token'ı; sitede `meet` modülü açık olmalıdır.
   * Masa tarafı (aramayı açan kişi) için `sdk.meet` kullanın.
   *
   * Cevaplar `Locale` başlığındaki dilde döner (`sdk.setLocale()`). Ziyaretçiyi
   * kayıtlarda ayırt etmek isterseniz `sdk.setGuestId()` verin; zorunlu değildir.
   *
   * Arama, başlatılırken BİR KEZ verilen anahtarla (`key`) yönetilir: sonraki
   * çağrılara siz verirsiniz, SDK onu `X-Meet-Key` başlığıyla gönderir. Anahtar
   * yanlışsa yanıt 404 `MEET_NOT_FOUND` olur. Websocket yoktur: `call()` kısa
   * aralıklarla yinelenir (1-2 saniye; arama başına dakikada en çok 180 okuma).
   * Çalarken yaklaşık 10, görüşmede 15 saniye okuma gelmezse arama biter.
   *
   * Ses ve görüntü API'den geçmez; `signal()` yalnız WebRTC sinyalini taşır.
   * Retler `SubmitError` fırlatır; `errorCode` alanı `MeetErrorCode` değeridir.
   *
   * Takvimden randevu: `info().booking.enabled` açıksa ziyaretçi `slots()` ile
   * boş saatleri görür ve `book()` ile birini alır. Randevu da alınırken BİR KEZ
   * verilen anahtarla görülür ve iptal edilir (`booking()`, `cancelBooking()`).
   *
   * @example
   *   const { data: info } = await sdk.delivery.meet.info()
   *   if (!info.available) return
   *
   *   const { data: call } = await sdk.delivery.meet.startCall()
   *   let after = 0
   *   const timer = setInterval(async () => {
   *     const { data } = await sdk.delivery.meet.call(call.id, call.key, { after })
   *     for (const signal of data.signals) after = signal.id
   *     if (data.status === 'ended') clearInterval(timer)
   *   }, 1500)
   */
  readonly meet = {
    /** Açılış: masa müsait mi, karşılama cevabı, hazır sorular ve randevu özeti (`booking`). */
    info: (): Promise<ApiResponse<MeetInfo>> => this.client.get('/api/public/meet'),

    /**
     * Soruya karşılık gelen hazır cevap. Cevap üretilmez: panelde girilenlerden
     * biri seçilir, eşleşme yoksa "bilmiyorum" cevabı döner. Sitede hiç cevap
     * tanımlı değilse 404 `MEET_NO_ANSWERS`.
     *
     * `question` en çok 300 karakter. Dakikada en çok 30 soru.
     */
    ask: (question: string): Promise<ApiResponse<MeetAnswer>> =>
      this.client.post('/api/public/meet/ask', { question }),

    /**
     * Cevabın sesi, ham bayt olarak (türü cevaptaki `audio.mime`). Ses henüz
     * hazır değilse 404 `MEET_AUDIO_NOT_READY`; cevapta `audio` zaten `null` gelir.
     *
     * `url`: cevaptaki `audio.url`. Verin: yanıt uzun süre önbelleklenir ve
     * adresteki sürüm (`v`) metin değişince eski sesin çalmasını önler. SDK
     * adresten yalnız sürümü okur; istek yine SDK'nın kendi API adresine gider.
     *
     * @example
     *   const bytes = await sdk.delivery.meet.answerAudio(answer.id, answer.audio.url)
     *   const buffer = await audioContext.decodeAudioData(bytes)
     */
    answerAudio: (id: number, url?: string | null): Promise<ArrayBuffer> => {
      const v = meetAudioVersion(url)
      return this.client.bytes(`/api/public/meet/answers/${id}/audio`, v ? { v } : undefined)
    },

    /**
     * Arama başlatır. Yanıttaki `id` ve `key` sonraki çağrılar içindir; `key`
     * bir daha gösterilmez. Masa boşsa 409 `MEET_DESK_AWAY`, hat doluysa
     * `MEET_BUSY`. 10 dakikada en çok 6 arama.
     */
    startCall: (): Promise<ApiResponse<MeetCallCreated>> => this.client.post('/api/public/meet/calls'),

    /**
     * Aramanın durumu ve ziyaretçiye gelen sinyaller. Her okuma "buradayım"
     * sayılır. `after`: en son alınan sinyalin `id` değeri; yalnız sonrakiler döner.
     */
    call: (
      id: string,
      key: string,
      params: { after?: number } = {}
    ): Promise<ApiResponse<MeetCallRead>> =>
      this.client.get(`/api/public/meet/calls/${encodeURIComponent(id)}`, params, undefined, {
        headers: { [MEET_KEY_HEADER]: key },
      }),

    /**
     * Masaya sinyal bırakır. Yalnız açılmış ya da görüşmedeki aramada; değilse
     * 409 `MEET_CALL_STATE`. `data` JSON nesnesi ya da dizisi olmalı (düz metin
     * 422 döner), gövde en çok 16 KB. Yanıttaki `id` sinyalin sıra numarasıdır.
     *
     * @example
     *   await sdk.delivery.meet.signal(call.id, call.key, 'offer', { type: 'offer', sdp })
     */
    signal: (id: string, key: string, type: string, data: MeetSignalData): Promise<ApiResponse<MeetSignalReceipt>> =>
      this.client.post(`/api/public/meet/calls/${encodeURIComponent(id)}/signals`, { type, data }, undefined, {
        headers: { [MEET_KEY_HEADER]: key },
      }),

    /** Ziyaretçi aramayı kapatır. Zaten bitmişse ilk neden kalır. */
    hangup: (id: string, key: string): Promise<ApiResponse<MeetCallState>> =>
      this.client.post(`/api/public/meet/calls/${encodeURIComponent(id)}/hangup`, undefined, undefined, {
        headers: { [MEET_KEY_HEADER]: key },
      }),

    /**
     * Boş randevu saatleri (UTC, artan sırada). `from` ve `to` site sahibinin
     * saat dilimindeki günlerdir (`YYYY-MM-DD`); tek istekte en çok 31 gün.
     * Verilmezse alınabilen en erken günden başlar. Yanıttaki `from` ve `to`
     * gerçekten taranan aralıktır; pencere boşsa ikisi de `null`, `slots` boştur.
     *
     * Randevu kapalıysa (takvim bağlı değil ya da saat tanımlı değil) ya da
     * Google'a ulaşılamadıysa 503 `MEET_BOOKING_UNAVAILABLE`: doğrulanmamış
     * saat sunulmaz. Önce `info().booking.enabled` değerine bakın. Dakikada en
     * çok 60 sorgu.
     *
     * @example
     *   const { data } = await sdk.delivery.meet.slots({ from: '2026-12-28', to: '2027-01-03' })
     *   // data.slots → ['2026-12-28T06:00:00Z', …]; ziyaretçiye kendi saat diliminde gösterin
     */
    slots: (params: MeetSlotsParams = {}): Promise<ApiResponse<MeetSlots>> =>
      this.client.get('/api/public/meet/slots', params),

    /**
     * Seçilen saate randevu alır. Randevu site sahibinin takvimine yazılır;
     * daveti ziyaretçinin e-postasına Google gönderir. Yanıttaki `id` ve `key`
     * sonraki çağrılar içindir; `key` bir daha gösterilmez.
     *
     * Saat artık boş değilse (ya da hiç sunulmadıysa) 409 `MEET_SLOT_TAKEN`:
     * `slots()` ile listeyi tazeleyin. Takvime yazılamadıysa 503
     * `MEET_BOOKING_UNAVAILABLE`. 10 dakikada en çok 5, günde en çok 20 randevu.
     *
     * @example
     *   const { data: booking } = await sdk.delivery.meet.book({
     *     start: '2026-12-28T06:00:00Z',
     *     name: 'Deniz Kaya',
     *     email: 'deniz@example.com',
     *     timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
     *   })
     *   // booking.id, booking.key → saklayın; booking.join_url → katılma adresi
     */
    book: (input: MeetBookingInput): Promise<ApiResponse<MeetBookingCreated>> =>
      this.client.post('/api/public/meet/bookings', input),

    /** Randevunun durumu. Anahtar yanlışsa 404 `MEET_NOT_FOUND`. */
    booking: (id: string, key: string): Promise<ApiResponse<MeetBookingState>> =>
      this.client.get(`/api/public/meet/bookings/${encodeURIComponent(id)}`, undefined, undefined, {
        headers: { [MEET_KEY_HEADER]: key },
      }),

    /**
     * Ziyaretçi randevuyu iptal eder; takvimdeki etkinlik silinir. Zaten
     * iptalse aynı durum döner. Google etkinliği silemezse 503
     * `MEET_BOOKING_UNAVAILABLE` ve randevu onaylı kalır.
     */
    cancelBooking: (id: string, key: string): Promise<ApiResponse<MeetBookingState>> =>
      this.client.post(`/api/public/meet/bookings/${encodeURIComponent(id)}/cancel`, undefined, undefined, {
        headers: { [MEET_KEY_HEADER]: key },
      }),
  }

  // ── SEO / yapay zekâ keşfi ────────────────────────────────────────────────

  /**
   * Sitemap **adresi**. XML olduğu için SDK içeriği ayrıştırmaz — bu adresi
   * Search Console'a verin ya da `robots.txt`'e yazın.
   *
   * Token sorguda taşınır; böylece başlık ekleyemeyen araçlar da kullanabilir.
   */
  sitemapUrl(envToken: string): string {
    return `${this.client.baseUrl}/api/public/sitemap.xml?env=${encodeURIComponent(envToken)}`
  }

  /** Siteye özel, her zaman güncel entegrasyon rehberi (insan okur). */
  manifest(): Promise<ApiResponse<Record<string, unknown>>> {
    return this.client.get('/api/public/manifest')
  }

  /**
   * `llms.txt` — yapay zekâ araçlarının siteyi anlaması için düz metin.
   * JSON zarfına sarılmaz, string döner.
   */
  llmsTxt(): Promise<string> {
    return this.client.get<string>('/api/public/llms.txt')
  }
}
