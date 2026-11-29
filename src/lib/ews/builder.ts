import "server-only";
import { accessibleLocationIds, type SessionUser } from "@/lib/auth/session";
import { locationScopeWhere, packageScopeWhere } from "@/lib/auth/scope";
import { can } from "@/lib/authz";
import { db } from "@/lib/db";
import { formatTanggal, jakartaDateKey, jakartaToday } from "@/lib/format";
import { kawalUntukLokasi } from "@/lib/kawal/queries";
import { getAmbangKawal } from "@/lib/kawal/setelan";
import { COUNTED_REPORT_STATUSES, OPEN_FINDING_STATUSES } from "@/lib/lifecycle";
import { getLocationsProgress } from "@/lib/progress";
import {
  AMBANG,
  evaluasiEwsAdendumKawal,
  evaluasiEwsKawal,
  evaluasiEwsLokasi,
  evaluasiEwsLuarRab,
  evaluasiEwsPaket,
  evaluasiEwsSurat,
  evaluasiEwsUsulanWa,
  urutkanWarning,
  type EwsWarning,
} from "./rules";
import { PIHAK_LABEL } from "@/lib/surat/lifecycle";
import { akhirKontrakBerlaku } from "@/lib/progress-calc";

/**
 * PENGUMPUL FAKTA EWS (DECISIONS 426). Semua angka progres dari calculation
 * layer; modul ini hanya menghitung selisih hari & jumlah baris. Hasilnya
 * TIDAK disimpan (derived on-the-fly) — model `Alert` lama sengaja tetap mati.
 */

const HARI_MS = 24 * 3600 * 1000;

function selisihHari(a: Date, b: Date): number {
  return Math.floor((a.getTime() - b.getTime()) / HARI_MS);
}

