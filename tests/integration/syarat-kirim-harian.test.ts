// TENAGA & MATERIAL WAJIB SEBELUM LAPORAN HARIAN DIKIRIM (DECISIONS 814).
//
// Aturan murninya diuji di `tests/unit/syarat-kirim-harian.test.ts`. Di sini
// yang hanya bisa dibuktikan lewat DB: penolak di server benar-benar membaca
// tenaga & material yang TERSIMPAN, pernyataan "tidak ada material masuk" ikut
// tersimpan dari formulir, hari nihil dan impor rekap lama tidak tertahan.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.APP_ENV ??= "test";
process.env.SESSION_SECRET ??= "test-secret-0123456789abcdef-0123456789abcdef";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", () => ({ after: (fn: () => void) => fn() }));

vi.mock("@/lib/auth/session", async (importAsli) => {
  const asli = await importAsli<typeof import("@/lib/auth/session")>();
  return {
    ...asli,
    requireUser: async () => penggunaUji(),
    requireCapability: async () => penggunaUji(),
    requireLocationAccess: async () => {},
    requestIp: async () => null,
  };
});

vi.mock("@/lib/waha/kirim", () => ({ sendText: async () => "wamid-uji" }));

async function penggunaUji() {
  return db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, orgId: true, username: true, email: true, fullName: true, role: true, mustChangePassword: true },
  });
}

const { db } = await import("@/lib/db");
const { getOrCreateDraft, submitReport, setHariNihil, setEnrichment, upsertItem } = await import(
  "@/lib/daily-report/service"
);
const { saveEnrichmentAction, submitReportAction } = await import("@/lib/daily-report/actions");

const suffix = `sk${Date.now().toString(36)}`;
let locationId = "";
let userId = "";
let nodeId = "";

const TANPA = { workStart: null, workEnd: null, notes: null, equipment: [] };

beforeAll(async () => {
  const org = await db.organization.create({ data: { name: `Org ${suffix}`, slug: suffix } });
  const pkg = await db.package.create({ data: { orgId: org.id, name: `Paket ${suffix}`, stage: "pelaksanaan" } });
  const loc = await db.location.create({
    data: {
      packageId: pkg.id,
      name: `Lokasi ${suffix}`,
      slug: `lok-${suffix}`,
      village: "D",
      regency: "K",
      province: "P",
      isActive: true,
      status: "berjalan",
    },
  });
  locationId = loc.id;
  const u = await db.user.create({
    data: { orgId: org.id, username: `sm-${suffix}`, fullName: "Mandor Uji", role: "site_manager", passwordHash: "x" },
  });
  userId = u.id;
  const rev = await db.rabRevision.create({
    data: { locationId: loc.id, revisionNo: 1, source: "hps_awal", status: "aktif", totalValue: 1_000n },
  });
  const kat = await db.rabNode.create({
    data: { revisionId: rev.id, kind: "kategori", code: "I", name: "UJI", amount: 1_000n, lineageKey: "I", sortOrder: 1 },
  });
  const node = await db.rabNode.create({
    data: {
      revisionId: rev.id, parentId: kat.id, kind: "item", code: "1", name: "Pasangan",
      volume: 100, unit: "m3", unitPrice: 10, amount: 1_000n, lineageKey: "I#1", sortOrder: 2,
    },
  });
  nodeId = node.id;
});

beforeEach(async () => {
  await db.$executeRawUnsafe(
    `TRUNCATE TABLE daily_report_items, daily_report_workers, daily_report_materials, daily_report_equipment,
     daily_report_status_history, daily_reports, issues, audit_logs RESTART IDENTITY CASCADE`,
  );
});

afterAll(async () => {
  await db.$executeRawUnsafe(
    `TRUNCATE TABLE daily_report_items, daily_report_workers, daily_report_materials, daily_report_equipment,
     daily_report_status_history, daily_reports, issues, rab_nodes, rab_revisions, audit_logs, locations,
     packages, users, organizations RESTART IDENTITY CASCADE`,
  );
});

async function draftBerisiItem(dateKey: string) {
  const r = await getOrCreateDraft(locationId, dateKey, userId);
  await upsertItem(r.id, { rabNodeId: nodeId, volumeDone: 1, notes: null }, userId);
  return r;
}

