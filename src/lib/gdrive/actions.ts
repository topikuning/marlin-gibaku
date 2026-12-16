"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import {
  ForbiddenError,
  accessibleLocationIds,
  requireCapability,
  requireLocationAccess,
} from "@/lib/auth/session";
import {
  GDriveError,
  buangKeSampah,
  buatFolder,
  buatPintasan,
  daftarPintasan,
  daftarSubfolder,
  driveAbout,
  metaFolder,
  probeDriveFolder,
} from "./client";
import { folderMilikMarlin } from "./milik";
import { kabarSiapkan, siapkanStruktur } from "./siapkan";
import { KIND_BERKAS_TERMIN } from "@/lib/penagihan/berkas-termin-aturan";
import { hitungSimpul, strukturDriveKkp } from "./struktur";
import { clearGDriveToken, getGDriveConfigDisplay, saveGDriveClient } from "./config";
import { parseDriveFolderId } from "./parse";
import {
  activityPath,
  dailyPhotoPath,
  dailyReportPath,
  documentPath,
  periodReportPath,
  safeFileName,
} from "./folders";
import { documentItem, photoItems, summarize, uploadBatch, type UploadTarget } from "./upload";
import {
  adalahBatal,
  adalahTerhalang,
  unggahLaporanHarian,
  unggahLaporanPeriodik,
} from "./kirim";

/** Server action integrasi Google Drive (upload manual laporan). DECISIONS 141. */

export type GDriveActionState = { error?: string; success?: string } | undefined;

function fail(err: unknown): GDriveActionState {
  if (err instanceof ForbiddenError || err instanceof GDriveError) return { error: err.message };
  return { error: err instanceof Error ? err.message : "Terjadi kesalahan." };
}

const PDF_MIME = "application/pdf";
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/* ── Konfigurasi (Sistem) ───────────────────────────────────────────────── */

