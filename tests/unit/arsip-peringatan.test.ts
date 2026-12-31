// PERINGATAN HANYA UNTUK YANG TIDAK BISA DIBERESKAN SENDIRI.
//
// Permintaan user 2026-09-11: peringatan WhatsApp ber-sakelar, *"dan yang lebih
// penting kamu harus handle jika ada masalah secara otomatis"*. Urutan itu yang
// dipakai — sebagian besar kerusakan sudah ditangani `antrean.ts` dan tidak
// pernah sampai ke lapis ini.
//
// Yang dijaga berkas ini: kapan MARLIN boleh berbunyi, dan kapan ia HARUS DIAM.
// Diam yang salah membuat orang tidak tahu; bunyi yang salah membuat orang
// berhenti membaca — dan pesan yang diabaikan sama saja dengan tidak ada.
import { describe, expect, it } from "vitest";

process.env.APP_ENV ??= "test";
process.env.SESSION_SECRET ??= "test-secret-0123456789abcdef-0123456789abcdef";
process.env.DATABASE_URL ??= "postgresql://marlin:marlin@localhost:5432/marlin_dev";

const { kenaliMasalah, AMBANG_DISK_BYTE, AMBANG_MACET_JAM } = await import(
  "@/lib/arsip-asli/peringatan"
);
type Fakta = Parameters<typeof kenaliMasalah>[0];

const SEHAT: Fakta = {
  aktif: true,
  terkonfigurasi: true,
  menunggu: 0,
  gagalTerus: 0,
  terakhirBerhasil: new Date("2026-09-11T00:00:00Z"),
  galatTerakhir: null,
  sisaBytes: 500 * 1024 ** 3,
  minFreeBytes: null,
};
const KINI = new Date("2026-09-11T01:00:00Z");
const kode = (f: Partial<Fakta>) => kenaliMasalah({ ...SEHAT, ...f }, KINI).map((m) => m.kode);

describe("diam adalah jawaban yang benar", () => {
  it("semuanya sehat: tidak ada peringatan", () => {
    expect(kode({})).toEqual([]);
  });

  it("arsip sengaja DIMATIKAN orang: diam, itu bukan kerusakan", () => {
    expect(kode({ aktif: false, menunggu: 900, gagalTerus: 7 })).toEqual([]);
  });

  it("alamat arsip memang belum diisi: diam juga", () => {
    expect(kode({ terkonfigurasi: false, menunggu: 900 })).toEqual([]);
  });

  it("ada antrean tapi baru saja ada yang berhasil: belum macet", () => {
    expect(kode({ menunggu: 400 })).toEqual([]);
  });

  it("tidak ada yang berhasil lama, TAPI antreannya kosong: tidak apa-apa", () => {
    // Tidak ada yang dikerjakan bukan kemacetan — itu keadaan normal setelah
    // seluruh tunggakan habis.
    expect(kode({ menunggu: 0, terakhirBerhasil: null })).toEqual([]);
  });
});

describe("yang memang harus dibunyikan", () => {
  it("berkas hilang dari arsip = paling gawat, disebut PERTAMA", () => {
    const m = kenaliMasalah(
      { ...SEHAT, galatTerakhir: "buang-r2 a1b2: berkas TIDAK ADA di arsip – tidak dibuang" },
      KINI,
    );
    expect(m[0].kode).toBe("hilang-dari-arsip");
    // Pesannya wajib menenangkan soal yang sudah ditangani sendiri, supaya
    // orang tidak panik menyelamatkan berkas yang sudah aman.
    expect(m[0].teks).toMatch(/ditahan|dikirim ulang/i);
  });

  it("ada antrean & tidak ada yang berhasil melewati ambang: macet", () => {
    const lewat = new Date(KINI.getTime() - (AMBANG_MACET_JAM + 1) * 3_600_000);
    expect(kode({ menunggu: 120, terakhirBerhasil: lewat })).toContain("macet");
  });

  it("belum pernah berhasil sama sekali padahal ada antrean: macet", () => {
    expect(kode({ menunggu: 5, terakhirBerhasil: null })).toContain("macet");
  });

  it("ada yang berhenti dicoba: disebut, beserta bahwa berkasnya masih aman", () => {
    const m = kenaliMasalah({ ...SEHAT, gagalTerus: 3 }, KINI);
    expect(m.map((x) => x.kode)).toContain("berhenti-dicoba");
    expect(m.find((x) => x.kode === "berhenti-dicoba")!.teks).toMatch(/tetap aman di R2/i);
  });

  it("sisa disk di bawah ambang: disebut sebelum arsipnya berhenti menerima", () => {
    expect(kode({ sisaBytes: AMBANG_DISK_BYTE - 1 })).toContain("disk-menipis");
    expect(kode({ sisaBytes: AMBANG_DISK_BYTE + 1 })).not.toContain("disk-menipis");
  });

  it("sisa disk tidak diketahui tidak dianggap penuh", () => {
    // null berarti gateway tidak melaporkannya – menebaknya sebagai 0 akan
    // membunyikan alarm palsu tiap jam.
    expect(kode({ sisaBytes: null })).not.toContain("disk-menipis");
  });
});

