"use server";

import { revalidatePath } from "next/cache";
import { LuarRabError, statusCatatan } from "@/lib/luar-rab/service";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { kategoriDariLineageAtau } from "@/lib/rab/kategori-lineage";
import {
  ForbiddenError,
  requireCapability,
  requireLocationAccess,
  requireUser,
  type SessionUser,
} from "@/lib/auth/session";
import { can } from "@/lib/authz";
import { jakartaDateKey } from "@/lib/format";
import { MAX_PHOTOS_PER_UPLOAD, PhotoError, savePhotoForItem } from "@/lib/photos";
import { isR2Configured } from "@/lib/r2";
import { audit, auditIn } from "@/lib/audit";
import { applyWeatherToReport, WeatherError, WeatherFetchError } from "@/lib/weather/service";
import type { DailyReportStatus, WeatherCode, WorkerRole } from "@/generated/prisma/enums";
import { WEATHER_ORDER, WORKER_ROLE_ORDER } from "./constants";
import { izinHapusFotoLaporan, izinTambahFotoItem } from "./foto-susulan";
import { izinKembalikanFoto, type AsalFotoLaporan } from "./foto-kembali";
import { bacaKendalaKirim } from "./kirim-kendala";
import { ALASAN_NIHIL, judulKendalaDariNihil } from "./nihil";
import {
  addIssueFromReport,
  setHariNihil,
  approveReport,
  CREATOR_ENRICHABLE_STATUSES,
  DailyReportError,
  EDITABLE_STATUSES,
  finalizeReport,
  unfinalizeReport,
  getOrCreateDraft,
  removeItem,
  returnReport,
  setEnrichment,
  submitReport,
  upsertItem,
} from "./service";
import { hapusBerkas } from "@/lib/penyimpanan/berkas";
import { hapusBerkasAsli } from "@/lib/arsip-asli/hapus";

/**
 * Server actions laporan harian — boundary FormData + zod v4.
 * Otorisasi di SINI (requireCapability + requireLocationAccess);
 * logika bisnis + transisi di service.ts. Identitas SELALU dari sesi,
 * tidak pernah dari input client.
 */

export type DailyActionState =
  | {
      error?: string;
      success?: string;
      warning?: string;
      /**
       * Kendala TERBUKA yang mirip – tawaran, bukan kegagalan (DECISIONS 407).
       *
       * Menggantikan `usulKendala` lama (DECISIONS 396), yang justru menjadi
       * PINTU KEDUA untuk mencatat kendala hari yang sama: satu di panel hari
       * nihil, satu lagi di lembar kirim. Sekarang pertanyaannya cuma ada di
       * lembar kirim, dan sisa pekerjaan di sini adalah menahan kembarnya.
       */
      kendalaDuplikat?: { id: string; title: string };
      /** Isian yang sudah diketik – dikembalikan supaya tidak perlu diketik ulang. */
      kendalaNilai?: { title: string; description: string; severity: string };
      /**
       * Hasil pindah tanggal (DECISIONS 415) — dipakai layarnya untuk menyebut
       * AKIBAT yang tidak ikut pindah sendiri, dan menautkan ke tanggal baru.
       * Halaman yang sedang dibuka bertanggal LAMA, jadi tanpa tautan itu orang
       * ditinggal menatap "Belum ada laporan" tanpa tahu isinya pindah ke mana.
       */
      pindah?: {
        slug: string;
        ke: string;
        lewatFinal: boolean;
        cuacaDibuang: boolean;
        waDilepas: boolean;
        fotoPerluCapUlang: number;
        fotoTakBisaDiperbaiki: number;
        snapshotDibangunUlang: number;
      };
    }
  | undefined;

/**
 * Ubah galat jadi PESAN, bukan jadi halaman mati.
 *
 * Laporan user 2026-08-07: *"masukkan foto ini dari galeri, pilih tidak di
 * lokasi proyek, langsung muncul halaman error minta reload"*.
 *
 * Apa pun galat yang menyebabkannya, MEKANISME yang mengubahnya jadi layar mati
 * ada di sini: dulu galat yang tidak masuk daftar putih dilempar ulang, dan
 * lemparan dari server action menjatuhkan seluruh halaman jadi "Application
 * error — reload". Yang hilang bukan cuma tampilan, melainkan satu-satunya
 * kesempatan memberi tahu APA yang salah — persis pelajaran mahal dari antrean
 * Foto Cepat (DECISIONS 284–287): layar yang diam saat gagal membuat perbaikan
 * jadi tebakan.
 *
 * Sekarang galat tak terduga tetap menghentikan aksinya, tapi:
 * - sebabnya DISEBUT di layar berikut nama galatnya, bisa difoto & dilaporkan;
 * - galat utuhnya tetap masuk log server — yang tidak boleh hilang adalah
 *   penyebabnya, bukan permintaannya.
 *
 * `redirect()`/`notFound()` Next bekerja DENGAN cara melempar; lemparan itu
 * harus tetap lewat, kalau tidak navigasinya rusak.
 */
function errState(err: unknown): DailyActionState {
  if (
    err instanceof DailyReportError ||
    err instanceof PhotoError ||
    err instanceof ForbiddenError ||
    err instanceof LuarRabError
  ) {
    return { error: err.message };
  }
  const digest = (err as { digest?: unknown } | null)?.digest;
  if (typeof digest === "string" && digest.startsWith("NEXT_")) throw err;

  console.error("[laporan-harian] galat tak terduga", err);
  const nama = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return { error: `Gagal diproses (${nama}). Salin pesan ini saat melapor.` };
}

/** Ambil report + slug/dateKey untuk otorisasi & revalidate. */
async function loadReportContext(reportId: string) {
  const report = await db.dailyReport.findUnique({
    where: { id: reportId },
    select: {
      id: true,
      locationId: true,
      reportDate: true,
      status: true,
      location: { select: { slug: true } },
    },
  });
  if (!report) throw new DailyReportError("Laporan tidak ditemukan");
  return { ...report, slug: report.location.slug, dateKey: jakartaDateKey(report.reportDate) };
}

function revalidateReport(slug: string, dateKey: string) {
  revalidatePath(`/lokasi/${slug}/harian/${dateKey}`);
  revalidatePath(`/lokasi/${slug}/harian`);
  revalidatePath("/hari-ini");
}

async function requireReviewOrCreate(): Promise<SessionUser> {
  const user = await requireUser();
  if (!can(user.role, "daily_report.review") && !can(user.role, "daily_report.create")) {
    throw new ForbiddenError();
  }
  return user;
}

// ─────────────────────────────────────────────────────────────
// Item + foto (draft / perlu_koreksi)
// ─────────────────────────────────────────────────────────────

/** Field yang dikirim `PhotoSourceInput` — sama persis di kedua jalur unggah. */
const photoFieldsShape = {
  photoLat: z.coerce.number().min(-90).max(90).optional(),
  photoLng: z.coerce.number().min(-180).max(180).optional(),
  photoTakenAt: z.string().optional(),
  photoSource: z.enum(["camera", "gallery"]).optional(),
  galleryFallback: z.enum(["project", "none", "apa_adanya"]).optional(),
  /** "1" = pelapor menyatakan sedang berada DI LOKASI saat unggah galeri. */
  galleryAtSite: z.string().optional(),
};
type PhotoFields = z.infer<z.ZodObject<typeof photoFieldsShape>>;

/**
 * Medan foto satu baris → bentuk yang sudah tervalidasi.
 *
 * Nilai yang tidak masuk akal DIBUANG, bukan menggagalkan simpanan: koordinat
 * aneh dari peramban tidak boleh menahan angka material yang sudah benar. Yang
 * hilang cuma capnya, dan itu tetap terbaca di foto (gpsSource).
 */
function photoFieldsShapeParse(raw: Record<string, unknown>): PhotoFields {
  const r = z.object(photoFieldsShape).safeParse(raw);
  return r.success ? r.data : {};
}

function photoFieldsFrom(formData: FormData) {
  return {
    photoLat: formData.get("photoLat") || undefined,
    photoLng: formData.get("photoLng") || undefined,
    photoTakenAt: formData.get("photoTakenAt") || undefined,
    photoSource: formData.get("photoSource") || undefined,
    galleryFallback: formData.get("galleryFallback") || undefined,
    galleryAtSite: formData.get("galleryAtSite") || undefined,
  };
}

/**
 * Medan foto satu BARIS material/alat, dibaca lewat awalan (DECISIONS 343).
 *
 * Tiap baris punya pemilih fotonya sendiri di dalam form pelengkap yang sama,
 * jadi nama medannya diawali `m0_`, `m1_`, `a0_`, … Tanpa awalan, `photos`
 * seluruh baris menyatu jadi satu daftar dan tidak ada lagi cara mengetahui
 * foto mana milik baris mana — bukti akan menempel pada barang yang salah,
 * diam-diam.
 */
