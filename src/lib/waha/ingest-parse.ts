/**
 * Parser MURNI event webhook WAHA → bentuk pesan yang kita simpan. Tanpa DB /
 * server-only supaya bisa diuji unit langsung. Bentuk payload beda antar versi
 * WAHA (Core/Plus, WEBJS/NOWEB); kita baca defensif dengan banyak fallback.
 * DECISIONS 119.
 */

export type ParsedWaMessage = {
  waMessageId: string;
  chatId: string;
  /** JID mentah pengirim (…@c.us / …@lid) — @lid TIDAK memuat nomor telepon. */
  senderJid: string | null;
  fromNumber: string | null;
  fromName: string | null;
  body: string;
  hasMedia: boolean;
  mediaType: string | null;
  /** URL berkas lampiran di server WAHA (berumur pendek – harus segera diunduh). */
  mediaUrl: string | null;
  /** Nama berkas asli bila dibawa payload. */
  mediaFileName: string | null;
  fromMe: boolean;
  timestamp: Date;
  /**
   * JID @lid pengirim, bila ada (DECISIONS 347).
   *
   * WhatsApp kini mengirim sebagian chat dengan identitas privasi `@lid`
   * alih-alih JID bernomor. `fromNumber` sengaja null untuk itu — @lid BUKAN
   * nomor telepon — tapi LID-nya sendiri stabil per orang, jadi ia tetap bisa
   * dipakai mengenali penanya lewat pemetaan yang disetel admin.
   */
  senderLid: string | null;
  /**
   * JID yang di-MENTION di pesan ini (DECISIONS 338).
   *
   * Di grup, MARLIN hanya menjawab kalau ia disebut — dan penyebutan itu harus
   * dibaca dari daftar JID, BUKAN dari teks "@marlin" di badan pesan. Nama
   * tampilan bisa diubah siapa saja; JID tidak. Bentuk medannya berbeda antar
   * engine WAHA, jadi dibaca defensif seperti medan lain di berkas ini.
   */
  mentionedJids: string[];
  /**
   * JID pemilik pesan yang DIBALAS (quote), bila pesan ini sebuah balasan
   * (DECISIONS 349).
   *
   * Membalas pesan MARLIN adalah cara orang benar-benar meneruskan percakapan
   * di grup, dan WhatsApp tidak selalu menyertakan mention di situ.
   */
  balasanKepada: string | null;
  /**
   * ID pesan YANG DIKUTIP, bila pesan ini sebuah balasan (DECISIONS 376).
   *
   * Berbeda dari `balasanKepada`, yang menyebut SIAPA yang dibalas. Untuk
   * mengikat jawaban `1`/`2`/`3` ke tawaran klarifikasi tertentu, yang
   * dibutuhkan pesan MANA — di grup ramai beberapa tawaran bisa berumur
   * bersamaan, dan pemiliknya sama-sama MARLIN.
   */
  balasanKePesanId: string | null;
};

import { toInternationalId } from "@/lib/contacts/model";

type AnyObj = Record<string, unknown>;

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/**
 * Buang suffix @c.us / @g.us / @s.whatsapp.net → nomor polos.
 * JID ber-suffix @lid adalah identitas privasi WhatsApp (BUKAN nomor telepon)
 * → kembalikan null supaya tidak pernah tampil sebagai "nomor". DECISIONS 138.
 */
function bareNumber(jid: string | null): string | null {
  if (!jid) return null;
  if (/@lid$/i.test(jid)) return null;
  return jid.replace(/@.*$/, "").replace(/[^0-9+]/g, "") || null;
}

