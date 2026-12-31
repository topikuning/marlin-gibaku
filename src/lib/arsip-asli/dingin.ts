import "server-only";
import { createHash, createHmac } from "node:crypto";
import { env } from "@/lib/env";

/**
 * KLIEN ARSIP DINGIN — mesin sendiri di balik Cloudflare Access.
 *
 * Yang disimpan di sana hanya BERKAS ASLI foto: byte apa adanya dari kamera,
 * besar, dan nyaris tidak pernah dibuka. Foto ber-cap yang dilihat orang
 * sehari-hari tetap di R2 dan tidak pernah lewat sini.
 *
 * ### Kenapa modul ini kecil sekali
 *
 * Rancangan awal (disusun ChatGPT, 2026-09-09) menaruh Railway Volume sebagai
 * persinggahan: unggahan menulis ke disk, pekerja latar memindahkannya ke sini,
 * dan kalau disknya penuh ada jalur darurat balik ke R2. Itu menambah empat
 * masalah yang tidak perlu ada — disk penuh, izin berkas, urutan resolusi path
 * yang harus sama antara aplikasi dan skrip shell, dan satu jendela waktu
 * ketika satu-satunya salinan ada di disk yang tidak dibackup.
 *
 * Padahal persinggahannya sudah ada: R2. Berkas asli memang SUDAH ditulis ke
 * sana sejak dulu. Jadi jalur unggah tidak disentuh sama sekali; yang
 * ditambahkan cuma pemindahan di belakang layar. Tiga dari lima keadaan di
 * rancangan awal lenyap bersama Volume-nya.
 *
 * ### Empat header, dan alasannya masing-masing
 *
 * - `CF-Access-Client-Id` / `CF-Access-Client-Secret` — melewati Cloudflare
 *   Access. Tanpa ini permintaan tidak pernah sampai ke mesinnya, ia dibalas
 *   halaman login oleh Cloudflare. Opsional: kalau mesinnya tidak di balik
 *   Access, kosongkan saja.
 * - `Authorization: Bearer` — otentikasi ke aplikasi penyimpannya sendiri.
 *   Terpisah dari Access, karena Access menjaga pintu gedung sedangkan ini
 *   menjaga pintu kamar.
 * - `X-Content-SHA256` — sidik jari isi. Penerima bisa menolak berkas yang
 *   berubah di jalan tanpa perlu membaca ulang seluruhnya.
 */

/** Sekali kirim/terima paling lama semenit setengah — uplink rumah, bukan pusat data. */
const BATAS_WAKTU_MS = 90_000;

export type SetelanDingin = { url: string; token: string; cfId?: string; cfSecret?: string };

/** `null` = arsip dingin belum dikonfigurasi; pemanggil harus diam, bukan gagal. */
export function setelanDingin(): SetelanDingin | null {
  const url = env.ORIGINAL_ARCHIVE_URL?.replace(/\/+$/, "");
  const token = env.ORIGINAL_ARCHIVE_TOKEN;
  if (!url || !token) return null;
  /*
   * TLS wajib, kecuali ke mesin sendiri.
   *
   * Yang dikirim ke sana bukan cuma foto: tiap permintaan membawa token
   * pembawa dan sepasang rahasia Cloudflare Access di headernya. Lewat HTTP
   * biasa, ketiganya terbaca siapa pun di jalan — dan salah ketik "http" di
   * satu variabel lingkungan tidak boleh sediam itu akibatnya.
   *
   * localhost dikecualikan supaya uji integrasi bisa menjalankan arsip tiruan
   * tanpa mengurus sertifikat. Di luar mesin sendiri, tidak ada pengecualian.
   */
  const keMesinSendiri = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(url);
  if (!url.startsWith("https://") && !keMesinSendiri) {
    throw new Error("ORIGINAL_ARCHIVE_URL wajib https – token tidak boleh lewat jalur terbuka");
  }
  return {
    url,
    token,
    cfId: env.ORIGINAL_ARCHIVE_CF_CLIENT_ID || undefined,
    cfSecret: env.ORIGINAL_ARCHIVE_CF_CLIENT_SECRET || undefined,
  };
}

