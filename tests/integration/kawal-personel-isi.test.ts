// "ISI DARI KAWAL" – PRATINJAU LALU KONFIRMASI PER PAKET (DECISIONS 811/812).
//
// Yang dijaga:
//  1. tanpa `contract.manage` → ditolak; tanpa centang / kunci basi → ditolak;
//  2. HANYA nama yang ditulis – NIP dan coretan tanda tangan TIDAK PERNAH
//     disentuh (teguran user 2026-11-29);
//  3. peran per lokasi: ada lokasi paket tanpa data Kawal → per lokasi, lokasi
//     itu tidak disentuh (teguran user: "pengawas lapangan tiap lokasi berbeda");
//  4. semua lokasi paket sepakat → kontrak; isian khusus lokasi orang lain
//     ikut diganti namanya, coretannya tetap;
//  5. hanya baris yang dicentang yang ditulis;
//  6. isian manual sesudahnya bertahan melewati sinkron.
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

const { dataPersonelKontrak } = await import("@/lib/kawal/personel-data");
const { rencanaIsiPaket, kunciTulis } = await import("@/lib/kawal/personel");

/** Kunci baris pratinjau saat ini – sama dengan yang dicentang di layar. */
async function kunci(contractId: string) {
  const d = (await dataPersonelKontrak(ids.org, contractId))!;
  return rencanaIsiPaket(d.kontrak, d.pasangan).tulis.map(kunciTulis);
}
async function klik(contractId = ids.kontrak, pilih?: string[]) {
  const f = new FormData();
  f.set("contractId", contractId);
  for (const k of pilih ?? (await kunci(contractId))) f.append("pilih", k);
  return isiPenandaTanganDariKawalAction(undefined, f);
}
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

