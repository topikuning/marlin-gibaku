// USULAN PERSONEL KAWAL: TERIMA / TOLAK (DECISIONS 808).
//
// Yang dijaga:
//  1. terima → field MARLIN berubah, jejak audit lama & baru, coretan lokasi
//     yang bukan milik orang baru dilepas, NIP tidak disentuh tapi diingatkan;
//  2. tolak → usulan yang sama tidak diajukan lagi;
//  3. user id Kawal berganti → usulan muncul lagi;
//  4. tanpa `kawal.manage` → ditolak, tidak ada yang berubah;
//  5. tingkat kontrak tidak seragam → tidak bisa diterima;
//  6. nama yang dikirim layar tidak pernah ditulis apa adanya – usulan basi ditolak.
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
const aksesLokasi = new Set<string>();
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
    requireLocationAccess: async (_u: unknown, id: string) => {
      if (!aksesLokasi.has(id)) throw new asli.ForbiddenError("Tanpa akses lokasi");
    },
    hasLocationAccess: async (_u: unknown, id: string) => aksesLokasi.has(id),
    requestIp: async () => null,
  };
});

const { db } = await import("@/lib/db");
const { terimaUsulanPersonelAction, tolakUsulanPersonelAction, terimaSemuaPersonelAction } = await import(
  "@/lib/kawal/personel-actions"
);
const { usulanPersonelKawal } = await import("@/lib/kawal/personel-data");

const sfx = `pu${Date.now().toString(36)}`;
const ids = { org: "", admin: "", kontrak: "", paket: "", A: "", B: "", snap: "" };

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
        wakilSahUserId: 201,
        wakilSahNama: "Rusdi Widodo",
        pengawasPusatUserId: 301,
        pengawasPusatNama: "Abraham Endro, S.T",
        pengawasWilayahUserId: 401,
        pengawasWilayahNama: "Achmad Komar, ST",
        pengawasUserId: 500 + Number(kawalId),
        pengawasNama: `Pengawas ${kawalId}`,
        ...isi,
      },
    });
  }
  // Snapshot berikutnya harus lebih baru dari yang lama.
  await new Promise((r) => setTimeout(r, 5));
  return snap.id;
}

const form = (o: Record<string, string | number | null | undefined>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) if (v != null) f.set(k, String(v));
  return f;
};

async function usulan(peran: string, locationId: string | null = null) {
  const d = await usulanPersonelKawal(ids.org, { contractId: ids.kontrak });
  return d.paket.flatMap((p) => p.usulan).find((u) => u.peran === peran && u.locationId === locationId)!;
}

beforeAll(async () => {
  await db.$executeRawUnsafe(
    "TRUNCATE TABLE kawal_sarana_snapshots, kawal_location_snapshots, kawal_snapshots, kawal_location_maps, kontak_pengawas_kawal, kawal_personel_keputusan",
  );
  ids.org = (await db.organization.create({ data: { name: `Org ${sfx}`, slug: `o-${sfx}` } })).id;
  ids.admin = (await db.user.create({ data: { orgId: ids.org, username: `pu-${sfx}`, fullName: "Admin", passwordHash: "x", role: "super_admin" } })).id;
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
        wakilSahName: "Rusdi Widodo, S.E.",
        teamLeaderName: "TL Lama",
      },
    })
  ).id;
  const lokasi = async (nama: string, kawalId: number, o: Record<string, unknown> = {}) => {
    const id = (
      await db.location.create({
        data: { packageId: ids.paket, name: nama, slug: `${nama.toLowerCase()}-${sfx}`, village: nama, regency: "Contoh", province: "P", ...o },
      })
    ).id;
    await db.kawalLocationMap.create({ data: { kawalId, locationId: id, status: "dikonfirmasi" } });
    return id;
  };
  ids.A = await lokasi("Alfa", 9001, { supervisorName: "Pengawas Lama", supervisorTtdKey: "ttd/pengawas-lama.webp" });
  ids.B = await lokasi("Beta", 9002);
  aksesLokasi.add(ids.A).add(ids.B);
  ids.snap = await snapshotBaru({ 9001: {}, 9002: {} });
});

afterAll(async () => {
  await db.$executeRawUnsafe(
    "TRUNCATE TABLE kawal_sarana_snapshots, kawal_location_snapshots, kawal_snapshots, kawal_location_maps, kontak_pengawas_kawal, kawal_personel_keputusan",
  );
  await db.$executeRawUnsafe('TRUNCATE TABLE "organizations" RESTART IDENTITY CASCADE');
});

