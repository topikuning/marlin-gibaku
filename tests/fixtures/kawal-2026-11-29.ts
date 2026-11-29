/**
 * Baris Kawal SINTETIS berbentuk respons 2026-11-29 (DECISIONS 808).
 *
 * Bedanya dengan bentuk 2026-10-18 (`kawal-sintetis.ts`):
 * - field personel ikut diambil: nama + `*_user_id` per peran;
 * - nomor HP: HANYA tiga peran pengawas (Team Leader, COTL, Pengawas
 *   Lapangan) yang boleh keluar dari parser; nomor lain tetap dibuang;
 * - kontrak pengawas, adendum, `kurva_kontrak_kumulatif` (teks dipisah koma);
 * - `kurva_k_json`, `kurva_r_json`, `kurva_a1..a3_json`, `kurva_pelaksana_json`
 *   sudah TIDAK ADA lagi di respons.
 *
 * Semua nama dan nomor karangan. Nomor yang TIDAK BOLEH tersimpan memakai
 * nilai `TERLARANG.*` supaya uji bisa membuktikan nilainya tidak ke mana-mana.
 */

import { barisKawal, type OpsiBaris } from "./kawal-sintetis";

/** Nomor & data yang tidak boleh keluar dari parser – dicari di hasil parse/DB. */
export const TERLARANG = {
  hpPpk: "081311110001",
  hpWakilSah: "081311110002",
  hpPelaksana: "081311110003",
  hpPicPelaksana: "081311110004",
  pelaksanaHp: "081311110005",
  hpDirektur: "081311110006",
  direkturHp: "081311110007",
  hpPicWilayah: "081311110008",
  nomorPenyuluh: "081311110009",
  token: "token-terlarang-2911",
  cctv: "rtsp://cctv.terlarang/2911",
  gambar: "gambar/terlarang-2911.jpg",
  video: "video/terlarang-2911.mp4",
  penyuluh: "Penyuluh Terlarang Contoh",
} as const;

/** Nomor WA tiga peran pengawas dalam bentuk mentah Kawal yang tidak seragam. */
export const WA_PENGAWAS = {
  pusat: "082322754188", // berawalan 0
  wilayah: "85255598568", // tanpa 0
  lapangan: "+62 812-3456-7003", // +62, spasi, strip
} as const;

export type OpsiPersonel = OpsiBaris & {
  ppk?: string | null;
  ppkUserId?: number | string | null;
  wakilSah?: string | null;
  wakilSahUserId?: number | string | null;
  pusat?: string | null;
  pusatUserId?: number | string | null;
  waPusat?: string | number | null;
  wilayah?: string | null;
  wilayahUserId?: number | string | null;
  waWilayah?: string | number | null;
  pengawas?: string | null;
  pengawasUserId?: number | string | null;
  waPengawas?: string | number | null;
  pengawasan?: string | null;
  kontrakPengawas?: string | null;
  adendum?: unknown;
};

const ada = <T>(v: T | undefined, cadangan: T): T => (v === undefined ? cadangan : v);

export function barisKawal2911(o: OpsiPersonel): Record<string, unknown> {
  const b = barisKawal(o);
  for (const k of Object.keys(b)) {
    if (/^kurva_.+_json$/.test(k)) delete b[k];
    // Bentuk lama memakai nilai penanda sendiri untuk field pribadi.
    if (/^no_hp|_no_hp$|^nama_|^ppk|^wakil_sah|^direktur|^pengawas_|^token|^cctv|^banner/.test(k) && k !== "nama_knmp" && k !== "nama_kabupaten" && k !== "nama_provinsi") delete b[k];
  }
  return {
    ...b,
    tahun: 2026,
    ppk: ada(o.ppk, "Umar Contoh, S.Pi, M.Si (Kepala Balai Contoh)"),
    ppk_user_id: ada(o.ppkUserId, "101"),
    no_hp_ppk: TERLARANG.hpPpk,
    wakil_sah: ada(o.wakilSah, `Wakil Contoh ${o.id}`),
    wakil_sah_user_id: ada(o.wakilSahUserId, 2000 + o.id),
    no_hp_wakil_sah: TERLARANG.hpWakilSah,
    pengawas_pusat: ada(o.pusat, "ABRAHAM CONTOH, S.T"),
    pengawas_pusat_user_id: ada(o.pusatUserId, 301),
    no_hp_pengawas_pusat: ada(o.waPusat, WA_PENGAWAS.pusat),
    pengawas_wilayah: ada(o.wilayah, "Achmad Contoh, ST., MT"),
    pengawas_wilayah_user_id: ada(o.wilayahUserId, "401"),
    no_hp_pengawas_wilayah: ada(o.waWilayah, WA_PENGAWAS.wilayah),
    nama_pengawas: ada(o.pengawas, "Arulin Contoh S. Lolok,ST (K3)"),
    pengawas_user_id: ada(o.pengawasUserId, 501),
    no_hp_pengawas: ada(o.waPengawas, WA_PENGAWAS.lapangan),
    pengawasan: ada(o.pengawasan, "Arulin Contoh S. Lolok,ST (K3)"),
    pic_wilayah: "Fauzie Contoh",
    pic_wilayah_label: "Wilayah II",
    no_hp_pic_wilayah: TERLARANG.hpPicWilayah,
    direktur_nama: "Direktur Contoh",
    direktur: "Direktur Contoh",
    direktur_user_id: 601,
    no_hp_direktur: TERLARANG.hpDirektur,
    direktur_no_hp: TERLARANG.direkturHp,
    nama_project_manager: "PT Penyedia Contoh",
    nama_pic_pelaksana: "Pic Pelaksana Contoh",
    no_hp_pelaksana: TERLARANG.hpPelaksana,
    no_hp_pic_pelaksana: TERLARANG.hpPicPelaksana,
    pelaksana_no_hp: TERLARANG.pelaksanaHp,
    nama_penyuluh: TERLARANG.penyuluh,
    nomor_penyuluh: TERLARANG.nomorPenyuluh,
    no_kontrak_pengawas: ada(o.kontrakPengawas, "KONSULTAN/CONTOH/1"),
    nilai_kontrak_pengawas: "Rp 12.500.000.000",
    has_adendum: ada(o.adendum, 1),
    latest_adendum_label: "Adendum 1",
    adendum_date_penyedia: "2026-10-05",
    kurva_kontrak_kumulatif: "0,1.5,4.25,9",
    token_id: TERLARANG.token,
    cctv_01: TERLARANG.cctv,
    gambar_progres: TERLARANG.gambar,
    video_progres: TERLARANG.video,
    banner: "banner/terlarang.png",
  };
}
