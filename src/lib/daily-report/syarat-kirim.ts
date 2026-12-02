/**
 * SYARAT ISI LAPORAN HARIAN SEBELUM DIKIRIM: TENAGA & MATERIAL (DECISIONS 814).
 *
 * Teguran user 2026-11-30: *"fokus laporan harian harusnya isi tenaga dan
 * material harus terisi, kenapa sering terlewat?"*. Sebelum ini syarat kirim
 * hanya "minimal satu item pekerjaan, material, atau alat" – tenaga tidak
 * pernah diperiksa, material tidak wajib selama ada item. Jadi keduanya
 * terlewat tanpa satu pun pengingat.
 *
 * - TENAGA: hari kerja wajib menyebut tenaga (jumlah > 0).
 * - MATERIAL: yang dicatat adalah material MASUK, dan tidak tiap hari ada
 *   kiriman. Jadi "terisi" = minimal satu baris material, ATAU dinyatakan
 *   tegas "tidak ada material masuk hari ini" – sama dengan pola hari nihil:
 *   yang LUPA ditolak, yang memang tidak ada dinyatakan, tidak dikarang.
 * - Hari yang dinyatakan TIDAK ADA KEGIATAN tidak diperiksa (tidak ada kerja).
 *
 * Satu aturan dipakai server (penolak) dan layar (daftar periksa). Murni.
 */

export type IsiPelengkap = {
  nihil: boolean;
  jumlahTenaga: number;
  jumlahMaterial: number;
  tanpaMaterial: boolean;
};

export type KurangPelengkap = "tenaga" | "material";

export function kurangPelengkap(p: IsiPelengkap): KurangPelengkap[] {
  if (p.nihil) return [];
  const kurang: KurangPelengkap[] = [];
  if (!(p.jumlahTenaga > 0)) kurang.push("tenaga");
  if (p.jumlahMaterial === 0 && !p.tanpaMaterial) kurang.push("material");
  return kurang;
}

export const PESAN_KURANG: Record<KurangPelengkap, string> = {
  tenaga: "Tenaga kerja belum diisi – isi jumlah tenaga per keahlian di Pelengkap, lalu Simpan Pelengkap.",
  material:
    "Material belum diisi – isi material masuk hari ini, atau centang \"Tidak ada material masuk hari ini\" di Pelengkap, lalu Simpan Pelengkap.",
};

/** Isi pelengkap yang TERSIMPAN – satu tempat menjumlah tenaga untuk layar. */
export function isiPelengkapTersimpan(r: {
  noActivity: boolean;
  tanpaMaterial: boolean;
  workers: readonly { count: number }[];
  materials: readonly unknown[];
}): IsiPelengkap {
  return {
    nihil: r.noActivity,
    jumlahTenaga: r.workers.reduce((n, w) => n + w.count, 0),
    jumlahMaterial: r.materials.length,
    tanpaMaterial: r.tanpaMaterial,
  };
}