/**
 * Bentuk KANONIK chat id — satu tulisan untuk satu chat (DECISIONS 348).
 *
 * ### Kenapa ini wajib, bukan kerapian
 *
 * Chat yang SAMA ditulis berbeda-beda tergantung engine & versi WAHA:
 *
 * | yang datang | engine |
 * | --- | --- |
 * | `6281234757999@c.us` | WEBJS |
 * | `6281234757999@s.whatsapp.net` | NOWEB |
 * | `6281234757999:12@s.whatsapp.net` | NOWEB, perangkat ke-12 |
 * | `6281234757999` | sebagian payload `chatId` |
 *
 * Padahal `Package.waGroupId` dicocokkan sebagai TEKS (`where: { waGroupId }`),
 * dan tujuan kirim dipakai apa adanya oleh `sendText`. Satu huruf beda = tidak
 * pernah cocok, tanpa galat apa pun — persis cacat nomor pengguna di
 * DECISIONS 345, di lapisan yang berbeda.
 *
 * ### Sufiks perangkat `:12` — yang paling berbahaya
 *
 * Diukur sebelum perbaikan ini: `6281234757999:12@s.whatsapp.net` menghasilkan
 * nomor **628123475799912**. Bukan cuma tidak cocok — ia nomor yang salah, dan
 * kalau kebetulan ada pemilik aslinya, jawabannya pergi ke orang itu.
 *
 * ### Yang TIDAK ditebak
 *
 * `@lid`, `@g.us`, `@broadcast`, `@newsletter` dibiarkan apa adanya — masing-
 * masing ruang identitas sendiri. Angka telanjang dibedakan lewat bentuknya:
 * id grup panjang (≥16 angka) atau memuat `-`; nomor telepon 8–15 angka. Di
 * luar itu dikembalikan apa adanya, karena menebak alamat kirim yang salah
 * lebih buruk daripada mengaku tidak tahu.
 */
export function normalizeChatId(raw: string | null | undefined): string | null {
  const t = (raw ?? "").trim().replace(/\s+/g, "").replace(/^\+/, "");
  if (!t) return null;

  const at = t.lastIndexOf("@");
  if (at === -1) {
    if (/-/.test(t) || /^\d{16,}$/.test(t)) return `${t}@g.us`;
    if (/^\d{8,15}$/.test(t)) return `${toInternationalId(t)}@c.us`;
    return t;
  }

  // Sufiks perangkat (`:12`) dan agen (`_1`) bukan bagian identitas chat.
  const lokal = t.slice(0, at).replace(/[:_].*$/, "");
  const domain = t.slice(at + 1).toLowerCase();
  if (!lokal) return null;
  // NOWEB dan WEBJS menulis kontak yang SAMA dengan dua domain berbeda.
  if (domain === "s.whatsapp.net" || domain === "c.us") return `${lokal}@c.us`;
  return `${lokal}@${domain}`;
}

/**
 * Semua tulisan yang berarti chat yang SAMA — untuk mencocokkan data LAMA.
 *
 * Baris `Package.waGroupId` yang sudah tersimpan sebelum kanonikalisasi ini
 * memakai bentuk apa pun yang kebetulan datang saat itu. Menormalkan hanya sisi
 * masuk akan memutus tautan grup yang selama ini bekerja — memperbaiki satu hal
 * sambil merusak yang lain. Jadi pencocokan dilakukan terhadap SELURUH varian,
 * dan datanya tidak perlu diubah.
 */
export function varianChatId(raw: string | null | undefined): string[] {
  const kanonik = normalizeChatId(raw);
  if (!kanonik) return [];
  const keluar = new Set<string>([kanonik]);
  if (raw) keluar.add(raw.trim());
  const at = kanonik.lastIndexOf("@");
  const lokal = at === -1 ? kanonik : kanonik.slice(0, at);
  const domain = at === -1 ? "" : kanonik.slice(at + 1);
  if (domain === "c.us") keluar.add(`${lokal}@s.whatsapp.net`);
  if (domain === "g.us" || domain === "c.us") keluar.add(lokal);
  return [...keluar];
}

/** Hanya event pesan yang kita tangani (message / message.any). */
export function isWaMessageEvent(body: unknown): boolean {
  const e = (body as AnyObj)?.event;
  return e === "message" || e === "message.any";
}