describe("isi penanda tangan dari Kawal – pratinjau lalu konfirmasi", () => {
  it("tanpa data personel Kawal → pesan jelas, tidak ada yang berubah", async () => {
    const r = await klik(ids.kontrak, ["kontrak:ppk"]);
    expect(r?.error).toMatch(/Belum ada data personel Kawal/);
    expect((await kontrak()).ppkName).toBe("PPK Lama");
  });

  it("tanpa contract.manage → ditolak; tanpa centang → ditolak; kunci basi → ditolak", async () => {
    await snapshotBaru({ 9001: {}, 9002: { pengawasPusatUserId: 302, pengawasPusatNama: "TL Lain" } });
    sesi = { ...sesi, role: "site_manager" };
    expect((await klik())?.error).toMatch(/izin/);
    sesi = { ...sesi, role: "super_admin" };
    expect((await klik(ids.kontrak, []))?.error).toMatch(/Belum ada yang dicentang/);
    expect((await klik(ids.kontrak, ["kontrak:pengawas_lapangan"]))?.error).toMatch(/sudah berubah/);
    expect((await kontrak()).ppkName).toBe("PPK Lama");
  });

  it("HANYA yang dicentang ditulis, HANYA nama: NIP & coretan utuh; lokasi tanpa data Kawal tidak disentuh", async () => {
    const semua = await kunci(ids.kontrak);
    // PPK seragam (peran kontrak) → kontrak; TL tidak seragam → tidak ada barisnya.
    expect(semua).toContain("kontrak:ppk");
    expect(semua.some((k) => k.startsWith("kontrak:team_leader"))).toBe(false);
    // Ada lokasi paket tanpa data Kawal (Gama) → peran per lokasi diisi per lokasi.
    expect(semua.some((k) => k === "kontrak:pengawas_lapangan" || k === "kontrak:co_team_leader" || k === "kontrak:wakil_sah")).toBe(false);
    const tanpaPengawasBeta = semua.filter((k) => k !== `lokasi:pengawas_lapangan:${ids.B}`);

    const r = await klik(ids.kontrak, tanpaPengawasBeta);
    expect(r?.success).toMatch(/NIP dan coretan tanda tangan tidak diubah/);

    const k = await kontrak();
    expect(k).toMatchObject({ ppkName: "Umar Soleh, S.Pi, M.Si", ppkNip: "198001012000011001", ppkTtdKey: "ttd/ppk-lama.webp" });
    expect(k).toMatchObject({ teamLeaderName: "TL Lama", coTeamLeaderName: "COTL Lama", wakilSahName: "Wakil Kontrak", supervisorName: null });

    expect(await lokasi(ids.A)).toMatchObject({
      coTeamLeaderName: "Achmad Komar, ST",
      coTeamLeaderTtdKey: "ttd/cotl-lama.webp",
      wakilSahName: "Wakil 9001",
      wakilSahNip: "197001012000011001",
      wakilSahTtdKey: "ttd/ws-lama.webp",
      supervisorName: "Pengawas 9001",
    });
    // Beta: pengawasnya tidak dicentang → tetap kosong.
    expect(await lokasi(ids.B)).toMatchObject({ wakilSahName: "Wakil 9002", coTeamLeaderName: "Achmad Komar, ST", supervisorName: null });
    // Gama tanpa data Kawal: tidak disentuh.
    expect(await lokasi(ids.C)).toMatchObject({ coTeamLeaderName: "COTL Gama", supervisorName: null });

    const jejak = await db.auditLog.findMany({ where: { action: "kawal.personel_isi" } });
    expect(jejak.length).toBe(tanpaPengawasBeta.length);
    expect(jejak.every((j) => j.userId === ids.admin)).toBe(true);
  });

  it("isian manual sesudahnya bertahan melewati sinkron; pratinjau menampilkannya lagi sebagai sebelum → sesudah", async () => {
    await db.location.update({ where: { id: ids.A }, data: { supervisorName: "Diubah Manual" } });
    await snapshotBaru({ 9001: {}, 9002: { pengawasPusatUserId: 302, pengawasPusatNama: "TL Lain" } });
    expect((await lokasi(ids.A)).supervisorName).toBe("Diubah Manual");
    const d = (await dataPersonelKontrak(ids.org, ids.kontrak))!;
    const baris = rencanaIsiPaket(d.kontrak, d.pasangan).tulis.find((t) => kunciTulis(t) === `lokasi:pengawas_lapangan:${ids.A}`);
    expect(baris).toMatchObject({ sebelum: "Diubah Manual", nama: "Pengawas 9001" });
  });

  it("semua lokasi paket sepakat → diisi di kontrak; isian khusus lokasi orang lain ikut diganti namanya, coretannya tetap", async () => {
    const vendor = await db.vendor.create({ data: { orgId: ids.org, name: `PT Dua ${sfx}` } });
    const paket2 = (await db.package.create({ data: { orgId: ids.org, name: `Paket Dua ${sfx}`, stage: "pelaksanaan" } })).id;
    const k2 = (
      await db.contract.create({
        data: { packageId: paket2, vendorId: vendor.id, contractNumber: `KTR2/${sfx}`, contractValue: 1n, signedDate: new Date("2026-07-20"), coTeamLeaderName: "Achmad K." },
      })
    ).id;
    const l1 = (await db.location.create({ data: { packageId: paket2, name: "Satu", slug: `satu-${sfx}`, village: "Satu", regency: "C", province: "P", coTeamLeaderName: "Orang Lain", coTeamLeaderTtdKey: "ttd/ol.webp" } })).id;
    const l2 = (await db.location.create({ data: { packageId: paket2, name: "Dua", slug: `dua-${sfx}`, village: "Dua", regency: "C", province: "P" } })).id;
    await db.kawalLocationMap.create({ data: { kawalId: 9101, locationId: l1, status: "dikonfirmasi" } });
    await db.kawalLocationMap.create({ data: { kawalId: 9102, locationId: l2, status: "dikonfirmasi" } });
    await snapshotBaru({ 9001: {}, 9002: {}, 9101: { pengawasWilayahNama: "Achmad Komar, ST., MT" }, 9102: { pengawasWilayahNama: "Achmad Komar" } });

    const keys = await kunci(k2);
    expect(keys).toContain("kontrak:co_team_leader");
    // "Achmad K." di kontrak = orang yang sama (inisial) → tetap ditulis karena isian khusus Satu menyebut orang lain.
    await klik(k2, ["kontrak:co_team_leader"]);
    expect((await db.contract.findUniqueOrThrow({ where: { id: k2 } })).coTeamLeaderName).toBe("Achmad Komar, ST., MT");
    expect(await lokasi(l1)).toMatchObject({ coTeamLeaderName: "Achmad Komar, ST., MT", coTeamLeaderTtdKey: "ttd/ol.webp" });
    expect((await lokasi(l2)).coTeamLeaderName).toBeNull();
  });
});
