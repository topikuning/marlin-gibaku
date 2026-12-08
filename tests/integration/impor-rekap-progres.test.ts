// PRATINJAU PROGRES impor rekap harian (DECISIONS 815) – terhadap DATABASE ASLI.
//
// Permintaan user 2026-12-08: *"aku butuh kamu memberikan preview ketika data
// itu diimplementasi bobot/progressnya jadi berapa"*.
//
// Rekonsiliasi (CALCULATION_INTEGRITY_PROTOCOL): angka "sekarang" di pratinjau
// = progres resmi `getLocationProgress` sebelum impor, dan angka "sesudah" =
// progres resmi setelah impor benar-benar disimpan.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";

process.env.APP_ENV ??= "test";
process.env.SESSION_SECRET ??= "test-secret-0123456789abcdef-0123456789abcdef";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Map(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth/session", () => ({ requestIp: async () => null }));

const { db } = await import("@/lib/db");
const { pratinjauImporRekap, terapkanImporRekap } = await import("@/lib/daily-report/rekap-matriks/impor");
const { masukanRencana } = await import("@/lib/daily-report/rekap-matriks/masukan");
const { susunRencana } = await import("@/lib/daily-report/rekap-matriks/rencana");
const { pratinjauProgres } = await import("@/lib/daily-report/rekap-matriks/progres");
const { getLocationProgress } = await import("@/lib/progress");
const { izinImpor } = await import("@/lib/daily-report/rekap-matriks/izin");

const suffix = `irp${Date.now().toString(36)}`;
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);
const SM = izinImpor("site_manager");
let orgId = "";
let userId = "";

/*
 * RAB aktif (harga satuan Rp100.000), grand total Rp28 juta:
 *   A PEKERJAAN A (Rp18 jt): A#1 Galian 100 m3 (10 jt) · A#2 Beton 50 m3 (5 jt)
 *                            A#3 Bekisting – GRUP tanpa rincian, 20 m2 (2 jt, tidak berbobot)
 *                            A#4 Mobilisasi – volume 0 tapi bernilai 1 jt (prestasi 0, PROJECT.md §3)
 *   B PEKERJAAN B (Rp10 jt): B#1 Pagar 100 m (10 jt)
 * Laporan:
 *   28 Okt FINAL    – B#1 25                     → 25% × 10 jt = 2,5 jt
 *   29 Okt DRAFT    – A#1 4                      → tidak terhitung
 *   30 Okt DIKIRIM  – A#2 5 · A#4 2              → 10% × 5 jt = 0,5 jt · A#4 = 0
 *   31 Okt DIKIRIM  – A#1 3 (baris draft adendum) → tidak terhitung
 * Progres resmi sekarang = 3,0 jt / 28 jt = 10,714…%.
 */
