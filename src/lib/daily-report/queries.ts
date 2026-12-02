import "server-only";
import { JABATAN_KONSULTAN, pihakKonsultan, pilihPelaksana, pilihPengawas, pilihWakilSah } from "@/lib/laporan/penandatangan";
import { db } from "@/lib/db";
import {
  weekOfDate,
  weekDateRange,
  bobotPct,
  prestasiPct,
  type WeekPeriodMode,
} from "@/lib/progress-calc";
import {
  COUNTED_REPORT_STATUSES,
  cumulativeVolumeByLineage,
  getLocationProgress,
  volumeDalamRentangByLineage,
} from "@/lib/progress";
import { kategoriDariLineageAtau } from "@/lib/rab/kategori-lineage";
import { nodeAktifByLineage } from "@/lib/rab/node-aktif";
import { jalurNodeById } from "@/lib/rab/jalur";
import { AMBANG_VOLUME_NOL, itemDinolkan } from "@/lib/rab/item-nol";
import { jakartaDateKey, parseDateKey } from "@/lib/format";
import { buildPhotoViews, type PhotoView } from "@/lib/photos";
import type {
  DailyReportStatus,
  IssueSeverity,
  IssueStatus,
  WeatherCode,
  WeatherSource,
  WorkerRole,
  NoActivityReason,
} from "@/generated/prisma/enums";
import { hourlyCategoryEntries, parseHourlyWeather, type HourlyWeather } from "@/lib/weather/hourly";
import { WEATHER_KKP_CATEGORY } from "./constants";
import { jendelaHariSekitar, LEBAR_HARI_SEKITAR } from "./hari-sekitar";
import type { FinalSnapshot } from "./service";
import type { KkpDailyData } from "@/components/knmp/kkp-daily-report";

/** Query layer laporan harian — semua read untuk /hari-ini, workspace, dan cetak. */

// ─────────────────────────────────────────────────────────────
// Pilihan item RAB (leaf revisi aktif) untuk form input
// ─────────────────────────────────────────────────────────────

export type LeafNodeOption = {
  id: string;
  code: string;
  name: string;
  unit: string | null;
  volume: number | null;
  lineageKey: string;
  /** Nama kategori teratas — konteks pencarian. */
  category: string;
  /**
   * Sub-kategori di antara kategori dan item ("7. Pekerjaan Kolom › …"),
   * kosong bila item langsung di bawah kategori. Tanpa ini item bernama sama
   * di sub berbeda (7.a, 8.a, 10.2.a "Bekesting Kolom") tampak kembar di kotak
   * pilih – keluhan user 2026-10-03.
   */
  subPath: string;
  /** Sisa volume yang masih bisa dilaporkan (volume − kumulatif counted). */
  remaining: number | null;
  /**
   * `aktif` = item RAB kontrak · `draft_adendum` = item dari draft adendum yang
   * BELUM resmi (DECISIONS 210). Yang draft ditandai di daftar pilihan supaya
   * pelapor tahu ia sedang mencatat pekerjaan yang belum punya dasar kontrak.
   */
  basis: "aktif" | "draft_adendum";
  /**
   * Item kontrak yang volumenya DINAIKKAN draft adendum (DECISIONS 742): sisa
   * menurut draft (volume draft − realisasi semua basis) dan volume draftnya.
   * Volume hari ini di atas `remaining` tapi ≤ `sisaDraft` dicatat terhadap
   * draft adendum oleh `upsertItem`. Kosong bila draft tidak menaikkannya.
   */
  sisaDraft?: number | null;
  volumeDraft?: number | null;
};

/**
 * Leaf item RAB + sisa volume, siap untuk pencarian di klien.
 *
 * Mencakup revisi AKTIF dan — bila ada — DRAFT adendum. Item draft yang
 * lineage-nya SAMA dengan item aktif tidak digandakan: yang muncul adalah versi
 * aktifnya, karena pekerjaan itu masih punya dasar kontrak. Yang benar-benar
 * baru hanya ada di draft, dan itulah yang dilaporkan lewat basis draft.
 *
 * Item kontrak yang volumenya DINAIKKAN draft tetap satu pilihan (versi
 * aktif), tetapi membawa `sisaDraft`: volume di atas sisa kontrak dialihkan
 * ke draft oleh `upsertItem` (DECISIONS 742). Sebelum itu pilihan ini berhenti
 * di "sisa 0" begitu kontrak habis, walau draftnya jauh lebih besar.
 *
 * Sisa item kontrak dihitung dari realisasi basis AKTIF saja – sama dengan
 * penjaga di `upsertItem`; sisa item draft dan `sisaDraft` dari SEMUA basis.
 */
