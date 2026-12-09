import { formatPct, formatTanggal } from "@/lib/format";
import type { ProgresKawalPaket } from "@/lib/progress-calc";
import {
  AMBANG_BAWAAN,
  bandingkanProgres,
  formatSelisihPp,
  LABEL_ARAH,
  labelTingkat,
  TONE_TINGKAT,
  type AmbangSelisih,
  type Perbandingan,
} from "./compare";

/**
 * KALIMAT progres Kawal per paket (DECISIONS 817) – MURNI, tanpa DB, aman
 * dipakai komponen klien. Tidak ada rumus progres di sini: angkanya sudah jadi
 * dari `progresKawalPaket`, selisihnya dari `bandingkanProgres` – pembanding
 * yang sama dengan halaman per lokasi.
 *
 * Seperti `progres-paket-teks.ts`: angka sebagian WAJIB mengaku sebagian di
 * teks selnya sendiri (ikut ke CSV), dan sel tanpa angka menulis sebabnya.
 */

export type KawalPaketTampil = ProgresKawalPaket & { lokasiDihitung: number };

export type PenugasanPaket = {
  /** Lokasi paket di luar penugasan pembaca; 0 untuk peran lintas-lokasi. */
  lokasiTersembunyi: number;
  /** Seluruh lokasi paket, termasuk yang tidak terlihat. */
  lokasiTotal: number;
};

export type RingkasKawalPaket = {
  /** Teks sel & CSV. */
  teks: string;
  /** Keterangan tooltip: dasar angkanya dan lokasi yang tidak ikut. */
  catatan: string;
  perbandingan: Perbandingan;
  /**
   * true = lokasi yang ditimbang sama dengan progres agregat MARLIN paket ini
   * (tidak ada lokasi ber-RAB yang keluar karena Kawal), jadi pembandingnya
   * boleh disebut "progres agregat" dan bukan "MARLIN di lokasi yang sama".
   */
  samaDenganAgregat: boolean;
};

/** Sebab tidak ada angka, sependek mungkin – ia tampil di sel sempit. */
function teksTanpaAngka(k: KawalPaketTampil, tugas: PenugasanPaket): string {
  if (tugas.lokasiTotal === 0) return "belum ada lokasi";
  if (tugas.lokasiTersembunyi === tugas.lokasiTotal) return "lokasi di luar penugasan Anda";
  if (k.lokasiDihitung === 0) return "tidak ada lokasi yang dihitung";
  if (k.lokasiTanpaRab === k.lokasiDihitung) return "belum ada RAB aktif";
  if (k.lokasiTanpaRab + k.lokasiBelumBerpasangan === k.lokasiDihitung) return "belum berpasangan";
  return "belum ada angka Kawal";
}

/** Kalimat tooltip untuk paket tanpa angka Kawal. */
function catatanTanpaAngka(k: KawalPaketTampil, tugas: PenugasanPaket): string {
  if (tugas.lokasiTotal === 0) return "Paket ini belum punya lokasi.";
  if (tugas.lokasiTersembunyi === tugas.lokasiTotal) return `Seluruh ${tugas.lokasiTotal} lokasi paket ini di luar penugasan Anda.`;
  if (k.lokasiDihitung === 0) return "Tidak ada lokasi paket ini yang ikut dihitung.";
  if (k.lokasiTanpaRab === k.lokasiDihitung) {
    return "Belum ada lokasi yang punya revisi RAB aktif, jadi angka Kawal belum bisa ditimbang.";
  }
  const bagian = [];
  if (k.lokasiBelumBerpasangan > 0) bagian.push(`${k.lokasiBelumBerpasangan} lokasi belum berpasangan dengan data Kawal.`);
  if (k.lokasiTanpaAngkaKawal > 0) bagian.push(`${k.lokasiTanpaAngkaKawal} lokasi berpasangan, tapi Kawal belum mengirim angka progresnya.`);
  if (k.lokasiTanpaRab > 0) bagian.push(`${k.lokasiTanpaRab} lokasi belum punya RAB aktif.`);
  return bagian.join(" ");
}