/**
 * Event tanda terima `message.ack` (DECISIONS 374).
 *
 * Dipisahkan dari event pesan karena maknanya berlawanan: `message` adalah
 * sesuatu yang MASUK, `message.ack` adalah kabar tentang sesuatu yang sudah
 * KELUAR. Menyatukannya di satu penjaga membuat ack ikut diantrekan sebagai
 * pertanyaan — dan MARLIN akan mencoba menjawab tanda terimanya sendiri.
 */
export function isWaAckEvent(body: unknown): boolean {
  return (body as AnyObj)?.event === "message.ack";
}

export type ParsedWaAck = { waMessageId: string; ack: number | string | null; chatId: string | null };

/**
 * Baca `message.ack` dengan toleransi bentuk yang sama seperti event pesan:
 * medan yang sama ditulis berbeda antar versi & engine WAHA, dan menebak satu
 * bentuk berarti seluruh rekonsiliasi diam-diam mati pada engine lainnya.
 */
export function parseWaAck(body: unknown): ParsedWaAck | null {
  if (!isWaAckEvent(body)) return null;
  const p = ((body as AnyObj).payload ?? {}) as AnyObj;
  const data = (p._data ?? {}) as AnyObj;
  const key = (p.key ?? data.key ?? {}) as AnyObj;

  const idMentah = p.id ?? data.id ?? key.id;
  const waMessageId =
    typeof idMentah === "string"
      ? idMentah
      : str((idMentah as AnyObj)?._serialized) ?? null;
  if (!waMessageId) return null;

  const ackMentah = p.ack ?? data.ack ?? p.ackName ?? p.status;
  const ack =
    typeof ackMentah === "number" || typeof ackMentah === "string" ? ackMentah : null;

  return { waMessageId, ack, chatId: normalizeChatId(str(p.from) ?? str(p.to) ?? str(key.remoteJid)) };
}

/**
 * @param diterima jam event ini diterima MARLIN – dipakai hanya bila payload
 *   tidak membawa waktu pesan sama sekali. Parameter (bukan `new Date()` di
 *   dalam) supaya uji bisa memastikan cadangannya tanpa bergantung jam.
 */
