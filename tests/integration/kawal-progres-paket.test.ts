// PROGRES KAWAL PER PAKET (DECISIONS 817).
//
// Permintaan user 2026-12-09: progres agregat paket berdasar Kawal KNMP,
// ditimbang RAB aktif (bobot yang sama dengan progres agregat MARLIN). Yang
// dijaga di sini, di atas basis data sungguhan:
//  - angka Kawal yang dipakai = snapshot TERBARU, pasangan otomatis/dikonfirmasi;
//  - lokasi yang dicabut adendum tidak ikut sama sekali (populasi = progres agregat);
//  - lokasi tanpa pasangan / tanpa RAB aktif keluar dan dihitung;
//  - MARLIN di sebelahnya dari lokasi yang sama, dari calculation layer.
//
// Fixture (dihitung tangan):
//   L1 RAB 100 jt, MARLIN 40 vol × 1 jt = 40 jt (40%), Kawal 30% (snapshot lama 10% diabaikan), minggu 5
//   L2 RAB 300 jt, MARLIN 60 jt (20%), Kawal 25%, minggu 3
//   L3 RAB 200 jt, MARLIN 100%, TANPA pasangan Kawal
//   L4 RAB 100 jt, Kawal 90%, DICABUT adendum
//   L5 TANPA RAB aktif, Kawal 50%
//   Kawal paket  = (100×30 + 300×25) / 400 = 26,25%
//   MARLIN sama  = (40 + 60) / 400        = 25%
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.APP_ENV ??= "test";
process.env.SESSION_SECRET ??= "test-secret-0123456789abcdef-0123456789abcdef";

vi.mock("server-only", () => ({}));

const { db } = await import("@/lib/db");
const { progresKawalPaketDaftar, kawalPaketDari } = await import("@/lib/kawal/paket");
const { angkaKawalLokasi } = await import("@/lib/kawal/queries");
const { getLocationsProgress } = await import("@/lib/progress");
const { progresPaketDaftar } = await import("@/lib/package/progres-paket");

const suffix = `kp${Date.now().toString(36)}`;
const BASIS = 910_000 + Math.floor(Math.random() * 80_000);
let paketId = "";
let paketKosong = "";
const L: Record<string, string> = {};

const D = (s: string) => new Date(`${s}T00:00:00.000Z`);

beforeAll(async () => {
  const org = await db.organization.create({ data: { name: `Org ${suffix}`, slug: `o-${suffix}` } });
  const user = await db.user.create({
    data: { orgId: org.id, username: `sm-${suffix}`, fullName: "SM Uji", role: "site_manager", passwordHash: "x" },
  });
  const pkg = await db.package.create({ data: { orgId: org.id, name: `Paket ${suffix}` } });
  paketId = pkg.id;
  paketKosong = (await db.package.create({ data: { orgId: org.id, name: `Kosong ${suffix}` } })).id;

  const lokasi = async (kode: string, rabJt: number | null, volLapor: number) => {
    const loc = await db.location.create({
      data: { packageId: pkg.id, name: `Lokasi ${kode}`, slug: `${kode.toLowerCase()}-${suffix}`, village: "D", regency: "Kab", province: "Prov" },
    });
    L[kode] = loc.id;
    if (rabJt == null) return;
    const total = BigInt(rabJt) * 1_000_000n;
    const rev = await db.rabRevision.create({
      data: { locationId: loc.id, revisionNo: 1, source: "hps_awal", status: "aktif", totalValue: total },
    });
    const kat = await db.rabNode.create({
      data: { revisionId: rev.id, kind: "kategori", code: "A", name: "PEKERJAAN", amount: total, lineageKey: "A", sortOrder: 0 },
    });
    // Satu item: volume = RAB dalam juta, harga satuan 1 jt → tiap volume 1 jt.
    const item = await db.rabNode.create({
      data: {
        revisionId: rev.id,
        parentId: kat.id,
        kind: "item",
        code: "1",
        name: "Pekerjaan utama",
        unit: "ls",
        volume: rabJt,
        unitPrice: 1_000_000,
        amount: total,
        lineageKey: "A#1",
        sortOrder: 1,
      },
    });
    if (volLapor > 0) {
      const r = await db.dailyReport.create({
        data: { locationId: loc.id, reportDate: D("2026-11-30"), status: "final", createdById: user.id, weather: "cerah" },
      });
      await db.dailyReportItem.create({
        data: { reportId: r.id, rabNodeId: item.id, lineageKey: "A#1", basis: "aktif", volumeDone: volLapor, valueDone: BigInt(volLapor) * 1_000_000n },
      });
    }
  };
  await lokasi("L1", 100, 40);
  await lokasi("L2", 300, 60);
  await lokasi("L3", 200, 200);
  await lokasi("L4", 100, 10);
  await lokasi("L5", null, 0);

  await db.locationScopeChange.create({
    data: { locationId: L.L4!, packageId: pkg.id, kind: "cabut", status: "aktif", effectiveDate: D("2026-09-01"), reason: "uji" },
  });

  const snapshot = async (capturedAt: string, baris: { kode: string; pct: number; minggu: number }[]) => {
    const s = await db.kawalSnapshot.create({
      data: { rowCount: baris.length, storedCount: baris.length, contentHash: `h-${suffix}-${capturedAt}`, capturedAt: new Date(capturedAt) },
    });
    for (const b of baris) {
      await db.kawalLocationSnapshot.create({
        data: {
          snapshotId: s.id,
          kawalId: BASIS + Number(b.kode.slice(1)),
          namaKnmp: `KNMP ${b.kode}`,
          kabupaten: "Kab",
          kurva: [],
          actualPct: b.pct,
          weekNo: b.minggu,
        },
      });
    }
  };
  await snapshot("2026-11-01T03:00:00Z", [{ kode: "L1", pct: 10, minggu: 1 }]);
  await snapshot("2026-11-20T03:00:00Z", [
    { kode: "L2", pct: 25, minggu: 3 },
    { kode: "L4", pct: 90, minggu: 9 },
    { kode: "L5", pct: 50, minggu: 4 },
  ]);
  await snapshot("2026-12-01T03:00:00Z", [{ kode: "L1", pct: 30, minggu: 5 }]);
  for (const [kode, status] of [["L1", "dikonfirmasi"], ["L2", "otomatis"], ["L4", "dikonfirmasi"], ["L5", "otomatis"]] as const) {
    await db.kawalLocationMap.create({ data: { kawalId: BASIS + Number(kode.slice(1)), locationId: L[kode]!, status } });
  }
});

