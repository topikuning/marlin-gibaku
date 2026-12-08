import { describe, expect, it } from "vitest";
import { progresSebelumSesudah, realizedPctFromItems } from "@/lib/progress-calc";
import { pratinjauProgres, type BahanProgres } from "@/lib/daily-report/rekap-matriks/progres";
import { susunRencana, type MasukanRencana } from "@/lib/daily-report/rekap-matriks/rencana";
import type { SelMarlin } from "@/lib/daily-report/rekap-matriks/jenis";

/**
 * PRATINJAU PROGRES impor rekap harian (DECISIONS 815). Permintaan user
 * 2026-12-08: *"aku butuh kamu memberikan preview ketika data itu
 * diimplementasi bobot/progressnya jadi berapa"*.
 */

describe("progresSebelumSesudah – rumus", () => {
  // A: kontrak 100, bobot 60, terhitung 25 → 15. B: kontrak 50, bobot 40, terhitung 10 → 8.
  const item = {
    A: { volK: 100, bobot: 60, volTerhitung: 25 },
    B: { volK: 50, bobot: 40, volTerhitung: 10 },
  };

  it("sebelum = realizedPctFromItems atas volume terhitung; sesudah = rumus yang sama atas volume yang digeser", () => {
    const r = progresSebelumSesudah(
      item,
      [
        { lineageKey: "A", sebelum: 0, sesudah: 25 }, // A: 25 → 50 = 50% × 60 = 30
        { lineageKey: "B", sebelum: 10, sesudah: 0 }, // B: 10 → 0 = 0
      ],
      40,
    );
    expect(r.sebelumPct).toBeCloseTo(23, 10);
    expect(r.sebelumPct).toBe(realizedPctFromItems([{ volK: 100, volSd: 25, bobot: 60 }, { volK: 50, volSd: 10, bobot: 40 }]));
    expect(r.sesudahPct).toBeCloseTo(30, 10);
    expect(r.selisihPct).toBeCloseTo(7, 10);
    expect(r.rencanaPct).toBe(40);
    expect(r.deviasiSebelum).toBeCloseTo(-17, 10);
    expect(r.deviasiSesudah).toBeCloseTo(-10, 10);
    expect(r.item.A).toMatchObject({ bobot: 60, volSebelum: 25, volSesudah: 50, prestasiSebelum: 25, prestasiSesudah: 50 });
    expect(r.item.A!.bobotSebelum).toBeCloseTo(15, 10);
    expect(r.item.A!.bobotSesudah).toBeCloseTo(30, 10);
    expect(r.item.B).toMatchObject({ volSebelum: 10, volSesudah: 0, prestasiSesudah: 0, bobotSesudah: 0 });
  });

  it("prestasi dibatasi 100% – volume di atas kontrak tidak menambah bobot", () => {
    const r = progresSebelumSesudah(item, [{ lineageKey: "A", sebelum: 0, sesudah: 200 }]);
    expect(r.item.A).toMatchObject({ volSesudah: 225, prestasiSesudah: 100, bobotSesudah: 60 });
    expect(r.sesudahPct).toBeCloseTo(68, 10);
  });

  it("tanpa rencana → deviasi null; item yang tidak berbobot disebut, progres tidak bergerak", () => {
    const r = progresSebelumSesudah(item, [
      { lineageKey: "GRUP", sebelum: 0, sesudah: 5 },
      { lineageKey: "NOL", sebelum: 3, sesudah: 3 },
    ]);
    expect(r).toMatchObject({ rencanaPct: null, deviasiSebelum: null, deviasiSesudah: null, tanpaBobot: ["GRUP"] });
    expect(r.sesudahPct).toBe(r.sebelumPct);
    expect(r.item).toEqual({});
  });

  it("volume dijumlahkan dengan presisi kolom (3 desimal): 0,1 + 0,2 = 0,3 persis", () => {
    const r = progresSebelumSesudah({ X: { volK: 0.3, bobot: 10, volTerhitung: 0.1 } }, [{ lineageKey: "X", sebelum: 0, sesudah: 0.2 }]);
    expect(r.item.X!.volSesudah).toBe(0.3);
    expect(r.item.X!.prestasiSesudah).toBe(100);
  });

  it("item berbobot yang perubahannya saling meniadakan tetap disebut, angkanya sama", () => {
    const r = progresSebelumSesudah(item, [
      { lineageKey: "A", sebelum: 5, sesudah: 0 },
      { lineageKey: "A", sebelum: 0, sesudah: 5 },
    ]);
    expect(r.item.A).toMatchObject({ volSebelum: 25, volSesudah: 25, prestasiSebelum: 25, prestasiSesudah: 25 });
    expect(r.selisihPct).toBe(0);
  });

  it("volume kontrak 0 → prestasi 0 (PROJECT.md §3), bukan 100%", () => {
    const r = progresSebelumSesudah({ Z: { volK: 0, bobot: 5, volTerhitung: 0 } }, [{ lineageKey: "Z", sebelum: 0, sesudah: 4 }]);
    expect(r.item.Z).toMatchObject({ prestasiSesudah: 0, bobotSesudah: 0 });
    expect(r.sesudahPct).toBe(0);
  });
});

