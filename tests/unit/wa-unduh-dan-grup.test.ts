// DUA BUG DARI DECISIONS 826, DITUTUP DI 828.
//
// 1. `unduhBerkas` menolak dokumen HTML ASLI ("bukan API WAHA") bila alamat
//    berkasnya bukan jalur berkas WAHA – mis. WAHA menyimpan media di S3 dengan
//    tautan bertanda tangan. Pemeriksaan "halaman web, bukan API" hanya masuk
//    akal untuk server WAHA sendiri.
// 2. `getGroupInfo` menebak 404 dari TEKS pesan (`/404/`), padahal sejak 826
//    pesan galat memuat alamat server. Alamat ber-port 4040 membuat galat
//    Cloudflare/halaman asing terbaca "grup tidak ditemukan".
//
// DECISIONS 831: penolakan 401/403 dari server WAHA menyebut API key, bukan
// "mungkin kedaluwarsa", dan galat membaca pengaturan tidak lagi ditelan.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cfg = { baseUrl: "https://waha.contoh.id", apiKey: "kunci-uji", session: "default" };
/** "ada" = pengaturan lengkap; "kosong" = getWahaConfig() null; "lempar" = DB gagal. */
let modeCfg: "ada" | "kosong" | "lempar" = "ada";
vi.mock("@/lib/waha/config", async (asli) => ({
  ...(await asli<typeof import("@/lib/waha/config")>()),
  getWahaConfig: async () => {
    if (modeCfg === "lempar") throw new Error("koneksi basis data terputus");
    return modeCfg === "kosong" ? null : cfg;
  },
}));

type Jawab = { body: string; status?: number; type: string };
let jawaban: Jawab;
const diminta: { url: string; kunci: string | null }[] = [];

beforeEach(() => {
  diminta.length = 0;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const h = new Headers(init?.headers);
    diminta.push({ url, kunci: h.get("x-api-key") });
    return new Response(jawaban.body, { status: jawaban.status ?? 200, headers: { "content-type": jawaban.type } });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  cfg.baseUrl = "https://waha.contoh.id";
  modeCfg = "ada";
});

describe("unduhBerkas: penolakan menyebut sebab yang benar (DECISIONS 831)", () => {
  const berkasWaha = "http://localhost:3000/api/files/default/foto.jpg";
  const ditolak = (status: number) => ({ body: JSON.stringify({ message: "Unauthorized" }), status, type: "application/json" });

  it("401 dari server WAHA dengan API key terkirim → API key ditolak, bukan kedaluwarsa", async () => {
    const { unduhBerkas } = await import("@/lib/waha/lampiran-tangkap");
    jawaban = ditolak(401);
    const galat = await unduhBerkas(berkasWaha).catch((e: Error) => e.message);
    expect(galat).toMatch(/menolak API key/);
    expect(galat).not.toMatch(/kedaluwarsa/);
    // Tidak diawali "Server berkas menolak": awalan itu diteruskan ke orang lapangan.
    expect(galat).not.toMatch(/^Server berkas menolak/);
  });

  it("pengaturan tak lengkap / API key tak terbuka → disebut begitu, bukan kedaluwarsa", async () => {
    const { unduhBerkas } = await import("@/lib/waha/lampiran-tangkap");
    modeCfg = "kosong";
    jawaban = ditolak(401);
    const galat = await unduhBerkas(berkasWaha).catch((e: Error) => e.message);
    expect(galat).toMatch(/API key-nya tidak bisa dibuka/);
    expect(galat).not.toMatch(/kedaluwarsa/);
    expect(diminta[0]?.kunci).toBeNull();
  });

  it("galat membaca pengaturan tidak ditelan: berhenti sebelum mengunduh", async () => {
    const { unduhBerkas } = await import("@/lib/waha/lampiran-tangkap");
    modeCfg = "lempar";
    jawaban = ditolak(401);
    await expect(unduhBerkas(berkasWaha)).rejects.toThrow(/Pengaturan WhatsApp tidak bisa dibaca.*basis data terputus/);
    expect(diminta).toHaveLength(0);
  });

  it("404 dari server WAHA tetap berarti berkasnya sudah kedaluwarsa", async () => {
    const { unduhBerkas } = await import("@/lib/waha/lampiran-tangkap");
    jawaban = ditolak(404);
    await expect(unduhBerkas(berkasWaha)).rejects.toThrow(/^Server berkas menolak \(404\).*kedaluwarsa/);
  });

  it("403 dari tautan S3 bertanda tangan tetap berarti kedaluwarsa", async () => {
    const { unduhBerkas } = await import("@/lib/waha/lampiran-tangkap");
    jawaban = { body: "<Error>Request has expired</Error>", status: 403, type: "application/xml" };
    await expect(
      unduhBerkas("https://ember.s3.ap-southeast-1.amazonaws.com/default/foto.jpg?X-Amz-Signature=abc"),
    ).rejects.toThrow(/^Server berkas menolak \(403\).*kedaluwarsa/);
  });
});

describe("unduhBerkas: dokumen HTML asli tidak ditolak", () => {
  it("HTML dari tautan S3 bertanda tangan terunduh utuh", async () => {
    const { unduhBerkas } = await import("@/lib/waha/lampiran-tangkap");
    jawaban = { body: "<html><body>Surat</body></html>", type: "text/html" };
    const buf = await unduhBerkas("https://ember.s3.ap-southeast-1.amazonaws.com/default/surat.html?X-Amz-Signature=abc");
    expect(buf.toString()).toContain("Surat");
  });

  it("halaman login Cloudflare Access tetap ditolak", async () => {
    const { unduhBerkas } = await import("@/lib/waha/lampiran-tangkap");
    jawaban = { body: "<html>login</html>", type: "text/html" };
    await expect(unduhBerkas("https://waha.contoh.id/cdn-cgi/access/login")).rejects.toThrow(/Cloudflare Access/);
  });
});

describe("getGroupInfo: 404 dibaca dari kode status, bukan dari teks pesan", () => {
  it("halaman asing di server ber-port 4040 tetap jadi galat, bukan 'grup tidak ditemukan'", async () => {
    const { getGroupInfo } = await import("@/lib/waha/client");
    cfg.baseUrl = "http://192.168.1.10:4040";
    jawaban = { body: "<html>aplikasi lain</html>", type: "text/html" };
    await expect(getGroupInfo("120363000000000001@g.us")).rejects.toThrow(/bukan API WAHA/);
  });

  it("404 asli dari WAHA tetap berarti grup tidak ada", async () => {
    const { getGroupInfo } = await import("@/lib/waha/client");
    jawaban = { body: JSON.stringify({ statusCode: 404, message: "Group not found" }), status: 404, type: "application/json" };
    await expect(getGroupInfo("120363000000000001@g.us")).resolves.toBeNull();
  });
});
