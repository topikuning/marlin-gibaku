import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import type { SessionUser } from "@/lib/auth/session";

/*
 * ZIP 10 FOTO TERAKHIR PER LOKASI (DECISIONS 823). Permintaan user 2026-12-16:
 * *"dari paket, aku ingin ambil 10 foto terakhir per lokasi, yang di zip dalam
 * satu file, terkelompok folder masing-masing lokasi."*
 */

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
  headers: async () => new Headers(),
}));
/** Foto ber-cap dari penyimpanan; kunci "rusak" gagal dibaca. */
vi.mock("@/lib/photo-stamp/cap-latar", () => ({
  r2GetFotoBercap: async (key: string) => {
    if (key.includes("rusak")) throw new Error("NoSuchKey");
    return Buffer.from(`foto:${key}`);
  },
}));
let pengguna: SessionUser | null = null;
vi.mock("@/lib/auth/session", async (importAsli) => ({
  ...(await importAsli<typeof import("@/lib/auth/session")>()),
  getCurrentUser: async () => pengguna,
}));

const { db } = await import("@/lib/db");
const { susunZipFotoTerakhir } = await import("@/lib/foto-zip/susun");
const { GET } = await import("@/app/api/paket/[id]/foto-terakhir/route");

const suffix = `fz${Date.now().toString(36)}`;
let packageId = "";
let admin: SessionUser;
let mandorB: SessionUser;
const lokasiId: Record<string, string> = {};

async function bukaZip(buffer: Buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const berkas = Object.keys(zip.files).filter((n) => !zip.files[n].dir).sort();
  return { zip, berkas };
}