/**
 * Kunci logis → jalur URL.
 *
 * ### Bentuknya mengikuti gateway yang SUDAH BERJALAN, bukan sebaliknya
 *
 * Uji sambungan pertama (2026-09-10) dijawab 404 di langkah PUT. Sebabnya bukan
 * Cloudflare: di mesin itu sudah berjalan `marlin-original-storage`, gateway
 * susunan ChatGPT yang dipasang user lebih dulu, dan dialeknya berbeda —
 * `/v1/objects/<kunci ter-base64url>`, bukan `/photos/...` apa adanya.
 *
 * Yang menyesuaikan MARLIN, dan itu bukan kompromi melainkan aturan tetap
 * (DECISIONS 203, ketetapan user 2026-08): yang sudah berjalan di lapangan tidak
 * dibongkar demi kerapian sistem. Gateway itu sudah lolos round-trip test di
 * mesinnya, sudah di balik Cloudflare Access, dan sudah punya batas ukuran objek
 * serta ambang sisa disk. Menyuruhnya diganti berarti membuang semua itu untuk
 * mendapatkan hal yang sama.
 *
 * ### Yang tetap dipertahankan: pemeriksaan bentuk kunci
 *
 * `originalKey` selalu dibuat sendiri oleh MARLIN
 * (`photos/{slug}/{tanggal}/{uuid}.asli.jpg`), jadi secara teori tidak mungkin
 * jahat. "Secara teori" bukan alasan yang cukup: satu impor data lama atau satu
 * kolom yang diedit tangan sudah cukup membuat `../` menyelinap. Base64url
 * memang sudah menutup jalur direktori dengan sendirinya — tapi pemeriksaan ini
 * menangkap hal lain yang lebih sering terjadi: kunci yang KACAU (kosong, salah
 * kolom, sisa migrasi) tertangkap di sini, bukan tersimpan diam-diam di arsip
 * permanen dengan nama yang tak seorang pun bisa telusuri.
 */
const BENTUK_KUNCI = /^photos\/[A-Za-z0-9._-]+\/[0-9-]+\/[A-Za-z0-9._-]+$/;

/** Kunci ini boleh dipakai apa adanya di gateway arsip? */
export function bentukKunciSah(kunci: string): boolean {
  return BENTUK_KUNCI.test(kunci) && !kunci.includes("..");
}

export function jalurDingin(kunci: string): string {
  if (!bentukKunciSah(kunci)) {
    throw new Error(`Kunci arsip tidak berbentuk sah: ${kunci.slice(0, 80)}`);
  }
  // base64url TANPA padding – sama dengan `base64 -w0 | tr '+/' '-_' | tr -d '='`
  // di panduan pemasangan gateway-nya.
  return `v1/objects/${Buffer.from(kunci, "utf8").toString("base64url")}`;
}

/** Jalur pemeriksaan kesehatan gateway – tanpa token, dipakai mengenali lawan bicara. */
export const JALUR_SEHAT = "health";

/** Awalan jalur unduh publik bertanda tangan – SAMA dengan `AWALAN_UNDUH` di arsip-dingin/server.mjs. */
export const AWALAN_UNDUH = "v1/unduh/";

/** Masa berlaku link unduh langsung paling lama – gateway menolak yang lebih panjang. */
export const UNDUH_MAKS_DETIK = 2 * 86_400;

export type UnduhLangsung = {
  /** Content-Type yang dikirim Lenovo. */
  jenis: string;
  /** Content-Disposition utuh (inline/attachment + nama) – diputuskan MARLIN, bukan gateway. */
  disposisi: string;
  /** Nama tampilan sebagai ruas terakhir alamat – penampil PDF menamai dari situ (DECISIONS 676). */
  nama: string;
  /** Detik Unix. */
  kedaluwarsa: number;
};

/**
 * Pesan yang ditandatangani – SAMA PERSIS dengan `pesanUnduh` di server.mjs.
 * Nama di ruas alamat sengaja TIDAK ikut: ia hiasan; nama di header datang dari
 * `disposisi` yang ikut ditandatangani.
 */
function pesanUnduh(b64: string, e: string, j: string, d: string): string {
  return `unduh|${b64}|${e}|${j}|${d}`;
}

/**
 * LINK UNDUH LANGSUNG KE LENOVO, SEPERTI PRESIGN R2 (DECISIONS 768).
 *
 * Peramban mengambil isinya langsung dari Lenovo, tidak lewat MARLIN di
 * Railway: tidak ada egress Railway dan tidak ada berkas yang dimuat utuh ke
 * memori MARLIN. Link yang dilihat orang TETAP alamat MARLIN
 * (`/api/berkas/<token>`, `/api/foto/<token>`); MARLIN yang memeriksa token
 * lalu mengalihkan ke sini.
 *
 * Kuncinya token gateway yang sudah ada (`ORIGINAL_ARCHIVE_TOKEN` =
 * `ARSIP_TOKEN`), tidak menambah rahasia baru. Tanda tangan HMAC tidak
 * membocorkan tokennya.
 */
