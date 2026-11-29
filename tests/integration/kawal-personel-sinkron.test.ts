// SINKRON PERSONEL & KONTAK WA PENGAWAS DARI KAWAL (DECISIONS 808).
//
// Lewat titik masuk yang sama dengan cron & tombol (`sinkronKawal`) terhadap
// Kawal TIRUAN. Yang dijaga:
// - respons berbentuk 2026-11-29 (tanpa `kurva_*_json`) berhasil, personel
//   tersimpan di snapshot TANPA nomor HP;
// - HANYA tiga nomor pengawas (TL, COTL, Pengawas Lapangan) yang tersimpan, dan
//   hanya di `kontak_pengawas_kawal`; nomor PPK, Wakil Sah, pelaksana,
//   direktur, PIC, penyuluh tidak ada di tabel mana pun;
// - nomor tidak pernah muncul di catatan/galat putaran maupun jejak audit;
// - kontak diperbarui tiap putaran berhasil – juga saat snapshot tidak berubah
//   – dan peran yang hilang dari Kawal ikut dihapus;
// - field personel yang hilang tidak menggagalkan sinkron, hanya dicatat;
// - tidak ada satu pun penanda tangan MARLIN yang berubah.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { responsKawal } from "../fixtures/kawal-sintetis";
import { barisKawal2911, TERLARANG } from "../fixtures/kawal-2026-11-29";

process.env.APP_ENV ??= "test";
process.env.SESSION_SECRET ??= "test-secret-0123456789abcdef-0123456789abcdef";
process.env.AI_SECRET_ENCRYPTION_KEY = "kunci-uji-kawal-0123456789abcdef";

vi.mock("server-only", () => ({}));

const { db } = await import("@/lib/db");
const { sinkronKawal } = await import("@/lib/kawal/sinkron");
const { bangunEws } = await import("@/lib/ews/builder");
const { setAkunKawal, KAWAL_ALAMAT_KEY, KAWAL_AKUN_KEY, KAWAL_SANDI_KEY, KAWAL_COOKIE_KEY } = await import(
  "@/lib/kawal/setelan"
);

const sfx = `kp${Date.now().toString(36)}`;
const FORM = `<html><head><meta name="csrf-token" content="t"></head><body>
<form method="post" action="/login"><input type="hidden" name="_token" value="t">
<input type="email" name="email"><input type="password" name="password"></form></body></html>`;

let respons: unknown = null;
const fetchTiruan = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  const cookie = new Headers(init?.headers).get("cookie") ?? "";
  const html = (s: string, h: Record<string, string> = {}) =>
    new Response(s, { status: 200, headers: { "content-type": "text/html", ...h } });
  if (url.pathname === "/" || (url.pathname === "/login" && (init?.method ?? "GET") === "GET")) {
    return html(FORM, { "set-cookie": "sesi=tamu; Path=/" });
  }
  if (url.pathname === "/login") {
    return new Response(null, { status: 302, headers: { location: "/knmp", "set-cookie": "sesi=masuk; Path=/" } });
  }
  if (url.pathname === "/knmp") return html("<html>Peta</html>");
  if (url.pathname === "/api/knmp/locations" && cookie.includes("sesi=masuk")) {
    return new Response(JSON.stringify(respons), { status: 200, headers: { "content-type": "application/json" } });
  }
  return html(FORM);
}) as typeof fetch;

const ids = { orgId: "", kontrak: "", A: "", B: "" };

async function bersihKawal() {
  await db.$executeRawUnsafe(
    "TRUNCATE TABLE kawal_sarana_snapshots, kawal_location_snapshots, kawal_snapshots, kawal_location_maps, kawal_sync_runs, kontak_pengawas_kawal, kawal_personel_keputusan",
  );
  await db.appSetting.deleteMany({
    where: { key: { in: [KAWAL_ALAMAT_KEY, KAWAL_AKUN_KEY, KAWAL_SANDI_KEY, KAWAL_COOKIE_KEY] } },
  });
}

const PENANDA_TANGAN_KONTRAK = {
  ppkName: "PPK MARLIN",
  wakilSahName: "Wakil MARLIN",
  supervisorName: "Pengawas MARLIN",
  teamLeaderName: "TL MARLIN",
  coTeamLeaderName: "COTL MARLIN",
};

beforeAll(async () => {
  await bersihKawal();
  const org = await db.organization.create({ data: { name: `Org KP ${sfx}`, slug: `kp-${sfx}` } });
  ids.orgId = org.id;
  const vendor = await db.vendor.create({ data: { orgId: org.id, name: "PT Contoh" } });
  const p = await db.package.create({ data: { orgId: org.id, name: `Paket ${sfx}`, stage: "pelaksanaan" } });
  ids.kontrak = (
    await db.contract.create({
      data: {
        packageId: p.id,
        vendorId: vendor.id,
        contractNumber: `KTR/P/${sfx}`,
        contractValue: 1_000_000_000n,
        signedDate: new Date("2026-07-20"),
        ...PENANDA_TANGAN_KONTRAK,
      },
    })
  ).id;
  const lokasi = (nama: string) =>
    db.location.create({
      data: { packageId: p.id, name: nama, slug: `${nama.toLowerCase()}-${sfx}`, village: nama, regency: "Contoh", province: "Provinsi Contoh" },
    });
  ids.A = (await lokasi("Bajo")).id;
  ids.B = (await lokasi("Ketapang")).id;
  await setAkunKawal({ alamat: "https://kawal.contoh.test", akun: "kontraktor@contoh.test", sandi: "rahasia" });
});

