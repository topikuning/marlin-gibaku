/**
 * PENANDA TANGAN DARI PERSONEL KAWAL – PERENCANA MURNI (DECISIONS 811).
 *
 * Ketetapan user 2026-11-29: *"bukan masalah terima tidak terima kalau soal
 * data personil dari kawal, harus diterima, tapi tetap bisa diubah manual"* dan
 * *"tidak tiap sync, tapi sekali klik di paket, menyesuaikan lokasinya atau
 * kalau semua lokasi satu nama isinya di paket. begitu saja"*.
 *
 * Satu klik "Isi dari Kawal" di paket menyusun penulisan per peran:
 * - SEMUA lokasi berpasangan menyebut orang yang sama → diisi di KONTRAK
 *   (berlaku untuk semua lokasi). Penimpaan lokasi yang menyebut orang LAIN
 *   untuk peran itu dikosongkan, supaya isi kontrak yang berlaku.
 * - Tidak seragam → diisi per LOKASI (Wakil Sah, COTL, Pengawas Lapangan).
 *   PPK dan Team Leader hanya ada di kontrak, jadi yang tidak seragam tidak
 *   ditebak – disebut.
 * - Lokasi yang di Kawal kosong tidak ikut menentukan dan tidak diubah.
 * - Yang sudah sama (kunci orang) tidak ditulis ulang.
 * Sesudahnya semua tetap bisa diubah manual di formulir penanda tangan; sinkron
 * Kawal tidak menyentuhnya.
 *
 * Kunci orang = `*_user_id` Kawal; tanpa user id, kunci namanya. Nama MARLIN
 * dibandingkan lewat `kunciNama()`.
 */

import {
  asalKoordinatorTl,
  asalPengawas,
  asalWakilSah,
  pilihKoordinatorTl,
  pilihPengawas,
  pilihWakilSah,
} from "@/lib/laporan/penandatangan";
import { kunciNama, type Personel, type PersonelKawal } from "./parser";
import { PERAN_KAWAL, PETA_PERAN_KAWAL, type PeranKawal } from "./peran";

export { PETA_PERAN_KAWAL, PERAN_KAWAL, type PeranKawal } from "./peran";

/** Penanda tangan MARLIN satu kontrak – hanya nama (yang dibandingkan). */
export type KontrakPersonel = {
  id: string;
  ppkName: string | null;
  wakilSahName: string | null;
  supervisorName: string | null;
  coTeamLeaderName: string | null;
  teamLeaderName: string | null;
};

/** Penimpaan lokasi (kosong = ikut kontrak). */
export type LokasiPersonel = {
  id: string;
  name: string;
  wakilSahName: string | null;
  supervisorName: string | null;
  coTeamLeaderName: string | null;
};

/** Satu lokasi MARLIN beserta personel Kawal pasangannya (`null` = belum ada data personel). */
export type PasanganPersonel = { lokasi: LokasiPersonel; kawal: PersonelKawal | null };

/** Medan nama MARLIN per peran: di kontrak, dan (bila ada) penimpaannya di lokasi. */
export const MEDAN_PERAN: Record<PeranKawal, { kontrak: keyof Omit<KontrakPersonel, "id">; lokasi: keyof Omit<LokasiPersonel, "id" | "name"> | null }> = {
  ppk: { kontrak: "ppkName", lokasi: null },
  wakil_sah: { kontrak: "wakilSahName", lokasi: "wakilSahName" },
  team_leader: { kontrak: "teamLeaderName", lokasi: null },
  co_team_leader: { kontrak: "coTeamLeaderName", lokasi: "coTeamLeaderName" },
  pengawas_lapangan: { kontrak: "supervisorName", lokasi: "supervisorName" },
};

const kosong = (v: string | null | undefined) => !v || v.trim() === "";

/** Kunci orang: user id Kawal; tanpa user id, kunci namanya. */
export function kunciOrang(p: { userId: number | null; nama: string | null }): string {
  return p.userId != null ? `id:${p.userId}` : `nama:${kunciNama(p.nama)}`;
}