async function siapkan() {
  const pkg = await db.package.create({ data: { orgId, name: `Paket ${suffix}` } });
  const loc = await db.location.create({
    data: { packageId: pkg.id, name: "Lokasi Progres", slug: `lok-${suffix}`, village: "Desa", regency: "Kab", province: "Prov", isActive: true },
  });
  const rev = await db.rabRevision.create({ data: { locationId: loc.id, revisionNo: 1, source: "hps_awal", status: "aktif", totalValue: 28_000_000n } });
  const node: Record<string, string> = {};
  const buat = async (
    lineageKey: string,
    kind: "kategori" | "grup" | "item",
    name: string,
    sortOrder: number,
    o: { unit?: string; volume?: number; amount: bigint },
  ) => {
    const parent = lineageKey.includes("#") ? node[lineageKey.split("#")[0]!]! : null;
    const x = await db.rabNode.create({
      data: {
        revisionId: rev.id,
        parentId: parent,
        kind,
        code: lineageKey.split("#").pop()!,
        name,
        unit: o.unit ?? null,
        volume: o.volume ?? null,
        unitPrice: o.unit ? 100_000 : null,
        amount: o.amount,
        lineageKey,
        sortOrder,
      },
    });
    node[lineageKey] = x.id;
  };
  await buat("A", "kategori", "PEKERJAAN A", 0, { amount: 18_000_000n });
  await buat("A#1", "item", "Galian", 1, { unit: "m3", volume: 100, amount: 10_000_000n });
  await buat("A#2", "item", "Beton", 2, { unit: "m3", volume: 50, amount: 5_000_000n });
  await buat("A#3", "grup", "Bekisting", 3, { unit: "m2", volume: 20, amount: 2_000_000n });
  await buat("A#4", "item", "Mobilisasi", 4, { unit: "ls", volume: 0, amount: 1_000_000n });
  await buat("B", "kategori", "PEKERJAAN B", 5, { amount: 10_000_000n });
  await buat("B#1", "item", "Pagar", 6, { unit: "m", volume: 100, amount: 10_000_000n });

  const lapor = async (t: string, status: "final" | "dikirim" | "draft", isi: [string, number, "aktif" | "draft_adendum"][]) => {
    const r = await db.dailyReport.create({ data: { locationId: loc.id, reportDate: D(t), status, createdById: userId, weather: "cerah" } });
    for (const [k, v, basis] of isi) {
      await db.dailyReportItem.create({
        data: { reportId: r.id, rabNodeId: node[k]!, lineageKey: k, basis, volumeDone: v, valueDone: BigInt(v * 100_000) },
      });
    }
  };
  await lapor("2026-10-28", "final", [["B#1", 25, "aktif"]]);
  await lapor("2026-10-29", "draft", [["A#1", 4, "aktif"]]);
  await lapor("2026-10-30", "dikirim", [["A#2", 5, "aktif"], ["A#4", 2, "aktif"]]);
  await lapor("2026-10-31", "dikirim", [["A#1", 3, "draft_adendum"]]);
  return loc.id;
}

