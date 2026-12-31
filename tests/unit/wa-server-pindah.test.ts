// SERVER WAHA DIPINDAH: PESAN GALAT HARUS MENUNJUK SEBAB YANG BENAR (DECISIONS 826).
//
// Dua jebakan yang muncul justru saat server dipindah:
// 1. Saran galat koneksi selalu menyuruh memakai alamat internal Railway –
//    padahal kalau server sudah keluar dari Railway, alamat internal itulah
//    yang membuatnya gagal.
// 2. Server baru di balik Cloudflare Access (pola mesin Lenovo) membalas
//    halaman login HTML, bukan WAHA. `fetch` mengikuti pengalihannya dan
//    mendapat 200 – lalu `res.json()` gagal dengan galat parse yang tidak
//    menyebut apa pun. Sama untuk unduhan berkas: halaman login tersimpan
//    seolah foto.
import { describe, expect, it } from "vitest";
import { bukanJawabanWaha } from "@/lib/waha/alamat-media";
import { saranGagalSambung } from "@/lib/waha/client";

describe("saran saat server WAHA tidak bisa dihubungi", () => {
  it("alamat internal Railway: sebut bahwa alamat itu basi kalau server sudah dipindah", () => {
    const s = saranGagalSambung("http://waha.railway.internal:3000");
    expect(s).toMatch(/hanya bisa dijangkau dari dalam proyek Railway yang sama/);
    expect(s).toMatch(/sudah dipindah/);
    expect(s).toMatch(/Sistem → WhatsApp/);
  });

  it("alamat publik di luar Railway: TIDAK menyarankan alamat internal Railway", () => {
    const s = saranGagalSambung("https://wa.contoh.id");
    expect(s).not.toMatch(/railway/i);
    expect(s).toMatch(/alamat server WAHA yang sekarang/);
  });

  it("alamat publik Railway: saran private networking tetap ada", () => {
    expect(saranGagalSambung("https://waha-xxxx.up.railway.app")).toMatch(/waha\.railway\.internal/);
  });

  it("localhost / IP privat: sebut bahwa MARLIN tidak berada di mesin yang sama", () => {
    for (const u of ["http://localhost:3000", "http://192.168.1.10:3000", "http://10.0.0.5:3000"]) {
      expect(saranGagalSambung(u)).toMatch(/jaringan lokal/);
    }
  });
});

describe("jawaban yang bukan dari WAHA dikenali", () => {
  it("halaman login Cloudflare Access (sesudah pengalihan)", () => {
    const s = bukanJawabanWaha(
      "https://tim.cloudflareaccess.com/cdn-cgi/access/login/wa.contoh.id?redirect_url=%2Fapi",
      "text/html; charset=utf-8",
    );
    expect(s).toMatch(/Cloudflare Access/);
  });

  it("halaman Access di hostname sendiri (/cdn-cgi/access/)", () => {
    expect(bukanJawabanWaha("https://wa.contoh.id/cdn-cgi/access/login", "text/html")).toMatch(/Cloudflare Access/);
  });

  it("halaman HTML lain untuk panggilan API: bukan WAHA", () => {
    const s = bukanJawabanWaha("https://wa.contoh.id/api/sessions/default", "text/html");
    expect(s).toMatch(/bukan API WAHA/);
  });

  it("halaman galat HTML (502 dari Tunnel saat WAHA mati) tidak disebut alamat salah", () => {
    expect(bukanJawabanWaha("https://wa.contoh.id/api/sessions/default", "text/html", false)).toBeNull();
  });

  it("halaman Access tetap dikenali walau statusnya bukan 2xx", () => {
    expect(bukanJawabanWaha("https://wa.contoh.id/cdn-cgi/access/login", "text/html", false)).toMatch(/Cloudflare Access/);
  });

  it("JSON dari WAHA: lolos", () => {
    expect(bukanJawabanWaha("https://wa.contoh.id/api/sessions/default", "application/json; charset=utf-8")).toBeNull();
  });

  it("berkas media (gambar, PDF, tanpa jenis): lolos", () => {
    expect(bukanJawabanWaha("https://wa.contoh.id/api/files/default/x.jpeg", "image/jpeg")).toBeNull();
    expect(bukanJawabanWaha("https://wa.contoh.id/api/files/default/x.pdf", "application/pdf")).toBeNull();
    expect(bukanJawabanWaha("https://wa.contoh.id/api/files/default/x.bin", null)).toBeNull();
  });

  it("berkas .html yang memang dikirim orang lewat WA tetap lolos di jalur berkas WAHA", () => {
    expect(bukanJawabanWaha("https://wa.contoh.id/api/files/default/surat.html", "text/html")).toBeNull();
  });
});
