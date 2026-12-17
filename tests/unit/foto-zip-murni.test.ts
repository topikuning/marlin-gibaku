import { describe, expect, it } from "vitest";
import {
  bagianNamaZip,
  ekstensiFoto,
  namaFolderLokasi,
  namaFotoZip,
  pilihFotoTerakhir,
  waktuNamaFoto,
} from "@/lib/foto-zip/murni";

/** DECISIONS 823 – ZIP 10 foto terakhir per lokasi. */
describe("pilihFotoTerakhir", () => {
  const f = (id: string, exif: string | null, unggah: string) => ({
    id,
    exifTakenAt: exif ? new Date(exif) : null,
    createdAt: new Date(unggah),
  });

  it("menurut waktu potret bila ada, selain itu waktu unggah; paling baru dulu", () => {
    const daftar = [
      f("a", "2026-12-01T01:00:00Z", "2026-12-10T00:00:00Z"), // dikirim belakangan, dipotret lama
      f("b", null, "2026-12-05T00:00:00Z"),
      f("c", "2026-12-08T00:00:00Z", "2026-12-08T00:05:00Z"),
    ];
    expect(pilihFotoTerakhir(daftar).map((x) => x.id)).toEqual(["c", "b", "a"]);
  });

  it("paling banyak n; seri waktu: unggah lebih baru dulu, lalu id – urutan tetap", () => {
    const daftar = Array.from({ length: 14 }, (_, i) => f(`f${String(i).padStart(2, "0")}`, null, `2026-12-${String(i + 1).padStart(2, "0")}T00:00:00Z`));
    const pilih = pilihFotoTerakhir(daftar);
    expect(pilih).toHaveLength(10);
    expect(pilih[0].id).toBe("f13");
    expect(pilih.at(-1)!.id).toBe("f04");
    const kembar = [f("y", "2026-12-01T00:00:00Z", "2026-12-02T00:00:00Z"), f("x", "2026-12-01T00:00:00Z", "2026-12-02T00:00:00Z")];
    expect(pilihFotoTerakhir(kembar).map((x) => x.id)).toEqual(["x", "y"]);
    expect(pilihFotoTerakhir(daftar, 3)).toHaveLength(3);
  });
});

