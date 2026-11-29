// "ISI DARI KAWAL" – SATU KLIK PER PAKET (DECISIONS 811).
//
// Ketetapan user 2026-11-29: data personel Kawal diterima (tanpa usulan
// satu-satu), sekali klik di paket: semua lokasi satu orang → diisi di kontrak;
// tidak seragam → per lokasi. Tetap bisa diubah manual; sinkron tidak
// menyentuhnya. Yang dijaga:
//  1. tanpa `contract.manage` → ditolak, tidak ada yang berubah;
//  2. seragam → kontrak diisi; penimpaan lokasi yang menyebut orang lain
//     dikosongkan beserta coretannya; coretan & NIP orang sebelumnya dilepas;
//  3. tidak seragam → per lokasi; PPK/TL tidak seragam tidak ditebak, disebut;
//  4. klik kedua → "sudah sesuai"; isian manual sesudahnya tidak ditimpa
//     sampai diklik lagi;
//  5. tanpa data Kawal → pesan jelas.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.APP_ENV ??= "test";
process.env.SESSION_SECRET ??= "test-secret-0123456789abcdef-0123456789abcdef";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

let sesi: { id: string; orgId: string; role: string };
vi.mock("@/lib/auth/session", async (importAsli) => {
  const asli = await importAsli<typeof import("@/lib/auth/session")>();
  const { can } = await import("@/lib/authz");
  return {
    ...asli,
    requireUser: async () => sesi,
    requireCapability: async (cap: string) => {
      if (!can(sesi.role as never, cap as never)) throw new asli.ForbiddenError(`Tanpa izin: ${cap}`);
      return sesi;
    },
    requestIp: async () => null,
  };
});

const { db } = await import("@/lib/db");
const { isiPenandaTanganDariKawalAction } = await import("@/lib/kawal/personel-actions");

const sfx = `pi${Date.now().toString(36)}`;
const ids = { org: "", admin: "", kontrak: "", paket: "", A: "", B: "", C: "" };

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const klik = () => isiPenandaTanganDariKawalAction(undefined, form({ contractId: ids.kontrak }));
const kontrak = () => db.contract.findUniqueOrThrow({ where: { id: ids.kontrak } });
const lokasi = (id: string) => db.location.findUniqueOrThrow({ where: { id } });

async function snapshotBaru(per: Record<number, Record<string, unknown>>) {
  const snap = await db.kawalSnapshot.create({ data: { rowCount: 2, storedCount: 2, contentHash: `h-${Math.random()}` } });
  for (const [kawalId, isi] of Object.entries(per)) {
    await db.kawalLocationSnapshot.create({
      data: {
        snapshotId: snap.id,
        kawalId: Number(kawalId),
        namaKnmp: `KNMP ${kawalId}`,
        kabupaten: "Contoh",
        kurva: {},
        adaAdendum: false,
        ppkUserId: 101,
        ppkNama: "Umar Soleh, S.Pi, M.Si",
        ppkJabatan: "Kepala Balai",
        wakilSahUserId: 200 + (Number(kawalId) % 10),
        wakilSahNama: `Wakil ${kawalId}`,
        pengawasPusatUserId: 301,
        pengawasPusatNama: "Abraham Endro, S.T",
        pengawasWilayahUserId: 401,
        pengawasWilayahNama: "Achmad Komar, ST",
        pengawasUserId: 500 + (Number(kawalId) % 10),
        pengawasNama: `Pengawas ${kawalId}`,
        ...isi,
      },
    });
  }
  await new Promise((r) => setTimeout(r, 5));
}

const BERSIH =
  "TRUNCATE TABLE kawal_sarana_snapshots, kawal_location_snapshots, kawal_snapshots, kawal_location_maps, kontak_pengawas_kawal, kawal_personel_keputusan";

beforeAll(async () => {
  await db.$executeRawUnsafe(BERSIH);
  ids.org = (await db.organization.create({ data: { name: `Org ${sfx}`, slug: `o-${sfx}` } })).id;
  ids.admin = (await db.user.create({ data: { orgId: ids.org, username: `pi-${sfx}`, fullName: "Admin", passwordHash: "x", role: "super_admin" } })).id;
  sesi = { id: ids.admin, orgId: ids.org, role: "super_admin" };
  const vendor = await db.vendor.create({ data: { orgId: ids.org, name: "PT Contoh" } });
  ids.paket = (await db.package.create({ data: { orgId: ids.org, name: `Paket ${sfx}`, stage: "pelaksanaan" } })).id;
  ids.kontrak = (
    await db.contract.create({
      data: {
        packageId: ids.paket,
        vendorId: vendor.id,
        contractNumber: `KTR/${sfx}`,
        contractValue: 1_000_000_000n,
        signedDate: new Date("2026-07-20"),
        ppkName: "PPK Lama",
        ppkNip: "198001012000011001",
        ppkTtdKey: "ttd/ppk-lama.webp",
        wakilSahName: "Wakil Kontrak",
        teamLeaderName: "TL Lama",
        coTeamLeaderName: "COTL Lama",
      },
    })
  ).id;
  const buat = async (nama: string, kawalId: number | null, o: Record<string, unknown> = {}) => {
    const id = (
      await db.location.create({
        data: { packageId: ids.paket, name: nama, slug: `${nama.toLowerCase()}-${sfx}`, village: nama, regency: "Contoh", province: "P", ...o },
      })
    ).id;
    if (kawalId) await db.kawalLocationMap.create({ data: { kawalId, locationId: id, status: "dikonfirmasi" } });
    return id;
  };
  ids.A = await buat("Alfa", 9001, {
    coTeamLeaderName: "COTL Lokal Lama",
    coTeamLeaderTtdKey: "ttd/cotl-lama.webp",
    wakilSahName: "Wakil Lokal Lama",
    wakilSahNip: "197001012000011001",
    wakilSahTtdKey: "ttd/ws-lama.webp",
  });
  ids.B = await buat("Beta", 9002);
  // Lokasi tanpa pasangan Kawal: tidak ikut menentukan, penimpaannya tetap kena bila menyebut orang lain.
  ids.C = await buat("Gama", null, { coTeamLeaderName: "COTL Gama" });
});