export async function getLeafNodeOptions(locationId: string): Promise<LeafNodeOption[]> {
  const revision = await db.rabRevision.findFirst({
    where: { locationId, status: "aktif" },
    select: { id: true },
  });
  const draft = await db.rabRevision.findFirst({
    where: { locationId, status: "draft" },
    select: { id: true },
  });
  if (!revision && !draft) return [];

  const [nodes, kumSemua, kumAktif] = await Promise.all([
    db.rabNode.findMany({
      where: { revisionId: { in: [revision?.id, draft?.id].filter((x): x is string => !!x) } },
      select: {
        id: true,
        parentId: true,
        kind: true,
        code: true,
        name: true,
        unit: true,
        volume: true,
        amount: true,
        lineageKey: true,
        sortOrder: true,
        revisionId: true,
      },
      orderBy: { sortOrder: "asc" },
    }),
    cumulativeVolumeByLineage(locationId, undefined, "semua"),
    cumulativeVolumeByLineage(locationId),
  ]);

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const volumeDraftPer = new Map(
    nodes
      .filter((n) => n.kind === "item" && draft && n.revisionId === draft.id && n.volume != null)
      .map((n) => [n.lineageKey, Number(n.volume)]),
  );
  const bulat3 = (x: number) => Math.max(0, Math.round(x * 1000) / 1000);
  /** Rantai sub-kategori (tanpa kategori teratas), dari atas ke bawah. */
  const subPathOf = (nodeId: string): string => {
    const bagian: string[] = [];
    let cur = byId.get(nodeId)?.parentId ? byId.get(byId.get(nodeId)!.parentId!) : undefined;
    let pagar = 0;
    while (cur && cur.kind !== "kategori" && pagar++ < 20) {
      const kode = cur.code.trim().replace(/\.$/, "");
      bagian.unshift(kode ? `${kode}. ${cur.name.trim()}` : cur.name.trim());
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    return bagian.join(" › ");
  };
  const categoryOf = (nodeId: string): string => {
    let cur = byId.get(nodeId);
    let label = "";
    while (cur) {
      if (cur.kind === "kategori") {
        label = cur.name;
        break;
      }
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    return label;
  };

  // Item aktif menang atas item draft dengan lineage yang sama — melaporkan
  // lewat basis draft padahal masih ada dasar kontrak hanya akan membuat
  // pekerjaan yang sah tidak terhitung di angka resmi.
  const lineageAktif = new Set(
    nodes.filter((n) => n.kind === "item" && n.revisionId === revision?.id).map((n) => n.lineageKey),
  );

  return nodes
    .filter(
      (n) =>
        n.kind === "item" &&
        (n.revisionId === revision?.id || !lineageAktif.has(n.lineageKey)) &&
        /*
         * Item yang DINOLKAN tidak bisa dipilih (DECISIONS 798): pekerjaan itu
         * sudah dicabut, jadi tidak muncul di pencarian laporan harian, bot WA,
         * maupun usulan WA. Kecuali draft adendum menaikkannya lagi – pilihan
         * itu yang membawa volume ke draft (`sisaDraft`, 742).
         */
        (!itemDinolkan(n) || (volumeDraftPer.get(n.lineageKey) ?? 0) > AMBANG_VOLUME_NOL),
    )
    .map((n) => {
      const volume = n.volume != null ? Number(n.volume) : null;
      const aktif = n.revisionId === revision?.id;
      const done = (aktif ? kumAktif : kumSemua).get(n.lineageKey) ?? 0;
      const volumeDraft = aktif ? volumeDraftPer.get(n.lineageKey) : undefined;
      const naik = volume != null && volumeDraft != null && volumeDraft > volume;
      return {
        id: n.id,
        code: n.code,
        name: n.name,
        unit: n.unit,
        volume,
        lineageKey: n.lineageKey,
        category: categoryOf(n.id),
        subPath: subPathOf(n.id),
        remaining: volume != null ? bulat3(volume - done) : null,
        basis: aktif ? ("aktif" as const) : ("draft_adendum" as const),
        ...(naik ? { sisaDraft: bulat3(volumeDraft - (kumSemua.get(n.lineageKey) ?? 0)), volumeDraft } : {}),
      };
    });
}

// ─────────────────────────────────────────────────────────────
// Workspace harian (satu layar)
// ─────────────────────────────────────────────────────────────

/** Catatan pekerjaan di luar RAB pada satu laporan (DECISIONS 738). Tanpa harga. */
export type CatatanLuarRabLaporan = {
  id: string;
  uraian: string;
  satuan: string;
  volume: number;
  catatan: string | null;
  status: "tercatat" | "dipadankan" | "dibatalkan";
  dicatatOleh: string | null;
  createdById: string;
  padanan: { item: string; resmi: boolean; oleh: string | null; pada: string | null } | null;
  batal: { alasan: string; oleh: string | null; pada: string } | null;
  photos: PhotoView[];
};

export type WorkspaceItem = {
  id: string;
  rabNodeId: string;
  lineageKey: string;
  code: string;
  name: string;
  /**
   * Jalur induk — laporan user 2026-09-23: *"masuk kategori atau sub kategori
   * apa tidak diketahui"*. `code` sendiri tidak cukup: nomor item hanya unik di
   * dalam induknya, jadi "1" ada di setiap kategori. `jalurKode` untuk
   * dicocokkan dengan dokumen kontrak, `jalurNama` untuk dibaca orang.
   */
  jalurKode: string;
  jalurNama: string;
  unit: string | null;
  volumeDone: number;
  valueDone: string; // BigInt string
  volumeContract: number | null;
  volumeCumulative: number;
  pctCumulative: number | null;
  notes: string | null;
  photos: PhotoView[];
  /**
   * Item ini sudah tidak ada di RAB aktif (mis. dihapus adendum): barisnya tetap
   * tersimpan tapi volumenya tidak dibobot di progres. Permintaan user
   * 2026-10-04 – dulu tampil persis seperti item biasa.
   */
  diLuarRabAktif: boolean;
  /**
   * Terhadap RAB mana baris ini dicatat (DECISIONS 210/742). Untuk baris
   * `draft_adendum`, `volumeContract`/`volumeCumulative`/`pctCumulative`
   * memakai ukuran DRAFT (volume draft, realisasi semua basis) dan angka
   * kontraknya terpisah di `kontrak`. Keluhan user 2026-11-06: dulu kumulatif
   * kontrak dibagi volume draft, tanpa penanda – "rancu".
   */
  basis: "aktif" | "draft_adendum";
  /** Hanya baris draft yang lineage-nya ada di RAB aktif: angka resmi item itu. */
  kontrak: { volume: number | null; kumulatif: number; pct: number | null } | null;
};

export type WorkspaceHistoryRow = {
  id: string;
  fromStatus: DailyReportStatus | null;
  toStatus: DailyReportStatus;
  changedAt: string; // ISO
  changedByName: string;
  reason: string | null;
};

export type WorkspaceIssue = {
  id: string;
  title: string;
  description: string | null;
  severity: IssueSeverity;
  status: IssueStatus;
};

export type WorkspaceReport = {
  id: string;
  status: DailyReportStatus;
  weather: WeatherCode | null;
  /** Kondisi per jam 07–21 bila sudah diambil otomatis dari layanan cuaca. */
  weatherHourly: HourlyWeather[] | null;
  weatherSource: WeatherSource | null;
  weatherFetchedAt: string | null;
  workStart: string | null;
  workEnd: string | null;
  notes: string | null;
  /** Pernyataan "hari ini tidak ada kegiatan" (DECISIONS 396). */
  noActivity: boolean;
  noActivityReason: NoActivityReason | null;
  noActivityNote: string | null;
  /** "Tidak ada material masuk hari ini" (DECISIONS 814). */
  tanpaMaterial: boolean;
  items: WorkspaceItem[];
  /** Nilai baris KONTRAK hari ini (BigInt string) – baris draft adendum tidak ikut (742). */
  totalValueToday: string;
  /** Nilai baris draft adendum hari ini (BigInt string) – belum resmi, disebut terpisah. */
  totalValueDraft: string;
  workers: { role: WorkerRole; count: number }[];
  materials: { id: string; name: string; unit: string | null; qty: number | null; photos: PhotoView[] }[];
  equipment: { id: string; name: string; count: number; photos: PhotoView[] }[];
  history: WorkspaceHistoryRow[];
  issues: WorkspaceIssue[];
  photos: PhotoView[];
  /** Foto yang tidak menempel ke item mana pun (item-nya sudah dihapus). */
  photosTanpaItem: PhotoView[];
  /** Catatan pekerjaan di luar RAB hari ini (DECISIONS 738). */
  luarRab: CatatanLuarRabLaporan[];
  /** Alasan pengembalian terakhir (transisi → perlu_koreksi paling baru). */
  lastCorrectionReason: string | null;
  isFinal: boolean;
};

export type RecentDay = {
  dateKey: string;
  status: DailyReportStatus | null;
  itemCount: number;
};

export type WorkspaceData = {
  location: { id: string; slug: string; name: string; village: string; regency: string; province: string };
  dateKey: string;
  report: WorkspaceReport | null;
  /**
   * Tujuh hari di sekitar tanggal ini, URUT NAIK: tiga sebelum, tiga sesudah,
   * tidak melewati hari ini (`jendelaHariSekitar`). Dipakai tombol pindah hari
   * dan strip "Hari sekitar".
   */
  hariSekitar: RecentDay[];
};

/** Daftar N hari terakhir (termasuk dateKey acuan) + status laporan per hari. */
export async function getRecentDays(locationId: string, days: number, endKey?: string): Promise<RecentDay[]> {
  const end = parseDateKey(endKey ?? jakartaDateKey(new Date()))!;
  const start = new Date(end.getTime() - (days - 1) * 86_400_000);
  const reports = await db.dailyReport.findMany({
    where: { locationId, reportDate: { gte: start, lte: end } },
    select: { reportDate: true, status: true, _count: { select: { items: true } } },
  });
  const byKey = new Map(reports.map((r) => [jakartaDateKey(r.reportDate), r]));
  const out: RecentDay[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(end.getTime() - i * 86_400_000);
    const key = jakartaDateKey(d);
    const r = byKey.get(key);
    out.push({ dateKey: key, status: r?.status ?? null, itemCount: r?._count.items ?? 0 });
  }
  return out;
}

/** Muat seluruh data workspace harian satu lokasi + tanggal. null bila lokasi tak ada. */
export async function getWorkspaceData(slug: string, dateKey: string): Promise<WorkspaceData | null> {
  const reportDate = parseDateKey(dateKey);
  if (!reportDate) return null;
  const location = await db.location.findUnique({
    where: { slug },
    select: { id: true, slug: true, name: true, village: true, regency: true, province: true },
  });
  if (!location) return null;

  const [report, hariSekitar] = await Promise.all([
    db.dailyReport.findUnique({
      where: { locationId_reportDate: { locationId: location.id, reportDate } },
      include: {
        // Urut RAB (sortOrder), bukan urutan input — konsisten antar hari.
        items: { include: { rabNode: true }, orderBy: { rabNode: { sortOrder: "asc" } } },
        workers: true,
        materials: { orderBy: { name: "asc" } },
        equipment: { orderBy: { name: "asc" } },
        statusHistory: { orderBy: { changedAt: "asc" } },
        photos: { orderBy: { createdAt: "asc" } },
        issues: { where: { mergedIntoId: null }, orderBy: { createdAt: "asc" } },
        luarRab: {
          orderBy: { createdAt: "asc" },
          include: { reportItem: { select: { basis: true, rabNode: { select: { code: true, name: true, unit: true } } } } },
        },
      },
    }),
    getRecentDays(
      location.id,
      LEBAR_HARI_SEKITAR,
      jendelaHariSekitar(dateKey, jakartaDateKey(new Date())).akhir,
    ).then((d) => d.reverse()),
  ]);

  if (!report) return { location, dateKey, report: null, hariSekitar };

  // Kumulatif "s/d tanggal laporan ini" — laporan tanggal sesudahnya TIDAK ikut
  // dihitung, supaya angka kumulatif hari ini tidak tampak menghitung volume
  // dari laporan hari berikutnya (mis. 12 Juli tak boleh menyerap 13 Juli).
  const adaDraft = report.items.some((it) => it.basis !== "aktif");
  const [cumulative, cumulativeSemua, photoViews] = await Promise.all([
    cumulativeVolumeByLineage(location.id, reportDate),
    // Baris draft adendum diukur terhadap volume draft dengan realisasi SEMUA basis (210/742).
    adaDraft ? cumulativeVolumeByLineage(location.id, reportDate, "semua") : Promise.resolve(new Map<string, number>()),
    buildPhotoViews(report.photos),
  ]);
  // Foto TANPA item (yatim). Terjadi saat item pekerjaannya dihapus: fotonya
  // sengaja dilepas, bukan ikut terhapus. Dulu foto begini tidak ditampilkan di
  // mana pun sehingga mustahil dibersihkan — sekarang dipisahkan supaya tetap
  // terlihat dan bisa dihapus. Statusnya DITURUNKAN (reportItemId kosong),
  // bukan disimpan sebagai flag yang bisa melenceng dari kenyataan.
  const photoByItem = new Map<string, PhotoView[]>();
  const photoByMaterial = new Map<string, PhotoView[]>();
  const photoByEquipment = new Map<string, PhotoView[]>();
  const photosTanpaItem: PhotoView[] = [];
  const photoByLuarRab = new Map<string, PhotoView[]>();
  for (const p of photoViews) {
    /*
     * Bukti catatan PEKERJAAN DI LUAR RAB (DECISIONS 738) juga bukan foto yatim.
     * Sesudah dipadankan ia ikut menjadi foto baris laporannya (reportItemId
     * terisi), jadi diteruskan ke pengelompokan per item di bawah.
     */
    if (p.luarRabId) {
      const arr = photoByLuarRab.get(p.luarRabId) ?? [];
      arr.push(p);
      photoByLuarRab.set(p.luarRabId, arr);
      if (!p.reportItemId) continue;
    }
    /*
     * Bukti MATERIAL / ALAT bukan foto yatim (DECISIONS 304).
     *
     * "Yatim" diturunkan dari `reportItemId` yang kosong — dan foto material
     * memang TIDAK PERNAH punya reportItemId. Tanpa cabang ini, ia mendarat di
     * panel "Foto tanpa pekerjaan" yang mengajak orang membersihkannya:
     * sistem akan menyuruh menghapus bukti yang justru sah.
     */
    if (p.reportMaterialId) {
      const arr = photoByMaterial.get(p.reportMaterialId) ?? [];
      arr.push(p);
      photoByMaterial.set(p.reportMaterialId, arr);
      continue;
    }
    if (p.reportEquipmentId) {
      const arr = photoByEquipment.get(p.reportEquipmentId) ?? [];
      arr.push(p);
      photoByEquipment.set(p.reportEquipmentId, arr);
      continue;
    }
    if (!p.reportItemId) {
      photosTanpaItem.push(p);
      continue;
    }
    const arr = photoByItem.get(p.reportItemId) ?? [];
    arr.push(p);
    photoByItem.set(p.reportItemId, arr);
  }

  // Nama pengubah status (DailyReportStatusHistory tidak punya relasi user).
  const userIds = [
    ...new Set([
      ...report.statusHistory.map((h) => h.changedById),
      ...report.luarRab.flatMap((c) => [c.createdById, c.dipadankanById, c.dibatalkanById]).filter((x): x is string => !!x),
    ]),
  ];
  const users = userIds.length
    ? await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } })
    : [];
  const nameById = new Map(users.map((u) => [u.id, u.fullName]));

  // Kumulatif counted: laporan status editable (draft/perlu_koreksi) belum
  // counted — tampilkan kumulatif TERMASUK angka hari ini supaya SM lihat efeknya.
  const counted = new Set<DailyReportStatus>(COUNTED_REPORT_STATUSES);
  const includesSelf = counted.has(report.status);

  /*
   * "Volume Kontrak" dibaca dari revisi AKTIF lewat lineageKey. `it.rabNode`
   * bisa milik revisi yang sudah `digantikan` — adendum yang aktif SESUDAH
   * barisnya disimpan tidak pernah memetakan ulang `rabNodeId`, jadi seluruh
   * laporan yang dibuat sebelum adendum terus menampilkan volume kontrak lama.
   * Audit 2026-09-15 (B-2).
   */
  const aktifByLineage = await nodeAktifByLineage(
    location.id,
    report.items.map((it) => it.lineageKey),
  );
  /* Jalur induk tiap item, satu query untuk seluruh tabel. */
  const jalurByNode = await jalurNodeById(report.items.map((it) => it.rabNodeId));

  let totalValueToday = 0n;
  let totalValueDraft = 0n;
  const items: WorkspaceItem[] = report.items.map((it) => {
    const volumeDone = Number(it.volumeDone);
    const draft = it.basis !== "aktif";
    const base = (draft ? cumulativeSemua : cumulative).get(it.lineageKey) ?? 0;
    const volumeCumulative = Math.round((includesSelf ? base : base + volumeDone) * 1000) / 1000;
    const refAktif = !draft ? aktifByLineage.get(it.lineageKey) : undefined;
    const volumeContract = refAktif
      ? refAktif.volume
      : it.rabNode.volume != null
        ? Number(it.rabNode.volume)
        : null;
    // Angka resmi item yang sama di RAB kontrak – baris draft sendiri tidak ikut di dalamnya.
    const kontrakAktif = draft ? aktifByLineage.get(it.lineageKey) : undefined;
    const kumKontrak = Math.round((cumulative.get(it.lineageKey) ?? 0) * 1000) / 1000;
    if (draft) totalValueDraft += it.valueDone;
    else totalValueToday += it.valueDone;
    return {
      id: it.id,
      rabNodeId: it.rabNodeId,
      lineageKey: it.lineageKey,
      code: it.rabNode.code,
      name: it.rabNode.name,
      jalurKode: jalurByNode.get(it.rabNodeId)?.kode ?? it.rabNode.code,
      jalurNama: jalurByNode.get(it.rabNodeId)?.nama ?? "",
      unit: it.rabNode.unit,
      volumeDone,
      valueDone: it.valueDone.toString(),
      volumeContract,
      volumeCumulative,
      // Dibatasi 100% memakai formula yang sama dengan blanko mingguan/bulanan
      // (DECISIONS 151) — item yang sama tidak boleh 110% di harian tapi 100%
      // di mingguan.
      pctCumulative:
        volumeContract != null && volumeContract > 0 ? prestasiPct(volumeCumulative, volumeContract) : null,
      notes: it.notes,
      photos: photoByItem.get(it.id) ?? [],
      // Basis draft adendum punya penandanya sendiri; yang dicek di sini hanya
      // baris resmi yang lineage-nya tidak lolos ke RAB aktif.
      diLuarRabAktif: it.basis === "aktif" && !aktifByLineage.has(it.lineageKey),
      basis: draft ? "draft_adendum" : "aktif",
      kontrak: kontrakAktif
        ? {
            volume: kontrakAktif.volume,
            kumulatif: kumKontrak,
            pct: kontrakAktif.volume != null && kontrakAktif.volume > 0 ? prestasiPct(kumKontrak, kontrakAktif.volume) : null,
          }
        : null,
    };
  });

  const lastCorrection = [...report.statusHistory]
    .reverse()
    .find((h) => h.toStatus === "perlu_koreksi");

  return {
    location,
    dateKey,
    hariSekitar,
    report: {
      id: report.id,
      status: report.status,
      weather: report.weather,
      weatherHourly: parseHourlyWeather(report.weatherHourly),
      weatherSource: report.weatherSource,
      weatherFetchedAt: report.weatherFetchedAt?.toISOString() ?? null,
      workStart: report.workStart,
      workEnd: report.workEnd,
      notes: report.notes,
      items,
      totalValueToday: totalValueToday.toString(),
      totalValueDraft: totalValueDraft.toString(),
      workers: report.workers.map((w) => ({ role: w.role, count: w.count })),
      materials: report.materials.map((m) => ({
      photos: photoByMaterial.get(m.id) ?? [],
        id: m.id,
        name: m.name,
        unit: m.unit,
        qty: m.qtyReceived != null ? Number(m.qtyReceived) : null,
      })),
      equipment: report.equipment.map((e) => ({
      photos: photoByEquipment.get(e.id) ?? [], id: e.id, name: e.name, count: e.count })),
      history: report.statusHistory.map((h) => ({
        id: h.id,
        fromStatus: h.fromStatus,
        toStatus: h.toStatus,
        changedAt: h.changedAt.toISOString(),
        changedByName: nameById.get(h.changedById) ?? "–",
        reason: h.reason,
      })),
      issues: report.issues.map((i) => ({
        id: i.id,
        title: i.title,
        description: i.description,
        severity: i.severity,
        status: i.status,
      })),
      photos: photoViews,
      photosTanpaItem,
      luarRab: report.luarRab.map((c): CatatanLuarRabLaporan => ({
        id: c.id,
        uraian: c.uraian,
        satuan: c.satuan,
        volume: Number(c.volume),
        catatan: c.catatan,
        status: c.dibatalkanAt ? "dibatalkan" : c.reportItemId ? "dipadankan" : "tercatat",
        dicatatOleh: nameById.get(c.createdById) ?? null,
        createdById: c.createdById,
        padanan: c.reportItem
          ? {
              item: `${c.reportItem.rabNode.code ? `${c.reportItem.rabNode.code} ` : ""}${c.reportItem.rabNode.name}`,
              resmi: c.reportItem.basis === "aktif",
              oleh: c.dipadankanById ? (nameById.get(c.dipadankanById) ?? null) : null,
              pada: c.dipadankanAt?.toISOString() ?? null,
            }
          : null,
        batal: c.dibatalkanAt
          ? {
              alasan: c.alasanBatal ?? "",
              oleh: c.dibatalkanById ? (nameById.get(c.dibatalkanById) ?? null) : null,
              pada: c.dibatalkanAt.toISOString(),
            }
          : null,
        photos: photoByLuarRab.get(c.id) ?? [],
      })),
      lastCorrectionReason: lastCorrection?.reason ?? null,
      noActivity: report.noActivity,
      noActivityReason: report.noActivityReason,
      noActivityNote: report.noActivityNote,
      tanpaMaterial: report.tanpaMaterial,
      isFinal: report.status === "final",
    },
  };
}