/** Nilai EFEKTIF lokasi menurut aturan blok penanda tangan (DECISIONS 409) – sama dengan cetakan. */
export function nilaiEfektif(
  kontrak: KontrakPersonel,
  lokasi: LokasiPersonel,
  peran: PeranKawal,
): { nilai: string | null; asal: "lokasi" | "kontrak" | "belum diisi" } {
  if (peran === "ppk") return { nilai: kontrak.ppkName, asal: kosong(kontrak.ppkName) ? "belum diisi" : "kontrak" };
  if (peran === "team_leader") {
    return { nilai: kontrak.teamLeaderName, asal: kosong(kontrak.teamLeaderName) ? "belum diisi" : "kontrak" };
  }
  if (peran === "wakil_sah") {
    const l = { wakilSahName: lokasi.wakilSahName, wakilSahNip: null, wakilSahTtdKey: null };
    const k = { wakilSahName: kontrak.wakilSahName, wakilSahNip: null, wakilSahTtdKey: null };
    return { nilai: pilihWakilSah(l, k).nama, asal: asalWakilSah(l, k) };
  }
  if (peran === "co_team_leader") {
    const l = { coTeamLeaderName: lokasi.coTeamLeaderName, coTeamLeaderTtdKey: null };
    const k = { coTeamLeaderName: kontrak.coTeamLeaderName, coTeamLeaderTtdKey: null };
    return { nilai: pilihKoordinatorTl(l, k).nama, asal: asalKoordinatorTl(l, k) };
  }
  const l = { supervisorName: lokasi.supervisorName, supervisorFirm: null, supervisorTtdKey: null };
  const k = { ...l, supervisorName: kontrak.supervisorName, supervisorStempelKey: null };
  return { nilai: pilihPengawas(l, k).nama, asal: asalPengawas(l, k) };
}

export type TulisPersonel =
  /** Isi medan kontrak. `kosongkanLokasi` = penimpaan lokasi yang menyebut orang lain untuk peran ini. */
  | { tingkat: "kontrak"; peran: PeranKawal; nama: string; userIdKawal: number | null; kosongkanLokasi: string[] }
  | { tingkat: "lokasi"; peran: PeranKawal; locationId: string; nama: string; userIdKawal: number | null };

export type RencanaIsiPaket = {
  tulis: TulisPersonel[];
  /** Peran tingkat kontrak (PPK, TL) yang tidak seragam antar lokasi – tidak ditebak. */
  tidakSeragam: { peran: PeranKawal; sebaran: { nama: string; lokasi: string[] }[] }[];
};

/** Nama paling lengkap untuk satu orang (mis. yang bergelar) – dipakai di blok tanda tangan. */
function namaTerlengkap(daftar: Personel[]): string {
  return daftar.map((p) => p.nama!).sort((a, b) => b.length - a.length || a.localeCompare(b))[0]!;
}

/**
 * Susun penulisan "Isi dari Kawal" untuk SATU kontrak. Hanya lokasi yang punya
 * data personel Kawal yang ikut. Murni.
 */
export function rencanaIsiPaket(kontrak: KontrakPersonel, pasangan: PasanganPersonel[]): RencanaIsiPaket {
  const ada = pasangan.filter((p): p is PasanganPersonel & { kawal: PersonelKawal } => p.kawal !== null);
  const hasil: RencanaIsiPaket = { tulis: [], tidakSeragam: [] };

  for (const peran of PERAN_KAWAL) {
    const kunci = PETA_PERAN_KAWAL[peran].kunci;
    const medan = MEDAN_PERAN[peran];
    const perOrang = new Map<string, { orang: Personel[]; lokasi: PasanganPersonel[] }>();
    for (const p of ada) {
      const o = p.kawal[kunci];
      if (kosong(o.nama)) continue;
      const k = kunciOrang(o);
      const g = perOrang.get(k) ?? { orang: [], lokasi: [] };
      g.orang.push(o);
      g.lokasi.push(p);
      perOrang.set(k, g);
    }
    if (perOrang.size === 0) continue;

    if (perOrang.size === 1) {
      // Seragam → isi di kontrak.
      const g = [...perOrang.values()][0]!;
      const nama = namaTerlengkap(g.orang);
      const kosongkanLokasi = medan.lokasi
        ? pasangan
            .filter((p) => !kosong(p.lokasi[medan.lokasi!]) && kunciNama(p.lokasi[medan.lokasi!]) !== kunciNama(nama))
            .map((p) => p.lokasi.id)
        : [];
      const kontrakSama = kunciNama(kontrak[medan.kontrak]) === kunciNama(nama);
      if (!kontrakSama || kosongkanLokasi.length) {
        hasil.tulis.push({ tingkat: "kontrak", peran, nama, userIdKawal: g.orang[0]!.userId, kosongkanLokasi });
      }
      continue;
    }

    if (!medan.lokasi) {
      hasil.tidakSeragam.push({
        peran,
        sebaran: [...perOrang.values()].map((g) => ({ nama: namaTerlengkap(g.orang), lokasi: g.lokasi.map((p) => p.lokasi.name) })),
      });
      continue;
    }
    // Tidak seragam → isi per lokasi, hanya yang orangnya beda dari nilai efektif.
    for (const g of perOrang.values()) {
      const nama = namaTerlengkap(g.orang);
      for (const p of g.lokasi) {
        if (kunciNama(nilaiEfektif(kontrak, p.lokasi, peran).nilai) === kunciNama(nama)) continue;
        hasil.tulis.push({ tingkat: "lokasi", peran, locationId: p.lokasi.id, nama, userIdKawal: g.orang[0]!.userId });
      }
    }
  }
  return hasil;
}
