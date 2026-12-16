"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { can } from "@/lib/authz";
import { parseDateKey } from "@/lib/format";
import { JENIS_SURAT_TERSEDIA, LABEL_JENIS_SURAT } from "@/lib/surat-penyedia/aturan";
import type { JenisSuratPenyedia } from "@/generated/prisma/enums";
import { ForbiddenError, accessibleLocationIds, requireCapability, requireLocationAccess } from "@/lib/auth/session";
import { packageScopeWhere } from "@/lib/auth/scope";
import { DocumentError, uploadDocument } from "@/lib/documents";
import { phaseForType } from "@/lib/gdrive/classify";
import { butirBerkas, namaButir } from "./katalog";

/**
 * Unggah berkas termin dari baris daftar periksa Penagihan (DECISIONS 720).
 * Dokumen biasa (`uploadDocument`: kapabilitas `document.upload`, R2, audit
 * `document.upload`) yang diberi penanda butir & termin. Dokumen TETAP
 * (SSUK, NIB, …) disimpan tanpa termin: sekali unggah, berlaku di semua termin.
 */

export type PenagihanState =
  | {
      error?: string;
      success?: string;
      tautan?: { teks: string; href: string };
      /** Judul pendek bila `kurang` diisi (surat belum bisa disusun). */
      judul?: string;
      /** Data yang kurang, masing-masing dengan tautan ke tempat mengisinya. */
      kurang?: { teks: string; tempat: string; href: string }[];
      /**
       * Berhasil SEBAGIAN: berkas tetap disiapkan, tapi ada yang tertinggal
       * (surat belum bisa dibuat – DECISIONS 822). `kurang` menyertainya.
       */
      peringatan?: string;
    }
  | undefined;

const schema = z.object({
  packageId: z.uuid(),
  terminKe: z.coerce.number().int().min(1).max(6),
  kode: z.string().trim().min(1).max(8),
  /** Lokasi pemilik berkas pada butir per lokasi (DECISIONS 725); kosong = seluruh paket. */
  locationId: z.uuid().optional(),
});

export async function unggahBerkasTerminAction(_prev: PenagihanState, formData: FormData): Promise<PenagihanState> {
  try {
    const user = await requireCapability("document.upload");
    const parsed = schema.safeParse({
      packageId: formData.get("packageId"),
      terminKe: formData.get("terminKe"),
      kode: formData.get("kode"),
      locationId: formData.get("locationId") || undefined,
    });
    if (!parsed.success) return { error: "Permintaan tidak valid. Muat ulang halaman, lalu coba lagi." };
    const butir = butirBerkas(parsed.data.kode);
    if (!butir) return { error: "Butir berkas tidak dikenal." };
    if (butir.cukupDi) {
      const utama = butirBerkas(butir.cukupDi);
      return { error: `Butir ini cukup diisi di ${utama ? namaButir(utama) : butir.cukupDi}.` };
    }
    // Beberapa berkas sekaligus: scan bertanda tangan sering per minggu/per
    // lokasi (DECISIONS 722).
    const berkas = formData.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
    if (berkas.length === 0) return { error: "Pilih berkasnya dulu." };
    if (berkas.length > 30) return { error: "Paling banyak 30 berkas sekali unggah." };

    const scoped = await accessibleLocationIds(user);
    const pkg = await db.package.findFirst({
      where: { id: parsed.data.packageId, ...packageScopeWhere(user, scoped) },
      select: { id: true, contract: { select: { id: true } } },
    });
    if (!pkg?.contract) return { error: "Paket atau kontraknya tidak ditemukan." };

    // Berkas satu lokasi: lokasinya harus milik paket ini, aktif, dan boleh diakses.
    const locationId = parsed.data.locationId ?? null;
    let namaLokasi = "";
    if (locationId) {
      if (!butir.perLokasi) return { error: "Butir ini satu untuk seluruh paket, tidak per lokasi." };
      const lok = await db.location.findFirst({
        where: { id: locationId, packageId: pkg.id, isActive: true },
        select: { name: true },
      });
      if (!lok) return { error: "Lokasi tidak ditemukan di paket ini." };
      await requireLocationAccess(user, locationId);
      namaLokasi = lok.name;
    }

    const ke = butir.sumber === "tetap" ? null : parsed.data.terminKe;
    let naik = 0;
    for (const file of berkas) {
      try {
        await uploadDocument(
          {
            file,
            packageId: pkg.id,
            contractId: pkg.contract.id,
            phase: phaseForType(butir.jenisDokumen),
            type: butir.jenisDokumen,
            title: `${namaButir(butir)}${namaLokasi ? ` – ${namaLokasi}` : ""}${ke ? ` – Termin ${ke}` : ""}`,
            termin: { ke, butir: butir.kode },
            locationId: locationId ?? undefined,
          },
          user.id,
        );
        naik++;
      } catch (err) {
        if (naik > 0) revalidatePath(`/paket/${pkg.id}/penagihan`);
        const sebab = err instanceof DocumentError ? err.message : err instanceof Error ? err.message : "gagal";
        return {
          error: `${naik} dari ${berkas.length} berkas terunggah. "${file.name}" gagal: ${sebab}`,
        };
      }
    }
    revalidatePath(`/paket/${pkg.id}/penagihan`);
    const jumlah = berkas.length > 1 ? `${berkas.length} berkas ` : "";
    const untuk = namaLokasi ? ` (${namaLokasi})` : "";
    return {
      success: ke
        ? `${jumlah}${namaButir(butir)}${untuk} untuk termin ${ke} diunggah.`
        : `${jumlah}${namaButir(butir)}${untuk} diunggah dan berlaku untuk semua termin.`,
    };
  } catch (err) {
    if (err instanceof DocumentError || err instanceof ForbiddenError) return { error: err.message };
    return { error: err instanceof Error ? err.message : "Terjadi kesalahan." };
  }
}

