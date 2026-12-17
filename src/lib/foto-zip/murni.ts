/**
 * ZIP "10 foto terakhir per lokasi" satu paket (DECISIONS 823) – bagian MURNI:
 * memilih foto, menamai folder lokasi dan berkas foto. Tanpa DB/jaringan.
 *
 * Permintaan user 2026-12-16: *"dari paket, aku ingin ambil 10 foto terakhir
 * per lokasi, yang di zip dalam satu file, terkelompok folder masing-masing
 * lokasi."*
 */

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

const PEMECAH_GRAFEM = new Intl.Segmenter("id", { granularity: "grapheme" });
const PENYANDI = new TextEncoder();

/**
 * Paling banyak `n` karakter TERLIHAT pertama dari `s` (satu emoji gabungan =
 * satu) dan paling banyak `bita` bita UTF-8. Dipotong hanya di batas grafem,
 * jadi emoji (termasuk warna kulit dan gabungan ZWJ) tidak pernah terbelah.
 */
export function potongGrafem(s: string, n: number, bita = Number.POSITIVE_INFINITY): string {
  let hasil = "";
  let i = 0;
  let b = 0;
  for (const { segment } of PEMECAH_GRAFEM.segment(s)) {
    const ukuran = PENYANDI.encode(segment).length;
    if (i >= n || b + ukuran > bita) break;
    hasil += segment;
    i++;
    b += ukuran;
  }
  return hasil;
}

/**
 * Batas satu bagian nama: 80 karakter terlihat DAN 160 bita. Nama berkas di
 * Linux/macOS paling panjang 255 bita, dan satu emoji keluarga sudah 18 bita –
 * 80 emoji akan membuat ZIP-nya gagal diekstrak. 160 bita menyisakan ruang
 * untuk nomor, waktu, dan ekstensi.
 */
const BATAS_KARAKTER = 80;
const BATAS_BITA = 160;

/**
 * Satu bagian nama di dalam ZIP. Garis miring dan karakter yang ditolak
 * Windows (`: * ? " < > |`) diganti – ZIP-nya paling sering dibuka di Windows.
 * Dipotong SENDIRI per grafem: `sanitizeSegment` memotong per unit UTF-16 dan
 * bisa membelah emoji. Titik/spasi di ujung dibuang sesudah dipotong (Windows
 * membuangnya diam-diam saat mengekstrak).
 */
export function bagianNamaZip(raw: string, cadangan: string): string {
  const bersih = raw
    .replace(/[/\\:*?"<>|]/g, "-")
    // Spasi dulu, baru karakter kendali: ganti baris dan tab (sering ada di
    // uraian RAB dari Excel) jadi spasi, bukan dihapus sampai kata menempel.
    .replace(/\s+/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim();
  const s = potongGrafem(bersih, BATAS_KARAKTER, BATAS_BITA).replace(/[. ]+$/, "");
  // Nama perangkat Windows (CON, NUL, AUX, COM1…) tidak bisa jadi nama folder
  // atau berkas di sana, juga bila diikuti titik ("Nul.Barat"): diberi "_".
  return s.replace(/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?=\.|$)/i, "$1_") || cadangan;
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

/**
 * "01 – 2026-12-10 14.05 – Pondasi tapak.jpg". Nomor urut di depan supaya
 * penjelajah berkas mengurutkannya sama: 01 = paling baru.
 */
export function namaFotoZip(input: { urut: number; waktu: Date; judul: string; kunci: string }): string {
  // Judul dipotong per grafem dengan batas karakter DAN bita (`bagianNamaZip`):
  // emoji dari papan ketik HP tidak terbelah, dan nama tetap muat 255 bita.
  const judul = bagianNamaZip(input.judul, "Foto");
  return `${String(input.urut).padStart(2, "0")} – ${waktuNamaFoto(input.waktu)} – ${judul}.${ekstensiFoto(input.kunci)}`;
}
