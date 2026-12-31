// ALAMAT BERKAS WAHA DIARAHKAN KE SERVER YANG DIKENAL MARLIN (DECISIONS 826).
//
// WAHA menyusun `media.url` dari env `WAHA_BASE_URL` DI SERVER WAHA; kalau
// kosong, jatuh ke `http://localhost:3000` (config.service.ts WAHA). Sesudah
// server WAHA dipindah (2026-12-31), alamat itu bisa menunjuk mesin lama atau
// localhost – dan foto laporan WhatsApp gagal diunduh dengan pesan
// "mungkin sudah kedaluwarsa" yang menyesatkan. Alamat yang dipakai MARLIN
// untuk API (Sistem → WhatsApp) sudah terbukti terjangkau; berkas diambil dari
// sana juga. API key hanya dikirim ke server itu, tidak ke host lain.
import { describe, expect, it } from "vitest";
import { alamatMediaWaha } from "@/lib/waha/alamat-media";

const BASE = "https://waha.contoh.id";

describe("alamat berkas dari WAHA", () => {
  it("localhost (WAHA_BASE_URL kosong) diarahkan ke URL server di Sistem", () => {
    expect(alamatMediaWaha("http://localhost:3000/api/files/default/ABC.jpeg", BASE)).toEqual({
      url: "https://waha.contoh.id/api/files/default/ABC.jpeg",
      kirimKunci: true,
    });
  });

  it("host server lama juga diarahkan ke server baru", () => {
    expect(alamatMediaWaha("https://waha-lama.contoh.id/api/files/default/x.oga", BASE).url).toBe(
      "https://waha.contoh.id/api/files/default/x.oga",
    );
  });

  it("URL server ber-awalan jalur (di balik reverse proxy) dipertahankan", () => {
    expect(
      alamatMediaWaha("http://localhost:3000/api/files/default/x.jpg", "https://contoh.id/waha/").url,
    ).toBe("https://contoh.id/waha/api/files/default/x.jpg");
  });

  it("awalan jalur di sisi WAHA dibuang, diganti awalan dari Sistem", () => {
    expect(alamatMediaWaha("http://10.0.0.5:3000/wa/api/files/s/x.jpg", BASE).url).toBe(
      "https://waha.contoh.id/api/files/s/x.jpg",
    );
  });

  it("query string ikut (mis. tanda tangan berkas)", () => {
    expect(alamatMediaWaha("http://localhost:3000/api/files/s/x.jpg?sig=abc&e=1", BASE).url).toBe(
      "https://waha.contoh.id/api/files/s/x.jpg?sig=abc&e=1",
    );
  });

  it("proksi S3 milik WAHA (/api/s3/...) juga diarahkan", () => {
    expect(alamatMediaWaha("http://localhost:3000/api/s3/ember/kunci/x.jpg", BASE)).toEqual({
      url: "https://waha.contoh.id/api/s3/ember/kunci/x.jpg",
      kirimKunci: true,
    });
  });

  it("sudah di server yang benar: tidak diubah, kunci dikirim", () => {
    const u = "https://waha.contoh.id/api/files/default/x.jpg";
    expect(alamatMediaWaha(u, BASE)).toEqual({ url: u, kirimKunci: true });
  });

  it("URL S3 bertanda tangan di host lain: tidak diubah, API key TIDAK dikirim", () => {
    const u = "https://ember.s3.ap-southeast-1.amazonaws.com/x.jpg?X-Amz-Signature=abc";
    expect(alamatMediaWaha(u, BASE)).toEqual({ url: u, kirimKunci: false });
  });

  it("host lain yang bukan jalur berkas WAHA: API key TIDAK dikirim", () => {
    const u = "https://penyerang.contoh.net/curi";
    expect(alamatMediaWaha(u, BASE)).toEqual({ url: u, kirimKunci: false });
  });

  it("WAHA belum dikonfigurasi: apa adanya, tanpa kunci", () => {
    const u = "http://localhost:3000/api/files/default/x.jpg";
    expect(alamatMediaWaha(u, null)).toEqual({ url: u, kirimKunci: false });
  });

  it("alamat rusak: apa adanya, tanpa kunci", () => {
    expect(alamatMediaWaha("bukan url", BASE)).toEqual({ url: "bukan url", kirimKunci: false });
  });

  it("URL server di Sistem yang rusak tidak membuat alamat berkas ikut rusak", () => {
    const u = "http://localhost:3000/api/files/default/x.jpg";
    expect(alamatMediaWaha(u, "waha tanpa skema")).toEqual({ url: u, kirimKunci: false });
  });
});
