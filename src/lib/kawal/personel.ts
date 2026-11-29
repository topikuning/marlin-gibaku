/**
 * PENANDA TANGAN DARI PERSONEL KAWAL – PERENCANA MURNI (DECISIONS 811).
 *
 * Ketetapan user 2026-11-29: *"bukan masalah terima tidak terima kalau soal
 * data personil dari kawal, harus diterima, tapi tetap bisa diubah manual"* dan
 * *"tidak tiap sync, tapi sekali klik di paket, menyesuaikan lokasinya atau
 * kalau semua lokasi satu nama isinya di paket. begitu saja"*.
 *
 * Satu klik "Isi dari Kawal" di paket menyusun penulisan per peran:
 * - SEMUA lokasi paket menyebut orang yang sama → diisi di KONTRAK (berlaku
 *   untuk semua lokasi). Untuk Wakil Sah, COTL, dan Pengawas Lapangan, lokasi
 *   tanpa data Kawal membuatnya TIDAK seragam (DECISIONS 812). Penimpaan lokasi
 *   yang menyebut orang lain ikut diisi nama yang sama.
 * - Tidak seragam → diisi per LOKASI (Wakil Sah, COTL, Pengawas Lapangan).
 *   PPK dan Team Leader hanya ada di kontrak, jadi yang tidak seragam tidak
 *   ditebak – disebut.
 * - Lokasi yang di Kawal kosong tidak ikut menentukan dan tidak diubah.
 * - Orang yang sama (`orangSama`: gelar, inisial, nama tengah diabaikan) tidak
 *   ditulis ulang. NIP dan coretan tanda tangan TIDAK PERNAH disentuh.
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

/**
 * Dua nama menunjuk ORANG YANG SAMA? (DECISIONS 812) – untuk nama MARLIN yang
 * tidak punya user id Kawal. Gelar, kurung, titik, huruf besar/kecil diabaikan
 * (`kunciNama`), inisial cocok dengan nama lengkapnya ("J" = "JEAN"), dan nama
 * tengah yang tidak ditulis boleh hilang. Nama depan dan nama terakhir harus
 * cocok, dan yang lebih pendek minimal dua kata – satu kata terlalu lemah.
 * Murni.
 */
export function orangSama(a: string | null | undefined, b: string | null | undefined): boolean {
  const ta = kunciNama(a).split(" ").filter(Boolean);
  const tb = kunciNama(b).split(" ").filter(Boolean);
  if (ta.length === 0 || tb.length === 0) return false;
  if (ta.join(" ") === tb.join(" ")) return true;
  const [pendek, panjang] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (pendek.length < 2) return false;
  const cocok = (x: string, y: string) => x === y || (x.length === 1 && y.startsWith(x)) || (y.length === 1 && x.startsWith(y));
  if (!cocok(pendek[0]!, panjang[0]!) || !cocok(pendek.at(-1)!, panjang.at(-1)!)) return false;
  // Kata di tengah yang lebih pendek harus muncul berurutan di yang panjang.
  let j = 1;
  for (const t of pendek.slice(1, -1)) {
    while (j < panjang.length - 1 && !cocok(t, panjang[j]!)) j++;
    if (j >= panjang.length - 1) return false;
    j++;
  }
  return true;
}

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
  /**
   * Isi medan kontrak. `samakanLokasi` = penimpaan lokasi yang menyebut orang
   * lain untuk peran ini – ikut diisi nama yang sama (coretan/NIP-nya tidak
   * disentuh). `sebelum` = nama MARLIN yang diganti, untuk dialog.
   */
  | { tingkat: "kontrak"; peran: PeranKawal; nama: string; sebelum: string | null; userIdKawal: number | null; samakanLokasi: string[] }
  | { tingkat: "lokasi"; peran: PeranKawal; locationId: string; nama: string; sebelum: string | null; userIdKawal: number | null };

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

    // Seragam → isi di kontrak. Untuk peran per lokasi (Wakil Sah, COTL,
    // Pengawas Lapangan) SETIAP lokasi paket harus punya data Kawal dan sepakat
    // – lokasi tanpa data bisa saja orangnya lain (teguran user 2026-11-29:
    // "pengawas lapangan, kan tiap lokasi berbeda, kenapa itu kamu samakan").
    const seragam =
      perOrang.size === 1 && (!medan.lokasi || [...perOrang.values()][0]!.lokasi.length === pasangan.length);
    if (seragam) {
      const g = [...perOrang.values()][0]!;
      const nama = namaTerlengkap(g.orang);
      const samakanLokasi = medan.lokasi
        ? pasangan.filter((p) => !kosong(p.lokasi[medan.lokasi!]) && !orangSama(p.lokasi[medan.lokasi!], nama)).map((p) => p.lokasi.id)
        : [];
      const sebelum = kontrak[medan.kontrak];
      if (!orangSama(sebelum, nama) || samakanLokasi.length) {
        hasil.tulis.push({ tingkat: "kontrak", peran, nama, sebelum: sebelum ?? null, userIdKawal: g.orang[0]!.userId, samakanLokasi });
      }
      continue;
    }

    if (!medan.lokasi && perOrang.size > 1) {
      hasil.tidakSeragam.push({
        peran,
        sebaran: [...perOrang.values()].map((g) => ({ nama: namaTerlengkap(g.orang), lokasi: g.lokasi.map((p) => p.lokasi.name) })),
      });
      continue;
    }
    if (!medan.lokasi) continue;
    // Tidak seragam (atau ada lokasi tanpa data Kawal) → isi per lokasi, hanya
    // yang orangnya beda dari nilai efektif. Lokasi tanpa data tidak disentuh.
    for (const g of perOrang.values()) {
      const nama = namaTerlengkap(g.orang);
      for (const p of g.lokasi) {
        const sebelum = nilaiEfektif(kontrak, p.lokasi, peran).nilai;
        if (orangSama(sebelum, nama)) continue;
        hasil.tulis.push({ tingkat: "lokasi", peran, locationId: p.lokasi.id, nama, sebelum, userIdKawal: g.orang[0]!.userId });
      }
    }
  }
  return hasil;
}

/** Kunci satu baris rencana – yang dikirim layar saat dicentang (nama tidak pernah dikirim). */
export function kunciTulis(t: TulisPersonel): string {
  return t.tingkat === "kontrak" ? `kontrak:${t.peran}` : `lokasi:${t.peran}:${t.locationId}`;
}