export function parseWaEvent(body: unknown, diterima: Date = new Date()): ParsedWaMessage | null {
  const root = body as AnyObj;
  if (!isWaMessageEvent(root)) return null;
  const p = (root.payload ?? {}) as AnyObj;
  const data = (p._data ?? {}) as AnyObj;
  /*
   * Bentuk MENTAH Baileys (engine NOWEB) menaruh semuanya di `key`, dan versi
   * pertama berkas ini tidak membacanya sama sekali. Diukur: seluruh pesan
   * berbentuk itu dikembalikan `null` — dibuang sebelum apa pun sempat terjadi,
   * termasuk pesan grup yang sudah tertaut paket. DECISIONS 348.
   */
  const key = (p.key ?? data.key ?? {}) as AnyObj;

  const waMessageId =
    str(p.id) ?? str(data.id) ?? str((data.id as AnyObj)?._serialized) ?? str(key.id);
  const fromMe = p.fromMe === true || data.fromMe === true || key.fromMe === true;
  // Pesan KELUAR (fromMe): WAHA mengisi `from` = nomor kita sendiri dan `to` =
  // chat tujuan. Tanpa membaca `to`, kiriman MARLIN ke grup tak pernah cocok
  // dengan Package.waGroupId → dibuang, sehingga ringkasan harian tidak utuh.
  const chatIdMentah = fromMe
    ? (str(p.to) ?? str(data.to) ?? str(p.chatId) ?? str(p.from) ?? str(key.remoteJid))
    : (str(p.from) ?? str(p.chatId) ?? str(data.from) ?? str(key.remoteJid));
  // Dikanonikkan SEKALI di sini, supaya seluruh sistem hilir — pencocokan
  // paket, pencarian pengguna, alamat balasan — melihat satu bentuk saja.
  const chatId = normalizeChatId(chatIdMentah);
  if (!waMessageId || !chatId) return null;

  const isGroup = chatId.endsWith("@g.us");
  // Di grup, `from` = grup dan `author`/`participant` = pengirim sebenarnya.
  // Untuk pesan keluar, pengirim = kita (`from`).
  const senderJid = normalizeChatId(
    isGroup
      ? fromMe
        ? (str(p.author) ?? str(p.from))
        : (str(p.author) ?? str(p.participant) ?? str(data.author) ?? str(key.participant))
      : fromMe
        ? (str(p.from) ?? chatId)
        : chatId,
  );

  /*
   * `timestamp` = bentuk rapi WAHA, `_data.t` = WEBJS, `messageTimestamp` =
   * bentuk mentah Baileys (NOWEB). Dulu hanya dua yang pertama yang dibaca, dan
   * payload tanpa keduanya tercatat 1 Januari 1970 – di luar rentang ringkasan
   * chat harian mana pun, jadi pesannya hilang dari ringkasan tanpa jejak.
   */
  const timestampSec =
    detikPesan(p.timestamp) ??
    detikPesan(data.t) ??
    detikPesan(data.messageTimestamp) ??
    detikPesan(p.messageTimestamp);

  const media = (p.media ?? {}) as AnyObj;
  const dalam = blokMediaDalam(p);
  const jenis = (str(p.type) ?? str(data.type) ?? "").toLowerCase();

  return {
    waMessageId,
    chatId,
    senderJid,
    // Untuk chat @lid, nomornya dicari di medan pasangan yang dibawa payload.
    fromNumber: bareNumber(senderJid) ?? (isLid(senderJid) ? nomorDariLid(p, data) : null),
    // Nama tampilan WhatsApp bisa datang di banyak field tergantung versi/engine
    // WAHA (WEBJS/NOWEB, Core/Plus) — baca defensif supaya tidak jatuh ke nomor.
    fromName:
      str(p.notifyName) ??
      str(data.notifyName) ??
      str(p.pushName) ??
      str(data.pushName) ??
      str((p.contact as AnyObj)?.name) ??
      str((p.contact as AnyObj)?.pushname) ??
      str((p._data as AnyObj)?.verifiedBizName) ??
      str(p.participantName) ??
      str(data.senderName) ??
      null,
    // `_data.body` sengaja TIDAK dibaca: pada gambar WEBJS isinya thumbnail base64.
    body: str(p.body) ?? str(p.caption) ?? teksPesanMentah(p.message ?? data.message) ?? "",
    hasMedia:
      p.hasMedia === true || !!media.url || !!media.mimetype || dalam !== null || JENIS_MEDIA.has(jenis),
    mediaType:
      str(media.mimetype) ??
      str(dalam?.mimetype) ??
      str((p._data as AnyObj)?.mimetype) ??
      str(p.type) ??
      str(data.type) ??
      null,
    // URL & nama berkas dibaca defensif: medannya berbeda antar engine WAHA.
    mediaUrl: str(media.url) ?? str((p._data as AnyObj)?.mediaUrl) ?? str(data.mediaUrl) ?? null,
    mediaFileName:
      str(media.filename) ??
      str((media as AnyObj).fileName) ??
      str(dalam?.fileName) ??
      str(dalam?.title) ??
      str((p._data as AnyObj)?.filename) ??
      str((data as AnyObj).filename) ??
      str((data as AnyObj).fileName) ??
      null,
    fromMe,
    // Tanpa waktu sama sekali: jam diterima, bukan 1970. Webhook WAHA dikirim
    // saat pesan masuk, jadi selisihnya detik – sedangkan 1970 menghilangkan
    // pesannya dari setiap ringkasan harian.
    timestamp: timestampSec != null ? new Date(timestampSec * 1000) : new Date(diterima.getTime()),
    mentionedJids: bacaMention(p, data),
    balasanKepada: bacaBalasanKepada(p, data),
    balasanKePesanId: bacaBalasanKePesanId(p, data),
    senderLid: isLid(senderJid) ? senderJid : null,
  };
}

