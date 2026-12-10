// PASANGKAN DARI SISI LOKASI MARLIN (DECISIONS 818).
//
// Keluhan user 2026-12-10: *"ada lokasi yang tidak cocok, padahal namanya
// jelas ada yang sama. lalu aku gimana mencocokkannya?!"* – baris Kawal yang
// tidak dikenali pencocok otomatis dibuang tanpa jejak, dan "Lokasi MARLIN
// tanpa pasangan" tidak punya tombol apa pun.
//
// Yang dijaga, lewat titik masuk sungguhan (sinkron → layar → aksi):
//  1. beda spasi saja ("Kedung Segog" vs "Kedungsegog") dipasangkan otomatis;
//  2. baris yang dibuang dari snapshot tetap ada identitasnya untuk dipilih,
//     dan usulan teratas per lokasi menunjuk baris yang benar (nama mirip,
//     titik dekat);
//  3. memasangkan dari sisi lokasi berhasil, pesannya jujur bahwa angkanya baru
//     datang di sinkron berikutnya, dan sinkron berikutnya memang membawanya;
//  4. dari sisi lokasi, baris yang sudah berpasangan TIDAK bisa digeser diam-diam;
//     baris yang tidak dikenal ditolak; tanpa `kawal.manage` ditolak.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { barisKawal, responsKawal } from "../fixtures/kawal-sintetis";

process.env.APP_ENV ??= "test";
process.env.SESSION_SECRET ??= "test-secret-0123456789abcdef-0123456789abcdef";
process.env.AI_SECRET_ENCRYPTION_KEY = "kunci-uji-kawal-0123456789abcdef";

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
    requireLocationAccess: async () => {},
    requestIp: async () => null,
  };
});

const { db } = await import("@/lib/db");
const { sinkronKawal } = await import("@/lib/kawal/sinkron");
const { setAkunKawal, KAWAL_ALAMAT_KEY, KAWAL_AKUN_KEY, KAWAL_SANDI_KEY, KAWAL_COOKIE_KEY } = await import(
  "@/lib/kawal/setelan"
);
const { dataPencocokanKawal, kawalUntukLokasi } = await import("@/lib/kawal/queries");
const { petaKawalAction } = await import("@/lib/kawal/peta-actions");

const sfx = `pl${Date.now().toString(36)}`;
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

const ids = { org: "", admin: "", ketapang: "", kedung: "", batah: "", kuta: "" };

async function bersih() {
  await db.$executeRawUnsafe(
    "TRUNCATE TABLE kawal_sarana_snapshots, kawal_location_snapshots, kawal_snapshots, kawal_location_maps, kawal_sync_runs, kawal_latest_rows, kontak_pengawas_kawal",
  );
  await db.appSetting.deleteMany({
    where: { key: { in: [KAWAL_ALAMAT_KEY, KAWAL_AKUN_KEY, KAWAL_SANDI_KEY, KAWAL_COOKIE_KEY] } },
  });
}

function pasang(kawalId: number | null, locationId: string, arah = "lokasi") {
  const f = new FormData();
  f.set("aksi", "pasangkan");
  if (kawalId != null) f.set("kawalId", String(kawalId));
  f.set("locationId", locationId);
  f.set("arah", arah);
  return petaKawalAction(undefined, f);
}

beforeAll(async () => {
  await bersih();
  ids.org = (await db.organization.create({ data: { name: `Org PL ${sfx}`, slug: `pl-${sfx}` } })).id;
  ids.admin = (
    await db.user.create({
      data: { orgId: ids.org, username: `pl-${sfx}`, fullName: "Admin", passwordHash: "x", role: "super_admin" },
    })
  ).id;
  sesi = { id: ids.admin, orgId: ids.org, role: "super_admin" };
  const paket = await db.package.create({ data: { orgId: ids.org, name: `Paket ${sfx}`, stage: "pelaksanaan" } });
  const lokasi = (nama: string, kab: string, gps?: [number, number]) =>
    db.location.create({
      data: {
        packageId: paket.id,
        name: nama,
        slug: `${nama.toLowerCase().replace(/\s+/g, "-")}-${sfx}`,
        village: nama,
        regency: kab,
        province: "Provinsi Contoh",
        gpsLat: gps?.[0],
        gpsLng: gps?.[1],
      },
    });
  ids.ketapang = (await lokasi("Ketapang", "Contoh")).id;
  ids.kedung = (await lokasi("Kedungsegog", "Batang")).id;
  ids.batah = (await lokasi("Batah Timur", "Bangkalan")).id;
  ids.kuta = (await lokasi("Kuta", "Lombok Tengah", [-8.89, 116.28])).id;
  await setAkunKawal({ alamat: "https://kawal.contoh.test", akun: "kontraktor@contoh.test", sandi: "rahasia" });
  respons = responsKawal([
    barisKawal({ id: 1, nama: "KNMP Ketapang", desa: "Ketapang", kabupaten: "Contoh" }),
    // Beda spasi saja → otomatis (818).
    barisKawal({ id: 5, nama: "KNMP Kedung Segog", desa: "Kedung Segog", kabupaten: "Kab. Batang" }),
    // Salah ketik satu huruf → dibuang dari snapshot, tapi jadi usulan teratas.
    barisKawal({ id: 2, nama: "KNMP Batah Timor", desa: "Batah Timor", kabupaten: "Kabupaten Bangkalan" }),
    // Nama ditulis lain sama sekali, titiknya 150 m dari lokasi MARLIN.
    barisKawal({ id: 3, nama: "KNMP Mandalika", desa: "Kute", kabupaten: "Lombok Tengah", lat: "-8.8910000", lng: "116.2810000" }),
    barisKawal({ id: 4, nama: "KNMP Jauh", desa: "Jauh", kabupaten: "Entah" }),
  ]);
});

