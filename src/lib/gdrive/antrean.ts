import "server-only";
import { db } from "@/lib/db";
import { jakartaHour } from "@/lib/format";
import { akhirMingguKontrak, mingguKontrak } from "@/lib/mingguan/kirim";
import { COUNTED_REPORT_STATUSES } from "@/lib/lifecycle";
import { getPeriodBounds } from "@/lib/periodic-report";
import { weekOfDate, type WeekPeriodMode } from "@/lib/progress-calc";
import { getGDriveConfigDisplay } from "./config";
import type { Prisma } from "@/generated/prisma/client";
import {
  adalahBatal,
  adalahTerhalang,
  adalahTunda,
  refKeyHarian,
  refKeyPeriodik,
  unggahFotoHarian,
  unggahLaporanHarian,
  unggahLaporanPeriodik,
  type Ditunda,
  type HasilUnggah,
} from "./kirim";
import {
  ANGGARAN_WAKTU_MS,
  BATAS_MENGGANTUNG_MS,
  JEDA_ANTAR_BERKAS_MS,
  MAKS_PEKERJAAN_PER_PUTARAN,
  hitungMundur,
  jenisGalat,
  masihAdaJatah,
  retryAfterMs,
} from "./laju";
import { publicOriginFromEnv } from "./origin";
import { getGDriveOtomatisAktif } from "./setelan";
import {
  KIND_BERKAS_TERMIN,
  awalanPeriodeTermin,
  labelPekerjaanTermin,
  uraiPeriodeTermin,
} from "@/lib/penagihan/berkas-termin-aturan";

/**
 * ANTREAN unggah otomatis ke Drive KKP (DECISIONS 313).
 *
 * Dua tahap yang sengaja dipisah:
 *
 *  1. **Pindai** — cari keluaran yang SEHARUSNYA sudah ada di Drive tapi belum
 *     pernah diantre, lalu buat barisnya. Murah (hanya tulis DB), dan inilah
 *     yang membuat "cek semua yang belum naik" bekerja untuk backlog: laporan
 *     yang difinalisasi sebelum fitur ini ada tetap terjaring.
 *  2. **Kerjakan** — tarik sedikit pekerjaan, unggah dengan jeda, catat hasil.
 *
 * Pemisahan itu penting karena tahap 1 boleh melihat SELURUH riwayat sedangkan
 * tahap 2 tidak boleh: kalau keduanya menyatu, satu putaran pertama akan
 * mencoba mengunggah ribuan berkas sekaligus — persis yang membuat Google
 * memblokir akun.
 *
 * Idempoten: kunci UNIQUE `(kind, refKey)` membuat pindai berulang tidak
 * menggandakan pekerjaan, dan unggah ulang di Drive tercatat sebagai REVISI,
 * bukan berkas kembar (DECISIONS 146).
 */

/** Batas baris baru yang dibuat satu putaran pindai — backlog dicicil. */
const MAKS_ANTRE_BARU_PER_PUTARAN = 300;

/**
 * Lokasi TIDAK dibatasi jumlahnya saat dipindai — yang dibatasi hanya CALON
 * yang dihasilkan.
 *
 * Membatasi lokasi per putaran ("120 teratas menurut nama") adalah cacat yang
 * sama dengan `pindaiHarian` versi pertama: daftarnya selalu itu-itu juga, jadi
 * pada 200+ lokasi (target arsitektur) lokasi ke-121 dan seterusnya TIDAK AKAN
 * PERNAH dipindai. Karena yang sudah diantre disaring lebih dulu, perulangan di
 * bawah melewati lokasi yang sudah beres tanpa memakan jatah, lalu berhenti
 * begitu jatah calon habis — jadi putaran berikutnya melanjutkan, bukan
 * mengulang.
 */

export type HasilPutaran = {
  /** false = sakelar otomatis mati; antrean tidak disentuh sama sekali. */
  aktif: boolean;
  /** false = akun Google belum terhubung; pekerjaan TIDAK dihanguskan. */
  terhubung: boolean;
  diantre: { harian: number; mingguan: number };
  dikerjakan: number;
  sukses: number;
  /** Tertahan laju oleh Google — akan dicoba lagi, bukan gagal. */
  ditahan: number;
  gagal: number;
  menyerah: number;
  batal: number;
  berkas: number;
  /** Pekerjaan yang masih menunggu SESUDAH putaran ini. */
  sisa: number;
  /** Kenapa putaran berhenti — null bila antreannya memang habis. */
  berhenti: string | null;
  /** Shortcut dokumentasi per bangunan yang disusun di sisa putaran (DECISIONS 666). */
  dokumentasi: { laporan: number; dibuat: number; dipindah: number; dibuang: number };
};

function putaranKosong(over: Partial<HasilPutaran> = {}): HasilPutaran {
  return {
    aktif: true,
    terhubung: true,
    diantre: { harian: 0, mingguan: 0 },
    dikerjakan: 0,
    sukses: 0,
    ditahan: 0,
    gagal: 0,
    menyerah: 0,
    batal: 0,
    berkas: 0,
    sisa: 0,
    berhenti: null,
    dokumentasi: { laporan: 0, dibuat: 0, dipindah: 0, dibuang: 0 },
    ...over,
  };
}

/* ── Tahap 1: pindai ─────────────────────────────────────────────────────── */

