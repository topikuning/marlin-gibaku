/**
 * FOTO DOKUMENTASI KE DRIVE TANPA MELIHAT STATUS – bagian MURNI (DECISIONS 821).
 *
 * Permintaan user 2026-12-15: foto laporan harian dinaikkan ke Drive apa pun
 * status laporannya (draft, dikirim, perlu koreksi, disetujui, final), ke
 * folder foto harian DAN ke dokumentasi per bangunan.
 *
 * Laporan yang belum final masih bisa berubah. Nama berkas foto di Drive
 * mengikuti NOMOR URUT foto di laporan ("<tanggal> <lokasi> 03.jpg"), jadi
 * foto yang dihapus menggeser nomor foto di belakangnya. Rencana ini menjawab
 * dua hal dari jejak unggah yang ada:
 *
 *  - foto mana yang perlu diunggah: belum pernah naik, nomornya bergeser, atau
 *    berkasnya sudah ditimpa foto lain;
 *  - berkas mana yang usang: namanya bukan lagi nama foto mana pun di laporan
 *    itu. Tanpa ini foto yang bergeser tertinggal dobel di folder.
 *
 * Yang sudah tepat di Drive tidak diunggah ulang, jadi tombolnya aman ditekan
 * berulang. Berkas tanpa `photoId` (PDF laporan, unggahan sebelum 666) tidak
 * pernah disebut usang: pemiliknya tidak diketahui.
 */
import { photoFileName, photoMimeFromKey } from "./folders";

export type JejakFoto = {
  fileName: string;
  fileId: string;
  photoId: string | null;
  createdAt: Date;
};

export type RencanaFotoHarian = {
  /** Foto (id) yang perlu diunggah, dalam urutan laporan. */
  unggah: Set<string>;
  /** Berkas Drive (id) yang tidak lagi mewakili foto mana pun di laporan ini. */
  usang: string[];
};

export function rencanaFotoHarian(
  photos: { id: string; r2Key: string }[],
  rows: JejakFoto[],
  ctx: { dateKey: string; locationName: string },
): RencanaFotoHarian {
  const terakhirFoto = new Map<string, JejakFoto>();
  const terakhirBerkas = new Map<string, JejakFoto>();
  for (const r of rows) {
    if (r.photoId) {
      const a = terakhirFoto.get(r.photoId);
      if (!a || r.createdAt > a.createdAt) terakhirFoto.set(r.photoId, r);
    }
    const b = terakhirBerkas.get(r.fileId);
    if (!b || r.createdAt > b.createdAt) terakhirBerkas.set(r.fileId, r);
  }

  const unggah = new Set<string>();
  const namaIngin = new Set<string>();
  photos.forEach((p, i) => {
    const nama = photoFileName({ ...ctx, index: i + 1, ext: photoMimeFromKey(p.r2Key).ext });
    namaIngin.add(nama);
    const r = terakhirFoto.get(p.id);
    // Tepat = berkas terakhirnya bernama sesuai nomor sekarang DAN isinya masih
    // foto ini (belum ditimpa foto lain yang pernah memakai nomor yang sama).
    const tepat = r !== undefined && r.fileName === nama && terakhirBerkas.get(r.fileId)?.photoId === p.id;
    if (!tepat) unggah.add(p.id);
  });

  // Berkas bernama salah satu nama yang diinginkan akan ditimpa unggahan ini
  // (atau memang sudah tepat), jadi tidak usang.
  const usang: string[] = [];
  for (const [fileId, r] of terakhirBerkas) {
    if (r.photoId && !namaIngin.has(r.fileName)) usang.push(fileId);
  }
  return { unggah, usang };
}
