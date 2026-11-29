import { describe, expect, it } from "vitest";
import {
  bandingkanPersonel,
  perluTindakan,
  PETA_PERAN_KAWAL,
  tandaiDitolak,
  type KontrakPersonel,
  type LokasiPersonel,
} from "@/lib/kawal/personel";
import type { Personel, PersonelKawal, PersonelPengawas } from "@/lib/kawal/parser";

/**
 * USULAN PERSONEL KAWAL (DECISIONS 808): membandingkan, tidak menimpa.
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

const cari = (u: ReturnType<typeof bandingkanPersonel>, peran: string, locationId: string | null = null) =>
  u.find((x) => x.peran === peran && x.locationId === locationId)!;

describe("PETA_PERAN_KAWAL – pemetaan yang dikonfirmasi user 2026-11-29", () => {
  it("TL = pengawas_pusat, COTL = pengawas_wilayah, Pengawas Lapangan = nama_pengawas; WA hanya tiga itu", () => {
    expect(PETA_PERAN_KAWAL.team_leader).toMatchObject({ fieldNama: "pengawas_pusat", fieldWa: "no_hp_pengawas_pusat", tingkat: "kontrak" });
    expect(PETA_PERAN_KAWAL.co_team_leader).toMatchObject({ fieldNama: "pengawas_wilayah", fieldWa: "no_hp_pengawas_wilayah", tingkat: "lokasi" });
    expect(PETA_PERAN_KAWAL.pengawas_lapangan).toMatchObject({ fieldNama: "nama_pengawas", fieldWa: "no_hp_pengawas", tingkat: "lokasi" });
    expect(PETA_PERAN_KAWAL.ppk).toMatchObject({ fieldWa: null, tingkat: "kontrak" });
    expect(PETA_PERAN_KAWAL.wakil_sah).toMatchObject({ fieldWa: null, tingkat: "lokasi" });
  });
});

describe("bandingkanPersonel", () => {
  it("status per peran: sama (gelar diabaikan), beda, belum diisi di MARLIN", () => {
    const u = bandingkanPersonel(KONTRAK, [{ lokasi: lokasi("a"), kawal: kawal() }]);
    expect(cari(u, "ppk")).toMatchObject({ tingkat: "kontrak", status: "sama", nilaiKawal: "Umar Soleh, S.Pi, M.Si", userIdKawal: 101 });
    expect(cari(u, "team_leader")).toMatchObject({ status: "marlin_kosong", nilaiKawal: "ABRAHAM ENDRO, S.T" });
    // Wakil Sah lokasi kosong → nilai efektif ikut kontrak ("Rusdi Widodo, S.E.") = sama.
    expect(cari(u, "wakil_sah", "a")).toMatchObject({ status: "sama", asalMarlin: "kontrak", nilaiMarlin: "Rusdi Widodo, S.E." });
    expect(cari(u, "co_team_leader", "a")).toMatchObject({ status: "beda", nilaiMarlin: "Orang Lain", asalMarlin: "kontrak" });
    expect(cari(u, "pengawas_lapangan", "a")).toMatchObject({ status: "marlin_kosong", asalMarlin: "belum diisi" });
  });

  it("penimpaan lokasi dipakai sebagai nilai efektif", () => {
    const u = bandingkanPersonel(KONTRAK, [{ lokasi: lokasi("a", { coTeamLeaderName: "Achmad Komar" }), kawal: kawal() }]);
    expect(cari(u, "co_team_leader", "a")).toMatchObject({ status: "sama", asalMarlin: "lokasi" });
  });

  it("tingkat kontrak: semua lokasi sepakat → satu usulan; tidak sepakat → tidak_seragam + sebaran, TANPA menebak mayoritas", () => {
    const sepakat = bandingkanPersonel({ ...KONTRAK, ppkName: null }, [
      { lokasi: lokasi("a"), kawal: kawal() },
      { lokasi: lokasi("b"), kawal: kawal({ ppk: orang(101, "Umar Soleh") }) },
    ]);
    expect(cari(sepakat, "ppk")).toMatchObject({ status: "marlin_kosong", userIdKawal: 101 });

    const pecah = bandingkanPersonel(KONTRAK, [
      { lokasi: lokasi("a"), kawal: kawal() },
      { lokasi: lokasi("b"), kawal: kawal() },
      { lokasi: lokasi("c"), kawal: kawal({ ppk: orang(102, "Yanwar Amri") }) },
    ]);
    const ppk = cari(pecah, "ppk");
    expect(ppk).toMatchObject({ status: "tidak_seragam", nilaiKawal: null, userIdKawal: null });
    expect(ppk.sebaran).toEqual([
      { userId: 101, nama: "Umar Soleh, S.Pi, M.Si", lokasi: ["Lokasi a", "Lokasi b"] },
      { userId: 102, nama: "Yanwar Amri", lokasi: ["Lokasi c"] },
    ]);
  });

  it("kunci orang = user id: nama ditulis berbeda dengan id sama tetap sepakat", () => {
    const u = bandingkanPersonel(KONTRAK, [
      { lokasi: lokasi("a"), kawal: kawal({ ppk: orang(103, "Yanwar Amri Yasman") }) },
      { lokasi: lokasi("b"), kawal: kawal({ ppk: orang(103, "Yanwar Amri Yasman, S.St.Pi., M.Si.", "Kepala PPN Kwandang") }) },
    ]);
    expect(cari(u, "ppk").status).toBe("beda");
    expect(cari(u, "ppk").sebaran).toEqual([]);
  });

  it("lokasi yang di Kawal kosong tidak ikut menentukan; semua kosong = kawal_kosong", () => {
    const u = bandingkanPersonel(KONTRAK, [
      { lokasi: lokasi("a"), kawal: kawal() },
      { lokasi: lokasi("b"), kawal: kawal({ ppk: orang(null, null) }) },
    ]);
    expect(cari(u, "ppk").status).toBe("sama");
    const kosong = bandingkanPersonel(KONTRAK, [{ lokasi: lokasi("a"), kawal: kawal({ ppk: orang(null, null) }) }]);
    expect(cari(kosong, "ppk").status).toBe("kawal_kosong");
  });

  it("lokasi tanpa data personel Kawal tidak ikut sama sekali", () => {
    expect(bandingkanPersonel(KONTRAK, [{ lokasi: lokasi("a"), kawal: null }])).toEqual([]);
    const u = bandingkanPersonel(KONTRAK, [
      { lokasi: lokasi("a"), kawal: kawal() },
      { lokasi: lokasi("b"), kawal: null },
    ]);
    expect(u.filter((x) => x.locationId === "b")).toEqual([]);
  });
});

describe("tandaiDitolak – penolakan diingat per orang Kawal", () => {
  const u = bandingkanPersonel(KONTRAK, [{ lokasi: lokasi("a"), kawal: kawal() }]);
  const cotl = cari(u, "co_team_leader", "a");
  const k = (o: Partial<Parameters<typeof tandaiDitolak>[1][number]>) => ({
    peran: "co_team_leader",
    contractId: "k1",
    locationId: "a",
    userIdKawal: 401,
    namaKawal: "Achmad Komar",
    keputusan: "ditolak",
    createdAt: new Date("2026-11-29T01:00:00Z"),
    ...o,
  });

  it("ditolak → tidak perlu tindakan lagi; orang lain di sasaran lain tidak terpengaruh", () => {
    const t = tandaiDitolak(u, [k({})]);
    const c = t.find((x) => x.peran === "co_team_leader")!;
    expect(c.ditolak).toBe(true);
    expect(perluTindakan(c)).toBe(false);
    expect(t.filter((x) => x.ditolak)).toHaveLength(1);
    expect(perluTindakan(tandaiDitolak([cotl], [k({ locationId: "lain" })])[0]!)).toBe(true);
  });

  it("orang Kawal berganti (user id lain) → usulan muncul lagi", () => {
    expect(tandaiDitolak([cotl], [k({ userIdKawal: 999 })])[0]!.ditolak).toBe(false);
  });

  it("keputusan terbaru yang berlaku", () => {
    const t = tandaiDitolak([cotl], [k({}), k({ keputusan: "diterima", createdAt: new Date("2026-11-29T02:00:00Z") })]);
    expect(t[0]!.ditolak).toBe(false);
  });
});