export function alamatUnduhLangsung(s: SetelanDingin, kunci: string, u: UnduhLangsung): string {
  if (!bentukKunciSah(kunci)) throw new Error(`Kunci arsip tidak berbentuk sah: ${kunci.slice(0, 80)}`);
  const b64 = Buffer.from(kunci, "utf8").toString("base64url");
  const e = String(Math.floor(u.kedaluwarsa));
  const j = Buffer.from(u.jenis, "utf8").toString("base64url");
  const d = Buffer.from(u.disposisi, "utf8").toString("base64url");
  const sig = createHmac("sha256", s.token).update(pesanUnduh(b64, e, j, d)).digest("base64url");
  const nama = encodeURIComponent(u.nama || "berkas");
  return `${s.url}/${AWALAN_UNDUH}${b64}/${nama}?e=${e}&j=${j}&d=${d}&s=${sig}`;
}

/**
 * Header Cloudflare Access — dibangun di SATU tempat, dipakai semua jalur keluar.
 *
 * Access menjaga SELURUH hostname, bukan hanya jalur objeknya. Uji sambungan
 * 2026-09-10 membuktikannya dengan cara yang mahal: pemeriksaan `/health`
 * dikirim polos karena jalur itu "tidak butuh token", dan yang kembali adalah
 * halaman login Cloudflare — terbaca sebagai "yang menjawab bukan gateway
 * arsip", padahal gateway-nya sehat dan setelannya sudah benar. Yang tidak
 * butuh token adalah gateway-nya; Access tetap menuntut kartu di pintu gedung.
 */
function kepalaAccess(s: SetelanDingin): Record<string, string> {
  if (!s.cfId || !s.cfSecret) return {};
  return { "CF-Access-Client-Id": s.cfId, "CF-Access-Client-Secret": s.cfSecret };
}

function kepala(s: SetelanDingin, tambahan: Record<string, string> = {}): HeadersInit {
  return { Authorization: `Bearer ${s.token}`, ...kepalaAccess(s), ...tambahan };
}

/**
 * Satu-satunya pintu keluar ke arsip dingin — dan itu disengaja.
 *
 * Header otentikasi dipasang DI SINI, bukan di tiap pemanggil. Versi pertama
 * menyerahkannya ke pemanggil dan langsung terbukti rapuh: `HEAD` lupa
 * membawanya, sehingga pemeriksaan "sudah ada belum" akan dijawab halaman login
 * Cloudflare, terbaca sebagai galat, dan berkas yang sudah aman di sana akan
 * dikirim ulang berkali-kali. Kalau otentikasi bisa lupa dipasang, suatu saat
 * ia akan lupa dipasang.
 */
async function minta(
  s: SetelanDingin,
  kunci: string,
  init: RequestInit & { tambahanKepala?: Record<string, string> },
): Promise<Response> {
  const { tambahanKepala, ...sisa } = init;
  return fetch(`${s.url}/${jalurDingin(kunci)}`, {
    ...sisa,
    headers: kepala(s, tambahanKepala),
    signal: AbortSignal.timeout(BATAS_WAKTU_MS),
    cache: "no-store",
  });
}

/**
 * Ketuk pintu: gateway-nya hidup dan mengenali dirinya?
 *
 * SENGAJA tanpa `Authorization` — itulah yang diuji. Kalau jalur ini dijawab
 * benar tanpa bearer, berarti yang di seberang memang gateway arsip dan
 * lapisan Access sudah dilewati; tinggal token aplikasinya yang perlu dibuktikan
 * di langkah-langkah berikutnya. Header Access tetap dibawa, karena tanpa itu
 * yang menjawab bukan gateway melainkan halaman login.
 */