beforeAll(async () => {
  const org = await db.organization.create({ data: { name: `Org FZ ${suffix}`, slug: `org-${suffix}` } });
  const u = await db.user.create({
    data: { orgId: org.id, username: `sa-${suffix}`, fullName: "Admin", passwordHash: "x", role: "super_admin", mustChangePassword: false },
  });
  admin = u as unknown as SessionUser;
  const m = await db.user.create({
    data: { orgId: org.id, username: `sm-${suffix}`, fullName: "SM", passwordHash: "x", role: "site_manager", mustChangePassword: false },
  });
  mandorB = m as unknown as SessionUser;
  const pkg = await db.package.create({ data: { orgId: org.id, name: `Paket FZ ${suffix}`, stage: "pelaksanaan" } });
  packageId = pkg.id;
  for (const [n, aktif] of [["A", true], ["B", true], ["C", false], ["D", true]] as const) {
    const l = await db.location.create({
      data: { packageId, name: `Desa ${n}`, slug: `desa-${n.toLowerCase()}-${suffix}`, village: "D", regency: "K", province: "P", isActive: aktif },
    });
    lokasiId[n] = l.id;
  }
  await db.locationAssignment.create({ data: { userId: m.id, locationId: lokasiId.B } });

  const rev = await db.rabRevision.create({ data: { locationId: lokasiId.A, revisionNo: 1, source: "hps_awal", status: "aktif", totalValue: 0n } });
  const item = await db.rabNode.create({
    data: { revisionId: rev.id, kind: "item", code: "1", name: "Tapak beton", unit: "m3", volume: 10, unitPrice: 1000, amount: 10000n, lineageKey: "I#1", sortOrder: 1 },
  });

  // Desa A: 12 foto di 12 laporan (status campur), jam unggah 1–12 Desember.
  // Foto ke-12 dikirim paling akhir tapi DIPOTRET 1 Desember – tidak termasuk 10 terakhir.
  const statuses = ["draft", "dikirim", "perlu_koreksi", "final"] as const;
  for (let i = 1; i <= 12; i++) {
    const tgl = `2026-12-${String(i).padStart(2, "0")}`;
    const r = await db.dailyReport.create({
      data: { locationId: lokasiId.A, reportDate: new Date(`${tgl}T00:00:00Z`), status: statuses[i % 4], createdById: u.id, weather: "cerah" },
    });
    const baris = await db.dailyReportItem.create({ data: { reportId: r.id, rabNodeId: item.id, lineageKey: "I#1", volumeDone: 1, valueDone: 1000n } });
    await db.photo.create({
      data: {
        locationId: lokasiId.A,
        reportId: r.id,
        reportItemId: baris.id,
        r2Key: `uji/${suffix}/a/${i}.jpg`,
        sha256: `${suffix}-a-${i}`,
        bytes: 10,
        createdAt: new Date(`${tgl}T03:00:00Z`),
        exifTakenAt: i === 12 ? new Date("2026-12-01T01:00:00Z") : null,
      },
    });
  }
  // Foto Cepat yang belum dipasang ke laporan, paling baru: tidak ikut.
  await db.photo.create({
    data: { locationId: lokasiId.A, r2Key: `uji/${suffix}/a/cepat.jpg`, sha256: `${suffix}-a-cepat`, bytes: 10, createdAt: new Date("2026-12-20T00:00:00Z") },
  });

  // Desa B: satu foto kegiatan, satu foto material yang berkasnya rusak.
  const keg = await db.fieldActivity.create({
    data: { locationId: lokasiId.B, activityDate: new Date("2026-12-05T00:00:00Z"), type: "rapat", title: "Rapat lapangan", createdById: u.id },
  });
  await db.photo.create({
    data: { activityId: keg.id, r2Key: `uji/${suffix}/b/rapat.jpg`, sha256: `${suffix}-b-1`, bytes: 10, createdAt: new Date("2026-12-05T02:00:00Z") },
  });
  const rb = await db.dailyReport.create({
    data: { locationId: lokasiId.B, reportDate: new Date("2026-12-06T00:00:00Z"), status: "draft", createdById: u.id, weather: "cerah" },
  });
  const mat = await db.dailyReportMaterial.create({ data: { reportId: rb.id, name: "Semen" } });
  await db.photo.create({
    data: {
      reportId: rb.id,
      reportMaterialId: mat.id,
      r2Key: `uji/${suffix}/b/rusak.jpg`,
      sha256: `${suffix}-b-2`,
      bytes: 10,
      createdAt: new Date("2026-12-06T02:00:00Z"),
    },
  });

  // Desa C nonaktif: fotonya tidak ikut.
  const rc = await db.dailyReport.create({
    data: { locationId: lokasiId.C, reportDate: new Date("2026-12-06T00:00:00Z"), status: "final", createdById: u.id, weather: "cerah" },
  });
  await db.photo.create({ data: { reportId: rc.id, r2Key: `uji/${suffix}/c/1.jpg`, sha256: `${suffix}-c-1`, bytes: 10 } });
});

afterAll(async () => {
  await db.$executeRawUnsafe('TRUNCATE TABLE "organizations" RESTART IDENTITY CASCADE');
  await db.$disconnect();
});

