// IDENTITAS ITEM BARU DI TEMPLATE ADENDUM TIDAK BOLEH MEMINJAM IDENTITAS ITEM LAMA.
//
// Laporan user 2027-01-01 (Kemadang, template rev6): "Ada baris dengan
// identitas kembar: XIII#4#+5, XIII#4#+6, XIII#4#+7, …". RAB aktif sudah punya
// item XIII.4 nomor 5–7 dari adendum SEBELUMNYA (kuncinya `XIII#4#+5` dst., ada
// di kolom tersembunyi). Item baru di bawah XIII.4 yang diberi nomor 5–7 dibuat
// berkunci sama, karena penjaga kembar hanya memeriksa sesama item baru.
//
// Dua akibat, dua-duanya salah:
// 1. Berkas yang sah ditolak, dengan saran "hapus salinannya" – mengikuti saran
//    itu membuang pekerjaan baru.
// 2. Lebih buruk: item lama di-HAPUS lalu item baru bernomor sama diwariskan
//    identitas item yang dihapus – progres, foto, realisasinya ikut, tanpa kabar.
//
// Sebaliknya, salinan sungguhan (uraian + harga sama, di induk yang sama) tetap
// harus ditolak: tanpa itu perbaikan kunci meloloskan salinan diam-diam.
// DECISIONS 829.
import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { ADENDUM_TEMPLATE_SHEET } from "@/lib/export/adendum-template-xlsx";

const { buildAdendumTemplateXlsx } = await import("@/lib/export/adendum-template-xlsx");
const { parseAdendumTemplate, AdendumTemplateError } = await import("@/lib/rab/adendum-template-parse");

type Node = Parameters<typeof buildAdendumTemplateXlsx>[0]["nodes"][number];

function node(
  id: string,
  parentId: string | null,
  kind: Node["kind"],
  code: string,
  name: string,
  lineageKey: string,
  vol?: number,
): Node {
  return {
    id,
    parentId,
    kind,
    code,
    name,
    lineageKey,
    unit: vol != null ? "m3" : null,
    volume: vol ?? null,
    unitPrice: vol != null ? 100_000 : null,
    amount: vol != null ? BigInt(vol * 100_000) : 0n,
  };
}

// RAB aktif rev6: XIII.4 punya item kontrak 1 dan item adendum lalu nomor 5.
const NODES: Node[] = [
  node("k", null, "kategori", "XIII", "PEKERJAAN LAIN-LAIN", "XIII"),
  node("s", "k", "sub", "4", "Pekerjaan pagar", "XIII#4"),
  node("a", "s", "item", "1", "Pagar BRC", "XIII#4#1", 10),
  node("b", "s", "item", "5", "Pintu pagar", "XIII#4#+5", 10),
];

async function buku() {
  const wb = new ExcelJS.Workbook();
  const buf = await buildAdendumTemplateXlsx({
    locationName: "Kemadang",
    packageName: "Paket uji",
    contractNumber: null,
    vendorName: null,
    revisionNo: 6,
    revisionId: "rev-6",
    totalValue: 2_000_000n,
    nodes: NODES,
  });
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  return wb;
}

function barisDari(ws: ExcelJS.Worksheet, nama: string): number {
  let hasil = -1;
  ws.eachRow((row, r) => {
    if (row.getCell(2).value === nama) hasil = r;
  });
  if (hasil < 0) throw new Error(`baris "${nama}" tidak ada`);
  return hasil;
}

/** Sisipkan baris kosong di `r` (seperti Insert di Excel), lalu isi sebagai item baru. */
function sisipItemBaru(
  ws: ExcelJS.Worksheet,
  r: number,
  isi: { kode: string; uraian: string; harga: number; vol: number },
) {
  ws.spliceRows(r, 0, []);
  ws.getCell(r, 1).value = isi.kode;
  ws.getCell(r, 2).value = isi.uraian;
  ws.getCell(r, 4).value = "m3";
  ws.getCell(r, 5).value = isi.harga;
  ws.getCell(r, 7).value = isi.vol;
}