export async function bangunEws(user: SessionUser): Promise<EwsWarning[]> {
  const locIds = await accessibleLocationIds(user);
  const today = jakartaToday();

  const locations = await db.location.findMany({
    where: {
      ...locationScopeWhere(user, locIds),
      status: { in: ["persiapan", "berjalan", "terhenti", "selesai", "pho", "pemeliharaan"] },
    },
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      package: {
        select: {
          id: true,
          name: true,
          contract: {
            select: {
              startDate: true,
              endDate: true,
              amendments: { select: { endDateDelta: true } },
            },
          },
        },
      },
    },
  });
  if (locations.length === 0) return [];
  const ids = locations.map((l) => l.id);

  // Kawal hanya untuk lokasi yang sedang dikerjakan – aturannya tidak menilai yang lain.
  const idsAktif = locations.filter((l) => l.status === "berjalan" || l.status === "terhenti").map((l) => l.id);
  const lihatKawal = can(user.role, "kawal.view") && idsAktif.length > 0;

  const [progress, lastReport, perluKoreksi, temuanTerbuka, kendalaTelat, kawalPer, ambangKawal] = await Promise.all([
    getLocationsProgress(ids),
    db.dailyReport.groupBy({
      by: ["locationId"],
      where: { locationId: { in: ids }, status: { in: [...COUNTED_REPORT_STATUSES] } },
      _max: { reportDate: true },
    }),
    db.dailyReport.groupBy({
      by: ["locationId"],
      where: { locationId: { in: ids }, status: "perlu_koreksi" },
      _count: { _all: true },
    }),
    db.finding.findMany({
      where: { locationId: { in: ids }, status: { in: [...OPEN_FINDING_STATUSES] } },
      select: { locationId: true, severity: true, status: true, dueDate: true },
    }),
    // Catatan: tenggat kendala di papan /kendala juga menimbang dueDate aksi
    // pemulihan; EWS memakai tenggat kendalanya sendiri saja — cukup untuk
    // peringatan, papannya yang jadi sumber lengkap.
    db.issue.findMany({
      where: {
        locationId: { in: ids },
        status: { in: ["terbuka", "ditangani"] },
        mergedIntoId: null,
        dueDate: { lt: today },
      },
      select: { locationId: true },
    }),
    lihatKawal ? kawalUntukLokasi(idsAktif) : Promise.resolve(null),
    lihatKawal ? getAmbangKawal() : Promise.resolve(null),
  ]);

  const lastByLoc = new Map(lastReport.map((r) => [r.locationId, r._max.reportDate]));
  const koreksiByLoc = new Map(perluKoreksi.map((r) => [r.locationId, r._count._all]));

  // Usulan WA yang belum diputus (DECISIONS 707): jumlah + tanggal tertua per lokasi.
  const usulanWa = await db.waUsulan.groupBy({
    by: ["locationId"],
    where: { locationId: { in: ids }, status: "menunggu" },
    _count: { _all: true },
    _min: { reportDate: true },
  });
  const usulanByLoc = new Map(usulanWa.map((r) => [r.locationId, r]));

  // Catatan pekerjaan di luar RAB yang menunggu dipadankan (DECISIONS 738).
  // Hanya untuk yang bisa memadankannya: tindakannya ada di halaman draft
  // adendum, dan Pelaksana tidak membuka halaman itu.
  const luarRabByLoc = new Map<string, { menunggu: number; lewat: number; tertua: Date }>();
  if (can(user.role, "rab.manage")) {
    const batas = new Date(today.getTime() - AMBANG.luarRabMenggantungHari * HARI_MS);
    const rows = await db.pekerjaanLuarRab.findMany({
      where: { locationId: { in: ids }, dibatalkanAt: null, reportItemId: null },
      select: { locationId: true, report: { select: { reportDate: true } } },
    });
    for (const r of rows) {
      const d = r.report.reportDate;
      const g = luarRabByLoc.get(r.locationId) ?? { menunggu: 0, lewat: 0, tertua: d };
      g.menunggu++;
      if (d <= batas) g.lewat++;
      if (d < g.tertua) g.tertua = d;
      luarRabByLoc.set(r.locationId, g);
    }
  }

  const warnings: EwsWarning[] = [];
  for (const loc of locations) {
    // Sebelum pagar progres: usulan yang menunggu tetap kelihatan walau progres lokasinya belum terhitung.
    const u = usulanByLoc.get(loc.id);
    if (u?._min.reportDate) {
      warnings.push(
        ...evaluasiEwsUsulanWa({
          locationName: loc.name,
          locationSlug: loc.slug,
          menunggu: u._count._all,
          tanggalTertua: jakartaDateKey(u._min.reportDate),
          umurTertuaHari: Math.max(0, selisihHari(today, u._min.reportDate)),
        }),
      );
    }

    const lr = luarRabByLoc.get(loc.id);
    if (lr) {
      warnings.push(
        ...evaluasiEwsLuarRab({
          locationName: loc.name,
          locationSlug: loc.slug,
          menunggu: lr.menunggu,
          lewatAmbang: lr.lewat,
          umurTertuaHari: Math.max(0, selisihHari(today, lr.tertua)),
        }),
      );
    }

    const p = progress.get(loc.id);
    if (!p) continue;
    const contract = loc.package.contract;
    const start = contract?.startDate ?? null;
    // Rumus kanonik akhir kontrak berlaku (DECISIONS 773).
    const endEfektif: Date | null = contract ? akhirKontrakBerlaku(contract.endDate, contract.amendments) : null;
    const last = lastByLoc.get(loc.id) ?? null;
    const temuanLoc = temuanTerbuka.filter((t) => t.locationId === loc.id);

    warnings.push(
      ...evaluasiEwsLokasi({
        locationName: loc.name,
        locationSlug: loc.slug,
        status: loc.status,
        weekNumber: p.weekNumber,
        totalWeeks: p.totalWeeks,
        deviationPct: p.deviationPct,
        realizedPct: p.realizedPct,
        hariTanpaLaporan: last ? Math.max(0, selisihHari(today, last)) : null,
        laporanPerluKoreksi: koreksiByLoc.get(loc.id) ?? 0,
        sisaHariKontrak: endEfektif ? selisihHari(endEfektif, today) : null,
        waktuTerpakaiPct:
          start && endEfektif && endEfektif > start
            ? (selisihHari(today, start) / selisihHari(endEfektif, start)) * 100
            : null,
        temuanKritisTerbuka: temuanLoc.filter((t) => t.severity === "kritis").length,
        temuanLewatTenggat: temuanLoc.filter((t) => t.dueDate !== null && t.dueDate < today).length,
        temuanDibukaKembali: temuanLoc.filter((t) => t.status === "dibuka_kembali").length,
        kendalaLewatTenggat: kendalaTelat.filter((k) => k.locationId === loc.id).length,
      }),
    );

    const k = kawalPer?.get(loc.id);
    if (k && ambangKawal) {
      warnings.push(
        ...evaluasiEwsKawal({
          locationName: loc.name,
          locationSlug: loc.slug,
          status: loc.status,
          weekNumber: p.weekNumber,
          marlinPct: p.realizedPct,
          kawalPct: k.actualPct,
          mingguKawal: k.weekNo,
          mingguIsiKawal: k.lastActualWeek,
          ambang: ambangKawal,
        }),
      );
    }
  }

  /* Adendum yang dicatat Kawal tapi belum ada di MARLIN (DECISIONS 808) – informasi. */
  if (kawalPer) {
    const perPaket = new Map<string, { nama: string; adendumMarlin: number; kawal: { lokasi: string; keterangan: string | null }[] }>();
    for (const loc of locations) {
      const k = kawalPer.get(loc.id);
      if (!k?.adendum.ada || !loc.package.contract) continue;
      const g = perPaket.get(loc.package.id) ?? {
        nama: loc.package.name,
        adendumMarlin: loc.package.contract.amendments.length,
        kawal: [],
      };
      const ket = [k.adendum.label, k.adendum.tanggal ? formatTanggal(k.adendum.tanggal) : null].filter(Boolean).join(", ");
      g.kawal.push({ lokasi: loc.name, keterangan: ket || null });
      perPaket.set(loc.package.id, g);
    }
    for (const [packageId, g] of perPaket) {
      warnings.push(
        ...evaluasiEwsAdendumKawal({ packageId, packageName: g.nama, adendumKawal: g.kawal, adendumMarlin: g.adendumMarlin }),
      );
    }
  }

  /* Fakta level paket: dokumen & milestone. */
  const packages = await db.package.findMany({
    where: { ...packageScopeWhere(user, locIds), stage: { in: ["kontrak", "pelaksanaan", "serah_terima"] } },
    select: { id: true, name: true },
  });
  if (packages.length > 0) {
    const pkgIds = packages.map((p) => p.id);
    const batasSegera = new Date(today.getTime() + AMBANG.dokKadaluarsaSegeraHari * HARI_MS);
    const [dokumen, milestoneTelat] = await Promise.all([
      db.document.findMany({
        where: { packageId: { in: pkgIds }, status: "aktif", expiryDate: { not: null, lt: batasSegera } },
        select: { packageId: true, title: true, expiryDate: true },
      }),
      db.adminMilestone.groupBy({
        by: ["packageId"],
        where: {
          packageId: { in: pkgIds },
          dueDate: { lt: today },
          status: { notIn: ["selesai", "tidak_berlaku"] },
        },
        _count: { _all: true },
      }),
    ]);
    const telatByPkg = new Map(milestoneTelat.map((m) => [m.packageId, m._count._all]));
    for (const pkg of packages) {
      const dok = dokumen.filter((d) => d.packageId === pkg.id);
      const sudah = dok.filter((d) => d.expiryDate! < today);
      const segera = dok
        .filter((d) => d.expiryDate! >= today)
        .map((d) => ({ title: d.title, hariLagi: selisihHari(d.expiryDate!, today) }))
        .sort((a, b) => a.hariLagi - b.hariLagi);
      warnings.push(
        ...evaluasiEwsPaket({
          packageId: pkg.id,
          packageName: pkg.name,
          dokSudahKadaluarsa: sudah.map((d) => ({ title: d.title })),
          dokSegeraKadaluarsa: segera,
          milestoneTerlambat: telatByPkg.get(pkg.id) ?? 0,
        }),
      );
    }
  }

  /*
   * Surat yang menunggu jawaban dan lewat tenggat (DECISIONS 432). Dihitung
   * lintas paket dalam scope user — surat bisa saja belum menempel ke lokasi
   * tertentu, jadi ia tidak ikut jalur per-lokasi di atas.
   */
  const suratTelat = await db.letter.findMany({
    where: {
      orgId: user.orgId,
      needsReply: true,
      status: { in: ["baru", "perlu_jawaban"] },
      replyDueDate: { lt: today },
      ...(locIds ? { OR: [{ packageId: null }, { package: { locations: { some: { id: { in: locIds } } } } }] } : {}),
    },
    select: {
      id: true,
      packageId: true,
      agendaNo: true,
      agendaYear: true,
      subject: true,
      party: true,
      partyName: true,
      replyDueDate: true,
    },
    orderBy: { replyDueDate: "asc" },
    take: 50,
  });
  for (const s of suratTelat) {
    warnings.push(
      ...evaluasiEwsSurat({
        letterId: s.id,
        packageId: s.packageId,
        agenda: `${s.agendaNo}/${s.agendaYear}`,
        subject: s.subject,
        pihak: s.partyName || PIHAK_LABEL[s.party],
        telatHari: selisihHari(today, s.replyDueDate!),
      }),
    );
  }

  return urutkanWarning(warnings);
}
