import "server-only";
import { db } from "@/lib/db";
import {
  cocokkanLokasi,
  kunciWilayah,
  LABEL_BASIS,
  usulanKawalUntukLokasi,
  type BarisCocok,
  type BasisOtomatis,
  type Kandidat,
  type UsulanBaris,
} from "./cocok";
import type { PersonelKawal } from "./parser";
import { PERAN_PENGAWAS, PETA_PERAN_KAWAL, type PeranPengawas } from "./peran";
import { personelDariSnapshot } from "./personel-data";
import type { SaranaKawalTampil } from "./sarana-cocok";
import { lokasiUntukCocok } from "./sinkron";

/**
 * Bacaan layar sinkron & pencocokan Kawal (DECISIONS 690). Tidak ada angka
 * progres di sini – itu tahap 3.
 */

export type RingkasSinkron = {
  terakhir: {
    startedAt: Date;
    finishedAt: Date | null;
    outcome: string;
    trigger: string;
    rowCount: number | null;
    matchedCount: number | null;
    queueCount: number | null;
    discardedCount: number | null;
    error: string | null;
    catatan: string | null;
  } | null;
  /** Waktu tarikan terakhir yang BERHASIL (isinya berubah atau tidak). */
  berhasilTerakhir: Date | null;
  /** Waktu snapshot terakhir disimpan. */
  snapshotTerakhir: Date | null;
};

export async function ringkasSinkronKawal(): Promise<RingkasSinkron> {
  const [terakhir, berhasil, snap] = await Promise.all([
    db.kawalSyncRun.findFirst({
      orderBy: { startedAt: "desc" },
      select: {
        startedAt: true,
        finishedAt: true,
        outcome: true,
        trigger: true,
        rowCount: true,
        matchedCount: true,
        queueCount: true,
        discardedCount: true,
        error: true,
        catatan: true,
      },
    }),
    db.kawalSyncRun.findFirst({
      where: { outcome: { in: ["berhasil", "tidak_berubah"] } },
      orderBy: { startedAt: "desc" },
      select: { finishedAt: true },
    }),
    db.kawalSnapshot.findFirst({ orderBy: { capturedAt: "desc" }, select: { capturedAt: true } }),
  ]);
  return {
    terakhir,
    berhasilTerakhir: berhasil?.finishedAt ?? null,
    snapshotTerakhir: snap?.capturedAt ?? null,
  };
}

export type BarisKawalTampil = {
  kawalId: number;
  namaKnmp: string;
  desa: string | null;
  kecamatan: string | null;
  kabupaten: string;
  provinsi: string | null;
  noKontrak: string | null;
};

export type LokasiPilihan = {
  id: string;
  slug: string;
  nama: string;
  desa: string;
  kabupaten: string;
  paket: string;
};

export type KandidatTampil = Kandidat & { lokasi: LokasiPilihan };

export type DataPencocokan = {
  snapshotAt: Date | null;
  antrean: { baris: BarisKawalTampil; kandidat: KandidatTampil[] }[];
  berpasangan: {
    baris: BarisKawalTampil;
    lokasi: LokasiPilihan;
    status: "otomatis" | "dikonfirmasi";
    basis: string | null;
  }[];
  bukanMarlin: BarisKawalTampil[];
  /** Lokasi MARLIN organisasi ini yang belum punya pasangan – pilihan di Combobox. */
  lokasiBebas: LokasiPilihan[];
  /**
   * Arah sebaliknya (DECISIONS 818): baris Kawal yang belum berpasangan dan
   * belum ditandai bukan MARLIN, dari daftar baris terbaru + snapshot. Null bila
   * tidak diminta (tab lain) – daftarnya bisa seribu baris.
   */
  pilihKawal: {
    /** Daftar baris terbaru sudah pernah terisi – kosong berarti belum ada sinkron sejak 818. */
    daftarAda: boolean;
    baris: BarisKawalTampil[];
    perLokasi: { lokasi: LokasiPilihan; usulan: UsulanBaris[]; sekabupaten: number[] }[];
  } | null;
};

const PILIH_BARIS = {
  kawalId: true,
  namaKnmp: true,
  desa: true,
  kecamatan: true,
  kabupaten: true,
  provinsi: true,
  noKontrak: true,
  latitude: true,
  longitude: true,
} as const;