/** "2 dari 5 lokasi" – hanya bila angkanya memang tidak mencakup semua lokasi. */
export function cakupanKawalPaket(k: KawalPaketTampil, tugas: PenugasanPaket): string | null {
  if (tugas.lokasiTersembunyi > 0) return `${k.lokasiIkut} dari ${tugas.lokasiTotal} lokasi paket`;
  return k.lokasiIkut < k.lokasiDihitung ? `${k.lokasiIkut} dari ${k.lokasiDihitung} lokasi` : null;
}

export function ringkasKawalPaket(
  k: KawalPaketTampil,
  tugas: PenugasanPaket,
  ambang: AmbangSelisih = AMBANG_BAWAAN,
): RingkasKawalPaket {
  const perbandingan = bandingkanProgres(k.marlinPct, k.kawalPct, k.mingguTerjauh, ambang);
  const samaDenganAgregat = k.lokasiBelumBerpasangan + k.lokasiTanpaAngkaKawal === 0;
  if (k.kawalPct == null) {
    return { teks: teksTanpaAngka(k, tugas), catatan: catatanTanpaAngka(k, tugas), perbandingan, samaDenganAgregat };
  }
  const cakupan = cakupanKawalPaket(k, tugas);
  const teks = cakupan ? `${formatPct(k.kawalPct)} · ${cakupan}` : formatPct(k.kawalPct);

  const bagian = [
    `Progres pengawas di Kawal, ditimbang nilai RAB aktif tiap lokasi – bobot yang sama dengan progres agregat MARLIN. Gabungan ${k.lokasiIkut} lokasi.`,
  ];
  if (k.marlinPct != null && perbandingan.selisihPp != null) {
    const pembanding = samaDenganAgregat ? "Progres agregat MARLIN" : "MARLIN di lokasi yang sama";
    bagian.push(`${pembanding} ${formatPct(k.marlinPct)}, selisih ${formatSelisihPp(perbandingan.selisihPp)}.`);
  }
  if (k.lokasiBelumBerpasangan > 0) bagian.push(`${k.lokasiBelumBerpasangan} lokasi belum berpasangan dengan Kawal.`);
  if (k.lokasiTanpaAngkaKawal > 0) bagian.push(`${k.lokasiTanpaAngkaKawal} lokasi tanpa angka dari Kawal.`);
  if (k.lokasiTanpaRab > 0) bagian.push(`${k.lokasiTanpaRab} lokasi belum punya RAB aktif.`);
  if (k.lokasiBelumMulai > 0) {
    bagian.push(`${k.lokasiBelumMulai} lokasi belum mulai menurut Kawal – tetap ikut dihitung.`);
  }
  if (k.berubahTertua) bagian.push(`Angka Kawal yang paling lama tidak berubah: ${formatTanggal(k.berubahTertua)}.`);
  if (tugas.lokasiTersembunyi > 0) {
    bagian.push(`${tugas.lokasiTersembunyi} lokasi paket ini di luar penugasan Anda – angka ini BUKAN progres seluruh paket.`);
  }
  return { teks, catatan: bagian.join(" "), perbandingan, samaDenganAgregat };
}

/** Label selisih untuk lencana: arah bila dinilai, "Belum dinilai" bila tidak. */
export function labelSelisihPaket(p: Perbandingan, ambang: AmbangSelisih = AMBANG_BAWAAN) {
  return {
    teks: p.selisihPp != null ? formatSelisihPp(p.selisihPp) : "–",
    label: p.tingkat === "tidak_dinilai" ? labelTingkat(p.tingkat, ambang) : p.arah ? LABEL_ARAH[p.arah] : "",
    tingkat: labelTingkat(p.tingkat, ambang),
    tone: TONE_TINGKAT[p.tingkat],
  };
}
