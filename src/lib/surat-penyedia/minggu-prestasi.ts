import { mingguTercapai } from "@/lib/progress-calc";

/**
 * USULAN "MINGGU PRESTASI TERCAPAI" DARI PERSEN YANG DIKETIK (DECISIONS 820).
 *
 * Minggu prestasi menjadi batas berkas termin (laporan, dokumentasi per item,
 * Kurva S – DECISIONS 721/779). Permintaan user 2026-12-15: *"aku ingin isi
 * termin 1 dengan progress kumulatif 27%, maka semua dokumentasi hingga 27%
 * diisi ke folder termin 1"*. Jadi usulan minggunya mengikuti persen yang
 * diketik, bukan ambang termin: minggu PERTAMA kurva-S MARLIN mencapai angka
 * itu. Persen kosong/tidak sah → ambang termin (perilaku 722).
 *
 * Usulan saja: yang disimpan tetap minggu yang dipilih orang. Murni, aman
 * dipakai di peramban.
 */

/** "26,6" / "26.6" / " 27 " → angka 0–100; kosong atau tidak sah → null. */
export function bacaPersenKetik(teks: string): number | null {
  const s = teks.trim();
  if (s === "") return null;
  if (!/^\d+([.,]\d+)?$/.test(s)) return null;
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : null;
}

/**
 * Realisasi per minggu dibulatkan SEPERTI YANG TAMPIL di pilihan minggu
 * (`formatPct`, satu desimal): orang yang membaca "27,0%" lalu mengetik 27
 * mengharapkan minggu itu, bukan minggu sesudahnya karena 26,96 < 27.
 */
function sepertiTampil(pct: readonly (number | null)[]): (number | null)[] {
  return pct.map((v) => (v == null ? null : Math.round(v * 10) / 10));
}

export type UsulanMingguPrestasi = {
  /** Minggu pertama yang mencapai `target`; null = kurva-S MARLIN belum sampai. */
  minggu: number | null;
  target: number;
  /** true = target dari persen yang diketik; false = ambang termin. */
  dariKetik: boolean;
};

export function usulanMingguPrestasi(
  pctMingguan: readonly (number | null)[],
  persenKetik: string,
  ambangPct: number,
): UsulanMingguPrestasi {
  const ketik = bacaPersenKetik(persenKetik);
  const target = ketik ?? ambangPct;
  return { minggu: mingguTercapai(sepertiTampil(pctMingguan), target), target, dariKetik: ketik !== null };
}