afterAll(async () => {
  await bersihKawal();
  await db.$executeRawUnsafe('TRUNCATE TABLE "organizations" RESTART IDENTITY CASCADE');
  await db.$disconnect();
});

const baris = (o: Partial<Parameters<typeof barisKawal2911>[0]> = {}) => [
  barisKawal2911({ id: 1, desa: "Desa Bajo", kabupaten: "Kab. Contoh", kontrak: `KTR/P/${sfx}`, ...o }),
  barisKawal2911({ id: 2, desa: "Ketapang", kabupaten: "Contoh", kontrak: `KTR/P/${sfx}`, pengawas: null, pengawasUserId: null, waPengawas: null, pengawasan: "Belum Onsite" }),
];

/** Semua isi tabel yang disentuh sinkron, sebagai satu teks. */
async function isiSemua(): Promise<string> {
  const rows = await db.$queryRawUnsafe<{ j: string }[]>(
    `SELECT row_to_json(t)::text AS j FROM kawal_location_snapshots t
     UNION ALL SELECT row_to_json(s)::text FROM kawal_sarana_snapshots s
     UNION ALL SELECT row_to_json(r)::text FROM kawal_sync_runs r
     UNION ALL SELECT row_to_json(k)::text FROM kontak_pengawas_kawal k
     UNION ALL SELECT row_to_json(m)::text FROM kawal_location_maps m
     UNION ALL SELECT row_to_json(a)::text FROM audit_logs a`,
  );
  return rows.map((r) => r.j).join("\n");
}

