/*
 * FOTO DOKUMENTASI KE DRIVE APA PUN STATUS LAPORANNYA (DECISIONS 821).
 *
 * Permintaan user 2026-12-15: "tanpa peduli statusnya, aku butuh pemaksaan,
 * mau itu draft atau kirim (selain final) untuk ambil dokumentasi foto di
 * laporan harian maupun per kategori/sarana".
 *
 * Basis data sungguhan, Drive ditiru sebagai folder dalam memori (nama → berkas,
 * bisa ditimpa, bisa dibuang ke Sampah). Yang dibuktikan: foto laporan draft &
 * dikirim naik ke folder foto harian DAN dibuatkan shortcut per bangunan; PDF
 * tidak ikut; tekan ulang tidak mengunggah ulang; foto yang dihapus tidak
 * meninggalkan foto dobel; Drive yang belum terhubung tidak menghanguskan antrean.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.APP_ENV ??= "test";
process.env.SESSION_SECRET ??= "test-secret-0123456789abcdef-0123456789abcdef";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/photo-stamp/cap-latar", () => ({
  r2GetFotoBercap: async (key: string) => Buffer.from(`foto:${key}`),
}));

type Berkas = { id: string; folder: string; nama: string; isi: string; dibuat: Date; sampah: boolean };
const drive = new Map<string, Berkas>();
let naik: string[] = [];
let dibuang: string[] = [];
let pintasan: string[] = [];
let urut = 0;

vi.mock("@/lib/gdrive/client", async (asli) => ({
  ...(await asli<typeof import("@/lib/gdrive/client")>()),
  ensureFolderPath: async (root: string, path: string[]) => `${root}/${path.join("/")}`,
  uploadToDrive: async (input: {
    folderId: string;
    fileName: string;
    data: Buffer;
    pilihTimpa: (c: { id: string; createdTime: Date; terbitanMarlin: boolean; diubahOrangLain: boolean }[]) => Promise<string | null>;
  }) => {
    naik.push(input.fileName);
    const calon = [...drive.values()].filter((b) => !b.sampah && b.folder === input.folderId && b.nama === input.fileName);
    const timpa = calon.length
      ? await input.pilihTimpa(calon.map((b) => ({ id: b.id, createdTime: b.dibuat, terbitanMarlin: true, diubahOrangLain: false })))
      : null;
    if (timpa) {
      drive.get(timpa)!.isi = input.data.toString();
      return { id: timpa, name: input.fileName, webViewLink: `https://drive/${timpa}`, created: false };
    }
    const id = `berkas-${++urut}`;
    drive.set(id, { id, folder: input.folderId, nama: input.fileName, isi: input.data.toString(), dibuat: new Date(), sampah: false });
    return { id, name: input.fileName, webViewLink: `https://drive/${id}`, created: true };
  },
  metaBerkas: async (id: string) => {
    const b = drive.get(id);
    return b && !b.sampah ? { id, createdTime: b.dibuat, terbitanMarlin: true, diubahOrangLain: false } : null;
  },
  buangKeSampah: async (id: string) => {
    dibuang.push(id);
    const b = drive.get(id);
    if (b) b.sampah = true;
  },
  buatPintasan: async () => {
    const id = `pintas-${++urut}`;
    pintasan.push(id);
    return id;
  },
  ubahPintasan: async () => {},
  buangPintasan: async () => {},
}));

let terhubung = true;
vi.mock("@/lib/gdrive/config", () => ({
  getGDriveConfigDisplay: async () => ({ clientId: "x", hasClientSecret: true, connected: terhubung, accountEmail: "m@x" }),
}));

const { db } = await import("@/lib/db");
const { antrekanFotoPaksa, jalankanAntreanFoto, KIND_FOTO_HARIAN } = await import("@/lib/gdrive/antrean");

const suffix = `fp${Date.now().toString(36)}`;
const SLUG = `lokasi-fp-${suffix}`;
let packageId = "";
let locationId = "";
let userId = "";
let draftId = "";
let fotoDraft: string[] = [];
const lapor: string[] = [];

async function laporan(
  tanggal: string,
  status: "draft" | "dikirim" | "perlu_koreksi" | "final",
  jumlahFoto: number,
  itemId: string | null,
) {
  const rep = await db.dailyReport.create({
    data: {
      locationId, reportDate: new Date(`${tanggal}T00:00:00.000Z`), status,
      finalizedAt: status === "final" ? new Date(`${tanggal}T10:00:00Z`) : null, createdById: userId,
    },
    select: { id: true },
  });
  lapor.push(rep.id);
  const ri = itemId
    ? await db.dailyReportItem.create({
        data: { reportId: rep.id, rabNodeId: itemId, lineageKey: "II#1", basis: "aktif", volumeDone: 1, valueDone: 100_000n, reportedById: userId },
        select: { id: true },
      })
    : null;
  const foto: string[] = [];
  for (let n = 1; n <= jumlahFoto; n++) {
    const p = await db.photo.create({
      data: {
        locationId, reportId: rep.id, r2Key: `foto/${suffix}-${tanggal}-${n}.jpg`, sha256: `${suffix}${tanggal}${n}`, bytes: 10,
        createdAt: new Date(`${tanggal}T0${n}:00:00Z`), reportItemId: ri?.id ?? null,
      },
      select: { id: true },
    });
    foto.push(p.id);
  }
  return { id: rep.id, foto };
}

beforeAll(async () => {
  const org = await db.organization.create({ data: { name: `Org ${suffix}`, slug: `org-${suffix}` } });
  userId = (await db.user.create({
    data: { orgId: org.id, username: `u-${suffix}`, fullName: "Tester", passwordHash: "x", role: "super_admin" },
    select: { id: true },
  })).id;
  packageId = (await db.package.create({
    data: { orgId: org.id, name: `Paket ${suffix}`, stage: "pelaksanaan", driveFolderId: "ROOT" },
    select: { id: true },
  })).id;
  locationId = (await db.location.create({
    data: { packageId, name: "Kedung Paksa", slug: SLUG, village: "V", regency: "K", province: "P", status: "berjalan", isActive: true },
    select: { id: true },
  })).id;
  const rev = await db.rabRevision.create({
    data: { locationId, revisionNo: 1, source: "hps_awal", status: "aktif", totalValue: 1_000_000n },
    select: { id: true },
  });
  const kat = await db.rabNode.create({
    data: { revisionId: rev.id, kind: "kategori", code: "II", name: "PEKERJAAN BALAI NELAYAN", amount: 1_000_000n, lineageKey: "II", sortOrder: 1 },
    select: { id: true },
  });
  const item = await db.rabNode.create({
    data: {
      revisionId: rev.id, parentId: kat.id, kind: "item", code: "1", name: "Pasangan batu kali",
      volume: 10, unit: "m3", unitPrice: 100_000, amount: 1_000_000n, lineageKey: "II#1", sortOrder: 2,
    },
    select: { id: true },
  });

  const d = await laporan("2026-12-01", "draft", 3, item.id);
  draftId = d.id;
  fotoDraft = d.foto;
  await laporan("2026-12-02", "dikirim", 1, item.id);
  await laporan("2026-12-03", "perlu_koreksi", 1, null);
  await laporan("2026-12-04", "draft", 0, null); // tanpa foto: tidak diantre
});

afterAll(async () => {
  await db.gDrivePintasanFoto.deleteMany({ where: { locationId } });
  await db.gDriveUpload.deleteMany({ where: { packageId } });
  await db.gDriveJob.deleteMany({ where: { packageId } });
  await db.photo.deleteMany({ where: { locationId } });
  await db.dailyReportItem.deleteMany({ where: { reportId: { in: lapor } } });
  await db.dailyReport.deleteMany({ where: { locationId } });
  await db.rabNode.deleteMany({ where: { revision: { locationId } } });
  await db.rabRevision.deleteMany({ where: { locationId } });
  await db.location.deleteMany({ where: { id: locationId } });
  await db.package.deleteMany({ where: { id: packageId } });
  await db.user.deleteMany({ where: { id: userId } });
  await db.organization.deleteMany({ where: { slug: `org-${suffix}` } });
});

beforeEach(() => {
  naik = [];
  dibuang = [];
  pintasan = [];
  terhubung = true;
});

describe("unggah semua foto dokumentasi, apa pun statusnya", () => {
  it("Drive belum terhubung → antrean tidak disentuh, tidak ada yang hangus", async () => {
    const a = await antrekanFotoPaksa({ packageId, locationIds: [locationId] });
    expect(a).toEqual({ laporan: 3, foto: 5 });
    terhubung = false;
    const h = await jalankanAntreanFoto({ packageId });
    expect(h.terhubung).toBe(false);
    expect(await db.gDriveJob.count({ where: { packageId, kind: KIND_FOTO_HARIAN, status: "menunggu" } })).toBe(3);
  });

  it("draft, dikirim, perlu koreksi: fotonya naik ke folder foto harian, PDF tidak", async () => {
    const h = await jalankanAntreanFoto({ packageId });
    expect(h.sukses).toBe(3);
    expect(h.sisa).toBe(0);
    expect(naik.sort()).toEqual([
      "2026-12-01 Kedung Paksa 01.jpg",
      "2026-12-01 Kedung Paksa 02.jpg",
      "2026-12-01 Kedung Paksa 03.jpg",
      "2026-12-02 Kedung Paksa 01.jpg",
      "2026-12-03 Kedung Paksa 01.jpg",
    ]);
    const folder = new Set([...drive.values()].map((b) => b.folder));
    expect(folder.size).toBe(1);
    expect([...folder][0]).toMatch(/^ROOT\/3\. LAPORAN HARIAN\/Kedung Paksa\/.+\/Foto$/);
    // Jejaknya jejak laporan harian, lengkap dengan foto asalnya.
    const jejak = await db.gDriveUpload.findMany({ where: { packageId, status: "sukses" }, select: { kind: true, photoId: true } });
    expect(jejak).toHaveLength(5);
    expect(jejak.every((j) => j.kind === "laporan_harian" && j.photoId)).toBe(true);
  });

  it("shortcut per bangunan ikut dibuat walau laporannya belum final", async () => {
    const s = await db.gDrivePintasanFoto.findMany({
      where: { reportId: draftId },
      select: { bangunan: true, shortcutId: true, targetId: true },
    });
    expect(s).toHaveLength(3);
    expect(s.every((x) => x.bangunan === "II PEKERJAAN BALAI NELAYAN" && x.shortcutId && x.targetId)).toBe(true);
    // Foto tanpa pekerjaan (laporan perlu koreksi) tetap naik, tapi tanpa bangunan → tanpa shortcut.
    expect(await db.gDrivePintasanFoto.count({ where: { locationId } })).toBe(4);
  });

  it("ditekan lagi tanpa perubahan → tidak ada yang diunggah ulang atau dibuang", async () => {
    await antrekanFotoPaksa({ packageId, locationIds: [locationId] });
    const h = await jalankanAntreanFoto({ packageId });
    expect(h.sukses).toBe(3);
    expect(naik).toEqual([]);
    expect(dibuang).toEqual([]);
    expect(pintasan).toEqual([]);
  });

  it("foto tengah dihapus → foto di belakangnya pindah nomor, tidak tertinggal dobel", async () => {
    const [, tengah, akhir] = fotoDraft;
    const berkasAkhirLama = (await db.gDriveUpload.findFirst({ where: { photoId: akhir }, select: { fileId: true } }))!.fileId!;
    await db.gDrivePintasanFoto.deleteMany({ where: { photoId: tengah } });
    await db.photo.delete({ where: { id: tengah } });

    await antrekanFotoPaksa({ packageId, locationIds: [locationId] });
    await jalankanAntreanFoto({ packageId });

    expect(naik).toEqual(["2026-12-01 Kedung Paksa 02.jpg"]);
    expect(dibuang).toEqual([berkasAkhirLama]);
    const tersisa = [...drive.values()].filter((b) => !b.sampah && b.nama.startsWith("2026-12-01"));
    expect(tersisa.map((b) => b.nama).sort()).toEqual(["2026-12-01 Kedung Paksa 01.jpg", "2026-12-01 Kedung Paksa 02.jpg"]);
    expect(tersisa.find((b) => b.nama.endsWith("02.jpg"))!.isi).toContain("2026-12-01-3.jpg");
    // Shortcut foto terakhir kini menunjuk berkas barunya.
    const s = await db.gDrivePintasanFoto.findUnique({ where: { photoId: akhir }, select: { targetId: true } });
    expect(s?.targetId).toBe(tersisa.find((b) => b.nama.endsWith("02.jpg"))!.id);
  });

  it("laporan tanpa foto tidak pernah diantre", async () => {
    const ref = `${SLUG}:2026-12-04`;
    expect(await db.gDriveJob.count({ where: { kind: KIND_FOTO_HARIAN, refKey: ref } })).toBe(0);
  });
});