export async function saveGDriveClientAction(
  _prev: GDriveActionState,
  formData: FormData,
): Promise<GDriveActionState> {
  try {
    const user = await requireCapability("system.manage");
    const schema = z.object({
      clientId: z.string().trim().min(10, "Client ID tidak valid"),
      clientSecret: z.string().trim(),
    });
    const parsed = schema.safeParse({
      clientId: formData.get("clientId"),
      clientSecret: formData.get("clientSecret"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    await saveGDriveClient(parsed.data.clientId, parsed.data.clientSecret || null);
    await audit(user.id, "gdrive.config", "app_setting", null, { clientId: parsed.data.clientId });
    revalidatePath("/sistem");
    return { success: "Konfigurasi Google tersimpan. Lanjutkan dengan “Hubungkan akun Google”." };
  } catch (err) {
    return fail(err);
  }
}

export async function disconnectGDriveAction(): Promise<GDriveActionState> {
  try {
    const user = await requireCapability("system.manage");
    await clearGDriveToken();
    await audit(user.id, "gdrive.disconnect", "app_setting", null, {});
    revalidatePath("/sistem");
    return { success: "Akun Google diputus." };
  } catch (err) {
    return fail(err);
  }
}

export async function testGDriveAction(): Promise<GDriveActionState> {
  try {
    await requireCapability("system.manage");
    const about = await driveAbout();
    return { success: `Terhubung sebagai ${about.email ?? about.name ?? "akun Google"}.` };
  } catch (err) {
    return fail(err);
  }
}

/* ── Unggah otomatis (sakelar + putaran manual) ─────────────────────────── */

/**
 * Nyalakan/matikan PENJADWAL unggah otomatis ke Drive KKP (DECISIONS 313).
 * Yang dimatikan hanya penjadwalnya — tombol unggah manual tetap hidup.
 */
export async function setGDriveOtomatisAktifAction(
  _prev: GDriveActionState,
  formData: FormData,
): Promise<GDriveActionState> {
  const parsed = z.object({ aktif: z.enum(["1", "0"]) }).safeParse({ aktif: formData.get("aktif") });
  if (!parsed.success) return { error: "Pilihan tidak dikenali. Muat ulang halaman, lalu coba lagi." };
  const aktif = parsed.data.aktif === "1";

  try {
    const user = await requireCapability("system.manage");
    const { setGDriveOtomatisAktif } = await import("./setelan");
    await setGDriveOtomatisAktif(aktif);
    await audit(user.id, "gdrive.auto.toggle", "system", null, { aktif });
    revalidatePath("/sistem");
    return {
      success: aktif
        ? "Unggah otomatis DINYALAKAN. Laporan harian yang final dan laporan mingguan yang minggunya sudah tuntas akan diunggah sendiri, sedikit demi sedikit supaya tidak diblokir Google."
        : "Unggah otomatis DIMATIKAN. Tidak ada yang diunggah otomatis, tapi tombol unggah manual tetap bisa dipakai.",
    };
  } catch (err) {
    return fail(err);
  }
}

/** Jalankan satu putaran antrean sekarang, di luar jadwal. */
export async function jalankanAntreanDriveAction(): Promise<GDriveActionState> {
  try {
    const user = await requireCapability("system.manage");
    const { jalankanAntreanDrive } = await import("./antrean");
    const h = await jalankanAntreanDrive();
    await audit(user.id, "gdrive.auto.putaran", "system", null, {
      dikerjakan: h.dikerjakan,
      sukses: h.sukses,
      gagal: h.gagal,
    });
    revalidatePath("/sistem");

    if (!h.aktif) return { error: "Unggah otomatis sedang MATI. Nyalakan dulu tombolnya." };
    if (!h.terhubung) return { error: "Akun Google belum terhubung." };

    const bagian = [
      `${h.diantre.harian + h.diantre.mingguan} baru masuk antrean`,
      `${h.sukses} terunggah`,
    ];
    if (h.ditahan > 0) bagian.push(`${h.ditahan} ditahan Google (dicoba lagi nanti)`);
    if (h.gagal > 0) bagian.push(`${h.gagal} gagal`);
    if (h.menyerah > 0) bagian.push(`${h.menyerah} berhenti dicoba`);
    if (h.batal > 0) bagian.push(`${h.batal} batal`);
    bagian.push(`${h.sisa} masih menunggu`);
    // Shortcut foto per bangunan di "6. DOKUMENTASI" (DECISIONS 666).
    const dok = h.dokumentasi.dibuat + h.dokumentasi.dipindah;
    if (dok > 0) bagian.push(`${dok} foto masuk dokumentasi per bangunan`);
    const ekor = h.berhenti ? ` ${h.berhenti}` : "";
    return { success: `Antrean selesai diproses: ${bagian.join(", ")}.${ekor}` };
  } catch (err) {
    return fail(err);
  }
}

/** Kembalikan pekerjaan yang MENYERAH ke antrean setelah penyebabnya dibereskan. */
export async function ulangiAntreanDriveAction(): Promise<GDriveActionState> {
  try {
    const user = await requireCapability("system.manage");
    const { ulangiYangMenyerah } = await import("./antrean");
    const n = await ulangiYangMenyerah();
    await audit(user.id, "gdrive.auto.ulangi", "system", null, { jumlah: n });
    revalidatePath("/sistem");
    return {
      success:
        n > 0
          ? `${n} unggahan dikembalikan ke antrean.`
          : "Tidak ada unggahan yang berhenti dicoba. Antrean bersih.",
    };
  } catch (err) {
    return fail(err);
  }
}

/* ── Folder Drive per paket ─────────────────────────────────────────────── */

/** Tenggat satu tekanan "Siapkan folder Drive" – sisanya dilanjutkan tekanan berikutnya. */
const TENGGAT_SIAPKAN_MS = 45_000;

/**
 * Saat-saat MARLIN tercatat menulis ke Drive paket: tombol Siapkan folder
 * Drive dan unggahan berkas termin. Bukti bahwa folder ganda lama (belum
 * bertanda) memang buatan MARLIN – lihat `folderMilikMarlin` (DECISIONS 776).
 */
async function waktuTulisMarlin(packageId: string): Promise<Date[]> {
  const [siapkan, unggah] = await Promise.all([
    db.auditLog.findMany({
      where: { action: "gdrive.siapkan_folder", resourceType: "package", resourceId: packageId },
      select: { createdAt: true },
    }),
    db.gDriveUpload.findMany({
      where: { packageId, kind: KIND_BERKAS_TERMIN, status: "sukses" },
      select: { createdAt: true },
    }),
  ]);
  return [...siapkan, ...unggah].map((x) => x.createdAt);
}

/**
 * Buat kerangka folder baku KKP yang BELUM ada di folder Drive paket
 * (DECISIONS 715): 9 folder akar, sub-folder folder 1 & 2, folder per lokasi,
 * dan 4 folder termin lengkap dengan isinya. Yang sudah ada tidak disentuh,
 * kecuali folder ganda lama BERKAS DOKUMEN TEKNIS yang kosong dan buatan
 * MARLIN: diganti pintasan ke folder utama termin (DECISIONS 776).
 */
export async function siapkanFolderDriveAction(
  _prev: GDriveActionState,
  formData: FormData,
): Promise<GDriveActionState> {
  try {
    const user = await requireCapability("wa.configure");
    const parsed = z.uuid().safeParse(formData.get("packageId"));
    if (!parsed.success) return { error: "Paket tidak valid." };
    const pkg = await db.package.findFirst({
      where: { id: parsed.data, orgId: user.orgId },
      select: {
        id: true,
        driveFolderId: true,
        contract: { select: { vendor: { select: { name: true } } } },
        locations: { where: { isActive: true }, select: { name: true }, orderBy: { name: "asc" } },
      },
    });
    if (!pkg) return { error: "Paket tidak ditemukan." };
    if (!pkg.driveFolderId) return { error: "Folder Drive paket ini belum diatur. Simpan dulu link foldernya." };

    const pohon = strukturDriveKkp({
      penyedia: pkg.contract?.vendor.name ?? null,
      lokasi: pkg.locations.map((l) => l.name),
    });
    const waktuTulis = await waktuTulisMarlin(pkg.id);
    const hasil = await siapkanStruktur(
      pkg.driveFolderId,
      pohon,
      {
        daftarSubfolder,
        buatFolder,
        daftarPintasan,
        buatPintasan,
        buangKeSampah: (id) => buangKeSampah(id, "folder ganda"),
        folderBolehDiganti: async (id) => {
          const meta = await metaFolder(id);
          return meta !== null && folderMilikMarlin(meta, waktuTulis);
        },
      },
      { batasMs: TENGGAT_SIAPKAN_MS },
    );
    await audit(user.id, "gdrive.siapkan_folder", "package", pkg.id, {
      dibuat: hasil.dibuat.length,
      pintasan: hasil.pintasan.length,
      sudahAda: hasil.sudahAda,
      selesai: hasil.selesai,
      contoh: hasil.dibuat.slice(0, 30),
      // Jalur lengkap: folder yang dibuang harus bisa ditelusuri dari jejaknya.
      diganti: hasil.diganti,
      dibiarkan: hasil.dibiarkan,
    });
    revalidatePath(`/paket/${pkg.id}`);
    return { success: kabarSiapkan(hasil, hitungSimpul(pohon)) };
  } catch (err) {
    return fail(err);
  }
}

export async function setPackageDriveFolderAction(
  _prev: GDriveActionState,
  formData: FormData,
): Promise<GDriveActionState> {
  try {
    const user = await requireCapability("wa.configure");
    const schema = z.object({ packageId: z.uuid(), folder: z.string().trim() });
    const parsed = schema.safeParse({
      packageId: formData.get("packageId"),
      folder: formData.get("folder"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const { packageId, folder } = parsed.data;

    const pkg = await db.package.findFirst({
      where: { id: packageId, orgId: user.orgId },
      select: { id: true },
    });
    if (!pkg) return { error: "Paket tidak ditemukan." };

    if (!folder) {
      await db.package.update({ where: { id: packageId }, data: { driveFolderId: null } });
      await audit(user.id, "gdrive.folder.hapus", "package", packageId, {});
      revalidatePath(`/paket/${packageId}`);
      return { success: "Folder Drive paket dihapus." };
    }

    const folderId = parseDriveFolderId(folder);
    if (!folderId) return { error: "Isian tidak dikenali. Tempel link folder Drive atau ID-nya." };
    // Validasi akses hanya bila akun sudah terhubung; kalau belum, tetap simpan.
    let folderName: string | null = null;
    try {
      folderName = (await probeDriveFolder(folderId)).name;
    } catch (err) {
      if (err instanceof GDriveError && /belum diberi akses|tidak ditemukan|bukan folder/i.test(err.message)) {
        return { error: err.message };
      }
      // Akun belum terhubung / error jaringan: simpan dulu, validasi menyusul.
    }
    await db.package.update({ where: { id: packageId }, data: { driveFolderId: folderId } });
    await audit(user.id, "gdrive.folder.simpan", "package", packageId, { folderId, folderName });
    revalidatePath(`/paket/${packageId}`);
    return {
      success: folderName
        ? `Folder Drive tersimpan: “${folderName}”.`
        : "Folder Drive tersimpan, tapi aksesnya belum bisa diperiksa. Hubungkan akun Google di halaman Sistem.",
    };
  } catch (err) {
    return fail(err);
  }
}


/* ── Upload ke struktur folder KKP ──────────────────────────────────────── */

type Ctx = { target: UploadTarget; locationName: string; slug: string };

/** Resolusi lokasi + folder paket + guard akses. Dipakai semua aksi upload. */
async function ctxFor(
  by: { slug?: string; locationId?: string },
  kind: UploadTarget["kind"],
  refKey: string,
  userId: string,
): Promise<Ctx | { error: string }> {
  const loc = await db.location.findFirst({
    where: by.slug ? { slug: by.slug } : { id: by.locationId },
    select: { id: true, slug: true, name: true, package: { select: { id: true, driveFolderId: true } } },
  });
  if (!loc) return { error: "Lokasi tidak ditemukan." };
  if (!loc.package.driveFolderId)
    return { error: "Paket ini belum punya folder Google Drive. Atur dulu di halaman paket." };
  return {
    locationName: loc.name,
    slug: loc.slug,
    target: {
      packageId: loc.package.id,
      locationId: loc.id,
      rootFolderId: loc.package.driveFolderId,
      kind,
      refKey,
      byId: userId,
    },
  };
}

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal tidak valid");

/**
 * Laporan harian → "3. LAPORAN HARIAN/<Lokasi>/<bulan>": PDF FORMAT KKP
 * (blanko resmi, sama dgn yang dicetak dari layar) + semua foto laporan itu
 * (subfolder "Foto"). Foto ikut karena KKP menilai bukti visual, bukan hanya
 * narasi. PDF ringkas tetap dipakai untuk kiriman WhatsApp. DECISIONS 145.
 */
export async function uploadDailyReportToDriveAction(
  _prev: GDriveActionState,
  formData: FormData,
): Promise<GDriveActionState> {
  const parsed = z
    .object({ slug: z.string().trim().min(1), dateKey: dateSchema })
    .safeParse({ slug: formData.get("slug"), dateKey: formData.get("dateKey") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { slug, dateKey } = parsed.data;

  try {
    const user = await requireCapability("report.export");
    const loc = await db.location.findFirst({ where: { slug }, select: { id: true } });
    if (!loc) return { error: "Lokasi tidak ditemukan." };
    await requireLocationAccess(user, loc.id);

    const { getRequestOrigin } = await import("@/lib/http");
    const hasil = await unggahLaporanHarian({
      slug,
      dateKey,
      byId: user.id,
      baseUrl: await getRequestOrigin(),
    });
    if (adalahTerhalang(hasil)) return { error: hasil.error };
    if (adalahBatal(hasil)) return { error: hasil.batal };

    await audit(user.id, "gdrive.upload", "daily_report", null, {
      locationId: loc.id,
      dateKey,
      files: hasil.outcomes.reduce((s, o) => s + o.ok, 0),
    });
    revalidatePath(`/lokasi/${slug}/laporan-lokasi`);
    return hasil.galat
      ? { error: `${hasil.ringkas} Penyebab: ${hasil.galat.pesan}` }
      : { success: hasil.ringkas };
  } catch (err) {
    return fail(err);
  }
}

/**
 * UNGGAH SEMUA FOTO DOKUMENTASI PAKET, APA PUN STATUS LAPORANNYA (DECISIONS 821).
 *
 * Permintaan user 2026-12-15: "tanpa peduli statusnya, aku butuh pemaksaan,
 * mau itu draft atau kirim (selain final) untuk ambil dokumentasi foto di
 * laporan harian maupun per kategori/sarana".
 *
 * Foto semua laporan harian ber-foto di lokasi paket yang boleh diakses
 * penekannya diantre, lalu dikerjakan di latar (tidak bergantung sakelar unggah
 * otomatis). PDF laporan tidak ikut. Yang sudah tepat di Drive dilewati.
 */
export async function unggahSemuaFotoDokumentasiAction(
  _prev: GDriveActionState,
  formData: FormData,
): Promise<GDriveActionState> {
  try {
    const user = await requireCapability("report.export");
    const parsed = z.uuid().safeParse(formData.get("packageId"));
    if (!parsed.success) return { error: "Paket tidak valid." };
    const pkg = await db.package.findFirst({
      where: { id: parsed.data, orgId: user.orgId },
      select: { id: true, driveFolderId: true, locations: { select: { id: true } } },
    });
    if (!pkg) return { error: "Paket tidak ditemukan." };
    if (!pkg.driveFolderId) return { error: "Folder Drive paket ini belum diatur. Simpan dulu link foldernya." };
    if (!(await getGDriveConfigDisplay()).connected) {
      return { error: "Akun Google belum terhubung. Hubungkan dulu di Sistem → Integrasi → Google Drive." };
    }

    const boleh = await accessibleLocationIds(user);
    const locationIds = pkg.locations.map((l) => l.id).filter((id) => boleh === null || boleh.includes(id));
    if (locationIds.length === 0) throw new ForbiddenError("Anda tidak punya akses ke lokasi paket ini.");

    const { antrekanFotoPaksa } = await import("./antrean");
    const antre = await antrekanFotoPaksa({ packageId: pkg.id, locationIds });
    await audit(user.id, "gdrive.foto_paksa", "package", pkg.id, {
      lokasi: locationIds.length,
      laporan: antre.laporan,
      foto: antre.foto,
    });
    if (antre.laporan === 0) return { success: "Belum ada foto di laporan harian paket ini." };

    try {
      after(async () => {
        const { jalankanAntreanFoto } = await import("./antrean");
        await jalankanAntreanFoto({ packageId: pkg.id });
      });
    } catch (err) {
      // Barisnya sudah di antrean; putaran cron berikutnya yang mengambilnya.
      console.error("[gdrive] gagal menjadwalkan unggah foto dokumentasi:", err);
    }
    revalidatePath(`/paket/${pkg.id}`);
    return {
      success:
        `${antre.foto} foto dari ${antre.laporan} laporan harian sedang diunggah ke Drive, apa pun status ` +
        "laporannya. Foto yang sudah ada di Drive dilewati. Foto yang belum terunggah dalam 10 menit " +
        "dilanjutkan unggah otomatis bila menyala, atau tekan tombol ini lagi.",
    };
  } catch (err) {
    return fail(err);
  }
}

/** Laporan mingguan/bulanan → "4./5. …/<Lokasi>": PDF + Excel. */
/**
 * Unggah BERKAS MINGGUAN (sampul + tujuh laporan harian) ke Drive
 * (DECISIONS 335). Metodenya sama persis dengan laporan periodik; yang berbeda
 * hanya berkas yang diunggah.
 */
export async function uploadWeeklyBundleToDriveAction(
  _prev: GDriveActionState,
  formData: FormData,
): Promise<GDriveActionState> {
  const parsed = z
    .object({ locationId: z.uuid(), minggu: z.coerce.number().int().min(1).max(520) })
    .safeParse({ locationId: formData.get("locationId"), minggu: formData.get("minggu") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { locationId, minggu } = parsed.data;

  try {
    const user = await requireCapability("report.export");
    await requireLocationAccess(user, locationId);
    const loc = await db.location.findUnique({ where: { id: locationId }, select: { slug: true } });

    const { unggahBerkasMingguan } = await import("./kirim");
    const hasil = await unggahBerkasMingguan({ locationId, minggu, byId: user.id });
    if (adalahTerhalang(hasil)) return { error: hasil.error };
    if (adalahBatal(hasil)) return { error: hasil.batal };

    await audit(user.id, "gdrive.upload", "location", locationId, {
      kind: "berkas_mingguan",
      minggu,
      files: hasil.outcomes.reduce((s, o) => s + o.ok, 0),
    });
    if (loc) revalidatePath(`/lokasi/${loc.slug}/laporan-lokasi`);
    return hasil.galat
      ? { error: `${hasil.ringkas} Penyebab: ${hasil.galat.pesan}` }
      : { success: hasil.ringkas };
  } catch (err) {
    return fail(err);
  }
}

export async function uploadPeriodReportToDriveAction(
  _prev: GDriveActionState,
  formData: FormData,
): Promise<GDriveActionState> {
  const parsed = z
    .object({
      locationId: z.uuid(),
      kind: z.enum(["mingguan", "bulanan"]),
      n: z.coerce.number().int().min(1).max(520),
    })
    .safeParse({
      locationId: formData.get("locationId"),
      kind: formData.get("kind"),
      n: formData.get("n"),
    });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { locationId, kind, n } = parsed.data;

  try {
    const user = await requireCapability("report.export");
    await requireLocationAccess(user, locationId);
    const loc = await db.location.findUnique({ where: { id: locationId }, select: { slug: true } });

    const hasil = await unggahLaporanPeriodik({ locationId, kind, n, byId: user.id });
    if (adalahTerhalang(hasil)) return { error: hasil.error };
    if (adalahBatal(hasil)) return { error: hasil.batal };

    await audit(user.id, "gdrive.upload", "location", locationId, {
      kind,
      n,
      files: hasil.outcomes.reduce((s, o) => s + o.ok, 0),
    });
    if (loc) revalidatePath(`/lokasi/${loc.slug}/laporan-lokasi`);
    return hasil.galat
      ? { error: `${hasil.ringkas} Penyebab: ${hasil.galat.pesan}` }
      : { success: hasil.ringkas };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Kegiatan lapangan → "6. DOKUMENTASI/<Lokasi>/<bulan>/<tanggal judul>":
 * PDF kegiatan + seluruh fotonya, satu folder per kegiatan.
 */
export async function uploadActivityToDriveAction(
  _prev: GDriveActionState,
  formData: FormData,
): Promise<GDriveActionState> {
  const parsed = z.object({ activityId: z.uuid() }).safeParse({ activityId: formData.get("activityId") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { activityId } = parsed.data;

  try {
    const user = await requireCapability("field_activity.manage");
    const act = await db.fieldActivity.findUnique({
      where: { id: activityId },
      select: {
        title: true,
        activityDate: true,
        locationId: true,
        location: { select: { slug: true } },
        photos: { select: { r2Key: true }, orderBy: { createdAt: "asc" } },
      },
    });
    if (!act) return { error: "Kegiatan tidak ditemukan." };
    await requireLocationAccess(user, act.locationId);

    const dateKey = act.activityDate.toISOString().slice(0, 10);
    const c = await ctxFor({ locationId: act.locationId }, "kegiatan", activityId, user.id);
    if ("error" in c) return { error: c.error };

    const { renderKegiatanPdf } = await import("@/lib/pdf/kegiatan");
    const pdf = await renderKegiatanPdf(activityId);
    if (!pdf) return { error: "PDF kegiatan gagal dibuat." };

    const path = activityPath({ locationName: c.locationName, dateKey, title: act.title });
    const outcomes = [
      await uploadBatch(c.target, path, [
        {
          fileName: safeFileName(`Kegiatan - ${act.title} - ${dateKey}.pdf`),
          mime: PDF_MIME,
          data: pdf.buffer,
        },
      ]),
    ];
    let skipped = 0;
    if (act.photos.length > 0) {
      const got = await photoItems(act.photos, { dateKey, locationName: c.locationName });
      skipped = got.skipped;
      outcomes.push(await uploadBatch(c.target, path, got.items));
    }

    await audit(user.id, "gdrive.upload", "field_activity", activityId, {
      files: outcomes.reduce((s, o) => s + o.ok, 0),
      photos: act.photos.length,
    });
    revalidatePath(`/lokasi/${act.location.slug}/kegiatan`);
    const err = outcomes.find((o) => o.firstError)?.firstError;
    const msg = summarize("Kegiatan lapangan", outcomes, skipped);
    return err ? { error: `${msg} Penyebab: ${err}` } : { success: msg };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Dokumen administrasi → folder KKP sesuai JENIS dokumen (1/2/7/8/9).
 * Jenis yang tidak dipetakan (dokumen proses tender internal) ditolak dengan
 * pesan jelas — bukan ditaruh sembarangan.
 */
export async function uploadDocumentToDriveAction(
  _prev: GDriveActionState,
  formData: FormData,
): Promise<GDriveActionState> {
  const parsed = z.object({ documentId: z.uuid() }).safeParse({ documentId: formData.get("documentId") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { documentId } = parsed.data;

  try {
    const user = await requireCapability("document.upload");
    // Dokumen dibatalkan tidak boleh ikut terkirim ke folder KKP.
    const doc = await db.document.findFirst({
      where: { id: documentId, orgId: user.orgId, status: "aktif" },
      select: {
        type: true,
        title: true,
        fileName: true,
        mimeType: true,
        r2Key: true,
        packageId: true,
        locationId: true,
        source: true,
        location: { select: { name: true, packageId: true } },
        package: { select: { id: true, driveFolderId: true } },
        milestone: { select: { templateKey: true } },
      },
    });
    if (!doc) return { error: "Dokumen tidak ditemukan." };
    // Berkas yang DITARIK dari Drive KKP tidak boleh diunggah balik ke Drive KKP.
    // Frontend menyembunyikan tombolnya; gerbang sesungguhnya di sini
    // (DECISIONS 197).
    if (doc.source === "drive_kkp") {
      return { error: "Dokumen ini berasal dari Drive KKP, jadi berkasnya sudah ada di sana." };
    }

    const path = documentPath({
      type: doc.type,
      milestoneKey: doc.milestone?.templateKey ?? null,
      locationName: doc.location?.name ?? null,
    });
    if (!path)
      return {
        error: `Jenis dokumen ini tidak punya folder di struktur KKP, jadi tidak perlu dikirim ke Drive.`,
      };

    // Folder Drive diambil dari paket dokumen, atau paket pemilik lokasinya.
    const packageId = doc.packageId ?? doc.location?.packageId ?? null;
    if (!packageId) return { error: "Dokumen tidak terhubung ke paket mana pun." };
    const pkg = await db.package.findFirst({
      where: { id: packageId, orgId: user.orgId },
      select: { id: true, driveFolderId: true },
    });
    if (!pkg?.driveFolderId)
      return { error: "Paket ini belum punya folder Google Drive. Atur dulu di halaman paket." };
    if (doc.locationId) await requireLocationAccess(user, doc.locationId);

    const target: UploadTarget = {
      packageId: pkg.id,
      locationId: doc.locationId,
      rootFolderId: pkg.driveFolderId,
      kind: "dokumen",
      refKey: documentId,
      byId: user.id,
    };
    const outcome = await uploadBatch(target, path, [await documentItem(doc)]);

    await audit(user.id, "gdrive.upload", "document", documentId, {
      type: doc.type,
      folder: path[0],
      ok: outcome.ok,
    });
    revalidatePath("/dokumen");
    const msg = summarize(`Dokumen “${doc.title}”`, [outcome]);
    return outcome.firstError ? { error: `${msg} Penyebab: ${outcome.firstError}` } : { success: msg };
  } catch (err) {
    return fail(err);
  }
}
