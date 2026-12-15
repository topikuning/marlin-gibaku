/*
 * FOTO DOKUMENTASI KE DRIVE TANPA MELIHAT STATUS LAPORAN (DECISIONS 821).
 *
 * Permintaan user 2026-12-15: "tanpa peduli statusnya, aku butuh pemaksaan,
 * mau itu draft atau kirim (selain final) untuk ambil dokumentasi foto di
 * laporan harian maupun per kategori/sarana".
 *
 * Laporan yang belum final masih bisa berubah: foto ditambah, dihapus, dan
 * nomornya bergeser. Yang dibuktikan di sini: hanya foto yang belum tepat di
 * Drive yang diunggah, dan berkas yang tidak lagi mewakili foto mana pun
 * disebut supaya dibuang – bukan ditinggal jadi foto dobel.
 */
import { describe, expect, it } from "vitest";
import { rencanaFotoHarian, type JejakFoto } from "@/lib/gdrive/foto-paksa-murni";

const ctx = { dateKey: "2026-12-10", locationName: "Kedung Uji" };
const nama = (n: number) => `2026-12-10 Kedung Uji ${String(n).padStart(2, "0")}.jpg`;
const foto = (id: string) => ({ id, r2Key: `foto/${id}.jpg` });
const jejak = (photoId: string | null, n: number, fileId: string, jam: number): JejakFoto => ({
  photoId,
  fileName: nama(n),
  fileId,
  createdAt: new Date(`2026-12-10T${String(jam).padStart(2, "0")}:00:00Z`),
});

describe("rencanaFotoHarian", () => {
  it("belum pernah naik → semua foto diunggah, tidak ada yang dibuang", () => {
    const r = rencanaFotoHarian([foto("A"), foto("B")], [], ctx);
    expect([...r.unggah]).toEqual(["A", "B"]);
    expect(r.usang).toEqual([]);
  });

  it("sudah naik dengan nama yang sama → tidak ada yang diunggah ulang", () => {
    const r = rencanaFotoHarian(
      [foto("A"), foto("B")],
      [jejak("A", 1, "f1", 1), jejak("B", 2, "f2", 1)],
      ctx,
    );
    expect(r.unggah.size).toBe(0);
    expect(r.usang).toEqual([]);
  });

  it("foto baru ditambah di belakang → hanya foto baru yang naik", () => {
    const r = rencanaFotoHarian(
      [foto("A"), foto("B"), foto("C")],
      [jejak("A", 1, "f1", 1), jejak("B", 2, "f2", 1)],
      ctx,
    );
    expect([...r.unggah]).toEqual(["C"]);
    expect(r.usang).toEqual([]);
  });

  it("foto tengah dihapus → nomor di belakangnya bergeser, berkas nomor terakhir usang", () => {
    // Semula A,B,C,D = 01..04. C dihapus: D kini 03, jadi D naik ulang sebagai
    // 03 (menimpa berkas 03 milik C) dan berkas 04 tidak lagi dipakai siapa pun.
    const r = rencanaFotoHarian(
      [foto("A"), foto("B"), foto("D")],
      [jejak("A", 1, "f1", 1), jejak("B", 2, "f2", 1), jejak("C", 3, "f3", 1), jejak("D", 4, "f4", 1)],
      ctx,
    );
    expect([...r.unggah]).toEqual(["D"]);
    expect(r.usang).toEqual(["f4"]);
  });

  it("berkas sebuah foto sudah ditimpa foto lain → foto itu naik lagi", () => {
    // f3 semula foto C, lalu ditimpa D (nama 03). C masih ada di laporan
    // dengan nomor 03 lagi (urutan dipulihkan) → isi f3 sekarang D, bukan C.
    const r = rencanaFotoHarian(
      [foto("A"), foto("B"), foto("C")],
      [jejak("A", 1, "f1", 1), jejak("B", 2, "f2", 1), jejak("C", 3, "f3", 1), jejak("D", 3, "f3", 2)],
      ctx,
    );
    expect([...r.unggah]).toEqual(["C"]);
    expect(r.usang).toEqual([]);
  });

  it("berkas tanpa photoId (PDF, unggahan lama) tidak pernah disebut usang", () => {
    const r = rencanaFotoHarian(
      [foto("A")],
      [
        jejak("A", 1, "f1", 1),
        { photoId: null, fileName: "Laporan Harian - Kedung Uji - 2026-12-10.pdf", fileId: "pdf", createdAt: new Date() },
        jejak(null, 7, "lama7", 0),
      ],
      ctx,
    );
    expect(r.unggah.size).toBe(0);
    expect(r.usang).toEqual([]);
  });

  it("ekstensi foto berubah → naik dengan nama baru, berkas lama usang", () => {
    const r = rencanaFotoHarian([{ id: "A", r2Key: "foto/A.png" }], [jejak("A", 1, "f1", 1)], ctx);
    expect([...r.unggah]).toEqual(["A"]);
    expect(r.usang).toEqual(["f1"]);
  });

  it("satu berkas yang pernah dipakai dua kali hanya disebut sekali", () => {
    const r = rencanaFotoHarian(
      [foto("A")],
      [jejak("A", 1, "f1", 1), jejak("X", 2, "f2", 1), jejak("Y", 2, "f2", 2)],
      ctx,
    );
    expect(r.usang).toEqual(["f2"]);
  });
});