// ─────────────────────────────────────────────────────────────
// Landing lapangan /hari-ini
// ─────────────────────────────────────────────────────────────

export type WeeklyTarget = {
  name: string;
  unit: string | null;
  targetVolume: number;
  realizedVolume: number;
  priority: number;
};

export type PendingCorrection = {
  dateKey: string;
  itemCount: number;
  reason: string | null;
};

export type HariIniLocation = {
  id: string;
  slug: string;
  name: string;
  village: string;
  regency: string;
  /** Titik GPS lokasi (teks Decimal) – tombol Google Maps di kartu Hari Ini (DECISIONS 749). */
  gpsLat: string | null;
  gpsLng: string | null;
  todayDraftItemCount: number | null; // null = belum ada laporan hari ini
  todayStatus: DailyReportStatus | null;
  corrections: PendingCorrection[];
  weeklyTargets: WeeklyTarget[];
  weekNumber: number | null;
  last7Days: RecentDay[];
};

/** Ringkasan lapangan per lokasi untuk /hari-ini. */
export async function getHariIniLocation(locationId: string): Promise<HariIniLocation | null> {
  const todayKey = jakartaDateKey(new Date());
  const today = parseDateKey(todayKey)!;
  const location = await db.location.findUnique({
    where: { id: locationId },
    select: { id: true, slug: true, name: true, village: true, regency: true, gpsLat: true, gpsLng: true },
  });
  if (!location) return null;

  const [todayReport, correctionReports, weeklyPlan, last7Days] = await Promise.all([
    db.dailyReport.findUnique({
      where: { locationId_reportDate: { locationId, reportDate: today } },
      select: { status: true, _count: { select: { items: true } } },
    }),
    db.dailyReport.findMany({
      where: { locationId, status: "perlu_koreksi" },
      select: {
        reportDate: true,
        _count: { select: { items: true } },
        statusHistory: {
          where: { toStatus: "perlu_koreksi" },
          orderBy: { changedAt: "desc" },
          take: 1,
          select: { reason: true },
        },
      },
      orderBy: { reportDate: "asc" },
    }),
    db.weeklyPlan.findFirst({
      where: { locationId, weekStart: { lte: today }, weekEnd: { gte: today } },
      select: {
        weekNumber: true,
        weekStart: true,
        weekEnd: true,
        items: {
          orderBy: { priority: "asc" },
          select: {
            targetVolume: true,
            priority: true,
            rabNode: { select: { name: true, unit: true, lineageKey: true } },
          },
        },
      },
    }),
    getRecentDays(locationId, 7),
  ]);

  /*
   * Realisasi target mingguan diukur DI DALAM minggu rencana itu, bukan
   * kumulatif sepanjang proyek. Dulu `cumulativeVolumeByLineage(locationId)`
   * tanpa rentang: item yang sudah dikerjakan 25 m³ pada minggu 2–4 membuat
   * layar pelaksana menulis "25/20 m³" untuk target minggu ke-6 yang belum
   * disentuh sama sekali. Halaman lokasi › RAB untuk rencana minggu yang SAMA
   * menghitungnya di dalam [weekStart, weekEnd] dan menulis "0/20": dua layar,
   * satu target, dua "realisasi". Audit 2026-09-15 (B-1).
   */
  const realisasiMinggu = weeklyPlan
    ? (
        await volumeDalamRentangByLineage([
          { locationId, sejak: weeklyPlan.weekStart, sampai: weeklyPlan.weekEnd },
        ])
      ).get(locationId) ?? new Map<string, number>()
    : new Map<string, number>();

  return {
    ...location,
    gpsLat: location.gpsLat?.toString() ?? null,
    gpsLng: location.gpsLng?.toString() ?? null,
    todayDraftItemCount: todayReport ? todayReport._count.items : null,
    todayStatus: todayReport?.status ?? null,
    corrections: correctionReports.map((r) => ({
      dateKey: jakartaDateKey(r.reportDate),
      itemCount: r._count.items,
      reason: r.statusHistory[0]?.reason ?? null,
    })),
    weeklyTargets: (weeklyPlan?.items ?? []).map((it) => ({
      name: it.rabNode.name,
      unit: it.rabNode.unit,
      targetVolume: Number(it.targetVolume),
      realizedVolume: realisasiMinggu.get(it.rabNode.lineageKey) ?? 0,
      priority: it.priority,
    })),
    weekNumber: weeklyPlan?.weekNumber ?? null,
    last7Days,
  };
}

