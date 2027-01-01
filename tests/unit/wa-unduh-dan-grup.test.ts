// DUA BUG DARI DECISIONS 826, DITUTUP DI 828.
//
// 1. `unduhBerkas` menolak dokumen HTML ASLI ("bukan API WAHA") bila alamat
//    berkasnya bukan jalur berkas WAHA – mis. WAHA menyimpan media di S3 dengan
//    tautan bertanda tangan. Pemeriksaan "halaman web, bukan API" hanya masuk
//    akal untuk server WAHA sendiri.
// 2. `getGroupInfo` menebak 404 dari TEKS pesan (`/404/`), padahal sejak 826
//    pesan galat memuat alamat server. Alamat ber-port 4040 membuat galat
//    Cloudflare/halaman asing terbaca "grup tidak ditemukan".
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cfg = { baseUrl: "https://waha.contoh.id", apiKey: "kunci-uji", session: "default" };
vi.mock("@/lib/waha/config", async (asli) => ({
  ...(await asli<typeof import("@/lib/waha/config")>()),
  getWahaConfig: async () => cfg,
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
