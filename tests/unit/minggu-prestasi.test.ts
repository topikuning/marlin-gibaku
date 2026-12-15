import { describe, expect, it } from "vitest";
import { bacaPersenKetik, usulanMingguPrestasi } from "@/lib/surat-penyedia/minggu-prestasi";

// Realisasi kumulatif kurva-S MARLIN di AKHIR tiap minggu (minggu 1 = indeks 0).
const KURVA = [1.2, 3.5, 6, 9.8, 13, 16.4, 19.9, 22, 24.96, 30.2, 35];

describe("usulan minggu prestasi dari persen yang diketik (DECISIONS 820)", () => {
  it("27% tercapai di tengah minggu ke-10 → minggu ke-10, walau akhir minggunya 30,2%", () => {
    expect(usulanMingguPrestasi(KURVA, "27", 25)).toEqual({ minggu: 10, target: 27, dariKetik: true });
  });

  it("persen kosong → ambang termin (perilaku lama 722)", () => {
    expect(usulanMingguPrestasi(KURVA, "", 25)).toEqual({ minggu: 9, target: 25, dariKetik: false });
  });

  it("dibandingkan seperti yang tampil: 24,96 tampil 25,0% → ketik 25 memilih minggu itu", () => {
    expect(usulanMingguPrestasi(KURVA, "25", 30).minggu).toBe(9);
  });

  it("koma desimal dibaca; angka persis di akhir minggu memilih minggu itu", () => {
    expect(usulanMingguPrestasi(KURVA, "19,9", 25).minggu).toBe(7);
    expect(usulanMingguPrestasi(KURVA, "19.91", 25).minggu).toBe(8);
  });

  it("kurva-S belum sampai → null, tidak menebak", () => {
    expect(usulanMingguPrestasi(KURVA, "57", 50)).toEqual({ minggu: null, target: 57, dariKetik: true });
  });

  it("minggu tanpa laporan dilewati", () => {
    expect(usulanMingguPrestasi([null, 10, null, 28], "27", 25).minggu).toBe(4);
  });

  it("persen tidak sah → ambang", () => {
    for (const s of ["abc", "0", "-5", "120", "27%", "2,7,1"]) {
      expect(bacaPersenKetik(s), s).toBeNull();
      expect(usulanMingguPrestasi(KURVA, s, 25).dariKetik, s).toBe(false);
    }
    expect(bacaPersenKetik(" 26,6 ")).toBe(26.6);
  });
});