// ─────────────────────────────────────────────────────────────
// Data cetak KKP (finalSnapshot bila final, else live)
// ─────────────────────────────────────────────────────────────

const hariFmt = new Intl.DateTimeFormat("id-ID", { weekday: "long", timeZone: "Asia/Jakarta" });
// TANPA nama hari — nama hari sudah disediakan `hari` secara terpisah. Dulu
// `dateStyle: "full"` memuat nama hari juga, sehingga setiap penggabungan
// "hari + tanggal" menghasilkan sebutan ganda: blanko harian menulis
// "Hari: Minggu" lalu "Tanggal: Minggu, 26 Juli 2026", dan caption WhatsApp
// bahkan "Minggu, Minggu, 26 Juli 2026" (temuan user 2026-07-27).
const tanggalFullFmt = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" });
// Jumlah material di keterangan foto — konvensi id-ID, sama dengan blanko (FMT-01).
const volFmt = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 });

function snapshotToKkp(snap: FinalSnapshot): KkpDailyData {
  const d = parseDateKey(snap.reportDate)!;
  const workerMap: Partial<Record<WorkerRole, number>> = {};
  for (const w of snap.workers) workerMap[w.role] = w.count;
  return {
    locationName: snap.location.name,
    regency: snap.location.regency,
    province: snap.location.province,
    hari: hariFmt.format(d),
    tanggalFull: tanggalFullFmt.format(d),
    weekNo: snap.weekNo,
    tahunAnggaran: snap.tahunAnggaran,
    workerMap,
    totalWorkers: snap.totalWorkers,
    activeWeather: snap.weather ? WEATHER_KKP_CATEGORY[snap.weather] : null,
    weatherByHour: snap.weatherHourly ? hourlyCategoryEntries(snap.weatherHourly) : null,
    workStart: snap.workStart,
    workEnd: snap.workEnd,
    notes: snap.notes,
    materials: snap.materials,
    equipment: snap.equipment,
    items: snap.items.map((it) => ({
      code: it.code,
      name: it.name,
      unit: it.unit,
      volumeContract: it.volumeContract,
      volumeBefore: it.volumeBefore,
      volumeToday: it.volumeToday,
      volumeCumulative: it.volumeCumulative,
      pctCumulative: it.pctCumulative,
    })),
    isFinal: true,
    status: "final",
  };
}

