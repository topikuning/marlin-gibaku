/**
 * PEMETAAN PERAN PERSONEL KAWAL → MARLIN (DECISIONS 808).
 *
 * SATU-SATUNYA tempat yang menyebut field Kawal mana milik peran mana.
 * Parser, pembanding usulan, kontak WA pengawas, dan layar membaca dari sini.
 *
 * Dikonfirmasi user 2026-11-29 dengan mencocokkan kartu "Pengawas" di layar
 * Kawal (lokasi Buyat Tengah, Sulut) dengan field API: nama DAN 3 digit akhir
 * nomor HP cocok. Kunci orang = `*_user_id`, BUKAN nama – nama PPK yang sama
 * ditulis berbeda di lokasi berbeda.
 *
 * Nomor WA hanya untuk TIGA peran pengawas (keputusan user 2026-11-29). Peran
 * tanpa `fieldWa` tidak pernah membawa nomor keluar dari parser.
 *
 * Murni, tanpa basis data – parser mengimpornya.
 */

export const PETA_PERAN_KAWAL = {
  ppk: {
    label: "PPK",
    kunci: "ppk",
    fieldNama: "ppk",
    fieldUserId: "ppk_user_id",
    fieldWa: null,
    tingkat: "kontrak",
  },
  wakil_sah: {
    label: "Wakil Sah PPK",
    kunci: "wakilSah",
    fieldNama: "wakil_sah",
    fieldUserId: "wakil_sah_user_id",
    fieldWa: null,
    tingkat: "lokasi",
  },
  team_leader: {
    label: "Team Leader",
    kunci: "pengawasPusat",
    fieldNama: "pengawas_pusat",
    fieldUserId: "pengawas_pusat_user_id",
    fieldWa: "no_hp_pengawas_pusat",
    tingkat: "kontrak",
  },
  co_team_leader: {
    label: "Koordinator Team Leader (COTL)",
    kunci: "pengawasWilayah",
    fieldNama: "pengawas_wilayah",
    fieldUserId: "pengawas_wilayah_user_id",
    fieldWa: "no_hp_pengawas_wilayah",
    tingkat: "lokasi",
  },
  pengawas_lapangan: {
    label: "Pengawas Lapangan",
    kunci: "pengawas",
    fieldNama: "nama_pengawas",
    fieldUserId: "pengawas_user_id",
    fieldWa: "no_hp_pengawas",
    tingkat: "lokasi",
  },
} as const;

export type PeranKawal = keyof typeof PETA_PERAN_KAWAL;
export const PERAN_KAWAL = Object.keys(PETA_PERAN_KAWAL) as PeranKawal[];

/** Peran pengawas yang nomor WA-nya diambil – urutan tampil di kartu. */
export const PERAN_PENGAWAS = ["team_leader", "co_team_leader", "pengawas_lapangan"] as const;
export type PeranPengawas = (typeof PERAN_PENGAWAS)[number];

/** Daftar PUTIH field nomor HP. Field `no_hp*` lain tidak pernah dibaca. */
export const FIELD_WA_DIAMBIL: readonly string[] = PERAN_PENGAWAS.map((p) => PETA_PERAN_KAWAL[p].fieldWa);

export function adalahPeranKawal(v: unknown): v is PeranKawal {
  return typeof v === "string" && v in PETA_PERAN_KAWAL;
}