describe("susunZipFotoTerakhir", () => {
  it("satu folder per lokasi aktif, paling banyak 10 foto terbaru (menurut waktu potret), apa pun status laporannya", async () => {
    const r = await susunZipFotoTerakhir(packageId, admin);
    if (!r.ok) throw new Error(r.error);
    const { zip, berkas } = await bukaZip(r.buffer);

    const a = berkas.filter((b) => b.startsWith("Desa A/"));
    expect(a).toHaveLength(10);
    // 01 = paling baru: unggah 11 Des 03.00 UTC = 10.00 WIB. Foto ke-12 (dipotret 1 Des) tidak masuk.
    expect(a[0]).toBe("Desa A/01 – 2026-12-11 10.00 – Tapak beton.jpg");
    expect(a[9]).toBe("Desa A/10 – 2026-12-02 10.00 – Tapak beton.jpg");
    expect(await zip.file(a[0])!.async("string")).toBe(`foto:uji/${suffix}/a/11.jpg`);
    expect(berkas.some((b) => b.includes("cepat"))).toBe(false);

    // Desa B: foto kegiatan ikut; foto material yang tak terbaca disebut di
    // Catatan, dan nomornya tetap kosong (02 tanpa 01) supaya kekurangannya terlihat.
    expect(berkas.filter((b) => b.startsWith("Desa B/"))).toEqual(["Desa B/02 – 2026-12-05 09.00 – Rapat lapangan.jpg"]);
    expect(berkas.some((b) => b.startsWith("Desa C/"))).toBe(false);
    expect(berkas.some((b) => b.startsWith("Desa D/"))).toBe(false);

    const catatan = await zip.file("Catatan.txt")!.async("string");
    expect(catatan).toContain('Desa B: "01 – 2026-12-06 09.00 – Material Semen.jpg" tidak bisa dibaca');
    expect(catatan).toContain("Desa D: belum ada foto.");
    expect(r).toMatchObject({ lokasi: 3, foto: 11, terlewat: 1 });
  });

  it("pengguna yang hanya ditugaskan di satu lokasi hanya mendapat folder lokasi itu", async () => {
    const r = await susunZipFotoTerakhir(packageId, mandorB);
    if (!r.ok) throw new Error(r.error);
    const { berkas } = await bukaZip(r.buffer);
    expect(berkas.filter((b) => b !== "Catatan.txt").every((b) => b.startsWith("Desa B/"))).toBe(true);
    expect(r.lokasi).toBe(1);
  });

  it("belum ada foto sama sekali: ditolak dengan pesan, bukan ZIP kosong", async () => {
    const p2 = await db.package.create({ data: { orgId: admin.orgId, name: `Paket kosong ${suffix}`, stage: "pelaksanaan" } });
    await db.location.create({
      data: { packageId: p2.id, name: "Desa Sepi", slug: `desa-sepi-${suffix}`, village: "D", regency: "K", province: "P", isActive: true },
    });
    expect(await susunZipFotoTerakhir(p2.id, admin)).toEqual({ ok: false, status: 404, error: "Belum ada foto di lokasi paket ini." });

    // Semua foto gagal dibaca: pesan di layar, bukan ZIP berisi catatan saja.
    const keg = await db.fieldActivity.create({
      data: { locationId: (await db.location.findFirstOrThrow({ where: { packageId: p2.id } })).id, activityDate: new Date("2026-12-05T00:00:00Z"), type: "rapat", title: "Rapat", createdById: admin.id },
    });
    await db.photo.create({
      data: { activityId: keg.id, r2Key: `uji/${suffix}/sepi/rusak.jpg`, sha256: `${suffix}-sepi`, bytes: 10, createdAt: new Date("2026-12-05T02:00:00Z") },
    });
    expect(await susunZipFotoTerakhir(p2.id, admin)).toEqual({
      ok: false,
      status: 503,
      error: "1 foto terakhir paket ini belum bisa diambil dari penyimpanan. Coba lagi beberapa menit lagi.",
    });
  });

  it("foto tanpa waktu potret tetap ikut walau sesudahnya diunggah 41 foto lama (berwaktu potret lebih tua)", async () => {
    const p3 = await db.package.create({ data: { orgId: admin.orgId, name: `Paket ramai ${suffix}`, stage: "pelaksanaan" } });
    const l = await db.location.create({
      data: { packageId: p3.id, name: "Desa Ramai", slug: `desa-ramai-${suffix}`, village: "D", regency: "K", province: "P", isActive: true },
    });
    const keg = await db.fieldActivity.create({
      data: { locationId: l.id, activityDate: new Date("2026-12-10T00:00:00Z"), type: "rapat", title: "Rapat", createdById: admin.id },
    });
    await db.photo.create({
      data: { activityId: keg.id, r2Key: `uji/${suffix}/ramai/baru.jpg`, sha256: `${suffix}-ramai-baru`, bytes: 10, createdAt: new Date("2026-12-10T00:00:00Z") },
    });
    // Dokumentasi lama diunggah belakangan: unggahnya lebih baru, potretnya November.
    await db.photo.createMany({
      data: Array.from({ length: 41 }, (_, i) => ({
        activityId: keg.id,
        r2Key: `uji/${suffix}/ramai/lama-${i}.jpg`,
        sha256: `${suffix}-ramai-${i}`,
        bytes: 10,
        createdAt: new Date(Date.UTC(2026, 11, 11, 0, i)),
        exifTakenAt: new Date(Date.UTC(2026, 10, 1, i)),
      })),
    });
    const r = await susunZipFotoTerakhir(p3.id, admin);
    if (!r.ok) throw new Error(r.error);
    const { zip, berkas } = await bukaZip(r.buffer);
    expect(berkas).toHaveLength(10);
    expect(await zip.file(berkas[0])!.async("string")).toBe(`foto:uji/${suffix}/ramai/baru.jpg`);
    // Sisanya 9 foto lama dengan waktu potret paling baru (jam 40 s.d. 32).
    expect(await zip.file(berkas[1])!.async("string")).toBe(`foto:uji/${suffix}/ramai/lama-40.jpg`);
    expect(await zip.file(berkas[9])!.async("string")).toBe(`foto:uji/${suffix}/ramai/lama-32.jpg`);
  });

  it("lokasi yang pencabutannya diarsipkan tidak ikut, kecuali bagi yang berhak melihat arsip", async () => {
    const p4 = await db.package.create({ data: { orgId: admin.orgId, name: `Paket cabut ${suffix}`, stage: "pelaksanaan" } });
    for (const nama of ["Desa Dicabut", "Desa Tetap"]) {
      const l = await db.location.create({
        data: { packageId: p4.id, name: nama, slug: `${nama.toLowerCase().replace(" ", "-")}-${suffix}`, village: "D", regency: "K", province: "P", isActive: true },
      });
      const keg = await db.fieldActivity.create({
        data: { locationId: l.id, activityDate: new Date("2026-12-05T00:00:00Z"), type: "rapat", title: "Rapat", createdById: admin.id },
      });
      await db.photo.create({ data: { activityId: keg.id, r2Key: `uji/${suffix}/${l.slug}.jpg`, sha256: `${suffix}-${l.slug}`, bytes: 10 } });
      if (nama === "Desa Dicabut") {
        await db.locationScopeChange.create({
          data: {
            locationId: l.id,
            packageId: p4.id,
            kind: "cabut",
            status: "aktif",
            effectiveDate: new Date("2026-12-01T00:00:00Z"),
            reason: "Dicabut adendum",
            archivedAt: new Date(),
          },
        });
      }
    }
    const direktur = (await db.user.create({
      data: { orgId: admin.orgId, username: `pd-${suffix}`, fullName: "PD", passwordHash: "x", role: "program_director", mustChangePassword: false },
    })) as unknown as SessionUser;
    const folder = async (u: SessionUser) => {
      const r = await susunZipFotoTerakhir(p4.id, u);
      if (!r.ok) throw new Error(r.error);
      return [...new Set((await bukaZip(r.buffer)).berkas.map((b) => b.split("/")[0]))];
    };
    expect(await folder(direktur)).toEqual(["Desa Tetap"]);
    expect(await folder(admin)).toEqual(["Desa Dicabut", "Desa Tetap"]);
  });

  it("paket di luar jangkauan: tidak ditemukan", async () => {
    const lain = await db.organization.create({ data: { name: `Org lain ${suffix}`, slug: `lain-${suffix}` } });
    const orang = { ...admin, orgId: lain.id } as SessionUser;
    expect(await susunZipFotoTerakhir(packageId, orang)).toMatchObject({ ok: false, status: 404 });
  });
});

describe("GET /api/paket/[id]/foto-terakhir", () => {
  const panggil = (id: string) => GET(new Request(`http://x/api/paket/${id}/foto-terakhir`), { params: Promise.resolve({ id }) });

  it("belum masuk: 401", async () => {
    pengguna = null;
    expect((await panggil(packageId)).status).toBe(401);
  });

  it("berhasil: ZIP sebagai lampiran + audit", async () => {
    pengguna = admin;
    const res = await panggil(packageId);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; .*10 foto terakhir per lokasi/);
    const { berkas } = await bukaZip(Buffer.from(await res.arrayBuffer()));
    expect(berkas.filter((b) => b.startsWith("Desa A/"))).toHaveLength(10);
    const a = await db.auditLog.findFirst({ where: { action: "photo.unduh_zip_terakhir", resourceId: packageId } });
    expect(a?.payload).toMatchObject({ lokasi: 3, foto: 11, terlewat: 1 });
  });
});
