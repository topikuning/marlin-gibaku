/*
 * NOMOR WA PENGAWAS DARI KAWAL HANYA DIBACA DI TEMPAT YANG DIJAGA (DECISIONS 808).
 *
 * Nomor Team Leader, COTL, dan Pengawas Lapangan = data pribadi. Hanya untuk
 * yang punya `kawal.view` DAN akses lokasi itu. Paparan publik, tautan
 * berbagi, PDF, Excel, dan halaman cetak TIDAK memuatnya – user belum
 * memutuskan lain. Satu-satunya tempat nomor disimpan:
 * `kontak_pengawas_kawal`, dan yang membacanya cuma pintu-pintu di bawah.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const AKAR = join(__dirname, "../../src");
const BACA = /\bkontakPengawasKawal\b|\bkontakPengawasUntukLokasi\b|kontak_pengawas_kawal/;

/** Yang BOLEH menyebutnya: penulis (sinkron), pintu baca, dan dua halaman lokasi. */
const BOLEH = [
  "lib/kawal/sinkron.ts",
  "lib/kawal/queries.ts",
  "app/(app)/lokasi/[slug]/page.tsx",
  "app/(app)/lokasi/[slug]/kawal/page.tsx",
  "generated/",
];

function semuaBerkas(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return semuaBerkas(p);
    return /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

const rel = (p: string) => p.slice(AKAR.length + 1).replaceAll("\\", "/");

describe("kontak pengawas Kawal terjaga", () => {
  it("hanya pintu yang diizinkan yang membaca kontak pengawas", () => {
    const pelanggar = semuaBerkas(AKAR)
      .map(rel)
      .filter((r) => !BOLEH.some((b) => r.startsWith(b)))
      .filter((r) => BACA.test(readFileSync(join(AKAR, r), "utf8")));
    expect(pelanggar).toEqual([]);
  });

  it("halaman yang menampilkannya dijaga akses lokasi DAN kawal.view", () => {
    for (const r of ["app/(app)/lokasi/[slug]/page.tsx", "app/(app)/lokasi/[slug]/kawal/page.tsx"]) {
      const s = readFileSync(join(AKAR, r), "utf8");
      expect(s, r).toContain("requireLocationPage(");
      expect(s, r).toMatch(/"kawal\.view"/);
    }
  });

  it("paparan publik, ekspor, PDF, dan cetak tidak menyentuh nomor pengawas", () => {
    const zona = ["lib/paparan/", "lib/export/", "lib/pdf/", "app/cetak/", "app/api/"];
    const kena = semuaBerkas(AKAR)
      .map(rel)
      .filter((r) => zona.some((z) => r.startsWith(z)))
      .filter((r) => /waNumber|kontakPengawas|no_hp_pengawas/.test(readFileSync(join(AKAR, r), "utf8")));
    expect(kena).toEqual([]);
  });
});
