import { describe, expect, it } from "vitest";
import { progresKawalPaket, weightedRealizedPct, type LokasiKawalPaket } from "@/lib/progress-calc";
import { bandingkanProgres } from "@/lib/kawal/compare";
import { ringkasKawalPaket } from "@/lib/kawal/paket-teks";

/**
 * Progres Kawal per paket (DECISIONS 817): ditimbang RAB aktif lokasi, bobot
 * yang sama dengan progres agregat MARLIN. Angka di sini dihitung tangan.
 */

const jt = (n: number) => BigInt(n) * 1_000_000n;
const tgl = (s: string) => new Date(`${s}T00:00:00Z`);

function lokasi(
  gt: number,
  realized: number,
  kawal: { pct: number | null; minggu: number | null; berubah?: string } | null,
): LokasiKawalPaket {
  return {
    grandTotal: jt(gt),
    realizedValue: jt(realized),
    kawal: kawal ? { pct: kawal.pct, minggu: kawal.minggu, berubah: tgl(kawal.berubah ?? "2026-12-01") } : null,
  };
}

describe("progresKawalPaket", () => {
  it("menimbang angka Kawal dengan RAB aktif, MARLIN dari lokasi yang sama", () => {
    // L1: RAB 100 jt, MARLIN 40 jt (40%), Kawal 30%
    // L2: RAB 300 jt, MARLIN 60 jt (20%), Kawal 25%
    // Kawal = (100×30 + 300×25) / 400 = 10.500 / 400 = 26,25%
    // MARLIN = (40 + 60) / 400 = 25%
    const h = progresKawalPaket([
      lokasi(100, 40, { pct: 30, minggu: 5 }),
      lokasi(300, 60, { pct: 25, minggu: 3 }),
    ]);
    expect(h.kawalPct).toBeCloseTo(26.25, 10);
    expect(h.marlinPct).toBeCloseTo(25, 10);
    expect(h.lokasiIkut).toBe(2);
    expect(h.mingguTerjauh).toBe(5);
    expect(h.lokasiBelumMulai).toBe(0);
  });

  it("bobotnya RAB, bukan rata-rata biasa", () => {
    // Rata-rata biasa (30 + 25) / 2 = 27,5 – yang benar 26,25.
    const h = progresKawalPaket([
      lokasi(100, 0, { pct: 30, minggu: 1 }),
      lokasi(300, 0, { pct: 25, minggu: 1 }),
    ]);
    expect(h.kawalPct).not.toBeCloseTo(27.5, 5);
    expect(h.kawalPct).toBeCloseTo(26.25, 10);
  });

  it("tiap lokasi jatuh ke tepat satu golongan; yang keluar tidak menggeser kedua angka", () => {
    const h = progresKawalPaket([
      lokasi(100, 40, { pct: 30, minggu: 5 }), // ikut
      lokasi(300, 60, { pct: 25, minggu: 3 }), // ikut
      lokasi(0, 0, { pct: 90, minggu: 9 }), // tanpa RAB aktif – Kawal 90% tidak boleh ikut
      lokasi(200, 200, null), // belum berpasangan – MARLIN 100% tidak boleh ikut
      lokasi(500, 100, { pct: null, minggu: 4 }), // berpasangan, tanpa angka Kawal
    ]);
    expect(h.kawalPct).toBeCloseTo(26.25, 10);
    expect(h.marlinPct).toBeCloseTo(25, 10);
    expect(h.lokasiIkut).toBe(2);
    expect(h.lokasiTanpaRab).toBe(1);
    expect(h.lokasiBelumBerpasangan).toBe(1);
    expect(h.lokasiTanpaAngkaKawal).toBe(1);
    expect(h.lokasiIkut + h.lokasiTanpaRab + h.lokasiBelumBerpasangan + h.lokasiTanpaAngkaKawal).toBe(5);
    expect(h.mingguTerjauh).toBe(5); // minggu 9 milik lokasi tanpa RAB tidak dihitung
  });

  it("tanpa lokasi yang ikut: kedua angka null, bukan nol", () => {
    const h = progresKawalPaket([lokasi(100, 10, null), lokasi(0, 0, { pct: 50, minggu: 2 })]);
    expect(h.kawalPct).toBeNull();
    expect(h.marlinPct).toBeNull();
    expect(h.lokasiIkut).toBe(0);
    expect(h.mingguTerjauh).toBeNull();
    expect(h.berubahTertua).toBeNull();
    expect(progresKawalPaket([]).kawalPct).toBeNull();
  });

  it("lokasi yang belum mulai menurut Kawal tetap ikut dan disebut", () => {
    // RAB 100 jt Kawal 40% (minggu 6) + RAB 100 jt Kawal 0% (minggu 0) + RAB 200 jt Kawal 0% (minggu tak diketahui)
    // Kawal = (100×40) / 400 = 10%
    const h = progresKawalPaket([
      lokasi(100, 30, { pct: 40, minggu: 6, berubah: "2026-12-05" }),
      lokasi(100, 0, { pct: 0, minggu: 0, berubah: "2026-11-20" }),
      lokasi(200, 0, { pct: 0, minggu: null, berubah: "2026-12-07" }),
    ]);
    expect(h.kawalPct).toBeCloseTo(10, 10);
    expect(h.marlinPct).toBeCloseTo(7.5, 10);
    expect(h.lokasiBelumMulai).toBe(2);
    expect(h.mingguTerjauh).toBe(6);
    expect(h.berubahTertua).toEqual(tgl("2026-11-20"));
  });

  it("angka Kawal dipakai apa adanya, tidak dijepit ke 100", () => {
    // (100×102 + 100×98) / 200 = 100
    const h = progresKawalPaket([lokasi(100, 100, { pct: 102, minggu: 20 }), lokasi(100, 90, { pct: 98, minggu: 20 })]);
    expect(h.kawalPct).toBeCloseTo(100, 10);
  });

  it("semua lokasi berpasangan dan ber-RAB: MARLIN-nya sama dengan progres agregat paket", () => {
    const daftar = [
      lokasi(120, 30, { pct: 20, minggu: 4 }),
      lokasi(80, 50, { pct: 70, minggu: 8 }),
      lokasi(250, 125, { pct: 45, minggu: 6 }),
    ];
    const h = progresKawalPaket(daftar);
    expect(h.marlinPct).toBe(weightedRealizedPct(daftar));
  });

  it("selisih paket dinilai dengan ambang lokasi; pagar minggu-0 memakai minggu terjauh", () => {
    const jalan = progresKawalPaket([
      lokasi(100, 40, { pct: 30, minggu: 5 }),
      lokasi(300, 60, { pct: 25, minggu: 3 }),
    ]);
    const b = bandingkanProgres(jalan.marlinPct, jalan.kawalPct, jalan.mingguTerjauh);
    expect(b.selisihPp).toBe(-1.25); // 25 − 26,25
    expect(b.arah).toBe("kawal_lebih_tinggi");
    expect(b.tingkat).toBe("wajar");

    const belum = progresKawalPaket([lokasi(100, 0, { pct: 0, minggu: 0 }), lokasi(100, 5, { pct: 0, minggu: 0 })]);
    expect(bandingkanProgres(belum.marlinPct, belum.kawalPct, belum.mingguTerjauh).tingkat).toBe("tidak_dinilai");
  });
});