/**
 * Semua yang dibutuhkan layar pencocokan. Antrean DIHITUNG ULANG dari
 * snapshot terakhir terhadap pasangan saat ini – begitu satu baris
 * dipasangkan, kandidat baris lain langsung menyesuaikan tanpa menunggu
 * sinkron berikutnya.
 */
export async function dataPencocokanKawal(
  orgId: string,
  opsi: { pilihKawal?: boolean } = {},
): Promise<DataPencocokan> {
  const snap = await db.kawalSnapshot.findFirst({
    orderBy: { capturedAt: "desc" },
    select: { capturedAt: true, lokasi: { select: PILIH_BARIS, orderBy: { kawalId: "asc" } } },
  });
  const [peta, semuaLokasi, lokasiOrg, daftarTerbaru] = await Promise.all([
    db.kawalLocationMap.findMany({ select: { kawalId: true, locationId: true, status: true, basis: true } }),
    lokasiUntukCocok(),
    db.location.findMany({
      where: { package: { orgId } },
      select: { id: true, slug: true, name: true, village: true, regency: true, package: { select: { name: true } } },
      orderBy: [{ package: { name: "asc" } }, { name: "asc" }],
    }),
    opsi.pilihKawal
      ? db.kawalLatestRow.findMany({
          select: {
            kawalId: true,
            namaKnmp: true,
            desa: true,
            kecamatan: true,
            kabupaten: true,
            provinsi: true,
            latitude: true,
            longitude: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const pilihan = new Map<string, LokasiPilihan>(
    lokasiOrg.map((l) => [
      l.id,
      { id: l.id, slug: l.slug, nama: l.name, desa: l.village, kabupaten: l.regency, paket: l.package.name },
    ]),
  );
  const barisSnap = snap?.lokasi ?? [];
  const tampil = (b: (typeof barisSnap)[number]): BarisKawalTampil => ({
    kawalId: b.kawalId,
    namaKnmp: b.namaKnmp,
    desa: b.desa,
    kecamatan: b.kecamatan,
    kabupaten: b.kabupaten,
    provinsi: b.provinsi,
    noKontrak: b.noKontrak,
  });

  const keputusan = cocokkanLokasi(
    barisSnap.map((b) => ({
      kawalId: b.kawalId,
      namaKnmp: b.namaKnmp,
      desa: b.desa,
      kabupaten: b.kabupaten,
      noKontrak: b.noKontrak,
      latitude: b.latitude == null ? null : Number(b.latitude),
      longitude: b.longitude == null ? null : Number(b.longitude),
    })),
    semuaLokasi,
    peta,
  );
  const perKawal = new Map(barisSnap.map((b) => [b.kawalId, b]));
  const antrean: DataPencocokan["antrean"] = [];
  for (const k of keputusan) {
    if (k.jenis !== "antre") continue;
    antrean.push({
      baris: tampil(perKawal.get(k.kawalId)!),
      kandidat: k.kandidat.flatMap((c) => {
        const lokasi = pilihan.get(c.locationId);
        return lokasi ? [{ ...c, lokasi }] : [];
      }),
    });
  }

  // Baris yang berpasangan / bukan MARLIN bisa saja tidak ada di snapshot
  // terakhir (baris "bukan MARLIN" memang tidak disimpan lagi): namanya
  // diambil dari snapshot terbaru yang memuatnya.
  // Pasangan manual atas baris yang belum pernah masuk snapshot (DECISIONS
  // 818) baru punya nama di daftar baris terbaru sampai sinkron berikutnya.
  for (const d of daftarTerbaru) {
    if (!perKawal.has(d.kawalId)) perKawal.set(d.kawalId, { ...d, noKontrak: null });
  }
  const kurang = peta.map((p) => p.kawalId).filter((id) => !perKawal.has(id));
  if (kurang.length) {
    const lama = await db.kawalLocationSnapshot.findMany({
      where: { kawalId: { in: kurang } },
      orderBy: { snapshot: { capturedAt: "desc" } },
      distinct: ["kawalId"],
      select: PILIH_BARIS,
    });
    for (const b of lama) perKawal.set(b.kawalId, b);
  }

  const berpasangan: DataPencocokan["berpasangan"] = [];
  const bukanMarlin: BarisKawalTampil[] = [];
  const terpakai = new Set<string>();
  for (const p of peta) {
    if (p.locationId) terpakai.add(p.locationId);
    const b = perKawal.get(p.kawalId);
    if (!b) continue;
    if (p.status === "bukan_marlin") {
      bukanMarlin.push(tampil(b));
      continue;
    }
    const lokasi = p.locationId ? pilihan.get(p.locationId) : undefined;
    if (!lokasi) continue;
    berpasangan.push({
      baris: tampil(b),
      lokasi,
      status: p.status === "dikonfirmasi" ? "dikonfirmasi" : "otomatis",
      basis: p.basis && p.basis in LABEL_BASIS ? LABEL_BASIS[p.basis as BasisOtomatis] : null,
    });
  }
  berpasangan.sort(
    (a, b) => a.lokasi.paket.localeCompare(b.lokasi.paket) || a.lokasi.nama.localeCompare(b.lokasi.nama),
  );
  bukanMarlin.sort((a, b) => a.namaKnmp.localeCompare(b.namaKnmp));
  const lokasiBebas = [...pilihan.values()].filter((l) => !terpakai.has(l.id));

  return {
    snapshotAt: snap?.capturedAt ?? null,
    antrean,
    berpasangan,
    bukanMarlin,
    lokasiBebas,
    pilihKawal: opsi.pilihKawal
      ? pilihKawalUntuk(lokasiBebas, semuaLokasi, [...barisSnap, ...daftarTerbaru], new Set(peta.map((p) => p.kawalId)), daftarTerbaru.length > 0)
      : null,
  };
}

type BarisMentah = {
  kawalId: number;
  namaKnmp: string;
  desa: string | null;
  kecamatan: string | null;
  kabupaten: string;
  provinsi: string | null;
  latitude: { toString(): string } | null;
  longitude: { toString(): string } | null;
};

/**
 * Bahan "Pasangkan" dari sisi lokasi MARLIN (DECISIONS 818): baris Kawal yang
 * masih lepas (tidak berpasangan, tidak ditandai bukan MARLIN), usulan teratas
 * per lokasi, dan baris sekabupaten sebagai urutan berikutnya.
 */
function pilihKawalUntuk(
  lokasiBebas: LokasiPilihan[],
  semuaLokasi: Awaited<ReturnType<typeof lokasiUntukCocok>>,
  sumber: BarisMentah[],
  sudahDiputuskan: Set<number>,
  daftarAda: boolean,
): NonNullable<DataPencocokan["pilihKawal"]> {
  const lepas = new Map<number, BarisMentah>();
  for (const b of sumber) if (!sudahDiputuskan.has(b.kawalId) && !lepas.has(b.kawalId)) lepas.set(b.kawalId, b);
  const baris = [...lepas.values()].sort(
    (a, b) =>
      (a.provinsi ?? "").localeCompare(b.provinsi ?? "") ||
      a.kabupaten.localeCompare(b.kabupaten) ||
      a.namaKnmp.localeCompare(b.namaKnmp) ||
      a.kawalId - b.kawalId,
  );
  const cocok: BarisCocok[] = baris.map((b) => ({
    kawalId: b.kawalId,
    namaKnmp: b.namaKnmp,
    desa: b.desa,
    kabupaten: b.kabupaten,
    noKontrak: null,
    latitude: b.latitude == null ? null : Number(b.latitude),
    longitude: b.longitude == null ? null : Number(b.longitude),
  }));
  const kunciKab = baris.map((b) => kunciWilayah(b.kabupaten));
  const cocokPerId = new Map(semuaLokasi.map((l) => [l.id, l]));
  return {
    daftarAda,
    baris: baris.map((b) => ({
      kawalId: b.kawalId,
      namaKnmp: b.namaKnmp,
      desa: b.desa,
      kecamatan: b.kecamatan,
      kabupaten: b.kabupaten,
      provinsi: b.provinsi,
      noKontrak: null,
    })),
    perLokasi: lokasiBebas.map((lokasi) => {
      const l = cocokPerId.get(lokasi.id);
      const kab = kunciWilayah(lokasi.kabupaten);
      return {
        lokasi,
        usulan: l ? usulanKawalUntukLokasi(l, cocok) : [],
        sekabupaten: kab ? baris.filter((_, i) => kunciKab[i] === kab).map((b) => b.kawalId) : [],
      };
    }),
  };
}

/* ── Perbandingan progres (tahap 3, DECISIONS 691) ───────────────────────── */

export type KawalLokasiTerbaru = {
  kawalId: number;
  namaKnmp: string;
  /** Waktu snapshot yang memuat baris ini – kapan angkanya terakhir BERUBAH di Kawal. */
  snapshotAt: Date;
  noKontrak: string | null;
  noSpmk: string | null;
  mulai: Date | null;
  selesai: Date | null;
  nilaiLokasi: bigint | null;
  actualPct: number | null;
  pelaksanaPct: number | null;
  targetPct: number | null;
  /** `deviasi` Kawal apa adanya – tidak dihitung ulang di MARLIN. */
  deviasiPct: number | null;
  /** `realisasi_pengawas` / `realisasi_pelaksana` – maknanya belum terbukti (DECISIONS 693). */
  realisasiPengawasPct: number | null;
  realisasiPelaksanaPct: number | null;
  weekNo: number | null;
  maxWeeks: number | null;
  lastActualWeek: number | null;
  remarkKondisiUmum: string | null;
  remarkHambatan: string | null;
  remarkSaranInstruksi: string | null;
  sarana: SaranaKawalTampil[];
  /** Null = snapshot sebelum DECISIONS 808 (personel belum diambil). Tanpa nomor WA. */
  personel: PersonelKawal | null;
  /** `ada` null = snapshot sebelum 808. */
  adendum: { ada: boolean | null; label: string | null; tanggal: Date | null };
  /** `kurva_kontrak_kumulatif` – rujukan, tidak masuk calculation layer. */
  kurvaKontrakKumulatif: (number | null)[];
  kurvaRencanaKumulatif: (number | null)[];
};

/** Deret kurva dari Json snapshot; selain angka → null, kunci tak ada → []. */
function deretKurva(kurva: unknown, kunci: string): (number | null)[] {
  const k = (kurva ?? {}) as Record<string, unknown>;
  const v = k[kunci];
  return Array.isArray(v) ? v.map((x) => (typeof x === "number" && Number.isFinite(x) ? x : null)) : [];
}

const angkaAtauNull = (v: { toString(): string } | null) => (v == null ? null : Number(v.toString()));

/**
 * Data Kawal TERBARU untuk lokasi MARLIN yang sudah berpasangan (otomatis
 * atau dikonfirmasi). Lokasi tanpa pasangan tidak ada di peta hasilnya.
 * Pemanggil WAJIB sudah menyaring `locationIds` ke lokasi yang boleh dilihat.
 */
export async function kawalUntukLokasi(locationIds: string[]): Promise<Map<string, KawalLokasiTerbaru>> {
  const hasil = new Map<string, KawalLokasiTerbaru>();
  if (locationIds.length === 0) return hasil;
  const peta = await pasanganBerlaku(locationIds);
  if (peta.length === 0) return hasil;
  const baris = await db.kawalLocationSnapshot.findMany({
    where: { kawalId: { in: peta.map((p) => p.kawalId) } },
    orderBy: { snapshot: { capturedAt: "desc" } },
    distinct: ["kawalId"],
    select: {
      kawalId: true,
      namaKnmp: true,
      noKontrak: true,
      noSpmk: true,
      mulai: true,
      selesai: true,
      nilaiLokasi: true,
      actualPct: true,
      pelaksanaPct: true,
      targetPct: true,
      deviasiPct: true,
      realisasiPengawasPct: true,
      realisasiPelaksanaPct: true,
      weekNo: true,
      maxWeeks: true,
      lastActualWeek: true,
      remarkKondisiUmum: true,
      remarkHambatan: true,
      remarkSaranInstruksi: true,
      kurva: true,
      labelAdendum: true,
      tglAdendum: true,
      ...PILIH_PERSONEL_SNAPSHOT,
      snapshot: { select: { capturedAt: true } },
      sarana: {
        select: { nama: true, jenis: true, bobot: true, progresPct: true, kawalItemId: true },
        orderBy: { kawalItemId: "asc" },
      },
    },
  });
  const perKawal = new Map(baris.map((b) => [b.kawalId, b]));
  for (const p of peta) {
    const b = perKawal.get(p.kawalId);
    if (!b || !p.locationId) continue;
    hasil.set(p.locationId, {
      kawalId: b.kawalId,
      namaKnmp: b.namaKnmp,
      snapshotAt: b.snapshot.capturedAt,
      noKontrak: b.noKontrak,
      noSpmk: b.noSpmk,
      mulai: b.mulai,
      selesai: b.selesai,
      nilaiLokasi: b.nilaiLokasi,
      actualPct: angkaAtauNull(b.actualPct),
      pelaksanaPct: angkaAtauNull(b.pelaksanaPct),
      targetPct: angkaAtauNull(b.targetPct),
      deviasiPct: angkaAtauNull(b.deviasiPct),
      realisasiPengawasPct: angkaAtauNull(b.realisasiPengawasPct),
      realisasiPelaksanaPct: angkaAtauNull(b.realisasiPelaksanaPct),
      weekNo: b.weekNo,
      maxWeeks: b.maxWeeks,
      lastActualWeek: b.lastActualWeek,
      remarkKondisiUmum: b.remarkKondisiUmum,
      remarkHambatan: b.remarkHambatan,
      remarkSaranInstruksi: b.remarkSaranInstruksi,
      personel: personelDariSnapshot(b),
      adendum: { ada: b.adaAdendum, label: b.labelAdendum, tanggal: b.tglAdendum },
      kurvaKontrakKumulatif: deretKurva(b.kurva, "kontrakKumulatif"),
      kurvaRencanaKumulatif: deretKurva(b.kurva, "rencanaKumulatif"),
      sarana: b.sarana.map((s) => ({
        kawalItemId: s.kawalItemId,
        nama: s.nama,
        jenis: s.jenis,
        bobot: angkaAtauNull(s.bobot),
        progresPct: angkaAtauNull(s.progresPct),
      })),
    });
  }
  return hasil;
}

/** Pasangan lokasi MARLIN ↔ Kawal yang berlaku – SATU saringan untuk semua bacaan angka. */
function pasanganBerlaku(locationIds: string[]) {
  return db.kawalLocationMap.findMany({
    where: { locationId: { in: locationIds }, status: { in: ["otomatis", "dikonfirmasi"] } },
    select: { kawalId: true, locationId: true },
  });
}

export type AngkaKawalLokasi = {
  /** `progres_final` (Actual pengawas) apa adanya; null = Kawal tidak mengirim angka. */
  pct: number | null;
  /** `current_week`. */
  minggu: number | null;
  /** Kapan angka lokasi ini terakhir berubah di Kawal. */
  berubah: Date;
};

/**
 * Versi ringan `kawalUntukLokasi`: hanya progres pengawas, minggu, dan
 * tanggalnya – bahan progres Kawal per paket (DECISIONS 817) untuk banyak
 * lokasi sekaligus tanpa membawa sarana & personel. Saringan pasangan dan
 * "snapshot terbaru" sama persis dengan `kawalUntukLokasi`, jadi angkanya sama
 * dengan yang tampil per lokasi. Pemanggil WAJIB sudah menyaring `locationIds`.
 */
export async function angkaKawalLokasi(locationIds: string[]): Promise<Map<string, AngkaKawalLokasi>> {
  const hasil = new Map<string, AngkaKawalLokasi>();
  if (locationIds.length === 0) return hasil;
  const peta = await pasanganBerlaku(locationIds);
  if (peta.length === 0) return hasil;
  const baris = await db.kawalLocationSnapshot.findMany({
    where: { kawalId: { in: peta.map((p) => p.kawalId) } },
    orderBy: { snapshot: { capturedAt: "desc" } },
    distinct: ["kawalId"],
    select: { kawalId: true, actualPct: true, weekNo: true, snapshot: { select: { capturedAt: true } } },
  });
  const perKawal = new Map(baris.map((b) => [b.kawalId, b]));
  for (const p of peta) {
    const b = perKawal.get(p.kawalId);
    if (!b || !p.locationId) continue;
    hasil.set(p.locationId, { pct: angkaAtauNull(b.actualPct), minggu: b.weekNo, berubah: b.snapshot.capturedAt });
  }
  return hasil;
}

/** Kolom personel snapshot – sama dengan yang dibaca `personelDariSnapshot`. */
const PILIH_PERSONEL_SNAPSHOT = {
  adaAdendum: true,
  ppkUserId: true,
  ppkNama: true,
  ppkJabatan: true,
  wakilSahUserId: true,
  wakilSahNama: true,
  wakilSahKeterangan: true,
  pengawasPusatUserId: true,
  pengawasPusatNama: true,
  pengawasPusatKeterangan: true,
  pengawasWilayahUserId: true,
  pengawasWilayahNama: true,
  pengawasWilayahKeterangan: true,
  pengawasUserId: true,
  pengawasNama: true,
  pengawasKeterangan: true,
  picWilayahUserId: true,
  picWilayahNama: true,
  picWilayahLabel: true,
  direkturUserId: true,
  direkturNama: true,
  pengawasanMentah: true,
} as const;

export type KontakPengawasTampil = {
  peran: PeranPengawas;
  label: string;
  nama: string | null;
  keterangan: string | null;
  /** `62…` – untuk tautan wa.me dan jalur kontak yang sudah ada. */
  waNumber: string | null;
  dilihatTerakhir: Date;
};

/**
 * Kontak WA pengawas (TL, COTL, Pengawas Lapangan) menurut Kawal untuk SATU
 * lokasi (DECISIONS 808). Data pribadi: pemanggil WAJIB sudah memastikan
 * `kawal.view` DAN akses lokasi itu. Tidak dipakai paparan publik atau ekspor.
 */
export async function kontakPengawasUntukLokasi(locationId: string): Promise<KontakPengawasTampil[]> {
  const rows = await db.kontakPengawasKawal.findMany({
    where: { locationId },
    select: { peran: true, nama: true, keterangan: true, waNumber: true, dilihatTerakhir: true },
  });
  const urut = new Map<string, number>(PERAN_PENGAWAS.map((p, i) => [p, i]));
  return rows
    .filter((r): r is typeof r & { peran: PeranPengawas } => urut.has(r.peran))
    .sort((a, b) => urut.get(a.peran)! - urut.get(b.peran)!)
    .map((r) => ({ ...r, label: PETA_PERAN_KAWAL[r.peran].label }));
}

/**
 * Kurva realisasi pengawas Kawal TERBARU per lokasi MARLIN yang berpasangan,
 * beserta tanggal mulai penyedianya – pembanding progres laporan konsultan
 * (DECISIONS 724). Pemanggil WAJIB sudah menyaring `locationIds`.
 */
export async function kurvaRealisasiKawal(
  locationIds: string[],
): Promise<Map<string, { mulai: Date | null; realisasiKumulatif: (number | null)[]; snapshotAt: Date }>> {
  const hasil = new Map<string, { mulai: Date | null; realisasiKumulatif: (number | null)[]; snapshotAt: Date }>();
  if (locationIds.length === 0) return hasil;
  const peta = await db.kawalLocationMap.findMany({
    where: { locationId: { in: locationIds }, status: { in: ["otomatis", "dikonfirmasi"] } },
    select: { kawalId: true, locationId: true },
  });
  if (peta.length === 0) return hasil;
  const baris = await db.kawalLocationSnapshot.findMany({
    where: { kawalId: { in: peta.map((p) => p.kawalId) } },
    orderBy: { snapshot: { capturedAt: "desc" } },
    distinct: ["kawalId"],
    select: { kawalId: true, mulai: true, kurva: true, snapshot: { select: { capturedAt: true } } },
  });
  const perKawal = new Map(baris.map((b) => [b.kawalId, b]));
  for (const p of peta) {
    const b = perKawal.get(p.kawalId);
    if (!b || !p.locationId) continue;
    const k = (b.kurva ?? {}) as Record<string, unknown>;
    const deret = Array.isArray(k.realisasiKumulatif)
      ? k.realisasiKumulatif.map((v) => (typeof v === "number" && Number.isFinite(v) ? v : null))
      : [];
    hasil.set(p.locationId, { mulai: b.mulai, realisasiKumulatif: deret, snapshotAt: b.snapshot.capturedAt });
  }
  return hasil;
}