const kunciDari = (h: ReturnType<typeof parseAdendumTemplate>, nama: string) =>
  h.nodes.find((n) => n.name === nama)?.lineageKey;

describe("item baru bernomor sama dengan item adendum lama", () => {
  it("disisipkan SESUDAH item lama: lolos, dua-duanya punya identitas sendiri", async () => {
    const wb = await buku();
    const ws = wb.getWorksheet(ADENDUM_TEMPLATE_SHEET)!;
    sisipItemBaru(ws, barisDari(ws, "Pintu pagar") + 1, { kode: "5", uraian: "Lampu taman", harga: 50_000, vol: 3 });

    const h = parseAdendumTemplate(wb);
    expect(kunciDari(h, "Pintu pagar")).toBe("XIII#4#+5");
    expect(kunciDari(h, "Lampu taman")).not.toBe("XIII#4#+5");
    expect(kunciDari(h, "Lampu taman")).toMatch(/^XIII#4#\+/);
  });

  it("disisipkan SEBELUM item lama (nomor lama digeser): lolos, item lama tetap beridentitas lamanya", async () => {
    const wb = await buku();
    const ws = wb.getWorksheet(ADENDUM_TEMPLATE_SHEET)!;
    const lama = barisDari(ws, "Pintu pagar");
    ws.getCell(lama, 1).value = "6"; // nomor tampil item lama digeser
    sisipItemBaru(ws, lama, { kode: "5", uraian: "Lampu taman", harga: 50_000, vol: 3 });

    const h = parseAdendumTemplate(wb);
    expect(kunciDari(h, "Pintu pagar")).toBe("XIII#4#+5");
    expect(kunciDari(h, "Lampu taman")).not.toBe("XIII#4#+5");
  });
});

describe("item lama di-HAPUS, item baru bernomor sama", () => {
  it("item baru TIDAK mewarisi identitas item yang dicabut", async () => {
    const wb = await buku();
    const ws = wb.getWorksheet(ADENDUM_TEMPLATE_SHEET)!;
    const lama = barisDari(ws, "Pintu pagar");
    ws.getCell(lama, 10).value = "HAPUS";
    sisipItemBaru(ws, lama + 1, { kode: "5", uraian: "Lampu taman", harga: 50_000, vol: 3 });

    const h = parseAdendumTemplate(wb);
    expect(h.dihapus.map((d) => d.lineageKey)).toEqual(["XIII#4#+5"]);
    expect(kunciDari(h, "Lampu taman")).not.toBe("XIII#4#+5");
  });
});

describe("identitas item baru membawa nomor revisi sumber template (DECISIONS 830)", () => {
  // Progres dijumlahkan per identitas di SELURUH riwayat lokasi. Item XIII#4#+5
  // yang dicabut adendum lama (tidak ada lagi di berkas rev6) tidak boleh
  // "dihidupkan" item baru bernomor sama beserta progres lamanya.
  const TANPA_ITEM_LAMA = NODES.filter((n) => n.lineageKey !== "XIII#4#+5");

  async function bukuTanpaItemLama() {
    const wb = new ExcelJS.Workbook();
    const buf = await buildAdendumTemplateXlsx({
      locationName: "Kemadang",
      packageName: "Paket uji",
      contractNumber: null,
      vendorName: null,
      revisionNo: 6,
      revisionId: "rev-6",
      totalValue: 1_000_000n,
      nodes: TANPA_ITEM_LAMA,
    });
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    return wb;
  }

  it("item baru bernomor 5 dari template rev6 → XIII#4#+r6.5, tidak pernah sama dengan kunci revisi lain", async () => {
    const wb = await bukuTanpaItemLama();
    const ws = wb.getWorksheet(ADENDUM_TEMPLATE_SHEET)!;
    sisipItemBaru(ws, barisDari(ws, "Pagar BRC") + 1, { kode: "5", uraian: "Lampu taman", harga: 50_000, vol: 3 });

    const kunci = kunciDari(parseAdendumTemplate(wb), "Lampu taman");
    expect(kunci).toBe("XIII#4#+r6.5");
    // Format lama (sebelum 830) dan buatan template revisi lain.
    expect(kunci).not.toBe("XIII#4#+5");
    expect(kunci).not.toBe("XIII#4#+r5.5");
  });

  it("berkas yang sama dibaca dua kali → kunci yang sama (pembacaan ulang arsip)", async () => {
    const wb = await bukuTanpaItemLama();
    const ws = wb.getWorksheet(ADENDUM_TEMPLATE_SHEET)!;
    sisipItemBaru(ws, barisDari(ws, "Pagar BRC") + 1, { kode: "", uraian: "Lampu taman", harga: 50_000, vol: 3 });
    const a = parseAdendumTemplate(wb).nodes.map((n) => n.lineageKey);
    const b = parseAdendumTemplate(wb).nodes.map((n) => n.lineageKey);
    expect(a).toEqual(b);
    expect(a).toContain("XIII#4#+r6.baru1");
  });
});

describe("salinan sungguhan tetap ditolak, dengan nomor baris", () => {
  it("uraian + harga sama dengan item lama di induk yang sama → ditolak, menyebut kedua baris", async () => {
    const wb = await buku();
    const ws = wb.getWorksheet(ADENDUM_TEMPLATE_SHEET)!;
    const asli = barisDari(ws, "Pintu pagar");
    // Disalin hanya kolom yang terlihat: kolom identitas tersembunyi tidak ikut.
    sisipItemBaru(ws, asli + 1, { kode: "5", uraian: "Pintu pagar", harga: 100_000, vol: 4 });

    const galat = (() => {
      try {
        parseAdendumTemplate(wb);
        return null;
      } catch (e) {
        return e;
      }
    })();
    expect(galat).toBeInstanceOf(AdendumTemplateError);
    const pesan = (galat as Error).message;
    expect(pesan).toContain(`Baris ${asli + 1}`);
    expect(pesan).toContain(`baris ${asli}`);
    expect(pesan).not.toMatch(/#/); // tanpa identitas mesin
  });

  it("nomornya diganti pun tetap terbaca salinan", async () => {
    const wb = await buku();
    const ws = wb.getWorksheet(ADENDUM_TEMPLATE_SHEET)!;
    sisipItemBaru(ws, barisDari(ws, "Pintu pagar") + 1, { kode: "8", uraian: "Pintu  pagar ", harga: 100_000, vol: 4 });
    expect(() => parseAdendumTemplate(wb)).toThrow(/sama dengan item di baris/);
  });

  it("dua item BARU yang sama persis → yang belakangan disebut salinan", async () => {
    const wb = await buku();
    const ws = wb.getWorksheet(ADENDUM_TEMPLATE_SHEET)!;
    const r = barisDari(ws, "Pintu pagar") + 1;
    sisipItemBaru(ws, r, { kode: "6", uraian: "Lampu taman", harga: 50_000, vol: 3 });
    sisipItemBaru(ws, r + 1, { kode: "7", uraian: "Lampu taman", harga: 50_000, vol: 2 });
    expect(() => parseAdendumTemplate(wb)).toThrow(new RegExp(`Baris ${r + 1} .*baris ${r}\\b`));
  });

  it("uraian sama tapi harga beda → item lain, lolos", async () => {
    const wb = await buku();
    const ws = wb.getWorksheet(ADENDUM_TEMPLATE_SHEET)!;
    sisipItemBaru(ws, barisDari(ws, "Pintu pagar") + 1, { kode: "8", uraian: "Pintu pagar", harga: 175_000, vol: 1 });
    expect(() => parseAdendumTemplate(wb)).not.toThrow();
  });
});
