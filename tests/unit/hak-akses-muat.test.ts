// DECISIONS 831: hak akses yang diatur Super Admin (793) dan gagal dimuat
// SEJAK AWAL tidak boleh diganti diam-diam dengan hak bawaan program.
//
// Dulu `muat()` menelan galatnya dan `can()` memakai bawaan. Hak yang sudah
// DICABUT Super Admin dari suatu peran berlaku lagi selama basis data
// tersendat, dan satu-satunya jejaknya baris `console.error`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let rows: { role: string; capability: string; boleh: boolean }[] = [];
let gagal = false;
vi.mock("@/lib/db", () => ({
  db: {
    hakAksesPeran: {
      findMany: async () => {
        if (gagal) throw new Error("basis data tersendat");
        return rows;
      },
    },
  },
}));

const muat = () => import("@/lib/hak-akses/muat");
const authz = () => import("@/lib/authz");

beforeEach(() => {
  vi.resetModules();
  vi.spyOn(console, "error").mockImplementation(() => {});
  gagal = false;
  rows = [];
});
afterEach(() => vi.restoreAllMocks());

describe("pemuat hak akses (DECISIONS 831)", () => {
  it("gagal sejak awal: permintaan bersesi ditolak, bukan jalan dengan hak bawaan", async () => {
    const m = await muat();
    gagal = true;
    await m.pastikanHakAkses(); // pemuatnya sendiri tidak melempar – `next build` ikut lewat sini
    expect(m.hakAksesTermuat()).toBe(false);
    expect(() => m.wajibHakAksesTermuat()).toThrow(m.HakAksesBelumTermuat);
    expect(() => m.wajibHakAksesTermuat()).toThrow(/belum bisa dimuat/);
  });

  it("sudah pernah termuat lalu tersendat: pengaturan terakhir Super Admin tetap berlaku", async () => {
    const m = await muat();
    // Bentuk yang disimpan aksi "cabut dari PM" – jenjang ikut mencabut dari Site Manager.
    rows = [
      { role: "project_manager", capability: "photo.manage_others", boleh: false },
      { role: "site_manager", capability: "photo.manage_others", boleh: false },
    ];
    await m.pastikanHakAkses();
    gagal = true;
    await m.segarkanHakAkses();
    expect(() => m.wajibHakAksesTermuat()).not.toThrow();
    const { can } = await authz();
    expect(can("project_manager", "photo.manage_others")).toBe(false);
  });

  it("basis data pulih: permintaan berikutnya jalan lagi tanpa menunggu", async () => {
    const m = await muat();
    gagal = true;
    await m.pastikanHakAkses();
    expect(() => m.wajibHakAksesTermuat()).toThrow();
    gagal = false;
    await m.pastikanHakAkses();
    expect(() => m.wajibHakAksesTermuat()).not.toThrow();
  });
});