function fotoBarisDariForm(formData: FormData, awalan: string) {
  const semua = formData
    .getAll(`${awalan}photos`)
    .filter((f): f is File => f instanceof File && f.size > 0);
  return {
    files: semua.slice(0, MAX_PHOTOS_PER_UPLOAD),
    /** Yang TIDAK ikut tersimpan — wajib disebut, bukan dibuang diam-diam. */
    dibuang: Math.max(0, semua.length - MAX_PHOTOS_PER_UPLOAD),
    kantong: formData.getAll(`${awalan}kantongPhotoIds`).map(String).filter(Boolean),
    foto: {
      photoLat: formData.get(`${awalan}photoLat`) || undefined,
      photoLng: formData.get(`${awalan}photoLng`) || undefined,
      photoTakenAt: formData.get(`${awalan}photoTakenAt`) || undefined,
      photoSource: formData.get(`${awalan}photoSource`) || undefined,
      galleryFallback: formData.get(`${awalan}galleryFallback`) || undefined,
      galleryAtSite: formData.get(`${awalan}galleryAtSite`) || undefined,
    },
  };
}

/**
 * Berkas foto dari FormData; yang kosong dibuang.
 *
 * Kelebihan di atas batas TIDAK dipotong diam-diam (DECISIONS 425): jumlahnya
 * dikembalikan supaya penjawabnya bisa mengatakan berapa yang belum tersimpan.
 * Pemotongan senyap adalah cara paling mudah kehilangan bukti tanpa ada yang
 * tahu — pengunggahnya melihat "tersimpan" dan mengira semuanya masuk.
 */
function fotoDariForm(formData: FormData): { files: File[]; dibuang: number } {
  const semua = formData
    .getAll("photos")
    .filter((f): f is File => f instanceof File && f.size > 0);
  return {
    files: semua.slice(0, MAX_PHOTOS_PER_UPLOAD),
    dibuang: Math.max(0, semua.length - MAX_PHOTOS_PER_UPLOAD),
  };
}

/** Lokasi + nama perusahaan untuk cap foto (pelaksana sesuai KONTRAK). */
async function muatLokasiCap(locationId: string) {
  const location = await db.location.findUnique({
    where: { id: locationId },
    select: {
      id: true,
      slug: true,
      name: true,
      gpsLat: true,
      gpsLng: true,
      // Nama perusahaan utk cap foto = pelaksana sesuai KONTRAK (vendor);
      // fallback ke organisasi bila kontrak belum ada.
      package: {
        select: {
          organization: { select: { name: true } },
          contract: { select: { vendor: { select: { name: true, logoKey: true } } } },
        },
      },
    },
  });
  if (!location) throw new DailyReportError("Lokasi tidak ditemukan");
  return {
    location,
    companyName:
      location.package?.contract?.vendor?.name ?? location.package?.organization?.name ?? null,
    // Logo ikut nama: yang tercetak di cap harus milik perusahaan yang sama
    // dengan yang namanya tertulis (DECISIONS 424). Organisasi tidak punya
    // logo cap sendiri, jadi tanpa vendor → wordmark MARLIN.
    companyLogoKey: location.package?.contract?.vendor?.logoKey ?? null,
  };
}

/**
 * Unggah foto bukti untuk SATU item laporan.
 *
 * Dipakai DUA jalur — saat item disimpan, dan saat foto ditambahkan menyusul
 * (DECISIONS 226). Disatukan di sini karena aturan capnya identik, dan aturan
 * cap yang diduplikasi berarti foto susulan suatu hari bercap beda dari foto
 * yang menyertai itemnya.
 *
 * Gagal satu foto ≠ gagal seluruhnya: pesannya dikembalikan sebagai peringatan.
 */
/**
 * Unggah foto untuk baris MATERIAL / ALAT (DECISIONS 304).
 *
 * Memakai pipeline cap yang SAMA dengan foto pekerjaan — kompresi, arsip
 * berkas asli, dedup, dan cap yang dibakar ke gambar. Yang berbeda hanya
 * ISI capnya: badge = MATERIAL / PERALATAN, barisnya = nama barangnya.
 *
 * Aturan cap DECISIONS 197 tetap berlaku apa adanya: koordinat cadangan titik
 * proyek tetap ber-penanda, dan jam yang tidak diketahui tidak dikarang. Tidak
 * ada pengecualian untuk foto material — bukti tetap bukti.
 */
async function unggahFotoPelengkap(p: {
  user: SessionUser;
  location: Awaited<ReturnType<typeof muatLokasiCap>>["location"];
  companyName: string | null;
  /**
   * WAJIB, bukan opsional (DECISIONS 643): dulu opsional, dan ketiga pemanggil
   * diam-diam tidak meneruskannya – cap foto laporan harian jatuh ke wordmark
   * MARLIN walau pelaksana sudah berlogo, tanpa satu pun galat tipe.
   */
  companyLogoKey: string | null;
  reportId: string;
  /** `luar_rab` = bukti catatan pekerjaan di luar RAB (DECISIONS 738). */
  jenis: "material" | "alat" | "luar_rab";
  barisId: string;
  namaBaris: string;
  dateKey: string;
  files: File[];
  foto: PhotoFields;
}): Promise<string[]> {
  const { files, foto, location, user } = p;
  const photoErrors: string[] = [];
  let takenAt: Date | null = null;
  if (foto.photoTakenAt) {
    const t = new Date(foto.photoTakenAt);
    if (!Number.isNaN(t.getTime())) takenAt = t;
  }
  const source = foto.photoSource ?? "camera";
  const fallbackMode = foto.galleryFallback ?? "project";
  const wajibGps =
    files.length > 0 ? (await (await import("@/lib/policy")).getPolicy()).requirePhotoGps : false;
  if (wajibGps && source === "camera" && (foto.photoLat == null || foto.photoLng == null)) {
    throw new DailyReportError(
      "Foto dari kamera wajib memuat titik GPS, tetapi HP tidak mengirimkannya. " +
        "Izinkan akses lokasi di peramban, lalu foto ulang.",
    );
  }
  const locLat = location.gpsLat != null ? Number(location.gpsLat) : null;
  const locLng = location.gpsLng != null ? Number(location.gpsLng) : null;
  const workDate = new Date(`${p.dateKey}T00:00:00.000Z`);
  const badge =
    p.jenis === "material" ? "MATERIAL MASUK" : p.jenis === "alat" ? "PERALATAN" : "PEKERJAAN DI LUAR RAB";

  for (const file of files) {
    try {
      await savePhotoForItem({
        locationId: location.id,
        reportId: p.reportId,
        reportMaterialId: p.jenis === "material" ? p.barisId : null,
        reportEquipmentId: p.jenis === "alat" ? p.barisId : null,
        luarRabId: p.jenis === "luar_rab" ? p.barisId : null,
        file,
        userId: user.id,
        locationSlug: location.slug,
        dateKey: p.dateKey,
        stamp: {
          source,
          fallbackMode,
          requireGps: wajibGps,
          atSite: foto.galleryAtSite === "1",
          lat: foto.photoLat ?? null,
          lng: foto.photoLng ?? null,
          locationLat: locLat,
          locationLng: locLng,
          takenAt,
          workDate,
          locationLabel: location.name,
          companyName: p.companyName,
          companyLogoKey: p.companyLogoKey,
          reporterName: user.fullName,
          categoryName: badge,
          workName: p.namaBaris,
        },
      });
    } catch (err) {
      if (err instanceof PhotoError) {
        photoErrors.push(err.message);
        continue;
      }
      // Sama seperti foto pekerjaan: satu berkas rusak tidak menjatuhkan
      // sisanya, dan penyebab aslinya tetap utuh di log server.
      console.error("[foto] gagal menyimpan satu berkas pelengkap", {
        reportId: p.reportId,
        jenis: p.jenis,
        barisId: p.barisId,
        nama: file.name,
        bytes: file.size,
        err,
      });
      photoErrors.push(`${file.name}: gagal diproses`);
    }
  }
  return photoErrors;
}