/* ── Pemetaan rencana impor → volume terhitung ─────────────────────────── */

const sel = (tanggal: string, volume: number, o: Partial<SelMarlin> = {}): [string, SelMarlin] => [
  tanggal,
  { rowId: `r-${tanggal}`, reportId: `L-${tanggal}`, status: "dikirim", basis: "aktif", volume, padanan: false, foto: 1, fotoWaktu: [tanggal], ...o },
];

/**
 * I#1 Galian: kontrak 100, bobot 50. J#1 Beton: kontrak 10, bobot 50, sudah 10 (100%).
 * MARLIN I#1: 28 Okt DIKIRIM 20 · 29 Okt DRAFT 5 · 31 Okt DIKIRIM baris draft adendum 3.
 * Terhitung sekarang I#1 = 20 (draft & draft adendum tidak) → progres 20%×50 + 100%×50 = 60.
 */
function masukan(o: { excel: [string, number][]; mode?: "tambah" | "timpa"; ubahTerkirim?: boolean; ada?: [string, SelMarlin][] }): {
  m: MasukanRencana;
  progres: BahanProgres;
} {
  const ada = Object.fromEntries(
    o.ada ?? [sel("2026-10-28", 20), sel("2026-10-29", 5, { status: "draft" }), sel("2026-10-31", 3, { basis: "draft_adendum" })],
  );
  return {
    m: {
      mode: o.mode ?? "tambah",
      hariIni: "2026-12-08",
      awalPeriode: "2026-10-20",
      akhirPeriode: "2026-11-20",
      baris: [{ excelRow: 21, nama: "Galian", lineageKey: "I#1", sel: o.excel.map(([tanggal, volume]) => ({ tanggal, volume })) }],
      rab: { "I#1": { name: "Galian", unit: "m3", volume: 100, jalur: "I · 1" } },
      marlin: { "I#1": ada },
      laporan: Object.fromEntries(Object.entries(ada).map(([t, s]) => [t, { reportId: s.reportId, status: s.status, noActivity: false }])),
      tertutup: {},
      izin: { ubahTerkirim: o.ubahTerkirim ?? true, ubahFinal: false },
      pilihan: {},
    },
    progres: {
      item: { "I#1": { volK: 100, bobot: 50, volTerhitung: 20 }, "J#1": { volK: 10, bobot: 50, volTerhitung: 10 } },
      rencanaPct: 70,
    },
  };
}
const hitung = (x: ReturnType<typeof masukan>) =>
  pratinjauProgres(susunRencana(x.m), { marlin: x.m.marlin, laporan: x.m.laporan, progres: x.progres });

describe("pratinjauProgres – mana yang terhitung", () => {
  it("dikirim naik, laporan baru dianggap terkirim, draft tidak terhitung, baris draft adendum jadi terhitung", () => {
    // 28 Okt 20→30 (+10) · 6 Nov baru 10 (+10) · 29 Okt draft 5→8 (0) · 31 Okt draft adendum 3 → kontrak 3 (+3)
    const p = hitung(masukan({ excel: [["2026-10-28", 30], ["2026-10-29", 8], ["2026-10-31", 3], ["2026-11-06", 10]] }));
    expect(p.sebelumPct).toBeCloseTo(60, 10);
    expect(p.item["I#1"]).toMatchObject({ volSebelum: 20, volSesudah: 43, prestasiSesudah: 43 });
    expect(p.sesudahPct).toBeCloseTo(71.5, 10);
    expect(p.deviasiSesudah).toBeCloseTo(1.5, 10);
    expect(p.belumTerhitung).toEqual(["2026-10-29"]);
  });

  it("sel yang ditahan (tidak berhak mengubah laporan terkirim) tidak menggeser progres", () => {
    const p = hitung(masukan({ excel: [["2026-10-28", 30], ["2026-10-29", 8], ["2026-10-31", 3], ["2026-11-06", 10]], ubahTerkirim: false }));
    // Yang tertulis hanya 29 Okt (draft, tidak terhitung) dan laporan baru 6 Nov (+10).
    expect(p.item["I#1"]).toMatchObject({ volSebelum: 20, volSesudah: 30 });
    expect(p.sesudahPct).toBeCloseTo(65, 10);
  });

  it("timpa: baris terkirim yang dibuang mengurangi progres", () => {
    // 25 Okt dikirim 7 tanpa foto/catatan → dibuang; 28 Okt dikirim 20 tetap 20.
    const x = masukan({
      mode: "timpa",
      excel: [["2026-10-28", 20]],
      ada: [sel("2026-10-25", 7, { foto: 0, fotoWaktu: [] }), sel("2026-10-28", 20)],
    });
    x.progres.item["I#1"]!.volTerhitung = 27;
    const r = susunRencana(x.m);
    expect(r.item[0]!.perubahan.map((q) => [q.tanggal, q.aksi])).toEqual([["2026-10-25", "hapus"]]);
    const p = pratinjauProgres(r, { marlin: x.m.marlin, laporan: x.m.laporan, progres: x.progres });
    expect(p.item["I#1"]).toMatchObject({ volSebelum: 27, volSesudah: 20 });
    expect(p.selisihPct).toBeCloseTo(-3.5, 10);
  });
});