type Calon = {
  kind: "laporan_harian" | "laporan_mingguan";
  refKey: string;
  periode: string;
  packageId: string;
  locationId: string;
};

/**
 * Sisipkan calon yang belum punya baris. `createMany` + `skipDuplicates`
 * bersandar pada UNIQUE `(kind, refKey)`, jadi dua putaran yang berjalan
 * bersamaan tidak bisa menggandakan pekerjaan.
 *
 * Baris yang SUDAH ada sengaja tidak disentuh: pindai tidak boleh
 * menghidupkan kembali pekerjaan yang sudah menyerah atau dibatalkan — itu
 * urusan tombol "coba lagi", supaya kegagalan yang butuh tangan manusia tidak
 * berputar diam-diam selamanya.
 */
async function sisipkan(calon: Calon[]): Promise<number> {
  if (calon.length === 0) return 0;
  const r = await db.gDriveJob.createMany({ data: calon, skipDuplicates: true });
  return r.count;
}

/**
 * Laporan harian FINAL yang paketnya punya folder Drive tapi belum pernah
 * diantre. Terbaru dulu: kalau backlog-nya panjang, yang paling relevan bagi
 * KKP naik lebih dulu.
 *
 * `NOT EXISTS` ada di dalam SQL, dan itu BUKAN optimasi — tanpanya pemindai
 * tidak pernah konvergen. Mengambil "300 laporan final terbaru" lalu
 * mengandalkan `skipDuplicates` berarti begitu ke-300 itu sudah diantre, tiap
 * putaran berikutnya mengambil 300 yang sama dan menyisipkan nol: backlog yang
 * lebih tua tidak akan pernah tersentuh, tanpa satu pun tanda bahwa ada yang
 * tertinggal. Kunci pencocokannya sama persis dengan `refKeyHarian`.
 */
export async function pindaiHarian(batas = MAKS_ANTRE_BARU_PER_PUTARAN): Promise<number> {
  const laporan = await db.$queryRaw<
    { location_id: string; package_id: string; slug: string; periode: string }[]
  >`
    SELECT dr.location_id, l.package_id, l.slug,
           to_char(dr.report_date, 'YYYY-MM-DD') AS periode
    FROM daily_reports dr
    JOIN locations l ON l.id = dr.location_id
    JOIN packages  p ON p.id = l.package_id
    WHERE dr.status::text = 'final'
      AND p.drive_folder_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM gdrive_jobs j
        WHERE j.kind = 'laporan_harian'
          AND j.ref_key = l.slug || ':' || to_char(dr.report_date, 'YYYY-MM-DD')
      )
    ORDER BY dr.report_date DESC
    LIMIT ${batas}
  `;
  const calon: Calon[] = laporan.map((r) => ({
    kind: "laporan_harian",
    refKey: refKeyHarian(r.slug, r.periode),
    periode: r.periode,
    packageId: r.package_id,
    locationId: r.location_id,
  }));
  return sisipkan(calon);
}

/**
 * Jam WIB paling awal sebuah minggu boleh dianggap tuntas pada hari
 * terakhirnya.
 *
 * KKP menetapkan seluruh berkas mingguan sudah harus ada di Drive selambatnya
 * hari MINGGU pukul 23.59 WIB (pengumuman grup 2026-08-29). Angka 23 adalah
 * kompromi antara dua kesalahan yang sama-sama nyata:
 *
 *   terlalu awal → minggu diunggah sebelum laporan hari terakhirnya final.
 *                  Orang lapangan sering baru mengisi pukul 20, dan baris
 *                  antrean yang sudah `sukses` TIDAK diunggah ulang.
 *   terlalu lambat → berkasnya baru naik Senin. Telat, tiap pekan.
 */
export const BATAS_JAM_UNGGAH_MINGGUAN = 23;

/**
 * Minggu kontrak yang SUDAH TUNTAS untuk sebuah lokasi.
 *
 * Minggu ke-N belum layak dilaporkan sepanjang hari terakhirnya masih berjalan:
 * penjadwal sore (18:00 WIB) akan membekukan minggu yang laporan harian
 * terakhirnya belum difinalisasi — ke folder pemberi kerja pula.
 *
 * Yang menjadi pengecualian hanyalah JAM TERAKHIR hari itu
 * (`BATAS_JAM_UNGGAH_MINGGUAN` ke atas), karena tenggat KKP jatuh pada hari itu
 * juga. Di jam segitu praktis tidak ada lagi yang mengisi, dan menunggu
 * keesokan hari berarti pasti telat.
 *
 * Backlog tetap memakai aturan yang sama: minggu-minggu lampau sudah lewat hari
 * terakhirnya, jadi cabang jam ini tidak pernah mengubah hitungannya.
 */
export function mingguRampung(
  startDate: Date,
  now: Date,
  totalWeeks: number,
  mode: WeekPeriodMode = "tujuh_hari",
): number {
  const berjalan = mingguKontrak(startDate, now, mode);
  const hariTerakhirLarutMalam =
    akhirMingguKontrak(startDate, now, mode) && jakartaHour(now) >= BATAS_JAM_UNGGAH_MINGGUAN;
  const tuntas = hariTerakhirLarutMalam ? berjalan : berjalan - 1;
  return Math.max(0, Math.min(tuntas, totalWeeks));
}