export async function sehatDingin(s: SetelanDingin): Promise<Response> {
  return fetch(`${s.url}/${JALUR_SEHAT}`, {
    headers: kepalaAccess(s),
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
}

export type KeadaanDingin =
  | { ada: false }
  | { ada: true; bytes: number | null; sha256: string | null };

/** Sudah ada di sana? Beserta sidik jari & ukurannya bila penerima menyebutkannya. */
export async function periksaDingin(s: SetelanDingin, kunci: string): Promise<KeadaanDingin> {
  const res = await minta(s, kunci, { method: "HEAD" });
  if (res.status === 404) return { ada: false };
  if (!res.ok) throw new Error(`HEAD arsip gagal (${res.status})`);
  const panjang = res.headers.get("content-length");
  return {
    ada: true,
    bytes: panjang ? Number(panjang) : null,
    sha256: res.headers.get("x-content-sha256")?.toLowerCase() ?? null,
  };
}

export async function kirimDingin(s: SetelanDingin, kunci: string, isi: Buffer): Promise<void> {
  const sha = createHash("sha256").update(isi).digest("hex");
  const res = await minta(s, kunci, {
    method: "PUT",
    body: new Uint8Array(isi),
    tambahanKepala: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(isi.length),
      "X-Content-SHA256": sha,
    },
  });
  if (!res.ok) throw new Error(`PUT arsip gagal (${res.status})`);
}

/**
 * `minFreeBytes` = batas sisa disk yang ditegakkan GATEWAY-nya sendiri: di
 * bawahnya setiap PUT dijawab 507. Dibaca supaya peringatan memakai angka yang
 * benar-benar berlaku di mesin itu, bukan tebakan MARLIN (DECISIONS 825).
 */
export type StatusDingin = {
  freeBytes: number | null;
  totalBytes: number | null;
  minFreeBytes: number | null;
};

/**
 * Sisa ruang di mesin arsip, dibaca dari mesin itu sendiri.
 *
 * Bukan hiasan: arsip yang disknya hampir penuh akan berhenti menerima, dan
 * satu-satunya cara mengetahuinya sebelum kejadian adalah bertanya. Nilai yang
 * tidak dilaporkan gateway dikembalikan `null` — jangan pernah ditebak jadi 0,
 * karena 0 di layar terbaca "penuh".
 */
export async function statusDingin(s: SetelanDingin): Promise<StatusDingin> {
  const res = await fetch(`${s.url}/v1/status`, {
    headers: kepala(s),
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`status arsip gagal (${res.status})`);
  return bacaStatusDingin(await res.json());
}

/**
 * Badan `/v1/status` → angka byte. MURNI, supaya bisa diuji tanpa jaringan.
 *
 * Angka boleh datang sebagai `number` ATAU teks berisi digit saja. Gateway
 * produksi (`marlin-original-storage`) mengirim teks – byte disk bisa melewati
 * 2^53 – dan versi pertama fungsi ini hanya menerima `number`, sehingga sisa
 * disk selalu terbaca "tidak diketahui" dan peringatan disk tidak pernah bisa
 * berbunyi. Ketahuan saat disk Lenovo tinggal 15 GB berhari-hari tanpa satu
 * peringatan pun (DECISIONS 825).
 */
export function bacaStatusDingin(j: unknown): StatusDingin {
  const o = j && typeof j === "object" ? (j as Record<string, unknown>) : {};
  const angka = (v: unknown): number | null => {
    if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? v : null;
    if (typeof v === "string" && /^\d+$/.test(v.trim())) return Number(v.trim());
    return null;
  };
  return {
    freeBytes: angka(o.freeBytes),
    totalBytes: angka(o.totalBytes),
    minFreeBytes: angka(o.minFreeBytes),
  };
}

export async function ambilDingin(s: SetelanDingin, kunci: string): Promise<Buffer> {
  const res = await minta(s, kunci, { method: "GET" });
  if (!res.ok) throw new Error(`GET arsip gagal (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * @param sha256 sidik jari isi yang DIHARAPKAN ada di sana.
 *
 * Gateway-nya menuntutnya lewat `X-Delete-SHA256`, dan tuntutan itu masuk akal:
 * penghapusan adalah satu-satunya operasi yang tidak bisa dibatalkan, jadi
 * penghapus wajib menunjukkan ia tahu persis apa yang dihapusnya. Kalau tidak
 * diketahui, header-nya tidak dikirim — biar gateway yang memutuskan, bukan kita
 * yang mengarang nilainya.
 */
export async function hapusDingin(s: SetelanDingin, kunci: string, sha256?: string): Promise<void> {
  const res = await minta(s, kunci, {
    method: "DELETE",
    tambahanKepala: sha256 ? { "X-Delete-SHA256": sha256 } : undefined,
  });
  // 404 = memang sudah tidak ada; itu hasil yang diinginkan, bukan kegagalan.
  if (!res.ok && res.status !== 404) throw new Error(`DELETE arsip gagal (${res.status})`);
}
