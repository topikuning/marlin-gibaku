import { describe, expect, it } from "vitest";
import { PETA_PERAN_KAWAL, rencanaIsiPaket, type KontrakPersonel, type LokasiPersonel } from "@/lib/kawal/personel";
import type { Personel, PersonelKawal, PersonelPengawas } from "@/lib/kawal/parser";

/**
 * "ISI DARI KAWAL" SATU KLIK PER PAKET (DECISIONS 811): seragam → kontrak,
 * tidak seragam → per lokasi; PPK/TL tidak seragam tidak ditebak.
 */

const orang = (userId: number | null, nama: string | null, keterangan: string | null = null): Personel => ({ userId, nama, keterangan });
const pengawas = (userId: number | null, nama: string | null): PersonelPengawas => ({ ...orang(userId, nama), wa: null });

function kawal(o: Partial<PersonelKawal> = {}): PersonelKawal {
  return {
    ppk: orang(101, "Umar Soleh, S.Pi, M.Si", "Kepala Balai"),
    wakilSah: orang(201, "Rusdi Widodo"),
    pengawasPusat: pengawas(301, "ABRAHAM ENDRO, S.T"),
    pengawasWilayah: pengawas(401, "Achmad Komar, ST., MT"),
    pengawas: pengawas(501, "Irwan Hardi,ST"),
    picWilayah: { userId: null, nama: null, label: null },
    direktur: { userId: null, nama: null },
    pengawasanMentah: null,
    ...o,
  };
}

const KONTRAK: KontrakPersonel = {
  id: "k1",
  ppkName: "Umar Soleh",
  wakilSahName: "Rusdi Widodo, S.E.",
  supervisorName: null,
  coTeamLeaderName: "Orang Lain",
  teamLeaderName: null,
};
const lokasi = (id: string, o: Partial<LokasiPersonel> = {}): LokasiPersonel => ({
  id,
  name: `Lokasi ${id}`,
  wakilSahName: null,
  supervisorName: null,
  coTeamLeaderName: null,
  ...o,
});


describe("PETA_PERAN_KAWAL – pemetaan yang dikonfirmasi user 2026-11-29", () => {
  it("TL = pengawas_pusat, COTL = pengawas_wilayah, Pengawas Lapangan = nama_pengawas; WA hanya tiga itu", () => {
    expect(PETA_PERAN_KAWAL.team_leader).toMatchObject({ fieldNama: "pengawas_pusat", fieldWa: "no_hp_pengawas_pusat", tingkat: "kontrak" });
    expect(PETA_PERAN_KAWAL.co_team_leader).toMatchObject({ fieldNama: "pengawas_wilayah", fieldWa: "no_hp_pengawas_wilayah", tingkat: "lokasi" });
    expect(PETA_PERAN_KAWAL.pengawas_lapangan).toMatchObject({ fieldNama: "nama_pengawas", fieldWa: "no_hp_pengawas", tingkat: "lokasi" });
    expect(PETA_PERAN_KAWAL.ppk).toMatchObject({ fieldWa: null, tingkat: "kontrak" });
    expect(PETA_PERAN_KAWAL.wakil_sah).toMatchObject({ fieldWa: null, tingkat: "lokasi" });
  });
});

const tulis = (r: ReturnType<typeof rencanaIsiPaket>, peran: string) => r.tulis.filter((t) => t.peran === peran);