/**
 * Laporan mingguan KKP per lokasi untuk semua minggu yang sudah tuntas dan
 * belum pernah diantre.
 *
 * Yang SUDAH punya baris disaring SEBELUM batas dikenakan, dan itu penting:
 * 83 lokasi × puluhan minggu jauh melewati batas satu putaran, jadi kalau
 * penyaringan diserahkan ke `skipDuplicates` di ujung, jatahnya habis
 * dipakai minggu-minggu yang sudah lama diantre dan lokasi di urutan belakang
 * tidak pernah kebagian — diam-diam, tanpa satu pun tanda.
 */
export async function pindaiMingguan(
  now = new Date(),
  batas = MAKS_ANTRE_BARU_PER_PUTARAN,
): Promise<number> {
  const lokasi = await db.location.findMany({
    where: {
      isActive: true,
      package: { driveFolderId: { not: null }, contract: { startDate: { not: null } } },
    },
    orderBy: { name: "asc" },
    select: { id: true, packageId: true, package: { select: { contract: { select: { startDate: true } } } } },
  });
  if (lokasi.length === 0) return 0;

  const sudah = new Set(
    (
      await db.gDriveJob.findMany({
        where: { kind: "laporan_mingguan", locationId: { in: lokasi.map((l) => l.id) } },
        select: { refKey: true },
      })
    ).map((j) => j.refKey),
  );

  const calon: Calon[] = [];
  for (const l of lokasi) {
    if (calon.length >= batas) break;
    const mulai = l.package.contract?.startDate;
    if (!mulai) continue;
    // Batas minggu diambil dari kontrak lokasi itu sendiri — kurva-S & durasi
    // bisa berbeda antar lokasi dalam satu paket.
    const bounds = await getPeriodBounds(l.id);
    if (!bounds) continue;
    const rampung = mingguRampung(mulai, now, bounds.totalWeeks, bounds.weekMode);
    for (let n = 1; n <= rampung; n++) {
      if (calon.length >= batas) break;
      const refKey = refKeyPeriodik("mingguan", l.id, n);
      if (sudah.has(refKey)) continue;
      calon.push({
        kind: "laporan_mingguan",
        refKey,
        periode: String(n),
        packageId: l.packageId,
        locationId: l.id,
      });
    }
  }
  return sisipkan(calon);
}

/* ── Antre satu benda (dipanggil saat finalisasi) ────────────────────────── */

/**
 * Antrekan satu laporan harian yang BARU difinalisasi.
 *
 * Dipanggil dari `finalizeReport`. Sengaja hanya MENULIS BARIS, tidak
 * mengunggah: finalisasi tidak boleh gagal, tertahan, atau menunggu hanya
 * karena Google sedang lambat. Best-effort — kegagalan menulis antrean tidak
 * boleh membatalkan finalisasi yang sudah sah, dan pindai berikutnya akan
 * menjaring laporan itu lagi.
 *
 * `upsert` (bukan create) karena laporan yang dibuka kembali lalu difinalisasi
 * ulang HARUS naik lagi: isinya sudah berbeda dari yang terlanjur ada di Drive.
 */
export async function antrekanLaporanHarian(reportId: string): Promise<void> {
  try {
    const r = await db.dailyReport.findUnique({
      where: { id: reportId },
      select: {
        reportDate: true,
        locationId: true,
        location: { select: { slug: true, packageId: true, package: { select: { driveFolderId: true } } } },
      },
    });
    if (!r?.location.package.driveFolderId) return;
    const periode = r.reportDate.toISOString().slice(0, 10);
    const refKey = refKeyHarian(r.location.slug, periode);
    await db.gDriveJob.upsert({
      where: { kind_refKey: { kind: "laporan_harian", refKey } },
      create: {
        kind: "laporan_harian",
        refKey,
        periode,
        packageId: r.location.packageId,
        locationId: r.locationId,
      },
      update: {
        status: "menunggu",
        attempts: 0,
        lastError: null,
        nextAttemptAt: new Date(),
        claimedAt: null,
        finishedAt: null,
      },
    });
  } catch (err) {
    console.error("[gdrive/antrean] gagal mengantre laporan harian:", err);
  }
}

/**
 * Jenis pekerjaan yang HANYA mengganti PDF laporan harian di Drive (DECISIONS
 * 659). Barisnya terpisah dari `laporan_harian` (kunci `(kind, refKey)`), jadi
 * status unggahan lengkapnya tidak ikut tertimpa; jejak unggahnya tetap
 * tercatat sebagai `laporan_harian`.
 */
export const KIND_PDF_HARIAN = "laporan_harian_pdf";

/**
 * Ganti PDF laporan harian FINAL yang sudah ada di Drive, tanpa mengirim ulang
 * fotonya – dipakai sesudah cuacanya diperbarui dari satelit (DECISIONS 659).
 * Foto tidak berubah, jadi mengunggahnya lagi hanya membuang kuota.
 *
 * Tidak mengantre bila tidak perlu: unggahan lengkap yang masih menunggu
 * membuat PDF-nya saat naik, dari data terbaru; laporan yang belum pernah naik
 * akan dijaring pindai dengan isi terbaru juga. Best-effort, seperti
 * `antrekanLaporanHarian`. Mengembalikan true bila diantre.
 */