/**
 * Detik Unix dari satu nilai waktu pesan, apa pun bentuknya: angka, teks
 * angka, atau `Long` Baileys yang terserialisasi jadi `{ low, high }`. Nilai
 * di atas 10^12 pasti milidetik (dalam detik itu tahun 33.000-an). Nol,
 * negatif, atau bentuk lain = tidak diketahui → null.
 */
function detikPesan(v: unknown): number | null {
  let n: number | null = null;
  if (typeof v === "number") n = v;
  else if (typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim())) n = Number(v.trim());
  else if (v && typeof v === "object") {
    const o = v as AnyObj;
    if (typeof o.low === "number" && typeof o.high === "number") n = o.high * 2 ** 32 + (o.low >>> 0);
  }
  if (n == null || !Number.isFinite(n) || n <= 0) return null;
  return n > 1e12 ? n / 1000 : n;
}

/**
 * Pembungkus Baileys yang menaruh pesan sebenarnya satu lapis lebih dalam:
 * pesan sementara, sekali-lihat, dan dokumen berketerangan.
 */
const BUNGKUS_PESAN = ["ephemeralMessage", "viewOnceMessage", "viewOnceMessageV2", "documentWithCaptionMessage"];

/**
 * Teks pesan dari bentuk MENTAH Baileys (`message`), dipakai hanya bila
 * `body`/`caption` rapi WAHA tidak ada. Pembungkus dibuka paling banyak empat
 * lapis – pesan sementara yang berisi dokumen berketerangan butuh dua.
 */
function teksPesanMentah(v: unknown): string | null {
  if (!v || typeof v !== "object") return null;
  let m = v as AnyObj;
  for (let i = 0; i < 4; i++) {
    const dalam = BUNGKUS_PESAN.map((k) => (m[k] as AnyObj | undefined)?.message).find(
      (x): x is AnyObj => !!x && typeof x === "object",
    );
    if (!dalam) break;
    m = dalam;
  }
  const anak = (k: string) => (m[k] ?? {}) as AnyObj;
  return (
    str(m.conversation) ??
    str(anak("extendedTextMessage").text) ??
    str(anak("imageMessage").caption) ??
    str(anak("videoMessage").caption) ??
    str(anak("documentMessage").caption) ??
    null
  );
}

/**
 * Jenis pesan yang MEMBAWA berkas. Dipakai sebagai penanda cadangan ketika
 * payload tidak menyetel `hasMedia` maupun `media` — persis yang terjadi pada
 * PDF yang lolos 2026-08-26 sementara stiker di menit yang sama tertangkap.
 *
 * Sengaja lintas-engine: `type` ada di WEBJS maupun NOWEB, jadi penanda ini
 * bekerja tanpa perlu tahu engine mana yang sedang dipakai.
 */
const JENIS_MEDIA = new Set([
  "image",
  "video",
  "audio",
  "voice",
  "ptt",
  "document",
  "sticker",
]);

/**
 * Blok media yang ditaruh di `_data.message.<jenis>Message` alih-alih di
 * `media`.
 *
 * PDF berketerangan datang terbungkus lagi sebagai `documentWithCaptionMessage`
 * — satu lapis lebih dalam. Tidak membacanya berarti berkasnya tidak pernah
 * terlihat sistem sama sekali, bukan sekadar gagal diunduh.
 *
 * `url` DI DALAM blok ini sengaja TIDAK dipakai sebagai `mediaUrl`: itu URL
 * CDN WhatsApp yang isinya terenkripsi dan butuh kunci media untuk dibuka.
 * Memakainya akan menyimpan berkas rusak yang terlihat berhasil.
 */