async function unggahFotoItem(p: {
  user: SessionUser;
  location: Awaited<ReturnType<typeof muatLokasiCap>>["location"];
  companyName: string | null;
  /**
   * WAJIB, bukan opsional (DECISIONS 643): dulu opsional, dan ketiga pemanggil
   * diam-diam tidak meneruskannya – cap foto laporan harian jatuh ke wordmark
   * MARLIN walau pelaksana sudah berlogo, tanpa satu pun galat tipe.
   */
  companyLogoKey: string | null;
  reportId: string;
  itemId: string;
  rabNodeId: string;
  dateKey: string;
  files: File[];
  foto: PhotoFields;
  /** Foto susulan ke laporan yang sudah dikirim (DECISIONS 696). */
  susulanAt?: Date | null;
}): Promise<string[]> {
  const { files, foto, location, user } = p;
  const photoErrors: string[] = [];
  let takenAt: Date | null = null;
  if (foto.photoTakenAt) {
    const t = new Date(foto.photoTakenAt);
    if (!Number.isNaN(t.getTime())) takenAt = t;
  }
  const source = foto.photoSource ?? "camera";
  const fallbackMode = foto.galleryFallback ?? "project";

  // Wajib-GPS (setelan, default mati — DECISIONS 219). Berlaku untuk KEDUA
  // jalur, tapi yang diwajibkan berbeda karena sumber koordinatnya berbeda:
  //   • Kamera → koordinat PERANGKAT saat memotret (dikirim dari browser).
  //   • Galeri → GPS di EXIF FOTO ITU SENDIRI; posisi perangkat saat unggah
  //     justru menyesatkan (unggah borongan lazim dilakukan dari kantor).
  // Pemeriksaan galeri per-berkas ada di `savePhotoForItem`, karena EXIF baru
  // terbaca di sana.
  const wajibGps = files.length > 0 ? (await (await import("@/lib/policy")).getPolicy()).requirePhotoGps : false;
  if (wajibGps && source === "camera" && (foto.photoLat == null || foto.photoLng == null)) {
    throw new DailyReportError(
      "Foto dari kamera wajib memuat titik GPS, tetapi HP tidak mengirimkannya. " +
        "Izinkan akses lokasi di peramban (tombol di atas tombol Kamera), lalu foto ulang.",
    );
  }
  const locLat = location.gpsLat != null ? Number(location.gpsLat) : null;
  const locLng = location.gpsLng != null ? Number(location.gpsLng) : null;
  const workDate = new Date(`${p.dateKey}T00:00:00.000Z`);
  // Cap foto: badge = BANGUNAN/kategori RAB, baris di bawahnya = item
  // pekerjaannya (permintaan user 2026-08-02, DECISIONS 218). Sebelumnya
  // badge hanya memuat nama item — dan di KNMP satu lokasi punya belasan
  // bangunan dengan nama item yang sama persis ("Pembesian", "Galian"),
  // sehingga fotonya tidak bisa dipertanggungjawabkan ke bangunan mana pun.
  const node = await db.rabNode.findUnique({
    where: { id: p.rabNodeId },
    select: { name: true, lineageKey: true, revisionId: true },
  });
  const workName = node?.name ?? null;
  let buildingName: string | null = null;
  if (node) {
    // Kategori = prefiks TERPANJANG berbatas "#" di antara kategori revisi itu.
    // "VI#2" adalah kategori romawi VI yang KEDUA; memotong di "#" pertama
    // membuat cap foto menyebut bangunan yang salah. Audit 2026-09-15 (D-2).
    const kategoriKeys = (
      await db.rabNode.findMany({
        where: { revisionId: node.revisionId, kind: "kategori" },
        select: { lineageKey: true },
      })
    ).map((k) => k.lineageKey);
    const kat = await db.rabNode.findFirst({
      where: {
        revisionId: node.revisionId,
        kind: "kategori",
        lineageKey: kategoriDariLineageAtau(node.lineageKey, kategoriKeys),
      },
      select: { code: true, name: true },
    });
    // Null bila kategorinya tidak ketemu — cap menulis apa adanya, tidak
    // mengarang bangunan (DECISIONS 197).
    if (kat) buildingName = kat.code ? `${kat.code}. ${kat.name}` : kat.name;
  }
  for (const file of files) {
    try {
      await savePhotoForItem({
        locationId: location.id,
        reportId: p.reportId,
        reportItemId: p.itemId,
        susulanAt: p.susulanAt ?? null,
        file,
        userId: user.id,
        locationSlug: location.slug,
        dateKey: p.dateKey,
        stamp: {
          source,
          fallbackMode,
          requireGps: wajibGps,
          atSite: foto.galleryAtSite === "1",
          lat: foto.photoLat ?? null,
          lng: foto.photoLng ?? null,
          locationLat: locLat,
          locationLng: locLng,
          takenAt,
          workDate,
          locationLabel: location.name,
          companyName: p.companyName,
          companyLogoKey: p.companyLogoKey,
          reporterName: user.fullName,
          categoryName: buildingName ?? workName,
          workName: buildingName ? workName : null,
        },
      });
    } catch (err) {
      if (err instanceof PhotoError) {
        photoErrors.push(err.message);
        continue;
      }
      // SATU foto rusak tidak boleh menjatuhkan seluruh penyimpanan.
      //
      // Dulu error non-PhotoError dilempar ulang, dan itu melewati semua
      // penanganan: volume sudah tersimpan, foto lain batal, dan pelapor cuma
      // melihat halaman error tanpa tahu apa yang jadi dan apa yang tidak.
      // Terjadi di produksi 2026-08-03 — EXIF cacat membuat Prisma menolak
      // koordinat "NaN" (DECISIONS 231).
      //
      // Sebabnya tetap DICATAT UTUH ke log server: yang tidak boleh hilang
      // adalah penyebabnya, bukan permintaannya.
      console.error("[foto] gagal menyimpan satu berkas", {
        reportId: p.reportId,
        itemId: p.itemId,
        nama: file.name,
        bytes: file.size,
        err,
      });
      photoErrors.push(`${file.name}: gagal diproses`);
    }
  }
  return photoErrors;
}

const saveItemSchema = z.object({
  locationId: z.uuid(),
  dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal tidak valid"),
  rabNodeId: z.uuid("Pilih item pekerjaan dulu"),
  volumeDone: z.coerce.number().positive("Volume harus lebih dari 0"),
  notes: z.string().trim().max(500).optional(),
  /**
   * Foto kantong Foto Cepat yang dipilih DI FORMULIR, sebelum item ini ada.
   *
   * Permintaan user 2026-08-07: *"seharusnya di tampilan utama pilih pekerjaan,
   * selain kamera, galeri, kantong harusnya langsung bisa dipilih sebelum
   * simpan item... ini default paling nyaman"*. Memang tidak mungkin
   * MENAUTKANNYA lebih dulu — penautan butuh item yang sudah punya id. Yang
   * mungkin: memilihnya lebih dulu, lalu menautkan tepat sesudah itemnya
   * tersimpan. Dari sisi pelapor hasilnya sama, dan itu yang penting.
   */
  kantongPhotoIds: z.array(z.uuid()).max(20).optional(),
  ...photoFieldsShape,
});

export async function saveItemAction(_prev: DailyActionState, formData: FormData): Promise<DailyActionState> {
  try {
    const user = await requireCapability("daily_report.create");
    const parsed = saveItemSchema.safeParse({
      locationId: formData.get("locationId"),
      dateKey: formData.get("dateKey"),
      rabNodeId: formData.get("rabNodeId"),
      volumeDone: formData.get("volumeDone"),
      notes: formData.get("notes") ?? undefined,
      kantongPhotoIds: formData.getAll("kantongPhotoIds").map(String),
      ...photoFieldsFrom(formData),
    });
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const d = parsed.data;
    await requireLocationAccess(user, d.locationId);

    const { location, companyName, companyLogoKey } = await muatLokasiCap(d.locationId);

    const report = await getOrCreateDraft(d.locationId, d.dateKey, user.id);
    const item = await upsertItem(
      report.id,
      { rabNodeId: d.rabNodeId, volumeDone: d.volumeDone, notes: d.notes ?? null },
      user.id,
    );

    // Foto bukti (opsional). Gagal satu foto ≠ gagal item.
    const fotoItem = fotoDariForm(formData);
    const photoErrors = await unggahFotoItem({
      user,
      location,
      companyName,
      companyLogoKey,
      reportId: report.id,
      itemId: item.id,
      // Bisa node draft adendum bila volumenya melewati sisa kontrak (DECISIONS 742).
      rabNodeId: item.rabNodeId,
      dateKey: d.dateKey,
      files: fotoItem.files,
      foto: d,
    });

    /*
     * Foto kantong yang dipilih di formulir ditautkan SESUDAH itemnya ada.
     *
     * Kegagalan di sini TIDAK membatalkan progresnya: volume sudah tersimpan
     * dan itu angka yang masuk ke kurva-S. Membatalkannya karena satu foto
     * bermasalah akan menghapus pekerjaan yang benar demi lampiran yang
     * opsional. Yang gagal DISEBUTKAN, dan fotonya tetap utuh di kantong
     * sehingga bisa dicoba lagi dari daftar pekerjaan.
     */
    let kantongGagal: string | undefined;
    if (d.kantongPhotoIds && d.kantongPhotoIds.length > 0) {
      const { pakaiFotoKeTujuan } = await import("@/lib/foto-cepat/pakai");
      const hasil = await pakaiFotoKeTujuan(user, d.kantongPhotoIds, {
        tujuan: "laporan",
        reportItemId: item.id,
      });
      if ("error" in hasil) kantongGagal = `Foto kantong tidak terpakai: ${hasil.error}`;
      else if (hasil.gagalCap.length > 0)
        kantongGagal =
          `${hasil.gagalCap.length} foto kantong memakai cap dasar ` +
          `(${[...new Set(hasil.gagalCap)].join(", ")}) – foto & datanya tetap utuh.`;
    }

    revalidateReport(location.slug, d.dateKey);
    const peringatan = [
      photoErrors.length ? `Sebagian foto gagal: ${[...new Set(photoErrors)].join("; ")}` : null,
      // Kelebihan foto DISEBUT. Diam-diam dipotong = bukti hilang tanpa ada
      // yang tahu, karena layarnya tetap berbunyi "tersimpan" (DECISIONS 425).
      fotoItem.dibuang > 0
        ? `${fotoItem.dibuang} foto belum tersimpan – maksimal ${MAX_PHOTOS_PER_UPLOAD} foto sekali kirim. Tambahkan lagi dari daftar pekerjaan.`
        : null,
      kantongGagal ?? null,
    ].filter(Boolean);
    return {
      success:
        item.basis === "draft_adendum"
          ? "Progres tersimpan terhadap draft adendum – belum masuk progres resmi sampai adendumnya diaktifkan."
          : "Progres tersimpan.",
      warning: peringatan.length ? peringatan.join(" · ") : undefined,
    };
  } catch (err) {
    return errState(err);
  }
}