export async function antrekanPdfHarian(reportId: string): Promise<boolean> {
  try {
    const r = await db.dailyReport.findUnique({
      where: { id: reportId },
      select: {
        reportDate: true,
        locationId: true,
        location: { select: { slug: true, packageId: true, package: { select: { driveFolderId: true } } } },
      },
    });
    if (!r?.location.package.driveFolderId) return false;
    const periode = r.reportDate.toISOString().slice(0, 10);
    const refKey = refKeyHarian(r.location.slug, periode);
    const lengkap = await db.gDriveJob.findUnique({
      where: { kind_refKey: { kind: "laporan_harian", refKey } },
      select: { status: true },
    });
    if (lengkap?.status === "menunggu") return false;
    // "jalan" ikut dihitung: unggahan yang sedang berjalan bisa saja sudah
    // membuat PDF-nya sebelum cuacanya diperbarui.
    const sudahNaik =
      lengkap?.status === "sukses" ||
      lengkap?.status === "jalan" ||
      (await db.gDriveUpload.count({ where: { kind: "laporan_harian", refKey, status: "sukses" } })) > 0;
    if (!sudahNaik) return false;
    await db.gDriveJob.upsert({
      where: { kind_refKey: { kind: KIND_PDF_HARIAN, refKey } },
      create: { kind: KIND_PDF_HARIAN, refKey, periode, packageId: r.location.packageId, locationId: r.locationId },
      update: {
        status: "menunggu",
        attempts: 0,
        lastError: null,
        nextAttemptAt: new Date(),
        claimedAt: null,
        finishedAt: null,
      },
    });
    return true;
  } catch (err) {
    console.error("[gdrive/antrean] gagal mengantre penggantian PDF laporan harian:", err);
    return false;
  }
}

/**
 * Foto dokumentasi laporan harian APA PUN STATUSNYA (DECISIONS 821). Barisnya
 * terpisah dari `laporan_harian` (kunci `(kind, refKey)`): status unggahan
 * laporan final tidak tertimpa, dan pindai otomatis tetap mengantre laporan
 * yang sudah final walau fotonya sudah naik lewat paksaan.
 */
export const KIND_FOTO_HARIAN = "foto_harian";

/**
 * Antre SEMUA laporan harian ber-foto di lokasi yang diberikan, apa pun
 * statusnya (tombol "Unggah semua foto dokumentasi"). Baris yang sudah ada
 * dihidupkan lagi – termasuk yang menyerah atau batal: orangnya menekan
 * tombol, jadi ia memang meminta dicoba lagi. Mengantre tidak mengunggah apa
 * pun; foto yang sudah tepat di Drive dilewati saat dikerjakan.
 */
export async function antrekanFotoPaksa(input: {
  packageId: string;
  locationIds: string[];
  /** Hanya laporan bertanggal di rentang ini (YYYY-MM-DD, inklusif) – foto satu termin (DECISIONS 822). */
  rentang?: { awal: string; akhir: string };
  /**
   * Hanya laporan yang foto PEKERJAANNYA belum punya berkas di Drive (DECISIONS
   * 822). Dokumentasi termin hanya butuh berkasnya ada; laporan yang fotonya
   * sudah naik tidak perlu dikerjakan ulang setiap kali tombol termin ditekan.
   */
  hanyaBelumDiDrive?: boolean;
}): Promise<{ laporan: number; foto: number }> {
  if (input.locationIds.length === 0) return { laporan: 0, foto: 0 };
  const semua = await db.dailyReport.findMany({
    where: {
      locationId: { in: input.locationIds },
      location: { packageId: input.packageId },
      photos: { some: {} },
      ...(input.rentang
        ? { reportDate: { gte: new Date(`${input.rentang.awal}T00:00:00Z`), lte: new Date(`${input.rentang.akhir}T00:00:00Z`) } }
        : {}),
    },
    select: {
      reportDate: true,
      locationId: true,
      location: { select: { slug: true } },
      _count: { select: { photos: true } },
      photos: { where: { reportItemId: { not: null } }, select: { id: true } },
    },
    orderBy: { reportDate: "desc" },
  });
  let laporan = semua;
  if (input.hanyaBelumDiDrive) {
    const ids = semua.flatMap((r) => r.photos.map((p) => p.id));
    const [unggah, pintasan] = await Promise.all([
      db.gDriveUpload.findMany({
        where: { kind: "laporan_harian", photoId: { in: ids }, status: "sukses", fileId: { not: null } },
        select: { photoId: true },
      }),
      db.gDrivePintasanFoto.findMany({ where: { photoId: { in: ids }, targetId: { not: null } }, select: { photoId: true } }),
    ]);
    const ada = new Set([...unggah, ...pintasan].map((x) => x.photoId));
    laporan = semua.filter((r) => r.photos.some((p) => !ada.has(p.id)));
  }
  if (laporan.length === 0) return { laporan: 0, foto: 0 };

  const sekarang = new Date();
  const baris = laporan.map((r) => {
    const periode = r.reportDate.toISOString().slice(0, 10);
    return {
      kind: KIND_FOTO_HARIAN,
      refKey: refKeyHarian(r.location.slug, periode),
      periode,
      packageId: input.packageId,
      locationId: r.locationId,
    };
  });
  await db.$transaction([
    db.gDriveJob.createMany({ data: baris, skipDuplicates: true }),
    db.gDriveJob.updateMany({
      where: { kind: KIND_FOTO_HARIAN, refKey: { in: baris.map((b) => b.refKey) }, status: { not: "jalan" } },
      data: {
        status: "menunggu",
        attempts: 0,
        lastError: null,
        nextAttemptAt: sekarang,
        claimedAt: null,
        finishedAt: null,
      },
    }),
  ]);
  return { laporan: laporan.length, foto: laporan.reduce((s, r) => s + r._count.photos, 0) };
}

