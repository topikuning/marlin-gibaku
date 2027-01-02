// DECISIONS 831: estimasi harga SATU PAKET (806) tidak boleh melewati lokasi
// tanpa jejak.
//
// Dulu lokasi yang gagal sebelum prosesnya tercatat hanya masuk log: layar
// berkata "dimulai untuk N lokasi", lalu satu lokasi diam selamanya. Sekarang
// ia tercatat sebagai proses `gagal` beserta sebabnya, di tempat yang sama
// dengan proses lain lokasi itu.
import { beforeEach, describe, expect, it, vi } from "vitest";

type Run = { id: string; data: Record<string, unknown> };
const dibuat: Run[] = [];
const diubah: { where: Record<string, unknown>; data: Record<string, unknown> }[] = [];
let latar: Promise<unknown> | null = null;
let lokasiGagalSiap = "";
let lokasiGagalJalan = "";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/audit", () => ({ audit: async () => {} }));
vi.mock("@/lib/auth/scope", () => ({ locationScopeWhere: () => ({}) }));
vi.mock("@/lib/auth/latar", () => ({
  jalankanDiLatar: (fn: () => Promise<unknown>) => {
    latar = fn();
    return latar;
  },
}));
vi.mock("@/lib/auth/session", () => ({
  ForbiddenError: class extends Error {},
  requireCapability: async () => ({ id: "u1", orgId: "o1", role: "super_admin" }),
  accessibleLocationIds: async () => null,
}));
vi.mock("@/lib/ai-hub/guard", () => ({
  getAiGuardConfig: async () => ({}),
  checkAiGuard: async () => {},
  AiGuardError: class extends Error {},
}));
vi.mock("@/lib/ai-hub/guard-rules", () => ({ batasJawabanMs: () => 60_000 }));
vi.mock("@/lib/ahsp/hsd-ai", () => ({
  siapkanTargetHarga: async (id: string) => {
    if (id === lokasiGagalSiap) throw new Error("katalog wilayah tidak terbaca");
    return { totalKosong: 3 };
  },
}));
vi.mock("@/lib/ahsp/hsd-ai-latar", () => ({
  jalankanUsulanSemua: async (_u: unknown, o: { locationId: string }) => {
    if (o.locationId === lokasiGagalJalan) throw new Error("provider AI tidak menjawab");
  },
}));
vi.mock("@/lib/db", () => ({
  db: {
    package: { findFirst: async () => ({ id: "p1" }) },
    location: { findMany: async () => [{ id: "L1" }, { id: "L2" }] },
    hsdUsulanRun: {
      findFirst: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const r = { id: `run${dibuat.length + 1}`, data };
        dibuat.push(r);
        return { id: r.id };
      },
      updateMany: async (a: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        diubah.push(a);
        return { count: 1 };
      },
    },
  },
}));

const PAKET = "7f3c2a10-0000-4000-8000-000000000001";

beforeEach(() => {
  dibuat.length = 0;
  diubah.length = 0;
  latar = null;
  lokasiGagalSiap = "";
  lokasiGagalJalan = "";
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("estimasi harga paket: lokasi yang gagal tercatat (DECISIONS 831)", () => {
  it("gagal sebelum prosesnya tercatat → dicatat sebagai proses gagal dengan sebabnya; lokasi lain tetap jalan", async () => {
    const { estimasiHargaPaketAction } = await import("@/lib/harga-wilayah/actions");
    lokasiGagalSiap = "L1";
    expect(await estimasiHargaPaketAction({ packageId: PAKET })).toEqual({ ok: true, lokasi: 2 });
    await latar;
    const l1 = dibuat.filter((r) => r.data.locationId === "L1");
    expect(l1).toHaveLength(1);
    expect(l1[0].data).toMatchObject({ status: "gagal", pendingSince: null, requestedById: "u1" });
    expect(String(l1[0].data.errorMessage)).toMatch(/gagal dimulai.*katalog wilayah tidak terbaca/);
    expect(dibuat.filter((r) => r.data.locationId === "L2")[0]?.data.status).toBe("menunggu");
  });

  it("gagal sesudah prosesnya tercatat → proses itu ditutup gagal, tidak menggantung 'menunggu'", async () => {
    const { estimasiHargaPaketAction } = await import("@/lib/harga-wilayah/actions");
    lokasiGagalJalan = "L2";
    await estimasiHargaPaketAction({ packageId: PAKET });
    await latar;
    const run = dibuat.find((r) => r.data.locationId === "L2");
    const tutup = diubah.find((u) => u.where.id === run?.id);
    expect(tutup?.where).toMatchObject({ status: "menunggu" });
    expect(tutup?.data).toMatchObject({ status: "gagal", pendingSince: null });
    expect(String(tutup?.data.errorMessage)).toMatch(/provider AI tidak menjawab/);
  });
});
