<?php

declare(strict_types=1);

namespace SubmitCms\Sdk\Modules;

/**
 * Canlı görüşme masası (panel tarafı): aramaları açmak, kayıtlar ve cevaplar.
 *
 * **Oturum ister**; kullanıcı sitenin üyesi ve `meet` modülü açık olmalıdır.
 * Ziyaretçi tarafı oturumsuzdur ve `$sdk->delivery->meetInfo()` / `meetAsk()` /
 * `meetStartCall()` / `meetCall()` / `meetSignal()` / `meetHangup()` altındadır.
 *
 * Masa bir sandalyedir: aynı anda bir kişi oturur ve aramayı yalnız o açar.
 * Websocket yoktur; masadaki kişi `desk()` çağrısını kısa aralıklarla yineler
 * (1-2 saniye). İstek kesilirse masa kendiliğinden boşalır ve site "müsait
 * değil" görünür. Ses ve görüntü API'den geçmez; `signal()` yalnız WebRTC
 * sinyalini (teklif, cevap, ICE adayı) taşır.
 *
 * Retler ApiException fırlatır; `errorCode()` makine kodunu verir. Metin dile
 * göre değişir, kod değişmez:
 *
 * | Kod | HTTP | Anlamı |
 * |---|---|---|
 * | `MEET_DESK_AWAY` | 409 | masada kimse yok |
 * | `MEET_BUSY` | 409 | hat meşgul |
 * | `MEET_DESK_TAKEN` | 409 | masada başkası oturuyor (`data()['seated_by']`) |
 * | `MEET_NOT_SEATED` | 409 | önce masaya oturmak gerekir |
 * | `MEET_CALL_STATE` | 409 | arama bu işleme izin veren durumda değil (`data()` güncel durum) |
 * | `MEET_NOT_FOUND` | 404 | arama ya da cevap yok; ziyaretçi tarafında anahtar yanlış |
 * | `MEET_NO_ANSWERS` | 404 | sitede hiç cevap tanımlı değil |
 * | `MEET_AUDIO_NOT_READY` | 404 | cevabın sesi henüz hazır değil |
 * | `MEET_SIGNAL_LIMIT` | 429 | bu aramada çok fazla sinyal gönderildi |
 * | `MEET_TRY_AGAIN` | 503 | istek şu an işlenemedi, yeniden deneyin |
 *
 * ```php
 * $sdk->meet->sit();
 *
 * $desk = $sdk->meet->desk($after);
 * if (($desk['data']['call']['status'] ?? null) === 'ringing') {
 *     $accepted = $sdk->meet->accept($desk['data']['call']['id']);
 * }
 * ```
 */
final class Meet extends Module
{
    /** Aramanın anahtarını taşıyan başlık. Anahtar arama başlatılırken bir kez verilir. */
    public const KEY_HEADER = 'X-Meet-Key';

    /**
     * Masaya oturur ya da süreyi uzatır. Masada başkası varsa 409 `MEET_DESK_TAKEN`.
     */
    public function sit(): mixed
    {
        return $this->client->put('/api/meet/desk');
    }

    /** Masadan kalkar. Açık arama varsa `desk` nedeniyle biter. */
    public function leave(): mixed
    {
        return $this->client->delete('/api/meet/desk');
    }

    /**
     * Masanın durumu (`seated`, `seated_by`, `mine`), arama ve masaya gelen
     * sinyaller. Masadaki kişinin her çağrısı süreyi uzatır ve görüşmede
     * "buradayım" sayılır.
     *
     * `$after`: en son alınan sinyalin `id` değeri; yalnız sonrakiler döner.
     */
    public function desk(int $after = 0): mixed
    {
        return $this->client->get('/api/meet/desk', ['after' => $after]);
    }

    /**
     * Arama dökümü, yeniden eskiye; `meta` sayfalama taşır.
     *
     * @param array{page?:int,per_page?:int} $params `per_page` en çok 100, varsayılan 20
     */
    public function calls(array $params = []): mixed
    {
        return $this->client->get('/api/meet/calls', $params);
    }

