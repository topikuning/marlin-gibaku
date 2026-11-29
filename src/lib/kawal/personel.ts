/**
 * USULAN PERSONEL DARI KAWAL – PEMBANDING MURNI (DECISIONS 808).
 *
 * Personel Kawal TIDAK PERNAH menimpa penanda tangan MARLIN sendiri. Nama
 * penanda tangan langsung tercetak di PDF/Excel laporan; salah otomatis lebih
 * mahal daripada satu klik. Modul ini hanya MEMBANDINGKAN dan menyusun usulan;
 * yang menulis adalah aksi "Terima" yang diklik orang.
 *
 * - Kunci orang = `*_user_id` Kawal. Nama dibandingkan lewat `kunciNama()`
 *   (gelar, kurung, spasi, huruf diabaikan); yang ditampilkan nama asli Kawal.
 * - Tingkat KONTRAK (PPK, Team Leader): usulan hanya bila SEMUA lokasi
 *   berpasangan dalam kontrak itu menyebut orang yang SAMA. Lokasi yang di Kawal
 *   kosong tidak ikut menentukan. Tidak sepakat → `tidak_seragam` + sebaran
 *   orang per lokasi; mayoritas tidak pernah ditebak.
 * - Tingkat LOKASI (Wakil Sah, COTL, Pengawas Lapangan): dibanding dengan nilai
 *   EFEKTIF MARLIN – penimpaan lokasi, jatuh ke kontrak bila kosong – lewat
 *   fungsi penanda tangan yang sama dengan cetakan (`laporan/penandatangan.ts`).
 *
 * Murni, tanpa basis data.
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
import { PETA_PERAN_KAWAL, type PeranKawal } from "./peran";

export { PETA_PERAN_KAWAL, PERAN_KAWAL, type PeranKawal } from "./peran";

export type StatusUsulan = "sama" | "beda" | "marlin_kosong" | "kawal_kosong" | "tidak_seragam";

export const LABEL_STATUS_USULAN: Record<StatusUsulan, string> = {
  sama: "Sama",
  beda: "Berbeda",
  marlin_kosong: "Belum diisi di MARLIN",
  kawal_kosong: "Kosong di Kawal",
  tidak_seragam: "Tidak seragam antar lokasi",
};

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

export type Usulan = {
  peran: PeranKawal;
  tingkat: "kontrak" | "lokasi";
  contractId: string;
  /** Null untuk tingkat kontrak. */
  locationId: string | null;
  /** Nilai MARLIN yang berlaku (efektif). */
  nilaiMarlin: string | null;
  /** Untuk tingkat lokasi: nilai efektif itu milik lokasi atau ikut kontrak. */
  asalMarlin: "lokasi" | "kontrak" | "belum diisi" | null;
  nilaiKawal: string | null;
  keteranganKawal: string | null;
  userIdKawal: number | null;
  status: StatusUsulan;
  /** Hanya untuk `tidak_seragam`: siapa di lokasi mana. */
  sebaran: { userId: number | null; nama: string; lokasi: string[] }[];
};

const kosong = (v: string | null | undefined) => !v || v.trim() === "";

function statusDari(nilaiMarlin: string | null, kawal: Personel | null): StatusUsulan {
  if (!kawal || kosong(kawal.nama)) return "kawal_kosong";
  if (kosong(nilaiMarlin)) return "marlin_kosong";
  return kunciNama(nilaiMarlin) === kunciNama(kawal.nama) ? "sama" : "beda";
}

/** Kunci orang: user id Kawal; tanpa user id, kunci namanya. */
export function kunciOrang(p: { userId: number | null; nama: string | null }): string {
  return p.userId != null ? `id:${p.userId}` : `nama:${kunciNama(p.nama)}`;
}

function nilaiKontrak(kontrak: KontrakPersonel, peran: PeranKawal): string | null {
  return peran === "ppk" ? kontrak.ppkName : peran === "team_leader" ? kontrak.teamLeaderName : null;
}