/**
 * Laporan mingguan yang SUDAH naik ke Drive diantre ulang bila cuaca salah
 * satu hari di minggunya berubah (DECISIONS 659).
 *
 * Ringkasan cuaca laporan mingguan ("Cerah 4 hari · Hujan 3 hari") dihitung
 * dari laporan harian yang terhitung, dan minggu dianggap tuntas pukul 23.00
 * di hari terakhirnya (`BATAS_JAM_UNGGAH_MINGGUAN`) – sebelum pembaruan dari
 * satelit pukul 04.00 untuk hari itu. Tanpa ini, berkas mingguan di Drive
 * selalu memuat cuaca lama untuk hari terakhirnya.
 *
 * Yang masih menunggu atau belum diantre tidak disentuh: PDF-nya dibuat saat
 * naik, dari data terbaru. Yang menyerah/batal tetap urusan orang.
 */
export async function antrekanUlangMingguan(reportId: string): Promise<boolean> {
  try {
    const r = await db.dailyReport.findUnique({
      where: { id: reportId },
      select: { reportDate: true, locationId: true, status: true, location: { select: { package: { select: { driveFolderId: true } } } } },
    });
    if (!r?.location.package.driveFolderId) return false;
    if (!(COUNTED_REPORT_STATUSES as readonly string[]).includes(r.status)) return false;
    const bounds = await getPeriodBounds(r.locationId);
    if (!bounds || bounds.assumed) return false;
    const n = weekOfDate(bounds.startDate, r.reportDate, bounds.weekMode);
    if (n < 1) return false;
    const refKey = refKeyPeriodik("mingguan", r.locationId, n);
    const job = await db.gDriveJob.findUnique({
      where: { kind_refKey: { kind: "laporan_mingguan", refKey } },
      select: { status: true },
    });
    if (job?.status !== "sukses" && job?.status !== "jalan") return false;
    await db.gDriveJob.update({
      where: { kind_refKey: { kind: "laporan_mingguan", refKey } },
      data: { status: "menunggu", attempts: 0, lastError: null, nextAttemptAt: new Date(), claimedAt: null, finishedAt: null },
    });
    return true;
  } catch (err) {
    console.error("[gdrive/antrean] gagal mengantre ulang laporan mingguan:", err);
    return false;
  }
}

/* ── Tahap 2: kerjakan ───────────────────────────────────────────────────── */

/** Penjaga satu proses: dua putaran bersamaan hanya menggandakan beban Drive. */
let sedangJalan = false;

/** Jeda pekerjaan yang DITUNDA sebelum dicoba lagi (DECISIONS 822). */
export const TUNDA_MS = 60_000;

type Pekerjaan = {
  id: string;
  kind: string;
  refKey: string;
  periode: string;
  packageId: string;
  /** Kosong hanya untuk berkas termin tingkat paket (DECISIONS 721). */
  locationId: string | null;
  attempts: number;
};

const PILIH_PEKERJAAN = {
  id: true,
  kind: true,
  refKey: true,
  periode: true,
  packageId: true,
  locationId: true,
  attempts: true,
} as const;

/**
 * Bebaskan pekerjaan yang tertinggal berstatus `jalan` karena prosesnya mati di
 * tengah putaran. Tanpa ini, satu restart di saat yang salah mengunci barisnya
 * selamanya dan laporan itu diam-diam tidak pernah sampai.
 */
async function bebaskanMenggantung(now: Date): Promise<void> {
  await db.gDriveJob.updateMany({
    where: { status: "jalan", claimedAt: { lt: new Date(now.getTime() - BATAS_MENGGANTUNG_MS) } },
    data: { status: "menunggu", claimedAt: null },
  });
}

/** Ambil satu pekerjaan secara atomik; null bila keburu diambil putaran lain. */
async function klaim(id: string, now: Date): Promise<boolean> {
  const r = await db.gDriveJob.updateMany({
    where: { id, status: "menunggu" },
    data: { status: "jalan", claimedAt: now },
  });
  return r.count > 0;
}