type PaketTerminSiap = { user: Awaited<ReturnType<typeof requireCapability>>; pkgId: string; terminKe: number };

/**
 * Pemeriksaan bersama dua tombol berkas termin: izin, paket dalam jangkauan,
 * folder Drive paket ada, dan akun Drive MARLIN terhubung.
 */
async function periksaTerminDrive(formData: FormData): Promise<PaketTerminSiap | { gagal: PenagihanState }> {
  const user = await requireCapability("document.upload");
  const parsed = z
    .object({ packageId: z.uuid(), terminKe: z.coerce.number().int().min(1).max(6) })
    .safeParse({ packageId: formData.get("packageId"), terminKe: formData.get("terminKe") });
  if (!parsed.success) return { gagal: { error: "Permintaan tidak valid. Muat ulang halaman, lalu coba lagi." } };
  const { packageId, terminKe } = parsed.data;

  const scoped = await accessibleLocationIds(user);
  const pkg = await db.package.findFirst({
    where: { id: packageId, ...packageScopeWhere(user, scoped) },
    select: { id: true, driveFolderId: true },
  });
  if (!pkg) return { gagal: { error: "Paket tidak ditemukan." } };
  if (!pkg.driveFolderId) {
    return {
      gagal: {
        error: "Paket ini belum punya folder Google Drive.",
        tautan: { teks: "Atur folder Drive di halaman paket", href: `/paket/${pkg.id}` },
      },
    };
  }
  const { getGDriveConfigDisplay } = await import("@/lib/gdrive/config");
  if (!(await getGDriveConfigDisplay()).connected) {
    return { gagal: { error: "Akun Google Drive MARLIN belum terhubung. Minta admin menghubungkannya di menu Sistem." } };
  }
  return { user, pkgId: pkg.id, terminKe };
}

/** Termin belum punya minggu prestasi, dll.: galat + tautan ke tempat mengisinya. */
function galatAntre(pkgId: string, r: { error: string; terminKe?: number }, tambahan = ""): PenagihanState {
  return {
    error: `${r.error}${tambahan}`,
    tautan: r.terminKe
      ? { teks: `Isi progres konsultan termin ${r.terminKe}`, href: `/paket/${pkgId}/termin?termin=${r.terminKe}#progres-konsultan` }
      : undefined,
  };
}

