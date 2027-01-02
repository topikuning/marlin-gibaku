/**
 * ALAMAT BERKAS MEDIA WAHA → alamat yang benar-benar bisa dijangkau MARLIN,
 * dan pengenal jawaban yang bukan dari WAHA (DECISIONS 826). MURNI: tanpa DB,
 * tanpa jaringan – sengaja terpisah dari `client.ts` supaya unduhan berkas
 * tidak ikut hilang saat uji me-mock klien WAHA.
 *
 * WAHA menyusun `media.url` di payload webhook dari env `WAHA_BASE_URL` di
 * server WAHA sendiri, dan bila kosong jatuh ke `http://localhost:3000`
 * (`config.service.ts` di repo WAHA). Alamat itu benar bagi server WAHA, belum
 * tentu bagi MARLIN: sesudah server dipindah (2026-12-31) ia bisa menunjuk
 * mesin lama atau localhost, dan setiap foto laporan WhatsApp gagal diunduh.
 *
 * URL server di Sistem → WhatsApp sudah terbukti terjangkau – lewat situ semua
 * panggilan API berjalan. Jadi jalur berkas milik WAHA (`/api/files/…` untuk
 * penyimpanan lokal/PostgreSQL, `/api/s3/…` untuk proksi S3) selalu diambil
 * dari server itu, apa pun host yang ditulis WAHA.
 *
 * API key hanya dikirim ke server itu. Dulu kunci ikut ke host APA PUN yang
 * tertulis di payload – termasuk URL S3 bertanda tangan milik pihak lain.
 */

/** Jalur yang dilayani WAHA sendiri dan butuh `X-Api-Key`. */
const JALUR_BERKAS_WAHA = ["/api/files/", "/api/s3/"];

export type AlamatMedia = { url: string; kirimKunci: boolean };

export function alamatMediaWaha(url: string, baseUrl: string | null): AlamatMedia {
  let media: URL;
  try {
    media = new URL(url);
  } catch {
    return { url, kirimKunci: false };
  }
  let base: URL | null = null;
  if (baseUrl) {
    try {
      base = new URL(baseUrl);
    } catch {
      base = null;
    }
  }
  if (!base) return { url, kirimKunci: false };

  const jalur = media.pathname;
  const awal = JALUR_BERKAS_WAHA.map((j) => jalur.indexOf(j)).filter((i) => i >= 0);
  if (awal.length > 0) {
    const ekor = jalur.slice(Math.min(...awal)) + media.search;
    const akar = base.toString().replace(/\/+$/, "");
    return { url: akar + ekor, kirimKunci: true };
  }
  return { url, kirimKunci: media.origin === base.origin };
}

/** Jalur yang memang menyajikan BERKAS (jenis apa pun, termasuk .html kiriman orang). */
const JALUR_BERKAS = /\/api\/(files|s3)\//;

/**
 * Jawaban ini datang dari WAHA, atau dari sesuatu di depannya? MURNI.
 * Null = tampak dari WAHA; teks = sebabnya, untuk orang (DECISIONS 826).
 *
 * Server di balik Cloudflare Access membalas halaman login. `fetch`
 * mengikuti pengalihannya dan mendapat 200, sehingga yang gagal kemudian
 * `res.json()` dengan galat parse tanpa keterangan – atau, untuk unduhan,
 * halaman login itu tersimpan sebagai foto. API WAHA selalu menjawab JSON;
 * hanya jalur berkas yang boleh berisi HTML.
 */
export function bukanJawabanWaha(urlAkhir: string, contentType: string | null, berhasil = true): string | null {
  let u: URL | null = null;
  try {
    u = new URL(urlAkhir);
  } catch {
    u = null;
  }
  if (u && (u.hostname.toLowerCase().endsWith(".cloudflareaccess.com") || u.pathname.startsWith("/cdn-cgi/access/"))) {
    return (
      "Yang menjawab adalah halaman login Cloudflare Access, bukan WAHA. MARLIN tidak bisa login lewat halaman itu. " +
      "Buka jalur /api server WAHA dari Access (aturan Bypass atau Service Auth), lalu coba lagi."
    );
  }
  // Halaman galat HTML (mis. 502 dari Tunnel saat WAHA mati) bukan tanda
  // alamat salah: biarkan jalur galat biasa yang menyebut kodenya.
  const jenis = (contentType ?? "").toLowerCase();
  if (berhasil && jenis.includes("text/html") && !(u && JALUR_BERKAS.test(u.pathname))) {
    return (
      "Yang menjawab di alamat itu bukan API WAHA, melainkan halaman web. " +
      "Periksa URL server di Sistem → WhatsApp – mungkin masih alamat lama atau mengarah ke aplikasi lain."
    );
  }
  return null;
}

function jalurBerkasWaha(url: string): boolean {
  try {
    return JALUR_BERKAS.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

/**
 * Kalimat untuk unduhan berkas yang ditolak server (DECISIONS 831). MURNI.
 *
 * 401/403 dari server WAHA berarti API key, bukan alamat kedaluwarsa. Dulu
 * semua penolakan disebut "mungkin sudah kedaluwarsa", sehingga API key yang
 * salah – atau yang tidak bisa dibuka karena kunci enkripsi berganti –
 * menyuruh admin mencari di tempat yang salah.
 *
 * Kalimat API key sengaja TIDAK diawali "Server berkas menolak": awalan itu
 * yang diteruskan `lapor.ts` ke orang lapangan lewat WhatsApp, sedangkan
 * urusan API key hanya bisa diselesaikan admin.
 */
export function sebabUnduhDitolak(
  status: number,
  o: { url: string; kirimKunci: boolean; adaPengaturan: boolean },
): string {
  if (status === 401 || status === 403) {
    if (o.kirimKunci) {
      return `Server WAHA menolak API key (${status}). Samakan API key di Sistem → WhatsApp dengan API key di server WAHA.`;
    }
    if (!o.adaPengaturan && jalurBerkasWaha(o.url)) {
      return (
        `Server WAHA meminta API key (${status}), tapi pengaturan di Sistem → WhatsApp belum lengkap atau ` +
        "API key-nya tidak bisa dibuka. Simpan ulang URL server dan API key di sana."
      );
    }
  }
  return `Server berkas menolak (${status}). Alamat berkas dari WAHA hanya berlaku sebentar, jadi mungkin sudah kedaluwarsa.`;
}