describe("rencanaIsiPaket", () => {
  it("semua lokasi satu orang → diisi di KONTRAK; yang sudah sama tidak ditulis", () => {
    const r = rencanaIsiPaket(KONTRAK, [
      { lokasi: lokasi("a"), kawal: kawal() },
      { lokasi: lokasi("b"), kawal: kawal() },
    ]);
    // PPK "Umar Soleh" = Kawal (gelar diabaikan) → tidak ditulis.
    expect(tulis(r, "ppk")).toEqual([]);
    // Wakil Sah kontrak "Rusdi Widodo, S.E." = Kawal → tidak ditulis.
    expect(tulis(r, "wakil_sah")).toEqual([]);
    expect(tulis(r, "team_leader")).toEqual([{ tingkat: "kontrak", peran: "team_leader", nama: "ABRAHAM ENDRO, S.T", userIdKawal: 301, kosongkanLokasi: [] }]);
    expect(tulis(r, "co_team_leader")).toEqual([{ tingkat: "kontrak", peran: "co_team_leader", nama: "Achmad Komar, ST., MT", userIdKawal: 401, kosongkanLokasi: [] }]);
    expect(tulis(r, "pengawas_lapangan")[0]).toMatchObject({ tingkat: "kontrak", nama: "Irwan Hardi,ST" });
    expect(r.tidakSeragam).toEqual([]);
  });

  it("nama terlengkap dipakai bila orang yang sama ditulis berbeda", () => {
    const r = rencanaIsiPaket({ ...KONTRAK, ppkName: null }, [
      { lokasi: lokasi("a"), kawal: kawal({ ppk: orang(103, "Yanwar Amri Yasman") }) },
      { lokasi: lokasi("b"), kawal: kawal({ ppk: orang(103, "Yanwar Amri Yasman, S.St.Pi., M.Si.") }) },
    ]);
    expect(tulis(r, "ppk")[0]).toMatchObject({ tingkat: "kontrak", nama: "Yanwar Amri Yasman, S.St.Pi., M.Si." });
  });

  it("seragam: penimpaan lokasi yang menyebut orang LAIN dikosongkan, yang sama dibiarkan", () => {
    const r = rencanaIsiPaket(KONTRAK, [
      { lokasi: lokasi("a", { coTeamLeaderName: "Orang Lama" }), kawal: kawal() },
      { lokasi: lokasi("b", { coTeamLeaderName: "Achmad Komar" }), kawal: kawal() },
      { lokasi: lokasi("c", { coTeamLeaderName: "Orang Lain Lagi" }), kawal: null },
    ]);
    expect(tulis(r, "co_team_leader")).toEqual([
      { tingkat: "kontrak", peran: "co_team_leader", nama: "Achmad Komar, ST., MT", userIdKawal: 401, kosongkanLokasi: ["a", "c"] },
    ]);
  });

  it("tidak seragam → per LOKASI, hanya yang orangnya beda dari nilai efektif", () => {
    const r = rencanaIsiPaket(KONTRAK, [
      { lokasi: lokasi("a"), kawal: kawal({ pengawasWilayah: pengawas(401, "Orang Lain") }) },
      { lokasi: lokasi("b"), kawal: kawal({ pengawasWilayah: pengawas(402, "Budi COTL") }) },
    ]);
    // Lokasi a: Kawal "Orang Lain" = kontrak "Orang Lain" → tidak ditulis.
    expect(tulis(r, "co_team_leader")).toEqual([{ tingkat: "lokasi", peran: "co_team_leader", locationId: "b", nama: "Budi COTL", userIdKawal: 402 }]);
  });

  it("PPK/TL tidak seragam → tidak ditebak, disebut siapa di lokasi mana", () => {
    const r = rencanaIsiPaket(KONTRAK, [
      { lokasi: lokasi("a"), kawal: kawal() },
      { lokasi: lokasi("b"), kawal: kawal({ ppk: orang(102, "Yanwar Amri") }) },
    ]);
    expect(tulis(r, "ppk")).toEqual([]);
    expect(r.tidakSeragam).toEqual([
      { peran: "ppk", sebaran: [{ nama: "Umar Soleh, S.Pi, M.Si", lokasi: ["Lokasi a"] }, { nama: "Yanwar Amri", lokasi: ["Lokasi b"] }] },
    ]);
  });

  it("lokasi yang di Kawal kosong tidak ikut menentukan; tanpa data Kawal = tidak ada yang ditulis", () => {
    const r = rencanaIsiPaket({ ...KONTRAK, teamLeaderName: "ABRAHAM ENDRO" }, [
      { lokasi: lokasi("a"), kawal: kawal() },
      { lokasi: lokasi("b"), kawal: kawal({ pengawasPusat: pengawas(null, null) }) },
    ]);
    expect(tulis(r, "team_leader")).toEqual([]);
    expect(rencanaIsiPaket(KONTRAK, [{ lokasi: lokasi("a"), kawal: null }])).toEqual({ tulis: [], tidakSeragam: [] });
  });
});