async function jalankanSatu(
  job: Pekerjaan,
  baseUrl: string | null,
): Promise<HasilUnggah | { error: string } | { batal: string } | Ditunda> {
  if (job.kind === KIND_BERKAS_TERMIN) {
    const { jalankanPekerjaanTermin } = await import("@/lib/penagihan/berkas-termin");
    return jalankanPekerjaanTermin(job, { baseUrl, jedaMs: JEDA_ANTAR_BERKAS_MS });
  }
  if (!job.locationId) return { batal: "Pekerjaan laporan tanpa lokasi." };
  if (job.kind === KIND_FOTO_HARIAN) {
    // Sengaja TANPA pemeriksaan status – itulah gunanya (DECISIONS 821).
    return unggahFotoHarian({
      locationId: job.locationId,
      dateKey: job.periode,
      byId: null,
      jedaMs: JEDA_ANTAR_BERKAS_MS,
    });
  }
  if (job.kind === "laporan_harian" || job.kind === KIND_PDF_HARIAN) {
    const loc = await db.location.findUnique({
      where: { id: job.locationId },
      select: { slug: true },
    });
    if (!loc) return { batal: "Lokasi sudah tidak ada." };
    return unggahLaporanHarian({
      slug: loc.slug,
      dateKey: job.periode,
      byId: null,
      baseUrl,
      jedaMs: JEDA_ANTAR_BERKAS_MS,
      // Jalur otomatis WAJIB memeriksa ulang — lihat catatan di `kirim.ts`.
      wajibFinal: true,
      hanyaPdf: job.kind === KIND_PDF_HARIAN,
    });
  }
  const n = Number.parseInt(job.periode, 10);
  if (!Number.isInteger(n) || n < 1) return { batal: `Nomor minggu tidak valid: ${job.periode}` };
  return unggahLaporanPeriodik({
    locationId: job.locationId,
    kind: "mingguan",
    n,
    byId: null,
    jedaMs: JEDA_ANTAR_BERKAS_MS,
  });
}

/**
 * Kerjakan daftar pekerjaan yang sudah ditarik: klaim, jalankan, catat hasil,
 * mundur saat gagal. Dipakai putaran cron dan putaran satu termin (DECISIONS
 * 721) supaya keduanya tunduk pada aturan laju yang sama. Mengembalikan jumlah
 * berkas yang dicoba.
 */
async function kerjakanDaftar(
  antre: Pekerjaan[],
  baseUrl: string | null,
  hasil: HasilPutaran,
  mulai: number,
): Promise<number> {
  let berkas = 0;
  for (const job of antre) {
    if (!masihAdaJatah({ berkas, mulai, sekarang: Date.now() })) {
      hasil.berhenti = "Jatah satu putaran habis – sisanya lanjut putaran berikutnya.";
      break;
    }
    if (!(await klaim(job.id, new Date()))) continue;
    hasil.dikerjakan += 1;

    let r: Awaited<ReturnType<typeof jalankanSatu>>;
    try {
      r = await jalankanSatu(job, baseUrl);
    } catch (err) {
      r = { error: err instanceof Error ? err.message : "Gagal mengunggah." };
    }

    // Prasyarat hilang (laporan dibuka kembali, periode belum bisa disusun):
    // bukan kegagalan yang perlu ditindak orang, dan tidak boleh diulang.
    if (adalahBatal(r)) {
      hasil.batal += 1;
      await db.gDriveJob.updateMany({
        where: { id: job.id, status: "jalan" },
        data: { status: "batal", lastError: r.batal, claimedAt: null, finishedAt: new Date() },
      });
      continue;
    }

    // Belum waktunya (foto dokumentasi termin menunggu fotonya naik, DECISIONS
    // 822): kembali menunggu sebentar, TANPA menambah percobaan – pekerjaan
    // yang ditunggunya sendiri pasti selesai, gagal tuntas, atau batal.
    // `lastError` dikosongkan: menunggu bukan masalah, dan layar termin
    // menampilkan foto yang masih antre secara terpisah.
    if (adalahTunda(r)) {
      await db.gDriveJob.updateMany({
        where: { id: job.id, status: "jalan" },
        data: { status: "menunggu", lastError: null, claimedAt: null, nextAttemptAt: new Date(Date.now() + TUNDA_MS) },
      });
      continue;
    }

    const galat = adalahTerhalang(r)
      ? { pesan: r.error, status: null as number | null, retryAfter: null as string | null }
      : r.galat;
    if (!adalahTerhalang(r)) berkas += r.berkas;

    if (!galat) {
      hasil.sukses += 1;
      /*
       * Hanya menutup baris yang MASIH "jalan". Laporan yang diantre ulang
       * selagi diunggah (finalisasi ulang, cuaca diperbarui dari satelit –
       * DECISIONS 659) sudah kembali "menunggu": berkas yang barusan naik
       * bisa dibuat sebelum perubahan itu, jadi antrean ulangnya tidak boleh
       * tertimpa "sukses". Berlaku juga untuk gagal & batal di bawah/atas.
       */
      await db.gDriveJob.updateMany({
        where: { id: job.id, status: "jalan" },
        data: {
          status: "sukses",
          lastError: null,
          claimedAt: null,
          finishedAt: new Date(),
          attempts: job.attempts,
        },
      });
      continue;
    }

    const jenis = jenisGalat(galat.status, galat.pesan);
    const mundur = hitungMundur({
      jenis,
      attemptsSebelum: job.attempts,
      sekarang: new Date(),
      retryAfterMs: retryAfterMs(galat.retryAfter, Date.now()),
    });
    if (jenis === "laju") hasil.ditahan += 1;
    else hasil.gagal += 1;
    if (mundur.menyerah) hasil.menyerah += 1;

    await db.gDriveJob.updateMany({
      where: { id: job.id, status: "jalan" },
      data: {
        status: mundur.menyerah ? "menyerah" : "menunggu",
        attempts: mundur.attempts,
        lastError: galat.pesan,
        nextAttemptAt: mundur.nextAttemptAt,
        claimedAt: null,
        finishedAt: mundur.menyerah ? new Date() : null,
      },
    });

    // Ditahan laju = Google sedang menyuruh berhenti. Meneruskan putaran ini
    // hanya menambah tekanan pada kuota yang sudah ditolak.
    if (jenis === "laju") {
      hasil.berhenti = "Google menahan laju – sisanya dijadwalkan mundur.";
      break;
    }
  }
  return berkas;
}