function blokMediaDalam(p: AnyObj): AnyObj | null {
  const msg = ((p._data as AnyObj)?.message ?? {}) as AnyObj;
  const langsung =
    (msg.documentMessage as AnyObj) ??
    (msg.imageMessage as AnyObj) ??
    (msg.videoMessage as AnyObj) ??
    (msg.audioMessage as AnyObj) ??
    (msg.stickerMessage as AnyObj);
  if (langsung && typeof langsung === "object") return langsung;
  const berketerangan = ((msg.documentWithCaptionMessage as AnyObj)?.message ?? {}) as AnyObj;
  const dalam = berketerangan.documentMessage as AnyObj | undefined;
  return dalam && typeof dalam === "object" ? dalam : null;
}

function isLid(jid: string | null): boolean {
  return !!jid && /@lid$/i.test(jid);
}

/**
 * Nama medan yang membawa PASANGAN bernomor dari sebuah identitas `@lid`.
 *
 * Bukan daftar nama lengkap, melainkan POLA: WAHA menamainya dengan akhiran
 * `Pn` (phone number) atau `Alt` (alternate) — `senderPn`, `participantPn`,
 * `participantAlt`, dan `remoteJidAlt` yang tertangkap di payload asli
 * 2026-08-17. Menambah satu nama per temuan berarti menunggu satu pesan asli
 * per rilis WAHA; polanya bertahan melewati penggantian nama.
 */
const MEDAN_PASANGAN = /(pn|alt)$/i;

/**
 * Nomor telepon pengirim untuk chat ber-identitas `@lid` (DECISIONS 347/350).
 *
 * WhatsApp membawa DUA identitas untuk orang yang sama: `@lid` (privasi) dan
 * JID bernomor. Versi pertama menebak nama medannya dari daftar tetap, dan
 * meleset — payload aslinya memakai **`key.remoteJidAlt`**, medan yang tidak ada
 * di daftar itu dan tidak berada di permukaan payload:
 *
 * ```
 * from=143026840146095@lid
 * key.remoteJid=143026840146095@lid
 * key.remoteJidAlt=6281234757999@s.whatsapp.net
 * ```
 *
 * Sekarang dicari lewat POLA NAMA di seluruh wadah yang mungkin (`payload`,
 * `payload.key`, `payload._data`, `payload._data.key`), bukan daftar nama.
 *
 * Kalau tak satu pun ada, hasilnya null dan pemanggil jatuh ke pemetaan LID
 * yang disetel admin. Yang TIDAK dilakukan: menebak nomor dari LID-nya —
 * angkanya bukan nomor telepon, dan memperlakukannya sebagai nomor akan
 * menautkan pesan ke orang yang salah.
 */
function nomorDariLid(p: AnyObj, data: AnyObj): string | null {
  const key = (p.key ?? data.key ?? {}) as AnyObj;
  const wadah: AnyObj[] = [p, key, data, (data.key ?? {}) as AnyObj];

  const bacaNomor = (v: unknown): string | null => {
    const s = typeof v === "string" ? v : str((v as AnyObj)?._serialized);
    // Nilai yang isinya @lid lagi BUKAN pasangan bernomor — melewatinya penting,
    // karena `remoteJid` dan `remoteJidAlt` duduk bersebelahan.
    if (!s || /@lid$/i.test(s)) return null;
    const nomor = s.replace(/@.*$/, "").replace(/[:_].*$/, "").replace(/[^0-9]/g, "");
    return nomor.length >= 8 ? nomor : null;
  };

  for (const obj of wadah) {
    for (const [k, v] of Object.entries(obj)) {
      if (!MEDAN_PASANGAN.test(k)) continue;
      const nomor = bacaNomor(v);
      if (nomor) return nomor;
    }
  }
  // Bentuk lama yang namanya tidak mengikuti pola.
  return bacaNomor((data.id as AnyObj)?.participant) ?? bacaNomor(key.participant);
}

/**
 * Medan yang BENAR-BENAR ada di payload, untuk diagnosa (DECISIONS 347).
 *
 * Hanya NAMA medan dan nilai yang berbentuk JID — bukan isi pesan. Dipakai saat
 * pengirim ber-@lid dan nomornya tidak ketemu: tanpa ini, menutup celahnya
 * berarti menebak nama medan berulang kali lewat rilis, satu tebakan per hari.
 */
