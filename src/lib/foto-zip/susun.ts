import "server-only";
import JSZip from "jszip";
import { db } from "@/lib/db";
import type { SessionUser } from "@/lib/auth/session";
import { accessibleLocationIds } from "@/lib/auth/session";
import { packageScopeWhere } from "@/lib/auth/scope";
import { can } from "@/lib/authz";
import { idLokasiDiarsipkan } from "@/lib/package/lingkup-lokasi";
import { r2GetFotoBercap } from "@/lib/photo-stamp/cap-latar";
import { JUMLAH_FOTO_TERAKHIR, namaFolderLokasi, namaFotoZip, pilihFotoTerakhir } from "./murni";

/**
 * ZIP "10 foto terakhir per lokasi" satu paket (DECISIONS 823).
 *
 * - Lokasi: lokasi AKTIF paket yang boleh dilihat pengguna (penugasan lokasi),
 *   satu folder per lokasi. Lokasi yang pencabutannya sudah DIARSIPKAN tidak
 *   ikut bagi yang tidak berhak melihat arsip – sama dengan halaman paket
 *   (ketetapan user 2026-09-06: arsip tidak meninggalkan bekas di layar umum).
 * - Foto: definisi galeri Foto Lapangan – foto laporan harian atau kegiatan di
 *   lokasi itu, apa pun status laporannya. Foto Cepat yang belum dipasang ke
 *   laporan tidak ikut: belum jelas fotonya untuk apa.
 * - Isi: versi BER-CAP (yang sama dengan galeri, PDF, dan Drive), bukan
 *   berkas asli – asli diunduh satu per satu dari galeri (DECISIONS 197).
 * - Yang terlewat (berkas tidak terbaca, lokasi tanpa foto) disebut di
 *   "Catatan.txt", bukan didiamkan.
 */

/** Berkas dibaca bersamaan sebanyak ini – penyimpanan tidak dibanjiri. */
const SEKALIGUS = 4;

export type HasilZipFoto =
  | { ok: true; buffer: Buffer; paket: string; lokasi: number; foto: number; terlewat: number }
  | { ok: false; status: 404 | 503; error: string };

const PILIH_FOTO = {
  id: true,
  r2Key: true,
  exifTakenAt: true,
  createdAt: true,
  reportItem: { select: { rabNode: { select: { name: true } } } },
  reportMaterial: { select: { name: true } },
  reportEquipment: { select: { name: true } },
  luarRab: { select: { uraian: true } },
  activity: { select: { title: true } },
} as const;

type FotoCalon = {
  id: string;
  r2Key: string;
  exifTakenAt: Date | null;
  createdAt: Date;
  reportItem: { rabNode: { name: string } } | null;
  reportMaterial: { name: string } | null;
  reportEquipment: { name: string } | null;
  luarRab: { uraian: string } | null;
  activity: { title: string } | null;
};

function judulFoto(f: FotoCalon): string {
  if (f.reportItem) return f.reportItem.rabNode.name;
  if (f.reportMaterial) return `Material ${f.reportMaterial.name}`;
  if (f.reportEquipment) return `Peralatan ${f.reportEquipment.name}`;
  if (f.luarRab) return f.luarRab.uraian;
  if (f.activity) return f.activity.title;
  return "Foto laporan harian";
}

/**
 * Urutannya `exifTakenAt ?? createdAt`, yang tidak bisa diurutkan Prisma
 * langsung. Dibagi dua kelompok yang masing-masing urut menurut kuncinya
 * sendiri: foto TANPA waktu potret (kunci = unggah) dan foto DENGAN waktu
 * potret (kunci = potret). N teratas gabungan pasti ada di N teratas salah
 * satu kelompok – tepat, berapa pun foto yang diunggah sesudahnya.
 */