afterAll(async () => {
  await bersih();
  await db.$executeRawUnsafe('TRUNCATE TABLE "organizations" RESTART IDENTITY CASCADE');
  await db.$disconnect();
});

describe("pasangkan dari sisi lokasi MARLIN", () => {
  it("sinkron: beda spasi dipasangkan otomatis; sisanya dibuang dari snapshot tapi tetap ada di daftar baris", async () => {
    const r = await sinkronKawal({ pemicu: "manual", fetchFn: fetchTiruan });
    expect(r).toMatchObject({ status: "berhasil", diterima: 5, berpasangan: 2, antre: 0, dibuang: 3 });
    const peta = await db.kawalLocationMap.findMany({ orderBy: { kawalId: "asc" } });
    expect(peta.map((p) => [p.kawalId, p.locationId, p.basis])).toEqual([
      [1, ids.ketapang, "desa_kabupaten"],
      [5, ids.kedung, "desa_kabupaten"],
    ]);
    expect((await db.kawalLatestRow.findMany()).map((d) => d.kawalId).sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it("layar: lokasi tanpa pasangan mendapat usulan baris yang benar di urutan teratas", async () => {
    const d = await dataPencocokanKawal(ids.org, { pilihKawal: true });
    expect(d.lokasiBebas.map((l) => l.id).sort()).toEqual([ids.batah, ids.kuta].sort());
    const pilih = d.pilihKawal!;
    expect(pilih.daftarAda).toBe(true);
    expect(pilih.baris.map((b) => b.kawalId).sort()).toEqual([2, 3, 4]);
    const per = new Map(pilih.perLokasi.map((p) => [p.lokasi.id, p]));
    expect(per.get(ids.batah)!.usulan[0]).toMatchObject({ kawalId: 2, mirip: true, kabupatenSama: true });
    const kuta = per.get(ids.kuta)!.usulan[0];
    expect(kuta).toMatchObject({ kawalId: 3, kabupatenSama: true });
    expect(kuta.jarakKm!).toBeLessThan(0.5);
    expect(per.get(ids.kuta)!.sekabupaten).toEqual([3]);

    // Tab lain tidak memuat daftar yang bisa seribu baris.
    expect((await dataPencocokanKawal(ids.org)).pilihKawal).toBeNull();
  });

  it("dari sisi lokasi: baris yang sudah berpasangan, tak dikenal, atau tanpa pilihan ditolak", async () => {
    expect((await pasang(1, ids.kuta))?.error).toContain("sudah berpasangan dengan lokasi MARLIN lain");
    expect((await pasang(999, ids.kuta))?.error).toContain("tidak ada di data Kawal");
    expect((await pasang(null, ids.kuta))?.error).toBe("Pilih baris Kawal-nya dulu.");
    const peta = await db.kawalLocationMap.findUniqueOrThrow({ where: { kawalId: 1 } });
    expect(peta.locationId).toBe(ids.ketapang);

    sesi = { ...sesi, role: "site_manager" };
    expect((await pasang(2, ids.batah))?.error).toContain("izin");
    sesi = { ...sesi, role: "super_admin" };
    expect(await db.kawalLocationMap.count({ where: { kawalId: 2 } })).toBe(0);
  });

  it("memasangkan baris yang dibuang: tersimpan sebagai keputusan orang, pesannya jujur soal angka", async () => {
    const r = await pasang(2, ids.batah);
    expect(r?.success).toBe(
      "KNMP Batah Timor dipasangkan dengan Batah Timur. Angka Kawal-nya muncul sesudah sinkron berikutnya. Tekan Sinkron sekarang bila ingin segera.",
    );
    expect(await db.kawalLocationMap.findUniqueOrThrow({ where: { kawalId: 2 } })).toMatchObject({
      locationId: ids.batah,
      status: "dikonfirmasi",
      decidedById: ids.admin,
    });
    const log = await db.auditLog.findFirstOrThrow({
      where: { action: "kawal.peta", resourceId: ids.batah },
      orderBy: { createdAt: "desc" },
    });
    expect(log.payload).toMatchObject({ aksi: "pasangkan", arah: "lokasi", kawalId: 2 });

    const d = await dataPencocokanKawal(ids.org, { pilihKawal: true });
    const p = d.berpasangan.find((x) => x.lokasi.id === ids.batah)!;
    expect(p.baris.namaKnmp).toBe("KNMP Batah Timor");
    expect(p.status).toBe("dikonfirmasi");
    expect(d.pilihKawal!.baris.map((b) => b.kawalId).sort()).toEqual([3, 4]);
    // Belum ada angka sampai sinkron berikutnya.
    expect((await kawalUntukLokasi([ids.batah])).has(ids.batah)).toBe(false);
  });

  it("sinkron berikutnya membawa angka Kawal untuk pasangan manual itu, keputusannya tetap", async () => {
    const r = await sinkronKawal({ pemicu: "manual", fetchFn: fetchTiruan });
    expect(r).toMatchObject({ status: "berhasil", berpasangan: 3, dibuang: 2 });
    expect((await kawalUntukLokasi([ids.batah])).get(ids.batah)).toBeTruthy();
    expect(await db.kawalLocationMap.findUniqueOrThrow({ where: { kawalId: 2 } })).toMatchObject({
      locationId: ids.batah,
      status: "dikonfirmasi",
    });
  });
});