/** Nilai EFEKTIF lokasi menurut aturan blok penanda tangan (DECISIONS 409). */
function nilaiLokasi(
  kontrak: KontrakPersonel,
  lokasi: LokasiPersonel,
  peran: PeranKawal,
): { nilai: string | null; asal: "lokasi" | "kontrak" | "belum diisi" } {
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

/**
 * Bandingkan personel satu kontrak dengan Kawal. Hanya lokasi yang punya data
 * personel Kawal (`kawal` tidak null) yang ikut. Urutan: tingkat kontrak dulu,
 * lalu per lokasi menurut urutan `pasangan`.
 */
export function bandingkanPersonel(kontrak: KontrakPersonel, pasangan: PasanganPersonel[]): Usulan[] {
  const ada = pasangan.filter((p): p is PasanganPersonel & { kawal: PersonelKawal } => p.kawal !== null);
  if (ada.length === 0) return [];
  const hasil: Usulan[] = [];

  for (const peran of ["ppk", "team_leader"] as const) {
    const kunci = PETA_PERAN_KAWAL[peran].kunci;
    const nilaiMarlin = nilaiKontrak(kontrak, peran);
    const kelompok = new Map<string, { p: Personel; lokasi: string[] }>();
    for (const { lokasi, kawal } of ada) {
      const p = kawal[kunci];
      if (kosong(p.nama)) continue;
      const k = kunciOrang(p);
      const g = kelompok.get(k) ?? { p, lokasi: [] };
      g.lokasi.push(lokasi.name);
      kelompok.set(k, g);
    }
    const dasar = { peran, tingkat: "kontrak" as const, contractId: kontrak.id, locationId: null, nilaiMarlin, asalMarlin: null };
    if (kelompok.size > 1) {
      hasil.push({
        ...dasar,
        nilaiKawal: null,
        keteranganKawal: null,
        userIdKawal: null,
        status: "tidak_seragam",
        sebaran: [...kelompok.values()].map((g) => ({ userId: g.p.userId, nama: g.p.nama!, lokasi: g.lokasi })),
      });
      continue;
    }
    const satu = [...kelompok.values()][0]?.p ?? null;
    hasil.push({
      ...dasar,
      nilaiKawal: satu?.nama ?? null,
      keteranganKawal: satu?.keterangan ?? null,
      userIdKawal: satu?.userId ?? null,
      status: statusDari(nilaiMarlin, satu),
      sebaran: [],
    });
  }

  for (const { lokasi, kawal } of ada) {
    for (const peran of ["wakil_sah", "co_team_leader", "pengawas_lapangan"] as const) {
      const p = kawal[PETA_PERAN_KAWAL[peran].kunci];
      const { nilai, asal } = nilaiLokasi(kontrak, lokasi, peran);
      hasil.push({
        peran,
        tingkat: "lokasi",
        contractId: kontrak.id,
        locationId: lokasi.id,
        nilaiMarlin: nilai,
        asalMarlin: asal,
        nilaiKawal: p.nama,
        keteranganKawal: p.keterangan,
        userIdKawal: p.userId,
        status: statusDari(nilai, p),
        sebaran: [],
      });
    }
  }
  return hasil;
}

/** Keputusan yang sudah diambil orang (baris `KawalPersonelKeputusan`). */
export type KeputusanPersonel = {
  peran: string;
  contractId: string | null;
  locationId: string | null;
  userIdKawal: number | null;
  namaKawal: string;
  keputusan: string;
  createdAt: Date;
};

const sasaran = (u: { tingkat?: string; contractId: string | null; locationId: string | null }) =>
  u.locationId ? `l:${u.locationId}` : `k:${u.contractId}`;

/**
 * Usulan yang PERNAH ditolak untuk orang Kawal yang sama tidak diajukan lagi.
 * Yang berlaku keputusan TERBARU per (peran, sasaran, orang Kawal); orang Kawal
 * yang berganti = usulan baru, muncul lagi.
 */
export function tandaiDitolak<T extends Usulan>(usulan: T[], keputusan: KeputusanPersonel[]): (T & { ditolak: boolean })[] {
  const terbaru = new Map<string, KeputusanPersonel>();
  for (const k of [...keputusan].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    terbaru.set(`${k.peran}|${sasaran(k)}|${kunciOrang({ userId: k.userIdKawal, nama: k.namaKawal })}`, k);
  }
  return usulan.map((u) => {
    const k = u.nilaiKawal
      ? terbaru.get(`${u.peran}|${sasaran(u)}|${kunciOrang({ userId: u.userIdKawal, nama: u.nilaiKawal })}`)
      : undefined;
    return { ...u, ditolak: k?.keputusan === "ditolak" };
  });
}

/** Usulan yang perlu tindakan orang: beda atau belum diisi, dan belum ditolak. */
export function perluTindakan(u: { status: StatusUsulan; ditolak: boolean }): boolean {
  return !u.ditolak && (u.status === "beda" || u.status === "marlin_kosong");
}