export function medanJidPayload(body: unknown): string {
  const p = ((body as AnyObj)?.payload ?? {}) as AnyObj;
  const data = (p._data ?? {}) as AnyObj;
  const key = (p.key ?? data.key ?? {}) as AnyObj;
  const keluar: string[] = [];
  const pindai = (obj: AnyObj, awalan: string) => {
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v !== "string") continue;
      if (/@(lid|c\.us|s\.whatsapp\.net|g\.us)$/i.test(v) || /^\d{8,}$/.test(v)) {
        keluar.push(`${awalan}${k}=${v}`);
      }
    }
  };
  pindai(p, "");
  pindai(data, "_data.");
  pindai(key, "key.");
  return keluar.join(" ");
}

/** Medan payload yang isinya PESAN — tidak pernah boleh ikut tercatat. */
const MEDAN_ISI = /^(body|caption|text|conversation|content|message|quoted|media|data|base64|thumbnail)/i;

/**
 * Kerangka payload untuk dicatat di log Sistem (DECISIONS 348).
 *
 * User meminta *"log full raw payload"* — tepat sebagai keinginan diagnosa,
 * dan itu memang jalan tercepat menemukan nama medan yang berubah antar engine.
 * Tapi log hit di **Sistem → WhatsApp** dibaca admin lain, dan payload utuh
 * memuat ISI pesan pribadi. Menyalakannya berarti setiap chat pribadi yang
 * gagal diproses ikut terbit di halaman yang bisa dibuka orang lain.
 *
 * Jadi dipisah: payload UTUH ke log server (Railway — akses terbatas), dan
 * KERANGKA-nya ke Sistem. Kerangka menyebut setiap medan beserta TIPE dan
 * panjangnya; nilainya hanya ditulis kalau pendek dan bukan medan isi pesan.
 * Untuk menemukan "chatId ada di mana", itu sama berguna dengan payload utuh.
 */
export function kerangkaPayload(body: unknown, batas = 400): string {
  const p = ((body as AnyObj)?.payload ?? {}) as AnyObj;
  const keluar: string[] = [];
  const pindai = (obj: AnyObj, awalan: string, dalam: number) => {
    for (const [k, v] of Object.entries(obj)) {
      const nama = `${awalan}${k}`;
      if (v && typeof v === "object" && !Array.isArray(v) && dalam < 2) {
        pindai(v as AnyObj, `${nama}.`, dalam + 1);
      } else if (Array.isArray(v)) {
        keluar.push(`${nama}[${v.length}]`);
      } else if (typeof v === "string") {
        // Medan isi pesan: panjangnya saja, tidak pernah isinya.
        keluar.push(MEDAN_ISI.test(k) || v.length > 40 ? `${nama}:str(${v.length})` : `${nama}=${v}`);
      } else if (v !== null && v !== undefined) {
        keluar.push(`${nama}=${String(v)}`);
      }
    }
  };
  pindai(p, "", 0);
  const s = keluar.join(" ");
  return s.length > batas ? `${s.slice(0, batas)}…` : s;
}

/**
 * ID pesan yang DIKUTIP — dibaca defensif seperti medan lain di berkas ini,
 * karena namanya berbeda antar engine WAHA (DECISIONS 376).
 *
 * `stanzaId` adalah nama Baileys/NOWEB; `quotedMsg.id` dan `replyTo.id` dipakai
 * engine berbasis browser. Tidak ada yang dijamin ada — balasan tanpa id kutipan
 * tetap sah, dan penanganannya di `ambilPilihan` sengaja memperlakukan
 * ketiadaan id sebagai "tidak tahu", bukan sebagai "bukan untuk kita".
 */
