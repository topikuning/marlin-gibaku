/**
 * ZIP "10 foto terakhir per lokasi" satu paket (DECISIONS 823) – bagian MURNI:
 * memilih foto, menamai folder lokasi dan berkas foto. Tanpa DB/jaringan.
 *
 * Permintaan user 2026-12-16: *"dari paket, aku ingin ambil 10 foto terakhir
 * per lokasi, yang di zip dalam satu file, terkelompok folder masing-masing
 * lokasi."*
 */

import { sanitizeSegment } from "@/lib/gdrive/folders";

export const JUMLAH_FOTO_TERAKHIR = 10;

/**
 * "Terakhir" = waktu POTRET (EXIF) bila ada, selain itu waktu unggah. Foto
 * yang dikirim belakangan tapi dipotret lebih dulu tidak menyerobot. Seri:
 * waktu unggah lebih baru dulu, lalu id – urutannya tetap sama tiap unduh.
 */
export function pilihFotoTerakhir<T extends { id: string; exifTakenAt: Date | null; createdAt: Date }>(
  daftar: readonly T[],
  n: number = JUMLAH_FOTO_TERAKHIR,
): T[] {
  const waktu = (f: T) => (f.exifTakenAt ?? f.createdAt).getTime();
  return [...daftar]
    .sort((a, b) => waktu(b) - waktu(a) || b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id))
    .slice(0, n);
}

/**
 * Satu bagian nama di dalam ZIP. Selain garis miring, karakter yang ditolak
 * Windows (`: * ? " < > |`) diganti – ZIP-nya paling sering dibuka di Windows.
 */
export function bagianNamaZip(raw: string, cadangan: string): string {
  const s = sanitizeSegment(raw.replace(/[:*?"<>|]/g, "-"))?.replace(/[. ]+$/, "");
  return s || cadangan;
}

/** Nama folder tiap lokasi; nama yang sama (setelah dibersihkan) diberi " (2)", " (3)". */
export function namaFolderLokasi(lokasi: readonly { id: string; name: string }[]): Map<string, string> {
  const hasil = new Map<string, string>();
  const terpakai = new Set<string>();
  for (const l of lokasi) {
    const dasar = bagianNamaZip(l.name, "Lokasi");
    let nama = dasar;
    for (let i = 2; terpakai.has(nama.toLowerCase()); i++) nama = `${dasar} (${i})`;
    terpakai.add(nama.toLowerCase());
    hasil.set(l.id, nama);
  }
  return hasil;
}

const JAM_WIB = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "2026-12-10 14.05" (WIB) – titik, bukan titik dua, supaya sah di Windows. */
export function waktuNamaFoto(t: Date): string {
  const p = Object.fromEntries(JAM_WIB.formatToParts(t).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}.${p.minute}`;
}

/** Ekstensi dari kunci berkas ber-cap; selain gambar yang dikenal dianggap .jpg. */
export function ekstensiFoto(kunci: string): string {
  const m = /\.(jpe?g|png|webp)$/i.exec(kunci);
  return m ? m[1].toLowerCase().replace("jpeg", "jpg") : "jpg";
}

const PEMECAH_GRAFEM = new Intl.Segmenter("id", { granularity: "grapheme" });

/** `n` karakter terlihat pertama dari `s` – satu emoji gabungan dihitung satu. */
export function potongGrafem(s: string, n: number): string {
  let hasil = "";
  let i = 0;
  for (const { segment } of PEMECAH_GRAFEM.segment(s)) {
    if (i++ >= n) break;
    hasil += segment;
  }
  return hasil;
}

/**
 * "01 – 2026-12-10 14.05 – Pondasi tapak.jpg". Nomor urut di depan supaya
 * penjelajah berkas mengurutkannya sama: 01 = paling baru.
 */
export function namaFotoZip(input: { urut: number; waktu: Date; judul: string; kunci: string }): string {
  // Dipotong per KARAKTER YANG TERLIHAT (grafem), bukan per unit UTF-16 atau
  // code point: emoji dari papan ketik HP (termasuk warna kulit dan emoji
  // gabungan) tidak boleh terbelah jadi karakter rusak di nama berkas. Titik
  // atau spasi di ujung potongan dibuang, seperti sebelum dipotong.
  const judul = potongGrafem(bagianNamaZip(input.judul, "Foto"), 80).replace(/[. ]+$/, "") || "Foto";
  return `${String(input.urut).padStart(2, "0")} – ${waktuNamaFoto(input.waktu)} – ${judul}.${ekstensiFoto(input.kunci)}`;
}