/**
 * Satu putaran antrean: bebaskan yang menggantung → pindai → kerjakan sebagian.
 *
 * `pindai: false` dipakai pemanggil yang hanya ingin mendorong antrean yang
 * sudah ada (mis. sesudah satu finalisasi) tanpa menyapu seluruh riwayat.
 */
export async function jalankanAntreanDrive(
  opts: {
    now?: Date;
    pindai?: boolean;
    maksPekerjaan?: number;
    /** false = jangan isi shortcut dokumentasi lama (dorongan sesudah finalisasi). */
    dokumentasi?: boolean;
  } = {},
): Promise<HasilPutaran> {
  const now = opts.now ?? new Date();

  if (!(await getGDriveOtomatisAktif())) return putaranKosong({ aktif: false });

  // Akun belum terhubung bukan kegagalan pekerjaannya. Kalau tetap dijalankan,
  // setiap baris akan menabung satu percobaan gagal dan seluruh antrean bisa
  // MENYERAH hanya karena token belum dipasang.
  const konfig = await getGDriveConfigDisplay();
  if (!konfig.connected) return putaranKosong({ terhubung: false });

  if (sedangJalan) return putaranKosong({ berhenti: "Putaran lain sedang berjalan." });
  sedangJalan = true;
  const hasil = putaranKosong();

  try {
    await bebaskanMenggantung(now);

    if (opts.pindai !== false) {
      hasil.diantre.harian = await pindaiHarian();
      hasil.diantre.mingguan = await pindaiMingguan(now);
    }

    const baseUrl = publicOriginFromEnv();
    const mulai = Date.now();

    const antre = await db.gDriveJob.findMany({
      where: { status: "menunggu", nextAttemptAt: { lte: now } },
      orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }],
      take: opts.maksPekerjaan ?? MAKS_PEKERJAAN_PER_PUTARAN,
      select: PILIH_PEKERJAAN,
    });
    const berkas = await kerjakanDaftar(antre, baseUrl, hasil, mulai);

    /*
     * Sisa anggaran putaran dipakai menyusun shortcut dokumentasi per bangunan
     * untuk foto yang sudah di Drive (DECISIONS 666) – termasuk foto lama
     * sebelum fitur ini ada, terisi bertahap. Tidak dijalankan bila Google
     * sedang menahan laju.
     */
    const sisaMs = ANGGARAN_WAKTU_MS - (Date.now() - mulai);
    if (opts.dokumentasi !== false && !hasil.berhenti && sisaMs > 20_000) {
      const { isiDokumentasi } = await import("./dokumentasi");
      const dok = await isiDokumentasi({ batasMs: sisaMs - 10_000, jedaMs: JEDA_ANTAR_BERKAS_MS });
      hasil.dokumentasi = { laporan: dok.laporan, dibuat: dok.dibuat, dipindah: dok.dipindah, dibuang: dok.dibuang };
      if (dok.galat?.laju) hasil.berhenti = "Google menahan laju saat menyusun dokumentasi – dilanjutkan putaran berikutnya.";
      else if (dok.galat) console.error("[gdrive] dokumentasi per bangunan:", dok.galat.pesan);
    }

    hasil.berkas = berkas;
    hasil.sisa = await db.gDriveJob.count({ where: { status: "menunggu" } });
    if (!hasil.berhenti && Date.now() - mulai >= ANGGARAN_WAKTU_MS) {
      hasil.berhenti = "Anggaran waktu satu putaran habis.";
    }
    return hasil;
  } finally {
    sedangJalan = false;
  }
}

/** Putaran khusus (termin, foto paksa) yang sedang berjalan di proses ini. */
const khususSedangJalan = new Set<string>();

/**
 * Putaran yang dipicu TOMBOL, bukan cron: tidak bergantung sakelar unggah
 * otomatis (orang menekan tombolnya sendiri), dan diulang sampai pekerjaan
 * yang cocok `where` habis atau `batasMs` lewat. Aturan lajunya sama
 * (`kerjakanDaftar`); yang tersisa diambil putaran cron atau tekanan berikutnya.
 */
async function putaranKhusus(
  kunci: string,
  where: Prisma.GDriveJobWhereInput,
  opts: { batasMs?: number; sibuk: string },
): Promise<HasilPutaran> {
  const konfig = await getGDriveConfigDisplay();
  if (!konfig.connected) return putaranKosong({ terhubung: false });
  if (khususSedangJalan.has(kunci)) return putaranKosong({ berhenti: opts.sibuk });
  khususSedangJalan.add(kunci);

  const hasil = putaranKosong();
  const tenggat = Date.now() + (opts.batasMs ?? 10 * 60_000);
  const baseUrl = publicOriginFromEnv();
  try {
    await bebaskanMenggantung(new Date());
    while (Date.now() < tenggat) {
      const antre = await db.gDriveJob.findMany({
        where: { ...where, status: "menunggu", nextAttemptAt: { lte: new Date() } },
        orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }],
        take: MAKS_PEKERJAAN_PER_PUTARAN,
        select: PILIH_PEKERJAAN,
      });
      if (antre.length === 0) break;
      hasil.berhenti = null;
      hasil.berkas += await kerjakanDaftar(antre, baseUrl, hasil, Date.now());
      // Google menahan laju: berhenti, jangan menekan kuota yang sudah ditolak.
      // (`kerjakanDaftar` mengisi `berhenti`; TS tidak melihat mutasinya.)
      if ((hasil.berhenti as string | null)?.startsWith("Google")) break;
    }
    hasil.sisa = await db.gDriveJob.count({ where: { ...where, status: "menunggu" } });
    return hasil;
  } finally {
    khususSedangJalan.delete(kunci);
  }
}