// Kejadian 2026-12-31: disk Lenovo tinggal 15 GB (batas gateway 20 GB), setiap
// PUT dijawab 507 selama 138 jam – tapi pesannya menyuruh memeriksa "mesin
// arsip, Tunnel, dan penjadwal", dan sebab tetapnya ditulis sebagai kode mentah
// "PUT arsip gagal (507)". Sebab yang SUDAH diketahui harus disebut apa adanya.
describe("disk penuh disebut apa adanya (DECISIONS 825)", () => {
  const GB = 1024 ** 3;
  const lewat = new Date(KINI.getTime() - 138 * 3_600_000);
  const MACET_507: Partial<Fakta> = {
    menunggu: 1807,
    gagalTerus: 59,
    terakhirBerhasil: lewat,
    galatTerakhir: "8bafb45f: PUT arsip gagal (507)",
    sisaBytes: null,
  };

  it("galat 507: disk penuh disebut PERTAMA, sebelum macet", () => {
    const k = kode(MACET_507);
    expect(k[0]).toBe("disk-penuh");
    expect(k).toContain("macet");
    expect(k).toContain("berhenti-dicoba");
  });

  it("pesan disk penuh menyebut tindakannya dan bahwa berkasnya aman", () => {
    const m = kenaliMasalah({ ...SEHAT, ...MACET_507 }, KINI);
    const t = m.find((x) => x.kode === "disk-penuh")!.teks;
    expect(t).toMatch(/disk mesin arsip.*penuh/i);
    expect(t).toMatch(/aman di R2/i);
    expect(t).toMatch(/kosongkan/i);
  });

  it("macet tidak lagi menyuruh memeriksa Tunnel kalau sebabnya sudah diketahui", () => {
    const m = kenaliMasalah({ ...SEHAT, ...MACET_507 }, KINI);
    const t = m.find((x) => x.kode === "macet")!.teks;
    expect(t).not.toMatch(/Tunnel/);
    expect(t).toMatch(/disk/i);
  });

  it("berhenti dicoba menyebut sebabnya dengan kata, bukan kode mentah", () => {
    const m = kenaliMasalah({ ...SEHAT, ...MACET_507 }, KINI);
    const t = m.find((x) => x.kode === "berhenti-dicoba")!.teks;
    expect(t).not.toMatch(/PUT arsip gagal/);
    expect(t).toMatch(/disk mesin arsip penuh/i);
  });

  it("509 dihitung sama dengan 507", () => {
    expect(kode({ ...MACET_507, galatTerakhir: "ab12cd34: PUT arsip gagal (509)" })).toContain("disk-penuh");
  });

  it("angka 507 di sidik berkas TIDAK dianggap disk penuh", () => {
    expect(kode({ ...MACET_507, galatTerakhir: "a507bc12: PUT arsip gagal (500)" })).not.toContain(
      "disk-penuh",
    );
  });

  it("gateway melaporkan batasnya dan sisa di bawahnya: disk penuh, walau belum ada galat", () => {
    const k = kode({ sisaBytes: 15 * GB, minFreeBytes: 20 * GB });
    expect(k).toContain("disk-penuh");
    // Satu keadaan, satu pesan: penuh sudah mencakup menipis.
    expect(k).not.toContain("disk-menipis");
  });

  it("pesan menyebut sisa dan batasnya kalau gateway melaporkannya", () => {
    const m = kenaliMasalah({ ...SEHAT, sisaBytes: 15 * GB, minFreeBytes: 20 * GB }, KINI);
    const t = m.find((x) => x.kode === "disk-penuh")!.teks;
    expect(t).toContain("15.0 GB");
    expect(t).toContain("20.0 GB");
  });

  it("status lebih baru daripada galat: disk sudah dikosongkan → bukan disk penuh lagi", () => {
    // Galat 507 tertinggal dari putaran lama; gateway sekarang melapor lega.
    // Kalau tetap macet, sebabnya di tempat lain – pesan umum kembali dipakai.
    const k = kode({ ...MACET_507, sisaBytes: 80 * GB, minFreeBytes: 20 * GB });
    expect(k).not.toContain("disk-penuh");
    const m = kenaliMasalah({ ...SEHAT, ...MACET_507, sisaBytes: 80 * GB, minFreeBytes: 20 * GB }, KINI);
    expect(m.find((x) => x.kode === "macet")!.teks).toMatch(/Tunnel/);
  });

  it("peringatan dini memakai batas gateway + cadangan, bukan menunggu ditolak", () => {
    // Dulu ambang MARLIN = 20 GB = batas gateway bawaan: "menipis" baru
    // berbunyi tepat saat arsip mulai menolak, bukan sebelumnya.
    expect(kode({ sisaBytes: 25 * GB, minFreeBytes: 20 * GB })).toContain("disk-menipis");
    expect(kode({ sisaBytes: 35 * GB, minFreeBytes: 20 * GB })).toEqual([]);
  });

  it("batas gateway yang kecil tidak menurunkan ambang di bawah bawaan MARLIN", () => {
    expect(kode({ sisaBytes: AMBANG_DISK_BYTE - 1, minFreeBytes: 1 * GB })).toContain("disk-menipis");
  });
});