/**
 * Jejak foto susulan + salinan Drive (DECISIONS 696). Laporan FINAL sudah
 * (atau akan) naik ke Google Drive; unggahannya diantre ulang supaya fotonya
 * ikut. Laporan yang belum final belum pernah naik, jadi tidak ada yang perlu
 * diantre. Kiriman WhatsApp yang sudah terkirim tidak diulang.
 */
async function catatFotoSusulan(
  userId: string,
  ctx: { id: string; status: DailyReportStatus },
  itemId: string,
  jumlah: number,
): Promise<void> {
  await audit(userId, "daily_report.photo_late_add", "daily_report", ctx.id, {
    itemId,
    jumlah,
    status: ctx.status,
  });
  if (ctx.status === "final") {
    const { antrekanLaporanHarian } = await import("@/lib/gdrive/antrean");
    await antrekanLaporanHarian(ctx.id);
  }
}

/**
 * Tambah foto MENYUSUL ke item yang sudah tersimpan (DECISIONS 226).
 *
 * Permintaan user 2026-08-02: *"jika pekerjaan berhasil disimpan, tapi foto
 * belum ada, saat ini belum ada kejelasan bagaimana edit/menambahkan foto yang
 * ketinggalan"*. Memang belum ada. Foto itu opsional saat menyimpan, jadi
 * ketinggalan foto adalah keadaan yang WAJAR — bukan kasus tepi.
 *
 * Jalan memutar yang tersedia sebelumnya (pilih ulang pekerjaan yang sama di
 * form atas lalu simpan ulang) memaksa pelapor MENGETIK ULANG volume yang sudah
 * benar. Satu salah ketik di situ mengubah angka progres — menambah foto tidak
 * boleh punya risiko itu. Aksi ini TIDAK menyentuh volume maupun catatan.
 */
const addPhotosSchema = z.object({
  reportId: z.uuid(),
  itemId: z.uuid(),
  ...photoFieldsShape,
});

export async function addItemPhotosAction(
  _prev: DailyActionState,
  formData: FormData,
): Promise<DailyActionState> {
  try {
    const user = await requireCapability("daily_report.create");
    const parsed = addPhotosSchema.safeParse({
      reportId: formData.get("reportId"),
      itemId: formData.get("itemId"),
      ...photoFieldsFrom(formData),
    });
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const d = parsed.data;

    const ctx = await loadReportContext(d.reportId);
    await requireLocationAccess(user, ctx.locationId);

    const item = await db.dailyReportItem.findFirst({
      where: { id: d.itemId, reportId: ctx.id },
      select: { id: true, rabNodeId: true, _count: { select: { photos: true } } },
    });
    if (!item) return { error: "Item tidak ditemukan di laporan ini." };
    // Sesudah laporan dikirim, foto hanya boleh masuk ke pekerjaan yang belum
    // punya foto sama sekali – sebagai foto SUSULAN (DECISIONS 696).
    const izin = izinTambahFotoItem(ctx.status, item._count.photos);
    if (!izin.boleh) return { error: izin.pesan };

    const { files, dibuang } = fotoDariForm(formData);
    if (files.length === 0) return { error: "Belum ada foto yang dipilih." };
    const susulanAt = izin.susulan ? new Date() : null;

    const { location, companyName, companyLogoKey } = await muatLokasiCap(ctx.locationId);
    const photoErrors = await unggahFotoItem({
      user,
      location,
      companyName,
      companyLogoKey,
      reportId: ctx.id,
      itemId: item.id,
      rabNodeId: item.rabNodeId,
      dateKey: ctx.dateKey,
      files,
      foto: d,
      susulanAt,
    });

    const berhasil = files.length - photoErrors.length;
    revalidateReport(ctx.slug, ctx.dateKey);
    // Nol berhasil bukan "sukses sebagian" — itu gagal, dan harus terbaca gagal.
    if (berhasil === 0) {
      return { error: `Foto tidak tersimpan: ${[...new Set(photoErrors)].join("; ")}` };
    }
    if (susulanAt) await catatFotoSusulan(user.id, ctx, item.id, berhasil);
    return {
      success: susulanAt ? `${berhasil} foto susulan ditambahkan.` : `${berhasil} foto ditambahkan.`,
      warning:
        [
          photoErrors.length ? `Sebagian foto gagal: ${[...new Set(photoErrors)].join("; ")}` : null,
          dibuang > 0
            ? `${dibuang} foto belum tersimpan – maksimal ${MAX_PHOTOS_PER_UPLOAD} foto sekali kirim.`
            : null,
        ]
          .filter(Boolean)
          .join(" · ") || undefined,
    };
  } catch (err) {
    return errState(err);
  }
}

const removeItemSchema = z.object({ reportId: z.uuid(), itemId: z.uuid() });