afterAll(async () => {
  // Snapshot Kawal & laporan harian append-only (pemicu DB) – TRUNCATE seperti berkas uji Kawal lain.
  await db.$executeRawUnsafe(
    "TRUNCATE TABLE kawal_sarana_maps, kawal_sarana_snapshots, kawal_location_snapshots, kawal_snapshots, kawal_location_maps",
  );
  await db.$executeRawUnsafe('TRUNCATE TABLE "organizations" RESTART IDENTITY CASCADE');
  await db.$disconnect();
});

describe("progres Kawal per paket", () => {
  it("angka Kawal per lokasi: snapshot terbaru, hanya pasangan yang berlaku", async () => {
    const angka = await angkaKawalLokasi(Object.values(L));
    expect(angka.get(L.L1!)).toEqual({ pct: 30, minggu: 5, berubah: new Date("2026-12-01T03:00:00Z") });
    expect(angka.get(L.L2!)?.pct).toBe(25);
    expect(angka.has(L.L3!)).toBe(false);
  });

  it("ditimbang RAB aktif; yang dicabut, tanpa pasangan, dan tanpa RAB tidak ikut", async () => {
    const ids = Object.values(L);
    const h = (await progresKawalPaketDaftar([{ id: paketId, locationIds: ids }])).get(paketId)!;
    expect(h.kawalPct).toBeCloseTo(26.25, 10);
    expect(h.marlinPct).toBeCloseTo(25, 10);
    expect(h.lokasiDihitung).toBe(4); // L4 dicabut
    expect(h.lokasiIkut).toBe(2);
    expect(h.lokasiBelumBerpasangan).toBe(1);
    expect(h.lokasiTanpaRab).toBe(1);
    expect(h.lokasiTanpaAngkaKawal).toBe(0);
    expect(h.mingguTerjauh).toBe(5);
    expect(h.berubahTertua).toEqual(new Date("2026-11-20T03:00:00Z"));
  });

  it("MARLIN pembandingnya dari calculation layer, bukan hitungan sendiri", async () => {
    const prog = await getLocationsProgress([L.L1!, L.L2!]);
    expect(prog.get(L.L1!)?.realizedPct).toBeCloseTo(40, 10);
    expect(prog.get(L.L2!)?.realizedPct).toBeCloseTo(20, 10);
    // Ringkasan paket memakai peta progres yang sudah ia pegang – hasilnya harus sama.
    const ids = [L.L1!, L.L2!, L.L3!, L.L5!];
    const dariPeta = kawalPaketDari(ids, await getLocationsProgress(ids), await angkaKawalLokasi(ids));
    const daftar = (await progresKawalPaketDaftar([{ id: paketId, locationIds: Object.values(L) }])).get(paketId)!;
    expect(dariPeta.kawalPct).toBe(daftar.kawalPct);
    expect(dariPeta.marlinPct).toBe(daftar.marlinPct);
  });

  it("progres agregat MARLIN paket memuat L3 (tanpa pasangan), jadi beda dari MARLIN pembanding", async () => {
    const ids = Object.values(L);
    const agregat = (await progresPaketDaftar([{ id: paketId, locationIds: ids, lokasiTotal: ids.length }])).get(paketId)!;
    // (40 + 60 + 200) / (100 + 300 + 200) = 50%
    expect(agregat.pct).toBeCloseTo(50, 10);
  });

  it("paket tanpa lokasi: angka null, bukan nol", async () => {
    const h = (await progresKawalPaketDaftar([{ id: paketKosong, locationIds: [] }])).get(paketKosong)!;
    expect(h.kawalPct).toBeNull();
    expect(h.lokasiDihitung).toBe(0);
  });
});