function bacaBalasanKePesanId(p: AnyObj, data: AnyObj): string | null {
  const pesan = (p.message ?? data.message ?? {}) as AnyObj;
  const konteks = [
    p.contextInfo,
    data.contextInfo,
    (p._data as AnyObj)?.contextInfo,
    (pesan.extendedTextMessage as AnyObj)?.contextInfo,
  ].filter(Boolean) as AnyObj[];
  const kandidat = [
    ...konteks.map((c) => c.stanzaId),
    ...konteks.map((c) => c.stanzaID),
    (p.replyTo as AnyObj)?.id,
    (p.quotedMsg as AnyObj)?.id,
    data.quotedMessageId,
    (p._data as AnyObj)?.quotedStanzaID,
  ];
  for (const v of kandidat) {
    const s = typeof v === "string" ? v : str((v as AnyObj)?._serialized);
    if (s) return s;
  }
  return null;
}

/**
 * JID pemilik pesan yang dibalas (DECISIONS 349) — dinormalkan seperti JID lain
 * supaya bisa dibandingkan langsung dengan identitas MARLIN.
 */
function bacaBalasanKepada(p: AnyObj, data: AnyObj): string | null {
  const pesan = (p.message ?? data.message ?? {}) as AnyObj;
  const konteks = [
    p.contextInfo,
    data.contextInfo,
    (p._data as AnyObj)?.contextInfo,
    (pesan.extendedTextMessage as AnyObj)?.contextInfo,
  ].filter(Boolean) as AnyObj[];
  const kandidat = [
    ...konteks.map((c) => c.participant),
    (p.replyTo as AnyObj)?.participant,
    (p.replyTo as AnyObj)?.author,
    data.quotedParticipant,
    (p._data as AnyObj)?.quotedParticipant,
    (p.quotedMsg as AnyObj)?.author,
  ];
  for (const v of kandidat) {
    const s = typeof v === "string" ? v : str((v as AnyObj)?._serialized);
    const n = normalizeChatId(s);
    if (n) return n;
  }
  return null;
}

/**
 * Kumpulkan JID yang di-mention dari berbagai bentuk payload WAHA.
 *
 * Termasuk `contextInfo.mentionedJid` yang BERSARANG (DECISIONS 349): engine
 * NOWEB menaruh penyebutan di `message.extendedTextMessage.contextInfo`, bukan
 * di permukaan payload. Selama itu tidak dibaca, mention di grup terlihat
 * seperti tidak ada — dan MARLIN diam pada pesan yang jelas memanggilnya.
 */
function bacaMention(p: AnyObj, data: AnyObj): string[] {
  const pesan = (p.message ?? data.message ?? {}) as AnyObj;
  const konteks = [
    p.contextInfo,
    data.contextInfo,
    (pesan.extendedTextMessage as AnyObj)?.contextInfo,
    (pesan.imageMessage as AnyObj)?.contextInfo,
    (pesan.videoMessage as AnyObj)?.contextInfo,
    (pesan.documentMessage as AnyObj)?.contextInfo,
  ].filter(Boolean) as AnyObj[];

  const sumber = [
    p.mentionedIds,
    p.mentionedJidList,
    (p._data as AnyObj)?.mentionedJidList,
    (p._data as AnyObj)?.contextInfo && ((p._data as AnyObj).contextInfo as AnyObj).mentionedJid,
    data.mentionedIds,
    data.mentionedJidList,
    (p.mentions as AnyObj[] | undefined),
    ...konteks.map((c) => c.mentionedJid),
    ...konteks.map((c) => c.mentionedJidList),
  ];
  const keluar = new Set<string>();
  for (const s of sumber) {
    if (!Array.isArray(s)) continue;
    for (const v of s) {
      // Bentuknya bisa string JID, atau objek { id } / { _serialized }.
      const jid =
        typeof v === "string"
          ? v
          : str((v as AnyObj)?._serialized) ??
            str((v as AnyObj)?.id) ??
            str((v as AnyObj)?.jid);
      if (jid) keluar.add(jid.trim());
    }
  }
  return [...keluar];
}