describe("penamaan di dalam ZIP", () => {
  it("nama lokasi: karakter terlarang Windows & garis miring diganti; nama sama diberi (2)", () => {
    const peta = namaFolderLokasi([
      { id: "1", name: "Kedung/Paksa: Barat?" },
      { id: "2", name: "Pasar Banggi" },
      { id: "3", name: "pasar banggi" },
      { id: "4", name: "   " },
    ]);
    expect(peta.get("1")).toBe("Kedung-Paksa- Barat-");
    expect(peta.get("2")).toBe("Pasar Banggi");
    expect(peta.get("3")).toBe("pasar banggi (2)");
    expect(peta.get("4")).toBe("Lokasi");
  });

  it("titik/spasi di ujung nama dibuang (Windows menolaknya)", () => {
    expect(bagianNamaZip("Desa Tengah. ", "x")).toBe("Desa Tengah");
    expect(bagianNamaZip("...", "cadangan")).toBe("cadangan");
  });

  it("ganti baris dan tab jadi spasi, kata tidak menempel (uraian RAB dari Excel)", () => {
    expect(bagianNamaZip("Pondasi\ntapak\r\nbeton\tK-225", "x")).toBe("Pondasi tapak beton K-225");
    expect(bagianNamaZip("Galian\u0007tanah", "x")).toBe("Galiantanah");
  });

  it("nama perangkat Windows (CON, NUL, AUX, COM1…) diberi garis bawah, nama biasa tidak", () => {
    expect(namaFolderLokasi([{ id: "1", name: "Aux" }]).get("1")).toBe("Aux_");
    expect(bagianNamaZip("CON", "x")).toBe("CON_");
    expect(bagianNamaZip("com1", "x")).toBe("com1_");
    expect(bagianNamaZip("Nul.Barat", "x")).toBe("Nul_.Barat");
    expect(bagianNamaZip("Console", "x")).toBe("Console");
    expect(bagianNamaZip("COM10", "x")).toBe("COM10");
    expect(bagianNamaZip("Desa Con", "x")).toBe("Desa Con");
  });

  it("jam WIB, tanpa titik dua", () => {
    expect(waktuNamaFoto(new Date("2026-12-10T07:05:00Z"))).toBe("2026-12-10 14.05");
    // Lewat tengah malam WIB = sudah tanggal berikutnya.
    expect(waktuNamaFoto(new Date("2026-12-10T17:30:00Z"))).toBe("2026-12-11 00.30");
  });

  it("nama foto: nomor urut, waktu, judul, ekstensi dari kunci berkas", () => {
    expect(namaFotoZip({ urut: 1, waktu: new Date("2026-12-10T07:05:00Z"), judul: "Pondasi tapak", kunci: "x/y.jpg" })).toBe(
      "01 – 2026-12-10 14.05 – Pondasi tapak.jpg",
    );
    expect(namaFotoZip({ urut: 10, waktu: new Date("2026-12-10T07:05:00Z"), judul: 'Galian "A" / B', kunci: "x/y.WEBP" })).toBe(
      "10 – 2026-12-10 14.05 – Galian -A- - B.webp",
    );
    // Judul panjang berakhir emoji di batas potong: emojinya utuh, tidak terbelah.
    const judul = `${"a".repeat(79)}👷 sisa`;
    const nama = namaFotoZip({ urut: 1, waktu: new Date("2026-12-10T07:05:00Z"), judul, kunci: "x/y.jpg" });
    expect(nama).toBe(`01 – 2026-12-10 14.05 – ${"a".repeat(79)}👷.jpg`);
    // Emoji bertanda warna kulit / gabungan ZWJ dihitung SATU karakter: utuh atau tidak sama sekali.
    for (const emoji of ["👍🏽", "👨‍👩‍👧"]) {
      const n = namaFotoZip({ urut: 1, waktu: new Date("2026-12-10T07:05:00Z"), judul: `${"a".repeat(79)}${emoji}sisa`, kunci: "x/y.jpg" });
      expect(n).toBe(`01 – 2026-12-10 14.05 – ${"a".repeat(79)}${emoji}.jpg`);
    }
    // Titik di ujung potongan dibuang: tidak ada "..jpg".
    expect(
      namaFotoZip({ urut: 1, waktu: new Date("2026-12-10T07:05:00Z"), judul: `${"a".repeat(79)}.lanjutan`, kunci: "x/y.jpg" }),
    ).toBe(`01 – 2026-12-10 14.05 – ${"a".repeat(79)}.jpg`);
    // Judul penuh emoji keluarga (18 bita sebutir): nama tetap ≤ 255 bita –
    // batas nama berkas Linux/macOS – dan emojinya utuh.
    const keluarga = namaFotoZip({ urut: 1, waktu: new Date("2026-12-10T07:05:00Z"), judul: "👨‍👩‍👧".repeat(40), kunci: "x/y.jpg" });
    expect(Buffer.byteLength(keluarga)).toBeLessThanOrEqual(255);
    expect(keluarga).toMatch(/^01 – 2026-12-10 14\.05 – (👨‍👩‍👧)+\.jpg$/u);
    // Emoji melewati 120 unit UTF-16 tidak dibelah jadi separuh karakter
    // (surrogate yatim berubah jadi "�" saat ZIP ditulis).
    const panjang = namaFotoZip({ urut: 1, waktu: new Date("2026-12-10T07:05:00Z"), judul: `a${"😀".repeat(60)}`, kunci: "x/y.jpg" });
    expect(Buffer.from(panjang, "utf8").toString("utf8")).toBe(panjang);
    expect(bagianNamaZip(`a${"😀".repeat(60)}`, "x")).toMatch(/^a(😀)+$/u);
    expect(ekstensiFoto("x/y.jpeg")).toBe("jpg");
    expect(ekstensiFoto("x/y")).toBe("jpg");
  });
});