/** Kolom O..S = 28 Okt .. 1 Nov. */
async function berkas(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("REKAP HARIAN");
  ws.getCell("C19").value = "NO";
  ws.getCell("D19").value = "Uraian Pekerjaan";
  ws.getCell("H19").value = "Sat";
  ws.getCell("I19").value = "Volume Kontrak";
  const kol: Record<string, number> = { "2026-10-28": 15, "2026-10-29": 16, "2026-10-30": 17, "2026-10-31": 18, "2026-11-01": 19 };
  for (const [t, c] of Object.entries(kol)) ws.getRow(19).getCell(c).value = D(t);
  const isi: { nama: string; sat: string | null; sel?: Record<string, number> }[] = [
    { nama: "PEKERJAAN A", sat: null },
    // 29 Okt draft 4→6 (tidak terhitung) · 31 Okt draft adendum 3 → baris kontrak (terhitung) · 1 Nov laporan baru 10
    { nama: "Galian", sat: "m3", sel: { "2026-10-29": 6, "2026-10-31": 3, "2026-11-01": 10 } },
    // 30 Okt dikirim 5→8
    { nama: "Beton", sat: "m3", sel: { "2026-10-30": 8 } },
    // grup tanpa bobot: volumenya tercatat, progres tidak bergerak
    { nama: "Bekisting", sat: "m2", sel: { "2026-10-30": 4 } },
    { nama: "PEKERJAAN B", sat: null },
    { nama: "Pagar", sat: "m", sel: { "2026-10-28": 25 } },
  ];
  isi.forEach((x, i) => {
    const r = 21 + i;
    ws.getCell(`E${r}`).value = x.nama;
    if (x.sat) ws.getCell(`H${r}`).value = x.sat;
    for (const [t, v] of Object.entries(x.sel ?? {})) ws.getRow(r).getCell(kol[t]!).value = v;
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

beforeAll(async () => {
  const org = await db.organization.create({ data: { name: `Org ${suffix}`, slug: `o-${suffix}` } });
  orgId = org.id;
  userId = (await db.user.create({ data: { orgId, username: `sm-${suffix}`, fullName: "SM Uji", role: "site_manager", passwordHash: "x" } })).id;
});

afterAll(async () => {
  await db.$executeRawUnsafe(
    `TRUNCATE TABLE audit_logs, photos, pekerjaan_luar_rab, daily_report_status_history, daily_report_items, daily_reports, rab_nodes, rab_revisions, locations, packages, users, organizations RESTART IDENTITY CASCADE`,
  );
  await db.$disconnect();
});

describe("pratinjau progres = progres resmi, sebelum DAN sesudah disimpan", () => {
  it("rekonsiliasi lengkap", async () => {
    const locationId = await siapkan();

    // Progres resmi sekarang: 3,0 jt / 28 jt. Item bervolume 0 (A#4) TIDAK
    // terbaca 100% (SQL dulu membacanya 100% karena LEAST mengabaikan NULL).
    const resmiAwal = await getLocationProgress(locationId);
    expect(resmiAwal.grandTotal).toBe(28_000_000n);
    expect(resmiAwal.realizedValue).toBe(3_000_000n);
    expect(resmiAwal.realizedPct).toBeCloseTo((3 / 28) * 100, 10);

    const buf = await berkas();
    const bahan = await pratinjauImporRekap(locationId, buf, SM);
    expect(bahan.progres.item["A#3"]).toBeUndefined(); // grup: tidak berbobot
    expect(bahan.progres.item["A#1"]).toMatchObject({ volK: 100, volTerhitung: 0 });
    expect(bahan.progres.item["B#1"]).toMatchObject({ volK: 100, volTerhitung: 25 });
    expect(bahan.progres.item["B#1"]!.bobot).toBeCloseTo((10 / 28) * 100, 10);
    expect(bahan.progres.rencanaPct).toBeNull(); // belum ada kurva-S aktif

    const pilihan = { mode: "tambah" as const, tujuan: {}, pilihan: {} };
    const rencana = susunRencana(masukanRencana(bahan, pilihan));
    expect(rencana.item.every((i) => i.bentrok.length === 0)).toBe(true);
    const p = pratinjauProgres(rencana, bahan);

    // SEBELUM = progres resmi sekarang.
    expect(p.sebelumPct).toBeCloseTo(resmiAwal.realizedPct, 9);
    // SESUDAH (manual): A#1 0→13 (31 Okt 3 + 1 Nov 10) = 13% × 10 jt = 1,3 jt;
    // A#2 5→8 = 16% × 5 jt = 0,8 jt; B#1 2,5 jt → 4,6 jt / 28 jt.
    expect(p.sesudahPct).toBeCloseTo((4.6 / 28) * 100, 9);
    expect(p.item["A#1"]).toMatchObject({ volSebelum: 0, volSesudah: 13, prestasiSebelum: 0, prestasiSesudah: 13 });
    expect(p.item["A#2"]).toMatchObject({ volSebelum: 5, volSesudah: 8, prestasiSesudah: 16 });
    expect(p.belumTerhitung).toEqual(["2026-10-29"]);
    expect(p.tanpaBobot).toEqual(["A#3"]);

    const hasil = await terapkanImporRekap({ locationId, buf, userId, izin: SM, pilihan, sidik: rencana.sidik });
    expect(hasil.laporanBaruTetapDraft).toEqual([]);

    // SESUDAH = progres resmi setelah disimpan, dan layar hasil memakai angka resmi itu.
    const resmiAkhir = await getLocationProgress(locationId);
    expect(resmiAkhir.realizedValue).toBe(4_600_000n);
    expect(p.sesudahPct).toBeCloseTo(resmiAkhir.realizedPct, 9);
    expect(hasil.progres.sebelumPct).toBeCloseTo(resmiAwal.realizedPct, 12);
    expect(hasil.progres.sesudahPct).toBeCloseTo(resmiAkhir.realizedPct, 12);

    // Pratinjau ulang sesudah disimpan: sudah sama, tidak ada yang berubah lagi.
    const ulang = await pratinjauImporRekap(locationId, buf, SM);
    const p2 = pratinjauProgres(susunRencana(masukanRencana(ulang, pilihan)), ulang);
    expect(p2.sebelumPct).toBeCloseTo(resmiAkhir.realizedPct, 9);
    expect(p2.selisihPct).toBeCloseTo(0, 9);
  });
});