/**
 * Putaran khusus berkas SATU termin, dipanggil di latar sesudah tombol
 * "Siapkan berkas Termin n" ditekan (DECISIONS 721).
 *
 * Foto laporan harian paket ini di rentang tanggal termin yang diantre ikut
 * dikerjakan di putaran yang sama, LEBIH DULU dari dokumentasi termin
 * (antreannya urut `nextAttemptAt`), supaya dokumentasinya tidak menunggu
 * cron (DECISIONS 822).
 */
export async function jalankanAntreanTermin(opts: {
  packageId: string;
  terminKe: number;
  batasMs?: number;
}): Promise<HasilPutaran> {
  const termin: Prisma.GDriveJobWhereInput = {
    kind: KIND_BERKAS_TERMIN,
    packageId: opts.packageId,
    periode: { startsWith: awalanPeriodeTermin(opts.terminKe) },
  };
  const kontrak = await db.contract.findFirst({ where: { packageId: opts.packageId }, select: { id: true } });
  const { tanggalTermin } = await import("@/lib/penagihan/berkas-termin");
  const t = kontrak ? await tanggalTermin(kontrak.id, opts.terminKe) : null;
  return putaranKhusus(
    `termin:${opts.packageId}:${opts.terminKe}`,
    t?.ok
      ? {
          OR: [
            termin,
            {
              kind: KIND_FOTO_HARIAN,
              packageId: opts.packageId,
              periode: { gte: t.tanggal.awal, lte: t.tanggal.akhir },
            },
          ],
        }
      : termin,
    { batasMs: opts.batasMs, sibuk: "Berkas termin ini sedang dikerjakan." },
  );
}

/**
 * Putaran khusus foto dokumentasi SATU paket, dipanggil di latar sesudah
 * tombol "Unggah semua foto dokumentasi" ditekan (DECISIONS 821).
 */
export async function jalankanAntreanFoto(opts: { packageId: string; batasMs?: number }): Promise<HasilPutaran> {
  return putaranKhusus(
    `foto:${opts.packageId}`,
    { kind: KIND_FOTO_HARIAN, packageId: opts.packageId },
    { batasMs: opts.batasMs, sibuk: "Foto dokumentasi paket ini sedang diunggah." },
  );
}

/* ── Ringkasan untuk layar Sistem ────────────────────────────────────────── */

export type RingkasAntrean = {
  menunggu: number;
  jalan: number;
  sukses: number;
  menyerah: number;
  batal: number;
  /** Pekerjaan menyerah terbaru — yang perlu dilihat orang. */
  macet: { kind: string; periode: string; lokasi: string; error: string | null; pada: Date }[];
};

export async function ringkasAntrean(): Promise<RingkasAntrean> {
  const [grup, macet] = await Promise.all([
    db.gDriveJob.groupBy({ by: ["status"], _count: { _all: true } }),
    db.gDriveJob.findMany({
      where: { status: "menyerah" },
      orderBy: { updatedAt: "desc" },
      take: 10,
      select: {
        kind: true,
        periode: true,
        lastError: true,
        updatedAt: true,
        locationId: true,
        location: { select: { name: true } },
        package: { select: { name: true } },
      },
    }),
  ]);
  const hitung = (s: string) => grup.find((g) => g.status === s)?._count._all ?? 0;
  return {
    menunggu: hitung("menunggu"),
    jalan: hitung("jalan"),
    sukses: hitung("sukses"),
    menyerah: hitung("menyerah"),
    batal: hitung("batal"),
    macet: macet.map((m) => ({
      kind: m.kind,
      periode: m.kind === KIND_BERKAS_TERMIN ? labelBerkasTermin(m.periode, m.locationId) : m.periode,
      // Berkas termin tingkat paket tidak punya lokasi (DECISIONS 721).
      lokasi: m.location?.name ?? m.package.name,
      error: m.lastError,
      pada: m.updatedAt,
    })),
  };
}

/** "Termin 1 · Laporan mingguan minggu ke-7" – bukan isi kolom `periode` mentah. */
function labelBerkasTermin(periode: string, locationId: string | null): string {
  const p = uraiPeriodeTermin(periode, locationId);
  return p ? `Termin ${p.terminKe} · ${labelPekerjaanTermin(p)}` : periode;
}

/** Kembalikan pekerjaan yang MENYERAH ke antrean (tombol "coba lagi"). */
export async function ulangiYangMenyerah(): Promise<number> {
  const r = await db.gDriveJob.updateMany({
    where: { status: "menyerah" },
    data: { status: "menunggu", attempts: 0, nextAttemptAt: new Date(), lastError: null },
  });
  return r.count;
}