/**
 * Peta lineageKey item → kategori (bangunan) induknya di RAB AKTIF.
 *
 * Akar lineage = segmen pertama ("V#3.1#b" → "V"), aturan yang sama dengan
 * `periodic-report`. Kategori yang sudah tidak ada di revisi aktif (mis. item
 * dihapus adendum) mengembalikan null — ditulis apa adanya, bukan ditebak.
 */
async function kategoriLookup(
  locationId: string,
): Promise<(lineageKey: string | null) => { categoryCode: string | null; categoryName: string | null }> {
  const revision = await db.rabRevision.findFirst({
    where: { locationId, status: "aktif" },
    select: { id: true },
  });
  if (!revision) return () => ({ categoryCode: null, categoryName: null });
  const kategori = await db.rabNode.findMany({
    where: { revisionId: revision.id, kind: "kategori" },
    select: { lineageKey: true, code: true, name: true },
  });
  const byKey = new Map(kategori.map((k) => [k.lineageKey, k]));
  // Prefiks TERPANJANG berbatas "#", bukan potongan pertama: "VI#2" adalah
  // kategori romawi VI yang KEDUA, dan memotong di "#" pertama melebur
  // realisasinya ke kategori pertama. Audit 2026-09-15 (D-2).
  return (lineageKey) => {
    const k = lineageKey ? byKey.get(kategoriDariLineageAtau(lineageKey, byKey.keys())) : undefined;
    return { categoryCode: k?.code ?? null, categoryName: k?.name ?? null };
  };
}

/**
 * Data laporan harian KKP untuk halaman cetak. Sumber:
 *   status final → finalSnapshot beku (immutable), selain itu → hitung live.
 */