/** Kerjakan antrean termin (foto rentangnya lebih dulu) di latar sesudah balasan terkirim. */
function kerjakanDiLatar(pkgId: string, terminKe: number): void {
  try {
    after(async () => {
      const { jalankanAntreanTermin } = await import("@/lib/gdrive/antrean");
      await jalankanAntreanTermin({ packageId: pkgId, terminKe });
    });
  } catch (err) {
    // Barisnya sudah di antrean; putaran cron berikutnya yang mengambilnya.
    console.error("[penagihan] gagal menjadwalkan berkas termin:", err);
  }
}

/** "Foto dari N laporan harian yang belum ada di Drive diunggah lebih dulu." */
function kalimatFoto(foto: { laporan: number; foto: number }): string {
  return foto.laporan
    ? ` Foto dari ${foto.laporan} laporan harian yang belum ada di Drive diunggah lebih dulu, apa pun status laporannya.`
    : "";
}

/**
 * "Siapkan berkas Termin n" (DECISIONS 721): mengantre seluruh berkas termin
 * ke folder `7. BERKAS TERMIN / TERMIN n` di Drive, lalu mulai mengerjakannya
 * di latar. Orang tidak perlu menunggu: halaman menampilkan kemajuannya, dan
 * yang belum selesai diambil putaran antrean berikutnya. Menekan ulang aman –
 * berkas yang sama di Drive diperbarui, bukan digandakan.
 *
 * Surat yang belum bisa dibuat TIDAK lagi menahan berkas lain (DECISIONS 822,
 * user 2026-12-16: *"aku tidak peduli dokumen lain sudah siap atau belum,
 * sekali klik terisi dokumentasi terminnya juga"*). Dulu (724) seluruh
 * tekanan berhenti di situ.
 */
export async function siapkanBerkasTerminAction(_prev: PenagihanState, formData: FormData): Promise<PenagihanState> {
  try {
    const cek = await periksaTerminDrive(formData);
    if ("gagal" in cek) return cek.gagal;
    const { user, pkgId, terminKe } = cek;

    const { antrekanBerkasTermin, buatSuratTermin } = await import("./berkas-termin");

    // Lima surat penyedia yang belum ada dibuat lebih dulu (DECISIONS 724),
    // dengan tanggal dari formulir. Butuh izin kelola kontrak, sama dengan
    // formulir "Buat surat".
    const tanggal: Partial<Record<JenisSuratPenyedia, Date>> = {};
    for (const j of JENIS_SURAT_TERSEDIA) {
      const t = parseDateKey(String(formData.get(`tanggal_${j}`) ?? ""));
      if (t) tanggal[j] = t;
    }
    const adaTanggal = Object.keys(tanggal).length > 0;
    let catatanSurat = "";
    let suratGagal: { judul: string; kurang?: { teks: string; tempat: string; href: string }[] } | null = null;
    if (adaTanggal && can(user.role, "contract.manage")) {
      const k = await db.contract.findFirst({ where: { packageId: pkgId }, select: { id: true } });
      const surat = await buatSuratTermin({ userId: user.id, orgId: user.orgId, contractId: k!.id, terminKe, tanggal });
      const dibuat = surat.dibuat.map((x) => `${LABEL_JENIS_SURAT[x.jenis]} nomor ${x.nomor}`);
      if (dibuat.length) catatanSurat = ` Surat dibuat: ${dibuat.join("; ")}.`;
      if (surat.gagal) {
        // Judulnya sudah menyebut suratnya ("… belum bisa disusun. Lengkapi dulu:").
        suratGagal = { judul: surat.gagal.judul ?? surat.gagal.error, kurang: surat.gagal.kurang };
      }
    } else if (adaTanggal) {
      catatanSurat = " Surat yang belum ada tidak dibuat: perlu izin kelola kontrak.";
    }

    const r = await antrekanBerkasTermin(pkgId, terminKe, user);
    if (!r.ok) {
      if (catatanSurat || suratGagal) revalidatePath(`/paket/${pkgId}/penagihan`);
      // Dua-duanya disebut sekaligus: orang tidak perlu menekan dua kali untuk
      // tahu bahwa data surat juga kurang.
      return {
        ...galatAntre(pkgId, r, catatanSurat),
        ...(suratGagal ? { peringatan: suratGagal.judul, kurang: suratGagal.kurang } : {}),
      };
    }
    await audit(user.id, "penagihan.siapkan_berkas", "package", pkgId, {
      terminKe,
      jumlah: r.jumlah,
      minggu: `${r.rentang.awal}-${r.rentang.akhir}`,
      fotoLaporan: r.foto.laporan,
      suratGagal: suratGagal ? true : undefined,
    });
    kerjakanDiLatar(pkgId, terminKe);
    revalidatePath(`/paket/${pkgId}/penagihan`);
    return {
      success:
        `${r.jumlah} berkas Termin ${terminKe} sedang disiapkan ke Drive (laporan minggu ke-${r.rentang.awal} s.d. ke-${r.rentang.akhir}).` +
        kalimatFoto(r.foto) +
        (r.dariDrive ? ` ${r.dariDrive} berkas yang sudah ada di Drive KKP dipasang sebagai pintasan, bukan disalin.` : "") +
        (r.dibuang
          ? ` ${r.dibuang} versi MARLIN yang sudah digantikan unggahan Anda dipindah ke Sampah Drive (masih bisa dipulihkan).`
          : "") +
        catatanSurat +
        " Anda tidak perlu menunggu di halaman ini; muat ulang nanti untuk melihat kemajuannya.",
      ...(suratGagal
        ? {
            peringatan: `Berkas lain tetap disiapkan. ${suratGagal.judul}`,
            kurang: suratGagal.kurang,
          }
        : {}),
    };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    return { error: err instanceof Error ? err.message : "Terjadi kesalahan." };
  }
}

