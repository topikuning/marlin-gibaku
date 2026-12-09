import { COUNTED_REPORT_STATUSES } from "@/lib/lifecycle";
import { progresSebelumSesudah, type ItemTerbobot, type ProgresSebelumSesudah, type SelisihTerhitung } from "@/lib/progress-calc";
import type { LaporanMarlin, SelMarlin } from "./jenis";
import type { Rencana } from "./rencana";

/**
 * PRATINJAU PROGRES impor rekap harian (DECISIONS 815). MURNI – dipakai layar
 * (dihitung ulang tiap kali orang mengubah pilihan) dan uji.
 *
 * Rumus progresnya ada di lapisan hitung (`progresSebelumSesudah`). Di sini
 * hanya ditentukan, per sel yang akan ditulis, berapa volume yang TERHITUNG
 * sekarang dan berapa sesudahnya – dengan saringan yang sama dengan progres
 * resmi (`cumulativeVolumeByLineage`):
 * - laporan dikirim/disetujui/final terhitung; draft dan perlu koreksi tidak;
 * - baris draft adendum tidak terhitung sekarang, tapi impor menjadikannya
 *   baris kontrak, jadi sesudahnya terhitung bila laporannya terhitung;
 * - laporan BARU dibuat lalu dikirim, jadi dianggap terhitung. Yang gagal
 *   dikirim tetap draft dan disebut di layar hasil.
 */

/** Bahan dari server: item berbobot RAB aktif + rencana minggu ini. */
export type BahanProgres = {
  item: Record<string, ItemTerbobot>;
  /** Rencana kumulatif minggu ini (%); null bila lokasi belum punya kurva-S aktif. */
  rencanaPct: number | null;
};

export type PratinjauProgres = ProgresSebelumSesudah & {
  /** Tanggal laporan draft/perlu koreksi yang ikut diubah: angkanya baru terhitung setelah laporannya dikirim. */
  belumTerhitung: string[];
};

const TERHITUNG = new Set<string>(COUNTED_REPORT_STATUSES);

export function pratinjauProgres(
  rencana: Rencana,
  b: { marlin: Record<string, Record<string, SelMarlin>>; laporan: Record<string, LaporanMarlin>; progres: BahanProgres },
): PratinjauProgres {
  const selisih: SelisihTerhitung[] = [];
  const belum = new Set<string>();
  for (const it of rencana.item) {
    for (const p of it.perubahan) {
      if (p.ditahan) continue;
      const sel = b.marlin[it.lineageKey]?.[p.tanggal];
      const lap = b.laporan[p.tanggal];
      // Laporan baru: dibuat draft lalu langsung dikirim.
      const statusSesudah = lap ? lap.status : "dikirim";
      const sebelum = sel && sel.basis === "aktif" && TERHITUNG.has(sel.status) ? sel.volume : 0;
      const sesudah = p.aksi === "hapus" || !TERHITUNG.has(statusSesudah) ? 0 : p.ke;
      if (lap && !TERHITUNG.has(lap.status)) belum.add(p.tanggal);
      selisih.push({ lineageKey: it.lineageKey, sebelum, sesudah });
    }
  }
  return {
    ...progresSebelumSesudah(b.progres.item, selisih, b.progres.rencanaPct),
    belumTerhitung: [...belum].sort(),
  };
}