export async function getKkpDailyData(
  slug: string,
  dateKey: string,
  opts?: {
    /**
     * Hanya laporan berstatus ini yang dimuat; selainnya diperlakukan seperti
     * belum ada laporan (blanko kosong). Dipakai berkas rekap yang dikirim ke
     * grup WhatsApp: draft yang belum dikirim pelapor tidak ikut (DECISIONS 752).
     */
    hanyaStatus?: readonly DailyReportStatus[];
  },
): Promise<KkpDailyData | null> {
  const reportDate = parseDateKey(dateKey);
  if (!reportDate) return null;
  const location = await db.location.findUnique({
    where: { slug },
    select: {
      id: true,
      name: true,
      regency: true,
      province: true,
      pelaksanaName: true,
      pelaksanaTitle: true,
      pelaksanaTtdKey: true,
      supervisorName: true,
      supervisorFirm: true,
      supervisorTtdKey: true,
      // Laporan harian kini juga diketahui Wakil Sah PPK (DECISIONS 662).
      wakilSahName: true,
      wakilSahNip: true,
      wakilSahTtdKey: true,
      package: {
        select: {
          pelaksanaName: true,
          pelaksanaTitle: true,
          pelaksanaTtdKey: true,
          contract: {
            select: {
              startDate: true,
              weekMode: true,
              workTitle: true,
              contractNumber: true,
              signedDate: true,
              wakilSahName: true,
              wakilSahNip: true,
              wakilSahTtdKey: true,
              supervisorName: true,
              supervisorFirm: true,
              supervisorTtdKey: true,
              supervisorStempelKey: true,
              supervisorLogoKey: true,
              contractorSignerName: true,
              contractorSignerTitle: true,
              vendor: { select: { name: true, logoKey: true, address: true } },
            },
          },
        },
      },
    },
  });
  if (!location) return null;

  const contract = location.package.contract;
  /*
   * Laporan HARIAN diteken PELAKSANA LAPANGAN, bukan direktur (DECISIONS 402).
   *
   * Sebelum ini blok "Dibuat Oleh" memuat `contractorSignerName` — nama
   * direktur — pada dokumen yang diisi dan ditandatangani orang lapangan.
   * Nama yang belum diisi dibiarkan null: tercetak sebagai baris kosong untuk
   * ditandatangani tangan, TIDAK jatuh ke nama direktur.
   */
  const pelaksana = pilihPelaksana(location, location.package);
  // Pengawas lokasi menimpa pengawas kontrak – SATU BLOK (DECISIONS 409).
  const pengawas = pilihPengawas(location, contract);
  // Wakil Sah lokasi menimpa kontrak – SATU BLOK. Harian: Wakil Sah PPK –
  // Pengawas Lapangan – Pelaksana (Team Leader pengawas BANUSA, DECISIONS 662).
  const wakilSah = pilihWakilSah(location, contract);
  const signatories = {
    wakilSahName: wakilSah.nama,
    wakilSahSub: wakilSah.nip ? `NIP. ${wakilSah.nip}` : null,
    supervisorName: pengawas.nama,
    supervisorSub: pengawas.firma,
    supervisorJabatan: JABATAN_KONSULTAN[pihakKonsultan("harian")],
    contractorName: pelaksana.nama,
    contractorSub: pelaksana.jabatan,
    // Nama perusahaan untuk kop blanko (posisi "logo perusahaan" di contoh KKP).
    supervisorFirm: pengawas.firma,
    contractorFirm: contract?.vendor?.name ?? null,
  };

  // Identitas pemilik pekerjaan untuk kop — dari menu Sistem, bukan hardcode
  // KKP (DECISIONS 166). Logo dipresign singkat; kegagalan R2 tidak boleh
  // menggagalkan laporan, cukup kop tanpa logo.
  const { getBranding } = await import("@/lib/branding");
  const brand = await getBranding();
  let ownerLogoUrl: string | null = null;
  if (brand.ownerLogoKey) {
    try {
      const { alamatBerkas } = await import("@/lib/penyimpanan/berkas");
      ownerLogoUrl = await alamatBerkas(brand.ownerLogoKey, 600);
    } catch {
      ownerLogoUrl = null;
    }
  }
  // Logo firma konsultan pengawas di kop layar (user 2026-08-24) — pola sama.
  let supervisorLogoUrl: string | null = null;
  if (location.package.contract?.supervisorLogoKey) {
    try {
      const { alamatBerkas } = await import("@/lib/penyimpanan/berkas");
      supervisorLogoUrl = await alamatBerkas(location.package.contract.supervisorLogoKey, 600);
    } catch {
      supervisorLogoUrl = null;
    }
  }
  /*
   * Logo PELAKSANA di kop blanko (laporan user 2026-08-26): sel KONSULTAN
   * PENGAWAS berlogo sementara KONTRAKTOR PELAKSANA hanya bertuliskan nama —
   * dua pihak sederajat ditampilkan tidak setara. Presign-nya di sini supaya
   * SEMUA jalur render memakai sumber yang sama.
   */
  let vendorLogoUrl: string | null = null;
  if (contract?.vendor?.logoKey) {
    try {
      const { alamatBerkas } = await import("@/lib/penyimpanan/berkas");
      vendorLogoUrl = await alamatBerkas(contract.vendor.logoKey, 600);
    } catch {
      vendorLogoUrl = null;
    }
  }
  const owner = {
    ownerName: brand.ownerName,
    ownerSubtitle: brand.ownerSubtitle,
    ownerAddress: brand.ownerAddress,
    ownerLogoUrl,
    supervisorLogoUrl,
    vendorLogoUrl,
    pekerjaan: contract?.workTitle ?? null,
  };

  // Kolom "RENCANA PEKERJAAN" blanko: rencana MINGGUAN dipecah ke hari ini
  // menurut alur & metode kerja (DECISIONS 163). Tanpa rencana mingguan,
  // kolomnya kosong seperti blanko cetak.
  const rencana = await rencanaHarianUntukTanggal(location.id, reportDate);

  const report = await db.dailyReport.findFirst({
    where: {
      locationId: location.id,
      reportDate,
      ...(opts?.hanyaStatus ? { status: { in: [...opts.hanyaStatus] } } : {}),
    },
    include: {
      items: { include: { rabNode: true }, orderBy: { rabNode: { sortOrder: "asc" } } },
      workers: true,
      materials: { orderBy: { name: "asc" } },
      equipment: { orderBy: { name: "asc" } },
      // Halaman DOKUMENTASI PEKERJAAN (DECISIONS 299) — foto beserta item RAB
      // yang dibuktikannya. Tautannya sudah ada; tinggal diambil.
      photos: {
        select: {
          id: true,
          r2Key: true,
          luarRabId: true,
          reportItemId: true,
          reportItem: { select: { lineageKey: true, rabNode: { select: { name: true, lineageKey: true } } } },
          // Bukti material & alat (DECISIONS 304) — dicetak di halamannya
          // sendiri, bukan dicampur ke foto pekerjaan.
          reportMaterial: { select: { name: true, unit: true, qtyReceived: true } },
          reportEquipment: { select: { name: true, count: true } },
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  // Bangunan/kategori tiap item — blanko harian hanya menulis uraian pekerjaan,
  // padahal satu lokasi punya belasan bangunan dan nama item sering sama persis
  // antar bangunan ("Pembesian", "Galian"). Tanpa ini pembaca tidak tahu
  // pekerjaan itu di bangunan yang mana (permintaan user 2026-08-02).
  //
  // Sengaja DITURUNKAN dari lineageKey, bukan dibekukan ke finalSnapshot:
  // snapshot lama sudah menyimpan lineageKey, jadi laporan yang TERLANJUR final
  // pun langsung memuat kategorinya tanpa perlu bangun ulang snapshot. Ini
  // label, bukan angka — jadi tidak melanggar keimutabelan angka snapshot.
  const kategoriByRoot = await kategoriLookup(location.id);

  // Baris laporan yang basisnya DRAFT ADENDUM (DECISIONS 215). Blanko harian
  // KKP adalah dokumen resmi — pekerjaan atas usulan adendum belum punya dasar
  // kontrak, jadi tidak boleh ikut tercetak di sana. Dihitung dari baris
  // laporan yang MASIH tersimpan, bukan dari snapshot: laporan yang terlanjur
  // final SEBELUM aturan ini ada sudah membekukan baris draft ke dalam
  // snapshot-nya, dan cara ini membersihkannya tanpa perlu bangun ulang.
  const lineageDraft = new Set(
    (report?.items ?? []).filter((it) => it.basis !== "aktif").map((it) => it.lineageKey),
  );

  const startDate = location.package.contract?.startDate ?? null;
  // Nomor minggu mengikuti mode periode minggu kontrak (user 2026-08-24).
  const weekMode = location.package.contract?.weekMode ?? "tujuh_hari";
  const weekNo = startDate ? Math.max(1, weekOfDate(startDate, reportDate, weekMode)) : null;

  /**
   * Bobot hari ini per item — kolom "Bobot (%)" di halaman dokumentasi.
   *
   * Memakai `bobotPct` dari progress-calc; TIDAK ada rumus baru di sini
   * (CLAUDE.md butir 7). Grand total nol → tidak diisi sama sekali: "belum
   * diketahui" berbeda dari "nol persen".
   *
   * Diturunkan dari baris laporan yang tersimpan, BUKAN dari finalSnapshot:
   * snapshot tidak pernah membekukan bobot sama sekali, jadi tidak ada angka
   * beku yang bisa dilanggar di sini. Sama seperti kategori (lihat di atas),
   * ini keterangan di kartu foto — bukan angka volume yang dibekukan.
   */
  const bobotPerLineage = new Map<string, number>();
  {
    const { grandTotal } = await getLocationProgress(location.id, { asOf: reportDate });
    if (grandTotal > 0n)
      for (const it of report?.items ?? []) {
        if (it.basis !== "aktif") continue;
        bobotPerLineage.set(it.lineageKey, bobotPct(Number(it.valueDone), Number(grandTotal)));
      }
  }

  /*
   * ── Sampul & dokumentasi (DECISIONS 299) ────────────────────────────────
   *
   * DI LUAR percabangan final/pratinjau, dan itu memang inti perbaikannya.
   * Sebelumnya blok ini hanya ada di cabang pratinjau, sehingga laporan yang
   * SUDAH final — satu-satunya yang benar-benar dikirim ke KKP — kehilangan
   * nomor kontrak, periode, dan SELURUH halaman dokumentasi fotonya. Bug itu
   * tidak terlihat saat menguji pratinjau, karena di sana semuanya lengkap
   * (laporan user 2026-08-07: "cetak harian final juga, halaman fotonya tidak
   * ada").
   *
   * Foto & identitas kontrak bukan angka progres, jadi mengambilnya dari data
   * hidup tidak menyentuh keimutabelan snapshot.
   */
  const periode = (w: number | null, mode: WeekPeriodMode = weekMode) => ({
    // Periode minggu berjalan: diturunkan dari tanggal SPMK + nomor minggu yang
    // SUDAH dipakai blanko — satu sumber, jadi sampul dan blanko tidak bisa
    // menyebut minggu yang berbeda.
    periodStart: startDate && w ? tanggalFullFmt.format(weekDateRange(startDate, w, mode).start) : null,
    periodEnd: startDate && w ? tanggalFullFmt.format(weekDateRange(startDate, w, mode).end) : null,
  });
  const lampiran = {
    contractNumber: contract?.contractNumber ?? null,
    contractDate: contract?.signedDate ? tanggalFullFmt.format(contract.signedDate) : null,
    contractorAddress: contract?.vendor?.address ?? null,
    vendorLogoKey: contract?.vendor?.logoKey ?? null,
    // Logo firma konsultan pengawas — kop blanko harian (user 2026-08-24).
    supervisorLogoKey: contract?.supervisorLogoKey ?? null,
    /*
     * Foto DIPILAH menurut apa yang dibuktikannya (DECISIONS 304).
     *
     * `photos` sengaja hanya memuat bukti PEKERJAAN. Kalau foto material ikut
     * masuk ke sini, ia akan tercetak di halaman dokumentasi pekerjaan dengan
     * label "(tanpa item pekerjaan)" — terbaca seperti foto yang lupa
     * ditautkan, padahal ia memang bukan foto pekerjaan.
     */
    photos: (report?.photos ?? [])
      // Foto catatan pekerjaan di luar RAB yang BELUM dipadankan bukan foto
      // pekerjaan blanko (DECISIONS 738): catatannya sendiri tidak dicetak, dan
      // tanpa saringan ini fotonya terbaca "(tanpa item pekerjaan)".
      .filter((ph) => ph.reportMaterial == null && ph.reportEquipment == null && !(ph.luarRabId && !ph.reportItemId))
      .map((ph) => {
        // Kunci BARIS, bukan node asalnya: baris yang dipasangkan sesudah
        // aktivasi (DECISIONS 777) terhitung di item tujuannya.
        const kunci = ph.reportItem?.lineageKey ?? ph.reportItem?.rabNode?.lineageKey ?? null;
        return {
          id: ph.id,
          r2Key: ph.r2Key,
          pekerjaan: ph.reportItem?.rabNode?.name ?? null,
          kategori: kunci ? (kategoriByRoot(kunci).categoryName ?? null) : null,
          // Bobot DIAMBIL dari baris laporannya, tidak dihitung ulang di PDF.
          bobot: kunci ? (bobotPerLineage.get(kunci) ?? null) : null,
        };
      }),
    materialPhotos: (report?.photos ?? [])
      .filter((ph) => ph.reportMaterial != null)
      .map((ph) => ({
        id: ph.id,
        r2Key: ph.r2Key,
        nama: ph.reportMaterial!.name,
        // Keterangan jumlah ditulis APA ADANYA dari baris materialnya; kalau
        // jumlahnya tidak diisi, tidak dikarang jadi nol.
        keterangan:
          ph.reportMaterial!.qtyReceived != null
            ? `${volFmt.format(Number(ph.reportMaterial!.qtyReceived))}${ph.reportMaterial!.unit ? ` ${ph.reportMaterial!.unit}` : ""}`
            : null,
      })),
    equipmentPhotos: (report?.photos ?? [])
      .filter((ph) => ph.reportEquipment != null)
      .map((ph) => ({
        id: ph.id,
        r2Key: ph.r2Key,
        nama: ph.reportEquipment!.name,
        keterangan: `${ph.reportEquipment!.count} unit`,
      })),
  };

  if (report?.status === "final" && report.finalSnapshot) {
    const snap = report.finalSnapshot as unknown as FinalSnapshot;
    const base = snapshotToKkp(snap);
    const dipakai = base.items
      .map((it, i) => ({ it, lineageKey: snap.items[i]?.lineageKey ?? null }))
      .filter((r) => !(r.lineageKey != null && lineageDraft.has(r.lineageKey)));
    return {
      ...base,
      items: dipakai.map((r) => ({ ...r.it, ...kategoriByRoot(r.lineageKey) })),
      // Snapshot baru sudah menyimpan angkanya; snapshot lama dihitung dari
      // selisih baris yang disaring di sini.
      draftItemCount: snap.itemsDraftAdendum ?? base.items.length - dipakai.length,
      ...signatories,
      ...owner,
      rencana,
      ...lampiran,
      /*
       * MINGGU KE-n & PERIODE mengikuti MODE MINGGU KONTRAK YANG BERLAKU —
       * juga untuk laporan yang sudah final (DECISIONS 451, membalik 430).
       *
       * Laporan user 2026-08-27: *"sampul di laporan harian, masih tidak
       * menyesuaikan periode mingguan"*. Memang: pratinjau sudah mengikuti mode
       * kontrak, tetapi cabang final ini membaca nomor beku snapshot dan —
       * untuk snapshot lama yang tidak pernah membekukan rentang — menurunkan
       * rentangnya dengan `tujuh_hari` yang ditulis mati. Karena laporan
       * lapangan yang sungguhan hampir semuanya SUDAH final, sampulnya tidak
       * pernah ikut berubah saat mode kontrak diganti.
       *
       * Kenapa ini tidak melanggar keimutabelan snapshot: nomor minggu dan
       * rentangnya bukan angka pengukuran, melainkan HITUNGAN KALENDER murni
       * dari (tanggal SPMK, tanggal laporan, mode minggu) — sekelas kategori
       * RAB dan foto yang memang sudah diambil dari data hidup di berkas ini.
       * Volume, bobot, dan realisasi tetap dari snapshot dan tidak tersentuh.
       *
       * Kekhawatiran DECISIONS 430 — "nomor beku + rentang mode baru bisa tidak
       * memuat tanggal laporannya sendiri" — hilang justru karena KEDUANYA kini
       * dihitung ulang bersama, dengan mode yang sama. Kolom `periodStartKey`
       * di snapshot TIDAK dihapus: ia tetap menjadi catatan kalender yang
       * berlaku saat dokumen difinalkan.
       *
       * Konsekuensi yang disengaja: mencetak ulang laporan lama setelah mode
       * kontrak diganti menghasilkan nomor minggu & periode yang berbeda dari
       * salinan yang terlanjur dikirim. Itu memang yang diminta — satu kalender
       * untuk seluruh proyek, bukan campuran dua kalender.
       */
      weekNo,
      ...periode(weekNo),
      /*
       * PERNYATAAN NIHIL diambil dari baris laporan yang HIDUP — juga di
       * cabang final. `FinalSnapshot` tidak pernah membekukan ketiganya, jadi
       * dulu cabang ini mengembalikannya undefined dan blanko resmi (layar
       * cetak, PDF, Excel, berkas mingguan, unggahan Drive) kehilangan baris
       * "TIDAK ADA KEGIATAN" — persis pada versi FINAL, satu-satunya yang
       * dikirim ke KKP, sementara pratinjaunya benar. Yang tersisa cuma kolom
       * realisasi kosong: "blanko yang dibiarkan kosong terbaca seperti ada
       * yang lupa mengisi" (DECISIONS 396).
       *
       * Ini PERNYATAAN, bukan angka ukur — sekelas kategori RAB dan foto yang
       * memang sudah diambil dari data hidup di berkas ini; kolomnya pun tidak
       * bisa lagi berubah sesudah final (setHariNihil menolak di luar
       * draft/perlu_koreksi). Audit 2026-09-15 (A-1).
       */
      noActivity: report.noActivity,
      noActivityReason: report.noActivityReason,
      noActivityNote: report.noActivityNote,
    };
  }

  const cumulative = await cumulativeVolumeByLineage(location.id, reportDate);
  const aktifKkp = await nodeAktifByLineage(
    location.id,
    (report?.items ?? []).filter((it) => it.basis === "aktif").map((it) => it.lineageKey),
  );
  const counted = report
    ? (COUNTED_REPORT_STATUSES as readonly string[]).includes(report.status)
    : false;

  const workerMap: Partial<Record<WorkerRole, number>> = {};
  for (const w of report?.workers ?? []) workerMap[w.role] = w.count;

  return {
    ...owner,
    rencana,
    locationName: location.name,
    regency: location.regency,
    province: location.province,
    hari: hariFmt.format(reportDate),
    tanggalFull: tanggalFullFmt.format(reportDate),
    weekNo,
    ...lampiran,
    ...periode(weekNo),
    tahunAnggaran: (startDate ?? reportDate).getUTCFullYear(),
    workerMap,
    totalWorkers: (report?.workers ?? []).reduce((n, w) => n + w.count, 0),
    activeWeather: report?.weather ? WEATHER_KKP_CATEGORY[report.weather] : null,
    weatherByHour: (() => {
      const h = parseHourlyWeather(report?.weatherHourly);
      return h ? hourlyCategoryEntries(h) : null;
    })(),
    workStart: report?.workStart ?? null,
    workEnd: report?.workEnd ?? null,
    notes: report?.notes ?? null,
    materials: (report?.materials ?? []).map((m) => ({
      name: m.name,
      unit: m.unit,
      qty: m.qtyReceived != null ? Number(m.qtyReceived) : null,
    })),
    equipment: (report?.equipment ?? []).map((e) => ({ name: e.name, count: e.count })),
    draftItemCount: lineageDraft.size,
    items: (report?.items ?? []).filter((it) => it.basis === "aktif").map((it) => {
      const volumeToday = Number(it.volumeDone);
      const base = cumulative.get(it.lineageKey) ?? 0;
      const volumeCumulative = Math.round((counted ? base : base + volumeToday) * 1000) / 1000;
      // Volume kontrak dari revisi AKTIF, bukan node yang menempel (B-2).
      const ref = aktifKkp.get(it.lineageKey);
      const volumeContract = ref ? ref.volume : it.rabNode.volume != null ? Number(it.rabNode.volume) : null;
      return {
        code: ref?.code ?? it.rabNode.code,
        name: ref?.name ?? it.rabNode.name,
        unit: ref?.unit ?? it.rabNode.unit,
        ...kategoriByRoot(it.lineageKey),
        volumeContract,
        volumeBefore: Math.max(0, Math.round((volumeCumulative - volumeToday) * 1000) / 1000),
        volumeToday,
        volumeCumulative,
        // prestasiPct (cap 100) — situs KETIGA rumus ini; dua lainnya sudah
        // dibetulkan DECISIONS 151, yang ini terlewat dan membuat pratinjau/PDF
        // harian menampilkan 110% saat blanko mingguan menulis 100%
        // (audit 2026-07-27, B2).
        pctCumulative:
          volumeContract != null && volumeContract > 0 ? prestasiPct(volumeCumulative, volumeContract) : null,
      };
    }),
    // Pernyataan "tidak ada kegiatan" ikut ke blanko cetak (DECISIONS 396).
    noActivity: report?.noActivity ?? false,
    noActivityReason: report?.noActivityReason ?? null,
    noActivityNote: report?.noActivityNote ?? null,
    isFinal: report?.status === "final",
    status: report?.status ?? null,
    ...signatories,
  };
}

/**
 * Baris "Rencana Pekerjaan" blanko harian: ambil rencana MINGGUAN yang memuat
 * tanggal ini, lalu pecah ke hari memakai `rencanaHarian` (urutan tahap +
 * sebaran lonceng). Kosong bila minggu itu belum punya rencana.
 */
async function rencanaHarianUntukTanggal(
  locationId: string,
  reportDate: Date,
): Promise<{ name: string; unit: string | null; volume: number; picName: string | null }[]> {
  const plan = await db.weeklyPlan.findFirst({
    where: { locationId, weekStart: { lte: reportDate }, weekEnd: { gte: reportDate } },
    select: {
      weekStart: true,
      weekEnd: true,
      items: {
        select: {
          targetVolume: true,
          priority: true,
          picName: true,
          rabNode: { select: { name: true, unit: true, amount: true, parentId: true } },
        },
      },
    },
  });
  if (!plan || plan.items.length === 0) return [];

  const hari = Math.floor((reportDate.getTime() - plan.weekStart.getTime()) / 86_400_000) + 1;
  const jumlahHari =
    Math.floor((plan.weekEnd.getTime() - plan.weekStart.getTime()) / 86_400_000) + 1;

  const { rencanaHarian } = await import("@/lib/plan/rencana-harian");
  return rencanaHarian(
    plan.items.map((it) => ({
      name: it.rabNode.name,
      // Kategori dipakai mesin sequencing untuk mendeteksi tipe unit; nama
      // induk tidak selalu tersedia di sini, jadi dipakai nama itemnya sendiri
      // sebagai konteks — klasifikasi tahap tetap jalan dari nama pekerjaan.
      categoryName: it.rabNode.name,
      unit: it.rabNode.unit,
      targetVolume: Number(it.targetVolume),
      amount: it.rabNode.amount,
      picName: it.picName,
      priority: it.priority,
    })),
    jumlahHari,
    hari,
  ).map((r) => ({ name: r.name, unit: r.unit, volume: r.volume, picName: r.picName }));
}

// ─────────────────────────────────────────────────────────────
// Kalender Pelaksanaan Harian (DECISIONS 340)
// ─────────────────────────────────────────────────────────────

/**
 * Isi satu hari yang MEMANG punya laporan. Hari kosong sengaja TIDAK
 * dikembalikan — lapis murni (`kalender-harian.ts`) yang menentukan artinya,
 * karena "kosong" punya tiga arti berbeda dan hanya dia yang tahu masa
 * kontraknya.
 */
export type HariBerlaporan = {
  status: DailyReportStatus;
  itemCount: number;
  fotoCount: number;
};

/** Laporan pada rentang tanggal (inklusif), dipetakan per dateKey. */
export async function getDaysInRange(
  locationId: string,
  startKey: string,
  endKey: string,
): Promise<Map<string, HariBerlaporan>> {
  const start = parseDateKey(startKey);
  const end = parseDateKey(endKey);
  const out = new Map<string, HariBerlaporan>();
  if (!start || !end || start > end) return out;
  const rows = await db.dailyReport.findMany({
    where: { locationId, reportDate: { gte: start, lte: end } },
    select: {
      reportDate: true,
      status: true,
      _count: { select: { items: true, photos: true } },
    },
  });
  for (const r of rows) {
    out.set(jakartaDateKey(r.reportDate), {
      status: r.status,
      itemCount: r._count.items,
      fotoCount: r._count.photos,
    });
  }
  return out;
}

/**
 * Tanggal laporan paling lama & paling baru di satu lokasi.
 *
 * Dipakai menentukan sejauh mana tombol ‹ › boleh melangkah. Batas yang hanya
 * memakai masa kontrak akan membuat laporan hasil impor yang tanggalnya
 * meleset menjadi mustahil dibuka — dan karena itu mustahil diperbaiki.
 */
export async function getBatasLaporan(
  locationId: string,
): Promise<{ pertama: string | null; terakhir: string | null }> {
  const [awal, akhir] = await Promise.all([
    db.dailyReport.findFirst({
      where: { locationId },
      select: { reportDate: true },
      orderBy: { reportDate: "asc" },
    }),
    db.dailyReport.findFirst({
      where: { locationId },
      select: { reportDate: true },
      orderBy: { reportDate: "desc" },
    }),
  ]);
  return {
    pertama: awal ? jakartaDateKey(awal.reportDate) : null,
    terakhir: akhir ? jakartaDateKey(akhir.reportDate) : null,
  };
}

/** Isi panel "Tanggal Terpilih" — hanya satu tanggal, jadi murah. */
export type DetailHari = {
  status: DailyReportStatus;
  itemCount: number;
  fotoCount: number;
  kendalaTerbuka: number;
  pekerjaCount: number;
  adaCuaca: boolean;
  adaJamKerja: boolean;
  updatedAt: Date;
};

export async function getDetailHari(
  locationId: string,
  dateKey: string,
): Promise<DetailHari | null> {
  const reportDate = parseDateKey(dateKey);
  if (!reportDate) return null;
  const r = await db.dailyReport.findUnique({
    where: { locationId_reportDate: { locationId, reportDate } },
    select: {
      status: true,
      weather: true,
      weatherHourly: true,
      workStart: true,
      workEnd: true,
      updatedAt: true,
      _count: { select: { items: true, photos: true, workers: true } },
      issues: { where: { status: { not: "selesai" }, mergedIntoId: null }, select: { id: true } },
    },
  });
  if (!r) return null;
  return {
    status: r.status,
    itemCount: r._count.items,
    fotoCount: r._count.photos,
    kendalaTerbuka: r.issues.length,
    pekerjaCount: r._count.workers,
    adaCuaca: r.weather !== null || r.weatherHourly !== null,
    // Dua-duanya harus ada: jam mulai tanpa jam selesai bukan jam kerja.
    adaJamKerja: !!r.workStart && !!r.workEnd,
    updatedAt: r.updatedAt,
  };
}

/**
 * TANGGAL KERJA LAPORAN TERAKHIR YANG DIKIRIM, per lokasi.
 *
 * Dipakai papan `/progress` untuk memisahkan dua keadaan yang selama ini
 * terlihat sama: deviasi buruk dengan pelaporan yang jalan, dan deviasi buruk
 * yang laporannya juga mandek. Yang kedua bukan soal kecepatan pekerjaan lagi –
 * angkanya sendiri sudah tidak bisa dipercaya.
 *
 * "DIKIRIM" ditandai `submittedAt`, BUKAN status sekarang (pilihan user
 * 2026-08-30). Laporan yang dikembalikan jadi `perlu_koreksi` tetap pernah
 * dikirim, dan menghapusnya dari hitungan akan menuduh lapangan tidak melapor
 * justru pada hari mereka melapor lalu diminta membetulkan.
 *
 * Yang dikembalikan tanggal KERJA (`reportDate`), bukan jam pengirimannya:
 * pertanyaannya "lapangan sudah melapor sampai tanggal berapa", bukan "kapan
 * tombolnya ditekan". Lokasi tanpa satu pun laporan terkirim tidak muncul di
 * peta – pemanggilnya yang memutuskan cara menyebut ketiadaan itu.
 */
export async function getLastSubmittedReportDates(
  locationIds: string[],
): Promise<Map<string, Date>> {
  if (locationIds.length === 0) return new Map();
  const baris = await db.dailyReport.groupBy({
    by: ["locationId"],
    where: { locationId: { in: locationIds }, submittedAt: { not: null } },
    _max: { reportDate: true },
  });
  const peta = new Map<string, Date>();
  for (const b of baris) {
    if (b._max.reportDate) peta.set(b.locationId, b._max.reportDate);
  }
  return peta;
}