async function fotoTerakhirLokasi(locationId: string): Promise<FotoCalon[]> {
  const where = { OR: [{ report: { locationId } }, { activity: { locationId } }] };
  const n = JUMLAH_FOTO_TERAKHIR;
  const [tanpaPotret, denganPotret] = await Promise.all([
    db.photo.findMany({
      where: { ...where, exifTakenAt: null },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: n,
      select: PILIH_FOTO,
    }),
    db.photo.findMany({
      where: { ...where, exifTakenAt: { not: null } },
      orderBy: [{ exifTakenAt: "desc" }, { createdAt: "desc" }, { id: "asc" }],
      take: n,
      select: PILIH_FOTO,
    }),
  ]);
  return pilihFotoTerakhir([...tanpaPotret, ...denganPotret], n);
}

export async function susunZipFotoTerakhir(packageId: string, user: SessionUser): Promise<HasilZipFoto> {
  const scoped = await accessibleLocationIds(user);
  const pkg = await db.package.findFirst({
    where: { id: packageId, ...packageScopeWhere(user, scoped) },
    select: { name: true },
  });
  if (!pkg) return { ok: false, status: 404, error: "Paket tidak ditemukan." };
  const semuaLokasi = await db.location.findMany({
    where: { packageId, isActive: true, ...(scoped === null ? {} : { id: { in: scoped } }) },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  const arsip = can(user.role, "location_scope.archive")
    ? new Set<string>()
    : await idLokasiDiarsipkan(semuaLokasi.map((l) => l.id));
  const lokasi = semuaLokasi.filter((l) => !arsip.has(l.id));
  if (lokasi.length === 0) return { ok: false, status: 404, error: "Paket ini belum punya lokasi aktif yang bisa Anda lihat." };

  const folder = namaFolderLokasi(lokasi);
  const zip = new JSZip();
  const catatan: string[] = [];
  let foto = 0;
  let terlewat = 0;

  for (const l of lokasi) {
    const dir = folder.get(l.id)!;
    const daftar = await fotoTerakhirLokasi(l.id);
    if (daftar.length === 0) {
      catatan.push(`${l.name}: belum ada foto.`);
      continue;
    }
    for (let i = 0; i < daftar.length; i += SEKALIGUS) {
      const kelompok = daftar.slice(i, i + SEKALIGUS);
      const isi = await Promise.allSettled(kelompok.map((f) => r2GetFotoBercap(f.r2Key)));
      kelompok.forEach((f, j) => {
        const nama = namaFotoZip({ urut: i + j + 1, waktu: f.exifTakenAt ?? f.createdAt, judul: judulFoto(f), kunci: f.r2Key });
        const r = isi[j];
        if (r.status === "fulfilled") {
          // Foto sudah terkompresi: disimpan apa adanya, tidak dikompres ulang.
          zip.file(`${dir}/${nama}`, r.value, { binary: true, compression: "STORE", date: f.exifTakenAt ?? f.createdAt });
          foto++;
        } else {
          terlewat++;
          catatan.push(`${l.name}: "${nama}" tidak bisa dibaca dari penyimpanan, jadi tidak ikut.`);
        }
      });
    }
  }

  if (foto === 0 && terlewat === 0) {
    return { ok: false, status: 404, error: "Belum ada foto di lokasi paket ini." };
  }
  // ZIP berisi catatan saja tidak berguna: katakan langsung di layar.
  if (foto === 0) {
    return {
      ok: false,
      status: 503,
      error: `${terlewat} foto terakhir paket ini belum bisa diambil dari penyimpanan. Coba lagi beberapa menit lagi.`,
    };
  }
  if (catatan.length) {
    zip.file(
      "Catatan.txt",
      [
        `Foto terakhir per lokasi – ${pkg.name}`,
        `Paling banyak ${JUMLAH_FOTO_TERAKHIR} foto terbaru tiap lokasi, versi ber-cap. Yang tidak ikut:`,
        "",
        ...catatan.map((c) => `- ${c}`),
        "",
      ].join("\r\n"),
    );
  }
  const buffer = await zip.generateAsync({ type: "nodebuffer", platform: "DOS" });
  return { ok: true, buffer, paket: pkg.name, lokasi: lokasi.length, foto, terlewat };
}