describe("syarat kirim: tenaga & material", () => {
  it("item saja (tanpa tenaga, tanpa material) DITOLAK – keduanya disebut", async () => {
    const r = await draftBerisiItem("2026-08-10");
    const gagal = submitReport(r.id, userId, { syaratPelengkap: true });
    await expect(gagal).rejects.toThrow(/Tenaga kerja belum diisi/);
    await expect(submitReport(r.id, userId, { syaratPelengkap: true })).rejects.toThrow(/Material belum diisi/);
  });

  it("tenaga terisi, material belum → ditolak hanya karena material", async () => {
    const r = await draftBerisiItem("2026-08-11");
    await setEnrichment(r.id, { ...TANPA, workers: [{ role: "tukang_batu", count: 4 }], materials: [] }, userId);
    const err = await submitReport(r.id, userId, { syaratPelengkap: true }).catch((e: Error) => e);
    expect(String(err)).toMatch(/Material belum diisi/);
    expect(String(err)).not.toMatch(/Tenaga kerja belum diisi/);
  });

  it("tenaga + material masuk → terkirim", async () => {
    const r = await draftBerisiItem("2026-08-12");
    await setEnrichment(
      r.id,
      { ...TANPA, workers: [{ role: "mandor", count: 1 }], materials: [{ name: "Semen 50kg", unit: "zak", qty: 20 }] },
      userId,
    );
    expect((await submitReport(r.id, userId, { syaratPelengkap: true })).status).toBe("dikirim");
  });

  it("tenaga + \"tidak ada material masuk\" → terkirim; pernyataannya tersimpan", async () => {
    const r = await draftBerisiItem("2026-08-13");
    await setEnrichment(r.id, { ...TANPA, workers: [{ role: "mandor", count: 1 }], materials: [], tanpaMaterial: true }, userId);
    expect((await db.dailyReport.findUniqueOrThrow({ where: { id: r.id } })).tanpaMaterial).toBe(true);
    expect((await submitReport(r.id, userId, { syaratPelengkap: true })).status).toBe("dikirim");
  });

  it("\"tidak ada material\" TIDAK tersimpan bila ada baris material – keduanya saling menyangkal", async () => {
    const r = await draftBerisiItem("2026-08-14");
    await setEnrichment(
      r.id,
      { ...TANPA, workers: [], materials: [{ name: "Pasir", unit: "m3", qty: 2 }], tanpaMaterial: true },
      userId,
    );
    expect((await db.dailyReport.findUniqueOrThrow({ where: { id: r.id } })).tanpaMaterial).toBe(false);
  });

  it("simpan pelengkap TANPA medan tanpaMaterial tidak menghapus pernyataan yang sudah ada", async () => {
    const r = await draftBerisiItem("2026-08-15");
    await setEnrichment(r.id, { ...TANPA, workers: [], materials: [], tanpaMaterial: true }, userId);
    await setEnrichment(r.id, { ...TANPA, workers: [{ role: "mandor", count: 2 }], materials: [] }, userId);
    expect((await db.dailyReport.findUniqueOrThrow({ where: { id: r.id } })).tanpaMaterial).toBe(true);
  });

  it("hari TIDAK ADA KEGIATAN tidak diperiksa tenaga/material", async () => {
    const r = await getOrCreateDraft(locationId, "2026-08-16", userId);
    await setHariNihil(r.id, { nihil: true, alasan: "hujan" }, userId);
    expect((await submitReport(r.id, userId, { syaratPelengkap: true })).status).toBe("dikirim");
  });

  it("impor rekap volume lama (syaratPelengkap: false) tidak tertahan", async () => {
    const r = await draftBerisiItem("2026-08-17");
    expect((await submitReport(r.id, userId, { syaratPelengkap: false })).status).toBe("dikirim");
  });
});

describe("jalur layar: formulir Pelengkap → Kirim", () => {
  function fd(isi: Record<string, string>) {
    const f = new FormData();
    for (const [k, v] of Object.entries(isi)) f.append(k, v);
    return f;
  }

  it("tombol Kirim menolak sebelum Pelengkap diisi, lalu lolos sesudah tenaga + centang \"tidak ada material\"", async () => {
    const r = await draftBerisiItem("2026-08-18");
    const kirim = () => submitReportAction(undefined, fd({ reportId: r.id, kendalaPilihan: "tidak_ada" }));

    const tolak = await kirim();
    expect(tolak?.error).toMatch(/Tenaga kerja belum diisi/);

    const simpan = await saveEnrichmentAction(undefined, fd({ reportId: r.id, worker_mandor: "1", worker_tukang_batu: "3", tanpaMaterial: "1" }));
    expect(simpan?.error).toBeUndefined();
    const t = await db.dailyReport.findUniqueOrThrow({ where: { id: r.id }, include: { workers: true } });
    expect(t.tanpaMaterial).toBe(true);
    expect(t.workers.reduce((n, w) => n + w.count, 0)).toBe(4);

    const lolos = await kirim();
    expect(lolos?.error).toBeUndefined();
    expect((await db.dailyReport.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("dikirim");
  });
});