describe("sinkron personel Kawal", () => {
  it("bentuk 2026-11-29 tanpa kurva_*_json: berhasil, personel tersimpan, kurva yang tidak dikirim = kosong", async () => {
    respons = responsKawal(baris());
    const r = await sinkronKawal({ pemicu: "manual", fetchFn: fetchTiruan });
    expect(r).toMatchObject({ status: "berhasil", diterima: 2, berpasangan: 2 });
    const snap = await db.kawalLocationSnapshot.findFirstOrThrow({ where: { kawalId: 1 } });
    expect(snap).toMatchObject({
      ppkUserId: 101,
      ppkNama: "Umar Contoh, S.Pi, M.Si",
      ppkJabatan: "Kepala Balai Contoh",
      wakilSahUserId: 2001,
      pengawasPusatUserId: 301,
      pengawasPusatNama: "ABRAHAM CONTOH, S.T",
      pengawasWilayahUserId: 401,
      pengawasUserId: 501,
      pengawasNama: "Arulin Contoh S. Lolok,ST",
      pengawasKeterangan: "K3",
      picWilayahLabel: "Wilayah II",
      noKontrakPengawas: "KONSULTAN/CONTOH/1",
      nilaiKontrakPengawas: 12_500_000_000n,
      adaAdendum: true,
      labelAdendum: "Adendum 1",
    });
    expect(snap.tglAdendum?.toISOString().slice(0, 10)).toBe("2026-10-05");
    const kurva = snap.kurva as Record<string, unknown[]>;
    expect(kurva.k).toEqual([]);
    expect(kurva.kontrakKumulatif).toEqual([0, 1.5, 4.25, 9]);
    expect((await db.kawalLocationSnapshot.findFirstOrThrow({ where: { kawalId: 2 } })).pengawasanMentah).toBe("Belum Onsite");
  });

  it("HANYA nomor tiga peran pengawas yang tersimpan – dan hanya di kontak_pengawas_kawal", async () => {
    const kontak = await db.kontakPengawasKawal.findMany({ orderBy: [{ locationId: "asc" }, { peran: "asc" }] });
    const A = kontak.filter((k) => k.locationId === ids.A);
    expect(A.map((k) => [k.peran, k.waNumber, k.kawalUserId]).sort()).toEqual([
      ["co_team_leader", "6285255598568", 401],
      ["pengawas_lapangan", "6281234567003", 501],
      ["team_leader", "6282322754188", 301],
    ]);
    expect(A.find((k) => k.peran === "pengawas_lapangan")?.keterangan).toBe("K3");
    // Lokasi B tanpa Pengawas Lapangan di Kawal → tidak ada barisnya.
    expect(kontak.filter((k) => k.locationId === ids.B).map((k) => k.peran).sort()).toEqual(["co_team_leader", "team_leader"]);

    const isi = await isiSemua();
    for (const [k, v] of Object.entries(TERLARANG)) {
      expect(isi, k).not.toContain(v);
      if (/^0\d+$/.test(v)) expect(isi, k).not.toContain(`62${v.slice(1)}`);
    }
    // Nomor pengawas tidak ada di snapshot (append-only, tidak bisa dibuang lagi).
    const snapTeks = JSON.stringify(await db.$queryRawUnsafe("SELECT row_to_json(t)::text AS j FROM kawal_location_snapshots t"));
    for (const n of ["6285255598568", "6281234567003", "6282322754188", "85255598568", "082322754188"]) expect(snapTeks).not.toContain(n);
    // …dan tidak di catatan/galat putaran.
    const runTeks = JSON.stringify(await db.kawalSyncRun.findMany());
    for (const n of ["6285255598568", "6281234567003", "6282322754188", "85255598568", "082322754188", "3456"]) expect(runTeks).not.toContain(n);
  });

  it("penanda tangan MARLIN tidak tersentuh sinkron", async () => {
    const k = await db.contract.findUniqueOrThrow({ where: { id: ids.kontrak } });
    expect(k).toMatchObject(PENANDA_TANGAN_KONTRAK);
    const l = await db.location.findUniqueOrThrow({ where: { id: ids.A } });
    expect(l).toMatchObject({ wakilSahName: null, supervisorName: null, coTeamLeaderName: null });
  });

  it("EWS: Kawal mencatat adendum, MARLIN belum → informasi tingkat paket; sesudah adendum dicatat → hilang", async () => {
    await db.location.update({ where: { id: ids.A }, data: { status: "berjalan" } });
    const admin = await db.user.create({
      data: { orgId: ids.orgId, username: `kp-${sfx}`, fullName: "Admin", passwordHash: "x", role: "super_admin" },
      select: { id: true, orgId: true, username: true, email: true, fullName: true, role: true, mustChangePassword: true },
    });
    const adendum = async () => (await bangunEws(admin as never)).filter((w) => w.ruleId === "adendum_kawal");
    const w = await adendum();
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ severity: "sedang", kategori: "kontrak", href: expect.stringContaining("/kontrak") });
    expect(w[0]!.alasan).toContain("Adendum 1");
    await db.contractAmendment.create({
      data: { contractId: ids.kontrak, ccoNumber: `CCO/${sfx}`, valueDelta: 0n, endDateDelta: 0, reason: "uji", effectiveDate: new Date("2026-10-05"), createdById: admin.id },
    });
    expect(await adendum()).toEqual([]);
  });

  it("nomor berganti saja → snapshot tidak baru, kontak TETAP diperbarui; peran yang hilang dihapus", async () => {
    const sebelum = await db.kawalSnapshot.count();
    respons = responsKawal(baris({ waPusat: "0811-2222-3333" }));
    expect((await sinkronKawal({ pemicu: "cron", fetchFn: fetchTiruan })).status).toBe("tidak_berubah");
    expect(await db.kawalSnapshot.count()).toBe(sebelum);
    const tl = await db.kontakPengawasKawal.findUniqueOrThrow({ where: { locationId_peran: { locationId: ids.A, peran: "team_leader" } } });
    expect(tl.waNumber).toBe("6281122223333");
    expect(tl.snapshotId).not.toBeNull();

    respons = responsKawal(baris({ wilayah: null, wilayahUserId: null, waWilayah: null }));
    expect((await sinkronKawal({ pemicu: "cron", fetchFn: fetchTiruan })).status).toBe("berhasil");
    const cotl = await db.kontakPengawasKawal.findUnique({ where: { locationId_peran: { locationId: ids.A, peran: "co_team_leader" } } });
    expect(cotl).toBeNull();
  });

  it("nomor yang tidak bisa dipakai → kontak tanpa nomor + catatan tanpa nomornya", async () => {
    respons = responsKawal(baris({ waPusat: "0215551234" }));
    const r = await sinkronKawal({ pemicu: "cron", fetchFn: fetchTiruan });
    expect(r.status).toBe("berhasil");
    const tl = await db.kontakPengawasKawal.findUniqueOrThrow({ where: { locationId_peran: { locationId: ids.A, peran: "team_leader" } } });
    expect(tl).toMatchObject({ waNumber: null, nama: "ABRAHAM CONTOH, S.T" });
    const run = await db.kawalSyncRun.findUniqueOrThrow({ where: { id: r.runId! } });
    expect(run.catatan).toContain("no_hp_pengawas_pusat");
    expect(run.catatan).not.toContain("5551234");
    expect(r.pesan).not.toContain("5551234");
  });

  it("field personel hilang seluruhnya → sinkron tetap berhasil, dicatat, kontak dikosongkan", async () => {
    const tanpa = baris().map((b) => {
      const c = { ...b };
      for (const k of Object.keys(c)) if (/^(ppk|wakil_sah|pengawas|nama_pengawas|no_hp|direktur)/.test(k)) delete c[k];
      return c;
    });
    respons = responsKawal(tanpa);
    const r = await sinkronKawal({ pemicu: "cron", fetchFn: fetchTiruan });
    expect(r.status).toBe("berhasil");
    const run = await db.kawalSyncRun.findUniqueOrThrow({ where: { id: r.runId! } });
    expect(run.catatan).toMatch(/tidak ada di respons/);
    expect(await db.kontakPengawasKawal.count()).toBe(0);
  });
});