export async function removeItemAction(_prev: DailyActionState, formData: FormData): Promise<DailyActionState> {
  try {
    const user = await requireCapability("daily_report.create");
    const parsed = removeItemSchema.safeParse({
      reportId: formData.get("reportId"),
      itemId: formData.get("itemId"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const ctx = await loadReportContext(parsed.data.reportId);
    await requireLocationAccess(user, ctx.locationId);
    await removeItem(ctx.id, parsed.data.itemId, user.id);
    revalidateReport(ctx.slug, ctx.dateKey);
    return { success: "Item dihapus." };
  } catch (err) {
    return errState(err);
  }
}

/**
 * Hapus SATU foto bukti dari laporan harian (baris DB + objek R2).
 *
 * Sebelum ini foto sama sekali tidak bisa dihapus: aksinya memang tidak pernah
 * ada. Lebih buruk, menghapus item pekerjaan hanya MELEPAS fotonya
 * (`reportItemId = null`) — foto itu lalu tidak tampil di mana pun dan jadi
 * mustahil dibersihkan, baik dari layar maupun dari bucket.
 *
 * Aturan (keputusan user 28 Juli 2026, diperluas DECISIONS 696):
 * - Saat laporan masih DRAFT atau PERLU KOREKSI. Begitu dikirim, foto sudah
 *   jadi dasar verifikasi — mengubah bukti setelah itu bukan koreksi. Satu
 *   pengecualian: foto SUSULAN yang salah tempel (`izinHapusFotoLaporan`).
 * - Yang boleh: PENGUNGGAH foto itu sendiri, atau Site Manager dan atasannya (792).
 */
const photoIdSchema = z.object({ photoId: z.uuid("Foto tidak valid.") });

export async function removeReportPhotoAction(
  _prev: DailyActionState,
  formData: FormData,
): Promise<DailyActionState> {
  try {
    const user = await requireCapability("daily_report.create");
    const parsed = photoIdSchema.safeParse({ photoId: formData.get("photoId") });
    if (!parsed.success) return { error: parsed.error.issues[0].message };

    const photo = await db.photo.findUnique({
      where: { id: parsed.data.photoId },
      select: {
        id: true,
        r2Key: true,
        thumbnailKey: true,
        originalKey: true,
        originalArchivedAt: true,
        sha256: true,
        uploadedById: true,
        reportId: true,
        addedAfterSubmitAt: true,
        _count: { select: { evidenceLinks: true } },
        report: {
          select: {
            id: true,
            status: true,
            locationId: true,
            reportDate: true,
            location: { select: { slug: true } },
          },
        },
      },
    });
    if (!photo?.report) return { error: "Foto laporan tidak ditemukan." };
    await requireLocationAccess(user, photo.report.locationId);

    const susulan = photo.addedAfterSubmitAt !== null;
    const izin = izinHapusFotoLaporan({
      status: photo.report.status,
      susulan,
      pengunggahId: photo.uploadedById,
      user,
    });
    if (!izin.boleh) return { error: izin.pesan };
    // Bukti yang sudah ditautkan pemeriksa ke temuan/inspeksi tidak boleh
    // lenyap dari bawah tautannya (DECISIONS 426).
    if (photo._count.evidenceLinks > 0) {
      return { error: "Foto ini sudah dipakai sebagai bukti temuan atau inspeksi, jadi tidak bisa dihapus." };
    }

    // Baris dulu, objek belakangan: gagal hapus objek hanya menyisakan berkas
    // tak terpakai, sedangkan urutan sebaliknya menyisakan foto rusak di layar.
    await db.photo.delete({ where: { id: photo.id } });
    if (isR2Configured()) {
      await Promise.all(
        [photo.r2Key, photo.thumbnailKey]
          .filter((k): k is string => !!k)
          .map((k) => hapusBerkas(k).catch(() => {})),
      );
    }
    // Berkas ASLI ikut, dari R2 dan arsip Lenovo: tanpa barisnya tidak ada lagi
    // yang bisa menemukannya (audit I-5; jalur ini terlewat sampai DECISIONS 705).
    await hapusBerkasAsli(photo).catch(() => {});

    // Foto susulan di laporan FINAL bisa sudah naik ke Drive: buang berkasnya
    // dan ganti PDF-nya saja. Mengunggah ulang semua foto akan menggeser nomor
    // urut nama berkas dan meninggalkan salinan ganda (DECISIONS 696).
    let peringatanDrive: string | undefined;
    if (susulan && photo.report.status === "final") {
      const { buangFotoDariDrive } = await import("@/lib/gdrive/buang-foto");
      const { antrekanPdfHarian } = await import("@/lib/gdrive/antrean");
      const drive = await buangFotoDariDrive(photo.id);
      await antrekanPdfHarian(photo.report.id);
      if (drive.galat) {
        peringatanDrive =
          "Foto sudah dihapus dari MARLIN, tetapi salinannya di Google Drive gagal dibuang. Buang manual di folder Foto laporan itu.";
      }
    }
    await audit(user.id, "daily_report.photo_remove", "photo", photo.id, {
      reportId: photo.report.id,
      uploadedById: photo.uploadedById,
      susulan,
      status: photo.report.status,
    });

    revalidateReport(photo.report.location.slug, jakartaDateKey(photo.report.reportDate));
    return { success: susulan ? "Foto susulan dihapus." : "Foto dihapus.", warning: peringatanDrive };
  } catch (err) {
    return errState(err);
  }
}

/**
 * Kembalikan foto laporan ke kantong Foto Cepat supaya bisa dipakai lagi.
 *
 * Pertanyaan user 2026-08-07: *"item pekerjaan dihapus, foto jadi orphan...
 * kalau mau dipakai lagi bagaimana"*. Foto itu bukti lapangan yang koordinat
 * dan waktunya benar; yang salah cuma pekerjaan yang ditempelinya. Menyuruh
 * orang membuangnya lalu memotret ulang = menyuruh membuat bukti yang lebih buruk.
 *
 * DECISIONS 791 (user 2026-11-26: *"foto yang digunakan pekerjaan diluar rab
 * atau yang volume 0 … padahal pekerjaan tidak di rab"*): tidak lagi hanya
 * foto yatim di laporan Draft/Perlu Koreksi. Yang boleh, di status APA PUN:
 * foto tanpa pekerjaan, foto pekerjaan bervolume 0, foto catatan di luar RAB
 * yang belum dipadankan. Aturannya di `izinKembalikanFoto`.
 *
 * Yang dilakukan: foto dilepas dari laporan (`reportId = null`) sehingga ia
 * kembali ke kantong lokasi itu dan dipilih lewat jalur Foto Cepat yang sudah
 * ada. Foto TERAKHIR catatan luar RAB membatalkan catatannya (foto wajib);
 * laporan FINAL: salinan Drive dibuang, PDF diantrekan ulang, potretnya
 * dibangun ulang.
 */
export async function returnPhotoToKantongAction(
  _prev: DailyActionState,
  formData: FormData,
): Promise<DailyActionState> {
  try {
    const user = await requireCapability("daily_report.create");
    const parsed = photoIdSchema.safeParse({ photoId: formData.get("photoId") });
    if (!parsed.success) return { error: parsed.error.issues[0].message };

    const photo = await db.photo.findUnique({
      where: { id: parsed.data.photoId },
      select: {
        id: true,
        uploadedById: true,
        locationId: true,
        reportItemId: true,
        reportMaterialId: true,
        reportEquipmentId: true,
        luarRabId: true,
        _count: { select: { evidenceLinks: true } },
        reportItem: { select: { volumeDone: true } },
        luarRab: { select: { id: true, reportItemId: true, dibatalkanAt: true, _count: { select: { photos: true } } } },
        report: {
          select: {
            id: true,
            status: true,
            locationId: true,
            reportDate: true,
            location: { select: { slug: true } },
          },
        },
      },
    });
    if (!photo?.report) return { error: "Foto laporan tidak ditemukan." };
    await requireLocationAccess(user, photo.report.locationId);
    if (photo.reportMaterialId || photo.reportEquipmentId) {
      return { error: "Foto material atau peralatan tidak dikembalikan ke Foto Cepat – hapus dari isian material/alat-nya bila keliru." };
    }

    const asal: AsalFotoLaporan = photo.luarRab
      ? {
          jenis: "luar_rab",
          status: statusCatatan(photo.luarRab),
          fotoLain: photo.luarRab._count.photos - 1,
        }
      : photo.reportItem
        ? { jenis: "item", volume: Number(photo.reportItem.volumeDone) }
        : { jenis: "yatim" };
    const izin = izinKembalikanFoto({
      asal,
      status: photo.report.status,
      pengunggahId: photo.uploadedById,
      user,
      dipakaiBukti: photo._count.evidenceLinks > 0,
    });
    if (!izin.boleh) return { error: izin.pesan };

    const report = photo.report;
    const lokasiDiisi = photo.locationId == null;
    const catatanDibatalkan = await db.$transaction(async (tx) => {
      await tx.photo.update({
        where: { id: photo.id },
        data: {
          reportId: null,
          reportItemId: null,
          luarRabId: null,
          addedAfterSubmitAt: null,
          locationId: photo.locationId ?? report.locationId,
        },
      });
      // Foto terakhir catatan luar RAB: catatan tanpa bukti tidak sah – dibatalkan,
      // bisa diaktifkan lagi Site Manager. Dihitung ulang di dalam transaksi.
      let batal = false;
      if (izin.batalkanCatatan && photo.luarRab && (await tx.photo.count({ where: { luarRabId: photo.luarRab.id } })) === 0) {
        await tx.pekerjaanLuarRab.update({
          where: { id: photo.luarRab.id },
          data: { dibatalkanAt: new Date(), dibatalkanById: user.id, alasanBatal: ALASAN_BATAL_FOTO_KEMBALI },
        });
        await auditIn(tx, user.id, "luar_rab.batalkan", "pekerjaan_luar_rab", photo.luarRab.id, {
          locationId: report.locationId,
          alasan: ALASAN_BATAL_FOTO_KEMBALI,
        });
        batal = true;
      }
      await auditIn(tx, user.id, "daily_report.photo_to_kantong", "photo", photo.id, {
        reportId: report.id,
        status: report.status,
        asal: asal.jenis,
        ...(asal.jenis === "item" ? { reportItemId: photo.reportItemId, volume: asal.volume } : {}),
        ...(asal.jenis === "luar_rab" ? { luarRabId: photo.luarRabId, catatanDibatalkan: batal } : {}),
        locationId: photo.locationId ?? report.locationId,
        lokasiDiisiDariLaporan: lokasiDiisi,
      });
      return batal;
    });

    // Laporan FINAL: fotonya bisa sudah naik ke Drive dan tercetak di potret.
    let peringatanDrive: string | undefined;
    if (report.status === "final") {
      const { buangFotoDariDrive } = await import("@/lib/gdrive/buang-foto");
      const { antrekanPdfHarian } = await import("@/lib/gdrive/antrean");
      const { bangunUlangSnapshotSatu } = await import("./snapshot-rebuild");
      const drive = await buangFotoDariDrive(photo.id);
      await antrekanPdfHarian(report.id);
      await bangunUlangSnapshotSatu(report.id);
      if (drive.galat) {
        peringatanDrive =
          "Foto sudah kembali ke Foto Cepat, tetapi salinannya di Google Drive gagal dibuang. Buang manual di folder Foto laporan itu.";
      }
    }

    revalidateReport(report.location.slug, jakartaDateKey(report.reportDate));
    revalidatePath("/foto-cepat");
    return {
      success:
        "Foto kembali ke kantong Foto Cepat. Pilih lewat tombol “Foto Cepat” di pekerjaan yang dituju." +
        (lokasiDiisi ? " Lokasinya diisi dari lokasi laporan ini." : "") +
        (catatanDibatalkan ? " Catatan di luar RAB-nya tidak punya foto lagi, jadi dibatalkan." : ""),
      warning: peringatanDrive,
    };
  } catch (err) {
    return errState(err);
  }
}

/** Alasan pembatalan otomatis catatan luar RAB yang fotonya habis dikembalikan (DECISIONS 791). */
const ALASAN_BATAL_FOTO_KEMBALI = "Semua fotonya dikembalikan ke Foto Cepat.";

// ─────────────────────────────────────────────────────────────
// Pelengkap KKP (draft / perlu_koreksi / dikirim)
// ─────────────────────────────────────────────────────────────

const enrichmentSchema = z.object({
  reportId: z.uuid(),
  // optional = field tidak dikirim (pemilih manual dimatikan) → jangan sentuh
  // kolom cuaca; nullable = dikosongkan sengaja. Lihat EnrichmentInput.
  weather: z.enum(WEATHER_ORDER as [WeatherCode, ...WeatherCode[]]).nullable().optional(),
  workStart: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
  workEnd: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
  notes: z.string().trim().max(2000).nullable(),
});

/**
 * Ambil kondisi cuaca PER JAM dari layanan cuaca berdasarkan koordinat lokasi.
 * Selalu dipicu tombol (bukan diam-diam saat halaman dibuka) supaya orang
 * lapangan tahu angkanya datang dari mana, dan supaya laporan tidak pernah
 * tertahan menunggu jaringan. Isian manual menang — lihat weather/service.ts.
 */
export async function fetchWeatherAction(_prev: DailyActionState, formData: FormData): Promise<DailyActionState> {
  try {
    const user = await requireReviewOrCreate();
    const reportId = z.uuid().safeParse(formData.get("reportId"));
    if (!reportId.success) return { error: "Laporan tidak valid." };
    const ctx = await loadReportContext(reportId.data);
    await requireLocationAccess(user, ctx.locationId);
    if (
      !can(user.role, "daily_report.review") &&
      !(CREATOR_ENRICHABLE_STATUSES as readonly string[]).includes(ctx.status)
    ) {
      return { error: "Laporan sudah dikirim. Data KKP dilengkapi Site Manager saat verifikasi." };
    }

    let result;
    try {
      result = await applyWeatherToReport(ctx.id, {
        overwriteManual: formData.get("overwriteManual") === "1",
      });
    } catch (e) {
      if (e instanceof WeatherError || e instanceof WeatherFetchError) return { error: e.message };
      throw e;
    }

    await audit(user.id, "daily_report.weather_fetch", "daily_report", ctx.id, {
      hours: result.hours.length,
      weather: result.weather,
      cached: result.cached,
      diperbarui: result.diperbarui,
    });
    revalidateReport(ctx.slug, ctx.dateKey);
    const hujan = result.hours.filter((h) => h.category === "Hujan").length;
    if (result.diperbarui) {
      return {
        success:
          `Cuaca ${result.hours.length} jam terisi dari data yang sudah diperbarui dengan pengamatan satelit` +
          (hujan > 0 ? ` – ${hujan} jam hujan.` : " – tidak ada jam hujan.") +
          " Ubah manual bila berbeda dengan kondisi di lapangan.",
      };
    }
    return {
      success:
        `Cuaca ${result.hours.length} jam terisi otomatis` +
        (hujan > 0 ? ` – ${hujan} jam hujan.` : " – tidak ada jam hujan.") +
        " Ubah manual bila berbeda dengan kondisi di lapangan.",
    };
  } catch (err) {
    return errState(err);
  }
}

export async function saveEnrichmentAction(_prev: DailyActionState, formData: FormData): Promise<DailyActionState> {
  try {
    const user = await requireReviewOrCreate();
    const parsed = enrichmentSchema.safeParse({
      reportId: formData.get("reportId"),
      weather: formData.has("weather") ? formData.get("weather") || null : undefined,
      workStart: formData.get("workStart") || null,
      workEnd: formData.get("workEnd") || null,
      notes: (formData.get("notes") as string | null) || null,
    });
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const ctx = await loadReportContext(parsed.data.reportId);
    await requireLocationAccess(user, ctx.locationId);
    // Pembuat (tanpa capability review) hanya boleh melengkapi draft /
    // perlu_koreksi; laporan "dikirim" dilengkapi reviewer (B16b).
    if (
      !can(user.role, "daily_report.review") &&
      !(CREATOR_ENRICHABLE_STATUSES as readonly string[]).includes(ctx.status)
    ) {
      return { error: "Laporan sudah dikirim. Data KKP dilengkapi Site Manager saat verifikasi." };
    }

    const workers = WORKER_ROLE_ORDER.map((role: WorkerRole) => ({
      role,
      count: Math.max(0, Math.trunc(Number(formData.get(`worker_${role}`) ?? 0)) || 0),
    }));
    /*
     * `materialId` / `equipmentId` ikut dikirim per baris supaya identitas
     * barisnya BERTAHAN (DECISIONS 304) — foto menempel padanya. Kosong =
     * baris baru. Larik-larik ini sejajar per indeks, jadi form WAJIB
     * memancarkan keempat field untuk setiap baris, termasuk yang kosong.
     */
    const materialIds = formData.getAll("materialId").map(String);
    const materialNames = formData.getAll("materialName").map(String);
    const materialUnits = formData.getAll("materialUnit").map(String);
    const materialQtys = formData.getAll("materialQty").map(String);
    const materials = materialNames.map((name, i) => ({
      id: materialIds[i] || null,
      name,
      unit: materialUnits[i] || null,
      qty: materialQtys[i] ? Number(materialQtys[i]) : null,
    }));
    const equipmentIds = formData.getAll("equipmentId").map(String);
    const equipmentNames = formData.getAll("equipmentName").map(String);
    const equipmentCounts = formData.getAll("equipmentCount").map(String);
    const equipment = equipmentNames.map((name, i) => ({
      id: equipmentIds[i] || null,
      name,
      count: Math.max(1, Math.trunc(Number(equipmentCounts[i] ?? 1)) || 1),
    }));

    const { idMaterial, idAlat } = await setEnrichment(
      ctx.id,
      {
        weather: parsed.data.weather,
        workStart: parsed.data.workStart,
        workEnd: parsed.data.workEnd,
        notes: parsed.data.notes,
        workers,
        materials,
        equipment,
        tanpaMaterial: formData.get("tanpaMaterial") === "1",
      },
      user.id,
    );

    /*
     * FOTO IKUT SIMPANAN — tidak ada lagi "simpan dulu, baru foto"
     * (DECISIONS 343, mengoreksi 341/342).
     *
     * Pola yang sama sudah dipakai form item pekerjaan sejak lama: fotonya
     * dikirim bersama simpanan, dan penautannya diurus sesudah barisnya punya
     * id. Menagih penggunanya menyimpan lebih dulu adalah memindahkan
     * pembukuan kami ke pundaknya.
     *
     * Kegagalan foto TIDAK membatalkan simpanan: angka & nama sudah tersimpan,
     * dan mengembalikannya hanya karena satu berkas gagal diunggah akan
     * menghapus pekerjaan yang sudah benar. Kegagalannya DISEBUTKAN.
     */
    const galatFoto: string[] = [];
    let fotoBaru = 0;
    // Impor dinamis, pola yang sama dengan jalur item pekerjaan di atas:
    // modul foto-cepat menarik rantai R2 + cap yang tidak dibutuhkan simpanan
    // pelengkap yang tanpa foto.
    const { pakaiFotoKeTujuan } = await import("@/lib/foto-cepat/pakai");
    const adaFoto = [...formData.keys()].some((k) => /^[ma]\d+_(photos|kantongPhotoIds)$/.test(k));
    if (adaFoto) {
      const { location, companyName, companyLogoKey } = await muatLokasiCap(ctx.locationId);
      const jalur: { jenis: "material" | "alat"; awalan: string; ids: (string | null)[] }[] = [
        { jenis: "material", awalan: "m", ids: idMaterial },
        { jenis: "alat", awalan: "a", ids: idAlat },
      ];
      for (const j of jalur) {
        for (const [i, barisId] of j.ids.entries()) {
          const b = fotoBarisDariForm(formData, `${j.awalan}${i}_`);
          if (b.files.length === 0 && b.kantong.length === 0) continue;
          // Kelebihan foto pada baris ini DISEBUT, bukan hilang diam-diam.
          if (b.dibuang > 0) {
            galatFoto.push(
              `${b.dibuang} foto belum tersimpan (maks ${MAX_PHOTOS_PER_UPLOAD} foto sekali kirim)`,
            );
          }
          if (!barisId) {
            // Baris tanpa nama dibuang penyimpanan — fotonya tidak punya induk.
            galatFoto.push("ada foto pada baris yang namanya belum diisi");
            continue;
          }
          const nama =
            j.jenis === "material" ? (materials[i]?.name ?? "") : (equipment[i]?.name ?? "");
          if (b.files.length > 0) {
            const gagal = await unggahFotoPelengkap({
              user,
              location,
              companyName,
              companyLogoKey,
              reportId: ctx.id,
              jenis: j.jenis,
              barisId,
              namaBaris: nama,
              dateKey: ctx.dateKey,
              files: b.files,
              foto: photoFieldsShapeParse(b.foto),
            });
            fotoBaru += b.files.length - gagal.length;
            galatFoto.push(...gagal);
          }
          if (b.kantong.length > 0) {
            const hasil = await pakaiFotoKeTujuan(user, b.kantong, {
              tujuan: j.jenis === "material" ? "material" : "alat",
              barisId,
            });
            if ("error" in hasil) galatFoto.push(hasil.error);
            else {
              fotoBaru += hasil.dipakai;
              galatFoto.push(...hasil.gagalCap);
            }
          }
        }
      }
    }

    revalidateReport(ctx.slug, ctx.dateKey);
    const kabar = fotoBaru > 0
      ? `Pelengkap laporan tersimpan – ${fotoBaru} foto ditambahkan.`
      : "Pelengkap laporan tersimpan.";
    return {
      success: kabar,
      warning: galatFoto.length
        ? `Sebagian foto gagal: ${[...new Set(galatFoto)].join("; ")}`
        : undefined,
    };
  } catch (err) {
    return errState(err);
  }
}

// ─────────────────────────────────────────────────────────────
// Transisi status
// ─────────────────────────────────────────────────────────────

/**
 * Kirim laporan — SEKALIAN mencatat kendala yang dijawab di lembar kirim
 * (DECISIONS 341).
 *
 * Satu aksi, bukan dua berurutan. Dua aksi berarti dua ketukan dan satu
 * keadaan antara yang berbahaya: kendala tercatat tapi laporannya gagal
 * terkirim, atau sebaliknya. Di sini kendalanya dicatat LEBIH DULU — kalau
 * pencatatannya gagal, laporan tidak jadi terkirim dan orangnya masih memegang
 * kalimat yang barusan ia tulis.
 */
export async function submitReportAction(_prev: DailyActionState, formData: FormData): Promise<DailyActionState> {
  try {
    const user = await requireCapability("daily_report.create");
    const reportId = z.uuid().parse(formData.get("reportId"));
    const ctx = await loadReportContext(reportId);
    await requireLocationAccess(user, ctx.locationId);

    const kendala = bacaKendalaKirim({
      pilihan: formData.get("kendalaPilihan"),
      title: formData.get("kendalaTitle"),
      severity: formData.get("kendalaSeverity"),
      description: formData.get("kendalaDescription"),
    });
    if (!kendala.ok) return { error: kendala.error };
    /*
     * Kendala yang mirip dengan yang MASIH TERBUKA tidak dicatat dua kali
     * (DECISIONS 407) – dan itu TIDAK menggagalkan pengiriman laporan. Menahan
     * laporan harian karena urusan papan kendala berarti menukar kerugian kecil
     * (satu baris kembar) dengan kerugian besar (laporan hari itu tidak terkirim
     * sama sekali).
     */
    const hasil = kendala.kendala
      ? await addIssueFromReport(
          ctx.id,
          {
            title: kendala.kendala.title,
            description: kendala.kendala.description,
            severity: kendala.kendala.severity,
          },
          user.id,
        )
      : null;

    // Jalur orang: tenaga & material wajib (DECISIONS 814).
    await submitReport(reportId, user.id, { syaratPelengkap: true });
    revalidateReport(ctx.slug, ctx.dateKey);
    return {
      success:
        hasil?.jadi === "dibuat"
          ? "Laporan terkirim beserta 1 kendala. Sekarang menunggu verifikasi."
          : hasil?.jadi === "duplikat"
            ? `Laporan terkirim dan menunggu verifikasi. Kendala serupa sudah terbuka ("${hasil.title}"), jadi tidak dicatat dua kali.`
            : "Laporan terkirim dan menunggu verifikasi.",
    };
  } catch (err) {
    return errState(err);
  }
}

export async function returnReportAction(_prev: DailyActionState, formData: FormData): Promise<DailyActionState> {
  try {
    const user = await requireCapability("daily_report.review");
    const reportId = z.uuid().parse(formData.get("reportId"));
    const reason = z
      .string()
      .trim()
      .min(3, "Alasan pengembalian wajib diisi (min 3 karakter)")
      .max(1000)
      .safeParse(formData.get("reason"));
    if (!reason.success) return { error: reason.error.issues[0].message };
    const ctx = await loadReportContext(reportId);
    await requireLocationAccess(user, ctx.locationId);
    await returnReport(reportId, reason.data, user.id);
    revalidateReport(ctx.slug, ctx.dateKey);
    return { success: "Laporan dikembalikan untuk koreksi." };
  } catch (err) {
    return errState(err);
  }
}

export async function approveReportAction(_prev: DailyActionState, formData: FormData): Promise<DailyActionState> {
  try {
    const user = await requireCapability("daily_report.review");
    const reportId = z.uuid().parse(formData.get("reportId"));
    const ctx = await loadReportContext(reportId);
    await requireLocationAccess(user, ctx.locationId);
    await approveReport(reportId, user.id);
    revalidateReport(ctx.slug, ctx.dateKey);
    return { success: "Laporan disetujui." };
  } catch (err) {
    return errState(err);
  }
}

/**
 * Dorong antrean unggah Drive SESUDAH respons finalisasi terkirim.
 *
 * `after()` dipakai supaya orang yang menekan "Finalisasi" tidak menunggui
 * unggahan PDF + belasan foto ke Google. Yang didorong hanya SEDIKIT pekerjaan
 * dan TANPA pindai: tujuannya membuat laporan yang baru saja difinalisasi
 * terasa langsung sampai, bukan menyapu seluruh backlog di punggung satu
 * penekanan tombol — itu tugas penjadwal (DECISIONS 313).
 *
 * Gagal menjadwalkan bukan masalah: barisnya sudah tercatat di antrean, dan
 * putaran cron berikutnya akan mengambilnya.
 */
function dorongAntreanDrive(): void {
  try {
    after(async () => {
      const { jalankanAntreanDrive } = await import("@/lib/gdrive/antrean");
      // Shortcut dokumentasi laporan ini sudah disusun di unggahannya sendiri;
      // pengisian foto lama urusan penjadwal (DECISIONS 666).
      await jalankanAntreanDrive({ pindai: false, maksPekerjaan: 3, dokumentasi: false });
    });
  } catch (err) {
    console.error("[daily-report] gagal menjadwalkan unggah Drive:", err);
  }
}

export async function finalizeReportAction(_prev: DailyActionState, formData: FormData): Promise<DailyActionState> {
  try {
    const user = await requireCapability("daily_report.finalize");
    const reportId = z.uuid().parse(formData.get("reportId"));
    const ctx = await loadReportContext(reportId);
    await requireLocationAccess(user, ctx.locationId);
    await finalizeReport(reportId, user.id);
    revalidateReport(ctx.slug, ctx.dateKey);
    dorongAntreanDrive();
    return { success: "Laporan sudah final dan siap dicetak." };
  } catch (err) {
    return errState(err);
  }
}

/**
 * Buka kunci laporan final untuk koreksi (super_admin saja). Wajib alasan —
 * tercatat di histori status supaya jelas kenapa laporan resmi dibuka lagi.
 * DECISIONS 149.
 */
export async function unfinalizeReportAction(
  _prev: DailyActionState,
  formData: FormData,
): Promise<DailyActionState> {
  try {
    const user = await requireCapability("daily_report.unfinalize");
    const parsed = z
      .object({
        reportId: z.uuid(),
        reason: z.string().trim().min(10, "Alasan koreksi wajib diisi (minimal 10 karakter)"),
      })
      .safeParse({ reportId: formData.get("reportId"), reason: formData.get("reason") });
    if (!parsed.success) return { error: parsed.error.issues[0].message };

    const ctx = await loadReportContext(parsed.data.reportId);
    await requireLocationAccess(user, ctx.locationId);
    await unfinalizeReport(parsed.data.reportId, user.id, parsed.data.reason);
    revalidateReport(ctx.slug, ctx.dateKey);
    return {
      success:
        "Laporan dibuka kembali (status: Disetujui) dan bisa dikoreksi. " +
        "Finalkan ulang setelah selesai supaya cetakannya diperbarui.",
    };
  } catch (err) {
    return errState(err);
  }
}

/**
 * PINDAHKAN LAPORAN KE TANGGAL LAIN (DECISIONS 415).
 *
 * User 2026-08-22, atas laporan yang dikembalikan karena salah tanggal: *"ini
 * terlalu ribet untuk edit, padahal bisa sekali klik, ganti tanggal saja."*
 *
 * Super admin SAJA (pilihan user) — menggeser tanggal berarti menggeser volume
 * ke hari lain, dan itu menggerakkan kurva-S serta deviasi.
 */
export async function pindahTanggalAction(
  _prev: DailyActionState,
  formData: FormData,
): Promise<DailyActionState> {
  try {
    const user = await requireCapability("daily_report.move_date");
    const parsed = z
      .object({
        reportId: z.uuid(),
        tanggalBaru: z
          .string()
          .trim()
          .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal tujuan wajib diisi"),
        alasan: z.string().trim().min(10, "Alasan pemindahan wajib diisi (minimal 10 karakter)"),
      })
      .safeParse({
        reportId: formData.get("reportId"),
        tanggalBaru: formData.get("tanggalBaru"),
        alasan: formData.get("alasan"),
      });
    if (!parsed.success) return { error: parsed.error.issues[0].message };

    const ctx = await loadReportContext(parsed.data.reportId);
    await requireLocationAccess(user, ctx.locationId);

    const { pindahTanggalLaporan } = await import("./pindah-tanggal-service");
    const hasil = await pindahTanggalLaporan({
      reportId: parsed.data.reportId,
      tanggalBaru: parsed.data.tanggalBaru,
      alasan: parsed.data.alasan,
      userId: user.id,
    });

    // DUA tanggal disegarkan: yang ditinggalkan sekarang kosong, dan yang
    // dituju sekarang berisi. Menyegarkan salah satunya saja meninggalkan
    // kalender yang menampilkan laporan di dua tempat sekaligus.
    revalidateReport(ctx.slug, hasil.dari);
    revalidateReport(ctx.slug, hasil.ke);
    return {
      success: `Laporan dipindah ke ${hasil.ke}.`,
      pindah: {
        slug: ctx.slug,
        ke: hasil.ke,
        lewatFinal: hasil.lewatFinal,
        cuacaDibuang: hasil.cuacaDibuang,
        waDilepas: hasil.waDilepas,
        fotoPerluCapUlang: hasil.foto.perluCapUlang,
        fotoTakBisaDiperbaiki: hasil.foto.takBisaDiperbaiki,
        snapshotDibangunUlang: hasil.snapshotDibangunUlang,
      },
    };
  } catch (err) {
    return errState(err);
  }
}

// ─────────────────────────────────────────────────────────────
// Kendala (Issue) dari laporan
// ─────────────────────────────────────────────────────────────

const issueSchema = z.object({
  reportId: z.uuid(),
  title: z.string().trim().min(3, "Judul kendala wajib diisi (min 3 karakter)").max(200),
  description: z.string().trim().max(2000).optional(),
  severity: z.enum(["rendah", "sedang", "tinggi", "kritis"]),
  /** Dikirim hanya oleh tombol "Tetap buat baru" sesudah tawaran duplikat. */
  paksa: z.boolean().optional(),
});

export async function addIssueAction(_prev: DailyActionState, formData: FormData): Promise<DailyActionState> {
  try {
    const user = await requireUser();
    if (!can(user.role, "issue.manage") && !can(user.role, "daily_report.create")) {
      throw new ForbiddenError();
    }
    const parsed = issueSchema.safeParse({
      reportId: formData.get("reportId"),
      title: formData.get("title"),
      description: formData.get("description") ?? undefined,
      severity: formData.get("severity"),
      paksa: String(formData.get("paksa") ?? "") === "1" || undefined,
    });
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const ctx = await loadReportContext(parsed.data.reportId);
    await requireLocationAccess(user, ctx.locationId);
    const hasil = await addIssueFromReport(
      ctx.id,
      {
        title: parsed.data.title,
        description: parsed.data.description ?? null,
        severity: parsed.data.severity,
      },
      user.id,
      { paksa: parsed.data.paksa },
    );
    revalidateReport(ctx.slug, ctx.dateKey);
    if (hasil.jadi === "duplikat") {
      /*
       * Bukan galat – tawaran (DECISIONS 407). Yang sudah diketik dikembalikan
       * bersama tawarannya supaya "Tetap buat baru" tidak berarti mengetik ulang.
       */
      return {
        kendalaDuplikat: { id: hasil.issueId, title: hasil.title },
        kendalaNilai: {
          title: parsed.data.title,
          description: parsed.data.description ?? "",
          severity: parsed.data.severity,
        },
      };
    }
    return { success: "Kendala tercatat." };
  } catch (err) {
    return errState(err);
  }
}

const hariNihilSchema = z.object({
  /*
   * Lokasi + tanggal, BUKAN reportId.
   *
   * Hari yang benar-benar tanpa kegiatan belum punya draft sama sekali — draft
   * baru lahir saat item pertama disimpan. Menuntut `reportId` membuat fitur
   * ini mustahil dipakai justru di hari yang membutuhkannya. DECISIONS 396.
   */
  locationId: z.uuid(),
  dateKey: z.iso.date("Tanggal tidak valid"),
  nihil: z.boolean(),
  alasan: z.enum(ALASAN_NIHIL).optional(),
  catatan: z.string().trim().max(500).optional(),
});

/**
 * Nyatakan / batalkan "hari ini tidak ada kegiatan" (DECISIONS 396).
 *
 * Bila sebabnya "menunggu", pengembaliannya membawa `usulKendala` — layar
 * MENAWARKAN mencatatnya sebagai kendala supaya ditagih, tidak memaksanya.
 * Memaksa akan memenuhi papan dengan baris dari hari yang sebenarnya satu
 * masalah berlarut; tidak menawarkan sama sekali mengulang cacat yang baru saja
 * diperbaiki — hambatan tercatat lalu tidak ditagih siapa pun.
 */
export async function setHariNihilAction(
  _prev: DailyActionState,
  formData: FormData,
): Promise<DailyActionState> {
  try {
    const user = await requireCapability("daily_report.create");
    const parsed = hariNihilSchema.safeParse({
      locationId: formData.get("locationId"),
      dateKey: formData.get("dateKey"),
      nihil: String(formData.get("nihil") ?? "") === "1",
      alasan: String(formData.get("alasan") ?? "").trim() || undefined,
      catatan: String(formData.get("catatan") ?? "").trim() || undefined,
    });
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const d = parsed.data;
    await requireLocationAccess(user, d.locationId);
    // Draft dibuat kalau belum ada — inilah jalur yang membuat hari kosong
    // bisa dilaporkan sama sekali.
    const report = await getOrCreateDraft(d.locationId, d.dateKey, user.id);
    const ctx = await loadReportContext(report.id);

    await setHariNihil(
      ctx.id,
      { nihil: d.nihil, alasan: d.alasan ?? null, catatan: d.catatan ?? null },
      user.id,
    );
    revalidateReport(ctx.slug, ctx.dateKey);

    if (!d.nihil) return { success: "Pernyataan tidak ada kegiatan dibatalkan." };
    /*
     * TIDAK ada tawaran kendala di sini lagi (DECISIONS 407).
     *
     * Dulu jawabannya membawa `usulKendala` dan panel hari-nihil memasang
     * formulir "Catat sebagai kendala" – lalu lembar kirim menanyakan hal yang
     * sama sekali lagi beberapa detik kemudian. Dua pertanyaan untuk satu
     * hambatan: rancu, dan kembarnya lahir dari sana. Usulannya sekarang
     * DIBAWA ke lembar kirim (`judulKendalaDariNihil` dipanggil di layar), jadi
     * hambatan yang sama tetap tidak hilang – hanya ditanyakan satu kali.
     */
    return { success: "Hari ini dinyatakan tidak ada kegiatan." };
  } catch (err) {
    return errState(err);
  }
}

/* ── PEKERJAAN DI LUAR RAB (DECISIONS 738) ─────────────────────────────── */

const catatLuarRabSchema = z.object({
  locationId: z.uuid(),
  dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal tidak valid"),
  uraian: z.string().trim().min(3, "Tulis uraian pekerjaannya – minimal 3 huruf.").max(300),
  satuan: z.string().trim().min(1, "Isi satuannya (mis. m3, m2, m', bh).").max(20),
  volume: z.coerce.number().positive("Volume harus lebih dari 0"),
  catatan: z.string().trim().max(500).optional(),
  ...photoFieldsShape,
});

/**
 * Catat pekerjaan di luar RAB. Foto WAJIB: catatan tanpa harga dan tanpa item
 * hanya bisa dipertanggungjawabkan lewat buktinya. Kalau tidak satu pun foto
 * tersimpan, catatannya dibuang lagi dan orangnya diberi tahu – tidak ada
 * catatan tanpa bukti yang tertinggal diam-diam.
 */
export async function catatLuarRabAction(_prev: DailyActionState, formData: FormData): Promise<DailyActionState> {
  try {
    const user = await requireCapability("daily_report.create");
    const parsed = catatLuarRabSchema.safeParse({
      locationId: formData.get("locationId"),
      dateKey: formData.get("dateKey"),
      uraian: formData.get("uraian"),
      satuan: formData.get("satuan"),
      volume: formData.get("volume"),
      catatan: formData.get("catatan") ?? undefined,
      ...photoFieldsFrom(formData),
    });
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const d = parsed.data;
    await requireLocationAccess(user, d.locationId);

    const { files, dibuang } = fotoDariForm(formData);
    if (files.length === 0) return { error: "Foto wajib – ambil minimal satu foto pekerjaannya." };

    const { location, companyName, companyLogoKey } = await muatLokasiCap(d.locationId);
    const report = await getOrCreateDraft(d.locationId, d.dateKey, user.id);
    const { catatLuarRab, buangCatatanGagal } = await import("@/lib/luar-rab/service");
    const catatan = await catatLuarRab(
      report.id,
      { uraian: d.uraian, satuan: d.satuan, volume: d.volume, catatan: d.catatan ?? null },
      user.id,
    );
    const photoErrors = await unggahFotoPelengkap({
      user,
      location,
      companyName,
      companyLogoKey,
      reportId: report.id,
      jenis: "luar_rab",
      barisId: catatan.id,
      namaBaris: catatan.uraian,
      dateKey: d.dateKey,
      files,
      foto: d,
    });
    revalidateReport(location.slug, d.dateKey);
    if (await buangCatatanGagal(catatan.id, user.id)) {
      return {
        error: `Catatan tidak disimpan karena fotonya gagal tersimpan: ${[...new Set(photoErrors)].join("; ") || "sebab tidak diketahui"}.`,
      };
    }
    const peringatan = [
      photoErrors.length ? `Sebagian foto gagal: ${[...new Set(photoErrors)].join("; ")}` : null,
      dibuang > 0 ? `${dibuang} foto belum tersimpan – maksimal ${MAX_PHOTOS_PER_UPLOAD} foto sekali kirim.` : null,
    ].filter(Boolean);
    return {
      success: "Pekerjaan di luar RAB tercatat. Site Manager akan memadankannya ke draft adendum.",
      warning: peringatan.length ? peringatan.join(" · ") : undefined,
    };
  } catch (err) {
    return errState(err);
  }
}

const hapusLuarRabSchema = z.object({ reportId: z.uuid(), catatanId: z.uuid() });

export async function hapusLuarRabAction(_prev: DailyActionState, formData: FormData): Promise<DailyActionState> {
  try {
    const user = await requireCapability("daily_report.create");
    const parsed = hapusLuarRabSchema.safeParse({
      reportId: formData.get("reportId"),
      catatanId: formData.get("catatanId"),
    });
    if (!parsed.success) return { error: "Catatan tidak dikenali." };
    const ctx = await loadReportContext(parsed.data.reportId);
    await requireLocationAccess(user, ctx.locationId);
    const { hapusLuarRab } = await import("@/lib/luar-rab/service");
    await hapusLuarRab(ctx.id, parsed.data.catatanId, user.id);
    revalidateReport(ctx.slug, ctx.dateKey);
    return { success: "Catatan dihapus. Fotonya tetap di laporan ini." };
  } catch (err) {
    return errState(err);
  }
}