describe("usulan personel Kawal", () => {
  it("menyusun usulan: PPK beda, TL beda, Wakil Sah sama (gelar diabaikan), pengawas per lokasi", async () => {
    expect(await usulan("ppk")).toMatchObject({ status: "beda", nilaiMarlin: "PPK Lama", nilaiKawal: "Umar Soleh, S.Pi, M.Si" });
    expect(await usulan("wakil_sah", ids.A)).toMatchObject({ status: "sama", asalMarlin: "kontrak" });
    expect(await usulan("pengawas_lapangan", ids.A)).toMatchObject({ status: "beda", nilaiMarlin: "Pengawas Lama", userIdKawal: 9501 });
    expect(await usulan("pengawas_lapangan", ids.B)).toMatchObject({ status: "marlin_kosong", nilaiKawal: "Pengawas 9002" });
  });

  it("tanpa kawal.manage → ditolak, tidak ada yang berubah", async () => {
    sesi = { ...sesi, role: "site_manager" };
    const r = await terimaUsulanPersonelAction(undefined, form({ peran: "ppk", contractId: ids.kontrak, userIdKawal: 101, namaKawal: "Umar Soleh, S.Pi, M.Si" }));
    sesi = { ...sesi, role: "super_admin" };
    expect(r?.error).toMatch(/izin/);
    expect((await db.contract.findUniqueOrThrow({ where: { id: ids.kontrak } })).ppkName).toBe("PPK Lama");
    expect(await db.kawalPersonelKeputusan.count()).toBe(0);
  });

  it("tanpa akses lokasi → ditolak untuk usulan tingkat lokasi", async () => {
    aksesLokasi.delete(ids.A);
    const r = await terimaUsulanPersonelAction(
      undefined,
      form({ peran: "pengawas_lapangan", contractId: ids.kontrak, locationId: ids.A, userIdKawal: 9501, namaKawal: "Pengawas 9001" }),
    );
    aksesLokasi.add(ids.A);
    expect(r?.error).toMatch(/izin/);
    expect((await db.location.findUniqueOrThrow({ where: { id: ids.A } })).supervisorName).toBe("Pengawas Lama");
  });

  it("usulan basi (orang Kawal yang diklik sudah lain) → ditolak; nama kiriman layar tidak pernah ditulis", async () => {
    const r = await terimaUsulanPersonelAction(undefined, form({ peran: "ppk", contractId: ids.kontrak, userIdKawal: 999, namaKawal: "Nama Karangan Layar" }));
    expect(r?.error).toMatch(/berubah/);
    expect((await db.contract.findUniqueOrThrow({ where: { id: ids.kontrak } })).ppkName).toBe("PPK Lama");
  });

  it("terima PPK → nama kontrak berubah, coretan lama dilepas, NIP tidak disentuh tapi diingatkan, audit lama & baru", async () => {
    const r = await terimaUsulanPersonelAction(undefined, form({ peran: "ppk", contractId: ids.kontrak, userIdKawal: 101, namaKawal: "Umar Soleh, S.Pi, M.Si" }));
    expect(r?.success).toContain("Umar Soleh, S.Pi, M.Si");
    expect(r?.peringatan).toContain("NIP lama mungkin milik orang sebelumnya");
    expect(r?.peringatan).toContain("Coretan tanda tangan lama dilepas");
    const k = await db.contract.findUniqueOrThrow({ where: { id: ids.kontrak } });
    expect(k).toMatchObject({ ppkName: "Umar Soleh, S.Pi, M.Si", ppkNip: "198001012000011001", ppkTtdKey: null });
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "kawal.personel_diterima", resourceId: ids.kontrak } });
    expect(a.payload).toMatchObject({ peran: "ppk", sebelum: "PPK Lama", sesudah: "Umar Soleh, S.Pi, M.Si", userIdKawal: 101, ttdDilepas: true });
    expect(await usulan("ppk")).toMatchObject({ status: "sama" });
  });

  it("terima Pengawas Lapangan lokasi → penimpaan lokasi diisi, coretan pengawas lama lokasi dilepas", async () => {
    const r = await terimaUsulanPersonelAction(
      undefined,
      form({ peran: "pengawas_lapangan", contractId: ids.kontrak, locationId: ids.A, userIdKawal: 9501, namaKawal: "Pengawas 9001" }),
    );
    expect(r?.success).toBeTruthy();
    const l = await db.location.findUniqueOrThrow({ where: { id: ids.A } });
    expect(l).toMatchObject({ supervisorName: "Pengawas 9001", supervisorTtdKey: null });
    // Lokasi lain tidak tersentuh.
    expect((await db.location.findUniqueOrThrow({ where: { id: ids.B } })).supervisorName).toBeNull();
  });

  it("tolak → tidak diajukan lagi; user id Kawal berganti → muncul lagi", async () => {
    const r = await tolakUsulanPersonelAction(
      undefined,
      form({ peran: "pengawas_lapangan", contractId: ids.kontrak, locationId: ids.B, userIdKawal: 9502, namaKawal: "Pengawas 9002" }),
    );
    expect(r?.success).toMatch(/ditolak/);
    expect(await usulan("pengawas_lapangan", ids.B)).toMatchObject({ status: "marlin_kosong", ditolak: true });
    expect((await db.location.findUniqueOrThrow({ where: { id: ids.B } })).supervisorName).toBeNull();
    expect(await terimaUsulanPersonelAction(
      undefined,
      form({ peran: "pengawas_lapangan", contractId: ids.kontrak, locationId: ids.B, userIdKawal: 9502, namaKawal: "Pengawas 9002" }),
    )).toMatchObject({ error: expect.stringMatching(/berubah/) });

    await snapshotBaru({ 9001: { pengawasUserId: 9501, pengawasNama: "Pengawas 9001" }, 9002: { pengawasUserId: 7777, pengawasNama: "Pengawas Pengganti" } });
    expect(await usulan("pengawas_lapangan", ids.B)).toMatchObject({ status: "marlin_kosong", ditolak: false, userIdKawal: 7777 });
  });

  it("tingkat kontrak tidak seragam → tidak bisa diterima, kontrak tidak berubah", async () => {
    await snapshotBaru({ 9001: { pengawasPusatUserId: 301 }, 9002: { pengawasPusatUserId: 302, pengawasPusatNama: "TL Lain" } });
    const tl = await usulan("team_leader");
    expect(tl.status).toBe("tidak_seragam");
    expect(tl.sebaran.map((s) => s.userId).sort()).toEqual([301, 302]);
    const r = await terimaUsulanPersonelAction(undefined, form({ peran: "team_leader", contractId: ids.kontrak, userIdKawal: 301, namaKawal: "Abraham Endro, S.T" }));
    expect(r?.error).toBeTruthy();
    expect((await db.contract.findUniqueOrThrow({ where: { id: ids.kontrak } })).teamLeaderName).toBe("TL Lama");
  });

  it("terima semua satu paket: semua yang beda/belum diisi & belum ditolak diisi sekali klik; tidak seragam & ditolak dilewati", async () => {
    sesi = { ...sesi, role: "site_manager" };
    expect((await terimaSemuaPersonelAction(undefined, form({ contractId: ids.kontrak })))?.error).toMatch(/izin/);
    sesi = { ...sesi, role: "super_admin" };
    // TL tetap tidak seragam; Pengawas Lapangan Beta kini orang lain (7777).
    await snapshotBaru({
      9001: { pengawasPusatUserId: 301 },
      9002: { pengawasPusatUserId: 302, pengawasPusatNama: "TL Lain", pengawasUserId: 7777, pengawasNama: "Pengawas Pengganti" },
    });

    const sebelum = (await usulanPersonelKawal(ids.org, { contractId: ids.kontrak })).paket.flatMap((p) => p.usulan);
    const akan = sebelum.filter((u) => !u.ditolak && (u.status === "beda" || u.status === "marlin_kosong"));
    expect(akan.length).toBeGreaterThan(0);
    // Pengawas Lapangan Beta yang lama (9502) sudah ditolak, tapi orangnya kini 7777 → ikut.
    expect(akan.some((u) => u.peran === "pengawas_lapangan" && u.locationId === ids.B)).toBe(true);

    const r = await terimaSemuaPersonelAction(undefined, form({ contractId: ids.kontrak }));
    expect(r?.success).toContain(`${akan.length} penanda tangan`);
    const sesudah = (await usulanPersonelKawal(ids.org, { contractId: ids.kontrak })).paket.flatMap((p) => p.usulan);
    expect(sesudah.filter((u) => !u.ditolak && (u.status === "beda" || u.status === "marlin_kosong"))).toEqual([]);
    // Team Leader tidak seragam → tetap tidak tersentuh.
    expect((await db.contract.findUniqueOrThrow({ where: { id: ids.kontrak } })).teamLeaderName).toBe("TL Lama");
    expect((await db.location.findUniqueOrThrow({ where: { id: ids.B } })).supervisorName).toBe("Pengawas Pengganti");
    const jejak = await db.auditLog.count({ where: { action: "kawal.personel_diterima" } });
    expect(jejak).toBeGreaterThanOrEqual(akan.length + 2);
    // Tidak ada lagi yang bisa diisi → pesan jelas, bukan galat.
    expect((await terimaSemuaPersonelAction(undefined, form({ contractId: ids.kontrak })))?.success).toMatch(/Tidak ada/);
  });

  it("terima semua melewati lokasi yang tidak boleh diakses", async () => {
    await snapshotBaru({
      9001: { wakilSahUserId: 211, wakilSahNama: "Wakil Baru A" },
      9002: { wakilSahUserId: 212, wakilSahNama: "Wakil Baru B", pengawasPusatUserId: 302, pengawasPusatNama: "TL Lain", pengawasUserId: 7777, pengawasNama: "Pengawas Pengganti" },
    });
    aksesLokasi.delete(ids.B);
    const r = await terimaSemuaPersonelAction(undefined, form({ contractId: ids.kontrak }));
    aksesLokasi.add(ids.B);
    expect(r?.success).toContain("1 penanda tangan");
    expect(r?.peringatan).toMatch(/1 usulan .*tanpa akses/);
    expect((await db.location.findUniqueOrThrow({ where: { id: ids.A } })).wakilSahName).toBe("Wakil Baru A");
    expect((await db.location.findUniqueOrThrow({ where: { id: ids.B } })).wakilSahName).not.toBe("Wakil Baru B");
  });

  it("keputusan tidak bisa diubah (append-only)", async () => {
    const k = await db.kawalPersonelKeputusan.findFirstOrThrow();
    await expect(db.kawalPersonelKeputusan.update({ where: { id: k.id }, data: { keputusan: "diterima" } })).rejects.toThrow();
  });
});