afterAll(async () => {
  await db.$executeRawUnsafe(BERSIH);
  await db.$executeRawUnsafe('TRUNCATE TABLE "organizations" RESTART IDENTITY CASCADE');
});

describe("isi penanda tangan dari Kawal – satu klik per paket", () => {
  it("tanpa data personel Kawal → pesan jelas, tidak ada yang berubah", async () => {
    const r = await klik();
    expect(r?.error).toMatch(/Belum ada data personel Kawal/);
    expect((await kontrak()).ppkName).toBe("PPK Lama");
  });

  it("tanpa contract.manage → ditolak", async () => {
    await snapshotBaru({ 9001: {}, 9002: { pengawasPusatUserId: 302, pengawasPusatNama: "TL Lain" } });
    sesi = { ...sesi, role: "site_manager" };
    const r = await klik();
    sesi = { ...sesi, role: "super_admin" };
    expect(r?.error).toMatch(/izin/);
    expect((await kontrak()).ppkName).toBe("PPK Lama");
  });

  it("satu klik: seragam → kontrak, tidak seragam → lokasi; coretan & NIP orang sebelumnya dilepas; TL tidak seragam disebut", async () => {
    const r = await klik();
    expect(r?.success).toMatch(/penanda tangan diisi dari Kawal/);
    expect(r?.peringatan).toMatch(/Team Leader tidak diisi/);
    expect(r?.peringatan).toMatch(/dilepas/);

    const k = await kontrak();
    // PPK seragam (101) → kontrak; coretan & NIP PPK Lama dilepas.
    expect(k).toMatchObject({ ppkName: "Umar Soleh, S.Pi, M.Si", ppkNip: null, ppkTtdKey: null });
    // COTL seragam (401) → kontrak.
    expect(k.coTeamLeaderName).toBe("Achmad Komar, ST");
    // TL tidak seragam → tidak ditebak.
    expect(k.teamLeaderName).toBe("TL Lama");
    // Wakil Sah & Pengawas tidak seragam → kontrak tetap.
    expect(k.wakilSahName).toBe("Wakil Kontrak");
    expect(k.supervisorName).toBeNull();

    const a = await lokasi(ids.A);
    // COTL: penimpaan lokasi orang lain dikosongkan beserta coretannya.
    expect(a).toMatchObject({ coTeamLeaderName: null, coTeamLeaderTtdKey: null });
    // Wakil Sah per lokasi; NIP & coretan Wakil Lokal Lama dilepas.
    expect(a).toMatchObject({ wakilSahName: "Wakil 9001", wakilSahNip: null, wakilSahTtdKey: null, supervisorName: "Pengawas 9001" });
    expect(await lokasi(ids.B)).toMatchObject({ wakilSahName: "Wakil 9002", supervisorName: "Pengawas 9002", coTeamLeaderName: null });
    // Lokasi tanpa Kawal: penimpaan COTL orang lain ikut dikosongkan supaya isi kontrak yang berlaku.
    expect((await lokasi(ids.C)).coTeamLeaderName).toBeNull();

    const jejak = await db.auditLog.findMany({ where: { action: "kawal.personel_isi" } });
    expect(jejak.length).toBeGreaterThanOrEqual(6);
    expect(jejak.every((j) => j.userId === ids.admin)).toBe(true);
  });

  it("klik kedua → sudah sesuai; isian manual sesudahnya tidak ditimpa sampai diklik lagi", async () => {
    expect((await klik())?.success).toMatch(/sudah sesuai Kawal/);
    await db.location.update({ where: { id: ids.A }, data: { supervisorName: "Diubah Manual" } });
    // Snapshot baru (sinkron) tidak menyentuh penanda tangan.
    await snapshotBaru({ 9001: {}, 9002: { pengawasPusatUserId: 302, pengawasPusatNama: "TL Lain" } });
    expect((await lokasi(ids.A)).supervisorName).toBe("Diubah Manual");
    // Klik lagi → kembali menurut Kawal.
    await klik();
    expect((await lokasi(ids.A)).supervisorName).toBe("Pengawas 9001");
  });
});