    /**
     * Çalan aramayı açar. Yanıttaki `ice_servers` bağlantı kurulurken kullanılır.
     * Arama artık çalmıyorsa 409 `MEET_CALL_STATE`; masada değilseniz `MEET_NOT_SEATED`.
     */
    public function accept(string $id): mixed
    {
        return $this->client->post('/api/meet/calls/' . $this->seg($id) . '/accept');
    }

    /** Çalan aramayı reddeder. Açılmış arama reddedilmez; onun yolu `hangup()`. */
    public function decline(string $id): mixed
    {
        return $this->client->post('/api/meet/calls/' . $this->seg($id) . '/decline');
    }

    /**
     * Ziyaretçiye sinyal bırakır. Yalnız açılmış ya da görüşmedeki aramada.
     * `$data` JSON nesnesi ya da dizisi olarak gider, gövde en çok 16 KB.
     * Yanıttaki `id` sinyalin sıra numarasıdır.
     *
     * @param array<mixed> $data
     */
    public function signal(string $id, string $type, array $data): mixed
    {
        return $this->client->post('/api/meet/calls/' . $this->seg($id) . '/signals', ['type' => $type, 'data' => $data]);
    }

    /** Görüntü bağlandı. İkinci kez çağrılırsa aynı sonucu verir. */
    public function live(string $id): mixed
    {
        return $this->client->post('/api/meet/calls/' . $this->seg($id) . '/live');
    }

    /** Masadaki kişi aramayı kapatır. Zaten bitmişse ilk neden kalır. */
    public function hangup(string $id): mixed
    {
        return $this->client->post('/api/meet/calls/' . $this->seg($id) . '/hangup');
    }

    /**
     * Ziyaretçilerin sorduğu sorular, yeniden eskiye; eşleşen cevapla.
     *
     * @param array{page?:int,per_page?:int} $params `per_page` en çok 100, varsayılan 20
     */
    public function questions(array $params = []): mixed
    {
        return $this->client->get('/api/meet/questions', $params);
    }

    /**
     * Kayıtlı cevaplar ve ses durumu (`audio_status`: none, queued, ready, failed).
     * `$locale` verilmezse bütün diller döner; `meta.locales` cevabı olan dilleri listeler.
     */
    public function answers(?string $locale = null): mixed
    {
        return $this->client->get('/api/meet/answers', ['locale' => $locale]);
    }

    /**
     * Bir dilin cevap takımını DEĞİŞTİRİR: gönderilen liste o dilin yeni hâlidir,
     * listede olmayan cevap silinir. Metni değişmeyen cevabın sesi kalır;
     * diğerleri seslendirme kuyruğuna girer.
     *
     * `$locale` iki harfli dil kodudur (`tr`, `en`). `kind`: `greeting` karşılama,
     * `unknown` eşleşme yokken söylenen, `answer` diğerleri. `listed` açıksa
     * `question` zorunludur.
     *
     * ```php
     * $sdk->meet->saveAnswers('tr', [
     *     ['slug' => 'merhaba', 'kind' => 'greeting', 'text' => 'Merhaba, nasıl yardımcı olabilirim?'],
     *     ['slug' => 'fiyat', 'kind' => 'answer', 'listed' => true, 'question' => 'Fiyatlar nedir?',
     *      'keys' => ['fiyat', 'ücret'], 'text' => 'Fiyatlarımız…'],
     * ]);
     * ```
     *
     * @param list<array{slug:string,kind:string,text:string,listed?:bool,question?:string|null,keys?:list<string>,priority?:int,cues?:mixed,sort?:int}> $answers
     */
    public function saveAnswers(string $locale, array $answers): mixed
    {
        return $this->client->put('/api/meet/answers', ['locale' => $locale, 'answers' => array_values($answers)]);
    }

    /** Bir cevabı yeniden seslendirme kuyruğuna bırakır. */
    public function speech(int $id): mixed
    {
        return $this->client->post('/api/meet/answers/' . $id . '/speech');
    }
}