describe("ringkasKawalPaket – kalimat sel & tooltip", () => {
  const utuh = { lokasiTersembunyi: 0, lokasiTotal: 4 };
  const dari = (daftar: LokasiKawalPaket[]) => ({ ...progresKawalPaket(daftar), lokasiDihitung: daftar.length });

  it("angka sebagian mengaku sebagian di teks sel; selisih & pembandingnya di tooltip", () => {
    const k = dari([
      lokasi(100, 40, { pct: 30, minggu: 5 }),
      lokasi(300, 60, { pct: 25, minggu: 3 }),
      lokasi(200, 200, null),
      lokasi(0, 0, null),
    ]);
    const r = ringkasKawalPaket(k, utuh);
    expect(r.teks).toBe("26,3% · 2 dari 4 lokasi");
    expect(r.samaDenganAgregat).toBe(false);
    expect(r.catatan).toContain("MARLIN di lokasi yang sama 25,0%, selisih −1,25 pp");
    expect(r.catatan).toContain("1 lokasi belum berpasangan dengan Kawal");
    expect(r.catatan).toContain("1 lokasi belum punya RAB aktif");
  });

  it("semua lokasi ber-RAB ikut: teksnya angka saja, pembandingnya progres agregat", () => {
    const k = dari([lokasi(100, 40, { pct: 30, minggu: 5 }), lokasi(300, 60, { pct: 25, minggu: 3 })]);
    const r = ringkasKawalPaket(k, { lokasiTersembunyi: 0, lokasiTotal: 2 });
    expect(r.teks).toBe("26,3%");
    expect(r.samaDenganAgregat).toBe(true);
    expect(r.catatan).toContain("Progres agregat MARLIN 25,0%");
  });

  it("penugasan sebagian: disebut di sel dan tooltip", () => {
    const k = dari([lokasi(100, 40, { pct: 30, minggu: 5 })]);
    const r = ringkasKawalPaket(k, { lokasiTersembunyi: 3, lokasiTotal: 4 });
    expect(r.teks).toBe("30,0% · 1 dari 4 lokasi paket");
    expect(r.catatan).toContain("BUKAN progres seluruh paket");
  });

  it("tanpa angka: sebabnya, bukan nol", () => {
    expect(ringkasKawalPaket(dari([]), { lokasiTersembunyi: 0, lokasiTotal: 0 }).teks).toBe("belum ada lokasi");
    expect(ringkasKawalPaket(dari([lokasi(100, 0, null)]), utuh).teks).toBe("belum berpasangan");
    expect(ringkasKawalPaket(dari([lokasi(0, 0, { pct: 10, minggu: 1 })]), utuh).teks).toBe("belum ada RAB aktif");
    expect(ringkasKawalPaket(dari([lokasi(100, 0, { pct: null, minggu: 2 })]), utuh).teks).toBe("belum ada angka Kawal");
    expect(ringkasKawalPaket(dari([]), { lokasiTersembunyi: 4, lokasiTotal: 4 }).teks).toBe("lokasi di luar penugasan Anda");
  });
});