/**
 * "Isi foto dokumentasi saja" (DECISIONS 822): hanya `8. Dokumentasi
 * Pekerjaan Per Item` termin ini – foto laporan harian rentang termin, apa
 * pun statusnya. Berkas termin lain, surat, dan antreannya tidak disentuh.
 */
export async function isiDokumentasiTerminAction(_prev: PenagihanState, formData: FormData): Promise<PenagihanState> {
  try {
    const cek = await periksaTerminDrive(formData);
    if ("gagal" in cek) return cek.gagal;
    const { user, pkgId, terminKe } = cek;

    const { antrekanBerkasTermin } = await import("./berkas-termin");
    const r = await antrekanBerkasTermin(pkgId, terminKe, user, { hanya: "dokumentasi" });
    if (!r.ok) return galatAntre(pkgId, r);
    if (r.jumlah === 0) {
      return {
        error: `Dokumentasi pekerjaan Termin ${terminKe} semua lokasi sudah diisi unggahan Anda sendiri, jadi MARLIN tidak mengisinya.`,
      };
    }
    await audit(user.id, "penagihan.isi_dokumentasi", "package", pkgId, {
      terminKe,
      lokasi: r.lokasiFoto,
      minggu: `${r.rentang.awal}-${r.rentang.akhir}`,
      fotoLaporan: r.foto.laporan,
    });
    kerjakanDiLatar(pkgId, terminKe);
    revalidatePath(`/paket/${pkgId}/penagihan`);
    return {
      success:
        `Foto dokumentasi Termin ${terminKe} untuk ${r.lokasiFoto} lokasi sedang diisi ke Drive (laporan harian minggu ke-${r.rentang.awal} s.d. ke-${r.rentang.akhir}).` +
        kalimatFoto(r.foto) +
        " Berkas termin lainnya tidak disentuh. Anda tidak perlu menunggu di halaman ini; muat ulang nanti untuk melihat kemajuannya.",
    };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    return { error: err instanceof Error ? err.message : "Terjadi kesalahan." };
  }
}
