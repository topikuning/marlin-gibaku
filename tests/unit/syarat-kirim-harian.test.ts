import { describe, expect, it } from "vitest";
import { kurangPelengkap } from "@/lib/daily-report/syarat-kirim";

/** Tenaga & material wajib sebelum laporan harian dikirim (DECISIONS 814). */
describe("kurangPelengkap", () => {
  const dasar = { nihil: false, jumlahTenaga: 5, jumlahMaterial: 1, tanpaMaterial: false };

  it("lengkap → tidak ada yang kurang", () => {
    expect(kurangPelengkap(dasar)).toEqual([]);
  });

  it("tenaga 0 → kurang tenaga", () => {
    expect(kurangPelengkap({ ...dasar, jumlahTenaga: 0 })).toEqual(["tenaga"]);
  });

  it("tanpa material dan tidak dinyatakan → kurang material; dinyatakan 'tidak ada material masuk' → lengkap", () => {
    expect(kurangPelengkap({ ...dasar, jumlahMaterial: 0 })).toEqual(["material"]);
    expect(kurangPelengkap({ ...dasar, jumlahMaterial: 0, tanpaMaterial: true })).toEqual([]);
  });

  it("keduanya kosong → keduanya disebut, tenaga dulu", () => {
    expect(kurangPelengkap({ ...dasar, jumlahTenaga: 0, jumlahMaterial: 0 })).toEqual(["tenaga", "material"]);
  });

  it("hari dinyatakan tidak ada kegiatan → tidak diperiksa", () => {
    expect(kurangPelengkap({ nihil: true, jumlahTenaga: 0, jumlahMaterial: 0, tanpaMaterial: false })).toEqual([]);
  });
});
