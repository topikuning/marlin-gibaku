import type ExcelJS from "exceljs";
import { bacaAngkaLokal } from "@/lib/rab/angka-lokal";
import type { FlatNode } from "@/lib/rab/flatten";
import {
  ADENDUM_HEADER_ROW,
  ADENDUM_INDUK_COL,
  ADENDUM_JENIS_COL,
  ADENDUM_SUMBER_COL,
  ADENDUM_SUMBER_PREFIX,
  ADENDUM_SUMBER_ROW,
  ADENDUM_TEMPLATE_MARKER,
  ADENDUM_TEMPLATE_SHEET,
} from "@/lib/export/adendum-template-xlsx";

/**
 * Baca TEMPLATE KERJA ADENDUM kembali menjadi `FlatNode[]` — bentuk yang sama
 * dengan keluaran `flattenParsedRab`, supaya seluruh mesin pratinjau impor yang
 * sudah ada (diff terhadap RAB aktif, peringatan realisasi lepas, peringatan
 * harga item lama bergeser) bekerja tanpa diubah sedikit pun. DECISIONS 216.
 *
 * Bukan `hps-parser`: template punya bentuk sendiri (kolom kontrak DAN kolom
 * adendum berdampingan) dan identitas barisnya eksplisit lewat `lineageKey`,
 * bukan ditebak dari struktur kode seperti pada HPS mentah.
 */

const EPS = 1e-6;
/** Kolom template (1-indexed) — cerminan `adendum-template-xlsx`. */
const C_KODE = 1;
const C_URAIAN = 2;
const C_VOL_KONTRAK = 3;
const C_SATUAN = 4;
const C_HARGA = 5;
const C_JUMLAH_KONTRAK = 6;
const C_VOL_ADENDUM = 7;
const C_KETERANGAN = 10;
const C_LINEAGE = 11;

/**
 * Kolom yang dibaca pelacak backup volume & analisa (DECISIONS baru
 * 2026-10-07): Volume Adendum dan Harga Satuan. Template yang kolom volumenya
 * diberi rumus ke sheet backup tambahan ditelusuri seperti berkas KKP.
 */
export const KOLOM_RINCIAN_TEMPLATE = { vol: C_VOL_ADENDUM, price: C_HARGA } as const;

export class AdendumTemplateError extends Error {}

export type HasilTemplateAdendum = {
  nodes: FlatNode[];
  /** Item kontrak yang DINYATAKAN dicabut lewat kolom Keterangan = HAPUS. */
  dihapus: { lineageKey: string; code: string; name: string }[];
  /** Item kontrak yang volumenya dijadikan 0 — TETAP ada, nilainya nol. */
  volumeNol: { lineageKey: string; code: string; name: string }[];
  /** Baris ber-volume NEGATIF – ditolak, tidak diikutkan, dan disebut. */
  volumeNegatif: { lineageKey: string; code: string; name: string; volume: number }[];
  /** Item baru yang disisipkan user (tanpa lineageKey). */
  itemBaru: { code: string; name: string; kategori: string }[];
};

/** Apakah workbook ini template adendum terbitan MARLIN? */
export function isAdendumTemplate(wb: ExcelJS.Workbook): boolean {
  const ws = wb.getWorksheet(ADENDUM_TEMPLATE_SHEET);
  if (!ws) return false;
  return String(ws.getCell(ADENDUM_HEADER_ROW, C_LINEAGE).value ?? "").trim() === ADENDUM_TEMPLATE_MARKER;
}

/**
 * Dari revisi MANA template ini dibuat?
 *
 * `null` = bukan template adendum sama sekali. Selain itu selalu mengembalikan
 * nomornya; `revisionId` bisa `null` untuk berkas yang sudah beredar sebelum
 * penanda mesinnya ada — dan berkas-berkas itulah yang ada di tangan orang
 * sekarang, jadi barisan judulnya dibaca sebagai cadangan. Membiarkannya lolos
 * berarti cacat yang dilaporkan 2026-09-12 tetap terjadi pada berkas lama.
 */
export function sumberRevisiTemplate(
  wb: ExcelJS.Workbook,
): { revisionNo: number; revisionId: string | null } | null {
  if (!isAdendumTemplate(wb)) return null;
  const ws = wb.getWorksheet(ADENDUM_TEMPLATE_SHEET)!;

  const penanda = String(ws.getCell(ADENDUM_SUMBER_ROW, ADENDUM_SUMBER_COL).value ?? "").trim();
  if (penanda.startsWith(ADENDUM_SUMBER_PREFIX)) {
    const sisa = penanda.slice(ADENDUM_SUMBER_PREFIX.length);
    const pisah = sisa.indexOf(":");
    const no = Number.parseInt(pisah >= 0 ? sisa.slice(0, pisah) : sisa, 10);
    if (Number.isFinite(no)) {
      const id = pisah >= 0 ? sisa.slice(pisah + 1).trim() : "";
      return { revisionNo: no, revisionId: id || null };
    }
  }

  // Cadangan: kalimat di barisan judul ("… RAB revisi aktif #1").
  for (let r = 1; r < ADENDUM_HEADER_ROW; r++) {
    const teks = String(ws.getCell(r, 1).value ?? "");
    const m = /revisi aktif #(\d+)/i.exec(teks);
    if (m) return { revisionNo: Number.parseInt(m[1]!, 10), revisionId: null };
  }
  return null;
}

/**
 * Pembaca angka BERSAMA. Versi lama di sini membiarkan `Number("")` yang
 * bernilai **0** lolos sebagai angka sah, sehingga sel `#REF!`, rumus tanpa
 * hasil ter-cache, spasi, `"n/a"`, dan objek richText semuanya menjadi
 * **volume 0** tanpa satu pun galat - pekerjaan bernilai ratusan juta lenyap
 * diam-diam. Sel `Date` bahkan menghasilkan angka omong kosong. Audit
 * 2026-09-01.
 */
const angka = bacaAngkaLokal;

function teks(v: ExcelJS.CellValue): string {
  if (v == null) return "";
  if (typeof v === "object") {
    if ("richText" in v) return (v as { richText: { text: string }[] }).richText.map((t) => t.text).join("");
    if ("result" in v) return teks((v as { result: ExcelJS.CellValue }).result);
    if ("text" in v) return String((v as { text: string }).text);
  }
  return String(v).trim();
}

/** Uraian untuk dibandingkan: spasi dirapatkan, huruf kecil. */
function uraianBaku(s: string): string {
  return s.replace(/\s+/g, " ").trim().toLowerCase();
}

export function parseAdendumTemplate(wb: ExcelJS.Workbook): HasilTemplateAdendum {
  const ws = wb.getWorksheet(ADENDUM_TEMPLATE_SHEET);
  if (!ws) throw new AdendumTemplateError(`Sheet "${ADENDUM_TEMPLATE_SHEET}" tidak ditemukan.`);

  const nodes: FlatNode[] = [];
  const dihapus: HasilTemplateAdendum["dihapus"] = [];
  const volumeNol: HasilTemplateAdendum["volumeNol"] = [];
  const volumeNegatif: HasilTemplateAdendum["volumeNegatif"] = [];
  const itemBaru: HasilTemplateAdendum["itemBaru"] = [];

  /** Tumpukan induk berjalan: lineageKey per kedalaman, untuk item baru. */
  let kategoriBerjalan: { lineageKey: string; name: string } | null = null;
  let indukBerjalan: string | null = null;
  /**
   * TUMPUKAN INDUK BERDASARKAN INDENTASI — cadangan untuk berkas yang sudah
   * beredar sebelum kolom induk ada.
   *
   * Indentasi kolom Uraian ditulis eksportir sebagai kedalaman pohon sejak
   * template pertama, jadi berkas lama pun membawanya. Ia dipakai HANYA bila
   * kolom induk kosong, dan tidak pernah menimpanya.
   */
  const tumpukan: { key: string; depth: number }[] = [];
  /** Berapa item baru sudah disisipkan di bawah satu induk — untuk lineageKey. */
  const barisBaruPerInduk = new Map<string, number>();
  /** Semua lineageKey yang sudah dipakai – penjaga kunci kembar (F-3). */
  const kunciTerpakai = new Set<string>();
  /** lineageKey → nomor baris pertama yang memakainya (deteksi baris disalin). */
  const barisPerLineage = new Map<string, number>();
  /** Baris item yang DIIKUTKAN – bahan deteksi salinan tanpa kolom identitas. */
  const barisItem: { r: number; induk: string | null; uraian: string; harga: number | null; baru: boolean }[] = [];
  let sortOrder = 0;

  /*
   * SEMUA IDENTITAS YANG SUDAH DIPAKAI BERKAS INI DIBACA DULU – termasuk baris
   * HAPUS – sebelum satu pun item baru diberi kunci.
   *
   * Dulu penjaga ini hanya berisi kunci item baru. Item yang ditambahkan adendum
   * SEBELUMNYA sudah berkunci `induk#+kode` (dibuat di sini juga), jadi item
   * baru bernomor sama dibuat berkunci persis sama: berkas yang sah ditolak
   * "identitas kembar", dan item lama yang di-HAPUS malah diwariskan ke item
   * baru beserta progres dan fotonya. Laporan Kemadang 2027-01-01 (DECISIONS 829).
   *
   * Sengaja hanya dari BERKAS, bukan dari database: pembacaan ulang berkas yang
   * sama (rincian/arsip) harus menghasilkan kunci yang sama.
   */
  for (let r = ADENDUM_HEADER_ROW + 1; r <= ws.rowCount; r++) {
    const k = teks(ws.getCell(r, C_LINEAGE).value);
    if (k) kunciTerpakai.add(k);
  }
  /** Awalan kunci item baru: nomor revisi sumber template (DECISIONS 830). */
  const sumber = sumberRevisiTemplate(wb);
  const awalanKunciBaru = sumber ? `r${sumber.revisionNo}.` : "";

  for (let r = ADENDUM_HEADER_ROW + 1; r <= ws.rowCount; r++) {
    const kode = teks(ws.getCell(r, C_KODE).value);
    const nama = teks(ws.getCell(r, C_URAIAN).value);
    if (!kode && !nama) continue;
    // Baris total di kaki tabel: tidak berkode dan bukan bagian pohon.
    if (!kode && nama.toUpperCase().startsWith("NILAI KONTRAK")) continue;

    const lineageKey = teks(ws.getCell(r, C_LINEAGE).value);
    const indukTertulis = teks(ws.getCell(r, ADENDUM_INDUK_COL).value);
    const jenisTertulis = teks(ws.getCell(r, ADENDUM_JENIS_COL).value);
    /*
     * KEDALAMAN DARI INDENTASI, bukan dari jumlah "#" pada kunci.
     *
     * Menghitung "#" tampak masuk akal sampai satu kode kembar muncul: kunci
     * kode kedua sudah mengandung "#" sebagai akhiran pembeda, bukan sebagai
     * pemisah jalur, dan kedalamannya langsung terbaca satu tingkat terlalu
     * dalam. Indentasi ditulis eksportir apa adanya dan tidak punya beban ganda.
     */
    // Excel tidak menyimpan `indent="0"` — sel tanpa indentasi memang berarti
    // kedalaman 0 (kategori akar), bukan kedalaman yang tidak diketahui.
    const indentSel = ws.getCell(r, C_URAIAN).alignment?.indent;
    const kedalaman = typeof indentSel === "number" ? indentSel : 0;
    while (tumpukan.length > 0 && tumpukan[tumpukan.length - 1]!.depth >= kedalaman) tumpukan.pop();
    /** Induk baris ini: yang TERTULIS menang, indentasi jadi cadangannya. */
    const indukBaris = (): string | null =>
      indukTertulis || (tumpukan.length > 0 ? tumpukan[tumpukan.length - 1]!.key : null);
    const volKontrak = angka(ws.getCell(r, C_VOL_KONTRAK).value);
    const volAdendum = angka(ws.getCell(r, C_VOL_ADENDUM).value);
    const harga = angka(ws.getCell(r, C_HARGA).value);
    const jumlahKontrak = angka(ws.getCell(r, C_JUMLAH_KONTRAK).value);
    const keterangan = teks(ws.getCell(r, C_KETERANGAN).value).toUpperCase();
    const adaAngkaItem = volKontrak != null || volAdendum != null || harga != null;

    if (lineageKey) {
      /*
       * IDENTITAS HARUS TUNGGAL.
       *
       * Cara tercepat membuat baris item baru — dan yang paling sering dipakai
       * orang — adalah MENYALIN baris lama supaya format dan rumusnya ikut.
       * Salinan itu membawa serta lineageKey di kolom tersembunyi, jadi dua
       * baris mengaku sebagai item kontrak yang sama. Tanpa penjagaan, yang
       * belakangan menimpa yang duluan diam-diam: satu item hilang dari RAB
       * hasil adendum tanpa sepatah kata pun, dan realisasi lapangannya ikut
       * menggantung. Disebutkan sekarang, dengan nomor barisnya.
       */
      const sebelumnya = barisPerLineage.get(lineageKey);
      if (sebelumnya != null) {
        throw new AdendumTemplateError(
          `Baris ${r} ("${nama || kode}") memakai identitas item yang sama dengan baris ${sebelumnya}. ` +
            `Ini terjadi kalau baris lama DISALIN untuk membuat item baru. Hapus baris ${r}, lalu sisipkan ` +
            `baris KOSONG (klik kanan nomor baris → Insert) dan ketik isinya.`,
        );
      }
      barisPerLineage.set(lineageKey, r);

      // ── Baris kontrak yang sudah ada ──────────────────────────────────
      const induk = indukBaris();
      // Item dikenali dari kolom KONTRAK (volume/harga), bukan dari kolom
      // isian: kalau dikenali dari kolom VOLUME ADENDUM, item yang isiannya
      // dikosongkan user akan berubah menjadi "kategori" dan seluruh anak
      // sesudahnya salah induk.
      const isItem = volKontrak != null || harga != null;

      if (!isItem) {
        // Kategori/sub/grup: nilainya diturunkan dari anak, tidak dibaca.
        const parent = induk || null;
        nodes.push({
          // Jenis baris judul DITULIS di berkas; tanpa penanda itu (berkas yang
          // sudah beredar) jatuh ke dugaan lama — akar = kategori, sisanya sub.
          kind:
            jenisTertulis === "kategori" || jenisTertulis === "sub" || jenisTertulis === "grup"
              ? jenisTertulis
              : parent == null
                ? "kategori"
                : "sub",
          code: kode,
          name: nama,
          volume: null,
          unit: null,
          unitPrice: null,
          amount: 0n,
          lineageKey,
          parentLineageKey: parent,
          sortOrder: sortOrder++,
          // Baris judul tidak membawa nomor baris: yang ditunjuk orang saat
          // membetulkan angka selalu ITEMnya (DECISIONS 608).
          excelRow: null,
        });
        if (parent == null) kategoriBerjalan = { lineageKey, name: nama };
        indukBerjalan = lineageKey;
        tumpukan.push({ key: lineageKey, depth: kedalaman });
        continue;
      }

      // Cocok LONGGAR, bukan persis. Sebelumnya `=== "HAPUS"`, sehingga
      // "Hapus item", "HAPUS?", atau "hapus saja" diabaikan TANPA SUARA dan
      // itemnya tetap masuk dengan volume dari kolom G — niat mencabut yang
      // ditulis nyaris benar hilang tanpa kabar. Audit 2026-09-01.
      if (/\bHAPUS\b/.test(keterangan)) {
        // DINYATAKAN dicabut. Barisnya TIDAK diikutkan; diff terhadap RAB aktif
        // yang akan melaporkannya sebagai item hilang — termasuk peringatan
        // keras bila item itu sudah punya realisasi.
        dihapus.push({ lineageKey, code: kode, name: nama });
        continue;
      }

      const vol = volAdendum ?? 0;
      /*
       * Volume NEGATIF ditolak, bukan diterima diam-diam.
       *
       * Sebelumnya `G10 = -3` menghasilkan `amount` negatif dan total kategori
       * negatif, dan yang muncul di pratinjau hanya "volume berubah dari 2,5 ke
       * -3" tanpa mengatakan bahwa angka itu mustahil. DECISIONS 203 sudah
       * menetapkan sebaliknya untuk impor jadwal: *"Nilai negatif ditolak
       * dengan menyebut baris & minggunya. Sebelumnya parser diam-diam
       * mengubahnya jadi 0 - persis jenis perubahan-tanpa-memberi-tahu yang
       * sedang diperbaiki di sini."* Jalur adendum kini ikut.
       *
       * DITOLAK, bukan dibetulkan jadi 0: pekerjaan-kurang dinyatakan dengan
       * MENURUNKAN volume, bukan dengan volume negatif, jadi angka negatif di
       * sini selalu salah ketik atau rumus yang meleset.
       */
      if (vol < -EPS) {
        volumeNegatif.push({ lineageKey, code: kode, name: nama, volume: vol });
        continue;
      }
      // Volume 0 BUKAN penghapusan (DECISIONS 216): item tetap tercantum
      // dengan nilai nol. Dicatat supaya bisa disebut di pratinjau — user perlu
      // melihat bahwa maksudnya tidak diterjemahkan jadi "dihapus".
      if (Math.abs(vol) < EPS && (volKontrak ?? 0) > EPS) {
        volumeNol.push({ lineageKey, code: kode, name: nama });
      }

      // Baris yang volumenya TIDAK disentuh memakai Jumlah Kontrak APA ADANYA
      // (angka dokumen), bukan hasil kali ulang — harga satuan dokumen sudah
      // dibulatkan 2 desimal sehingga round(vol×harga) meleset dari kontrak
      // (DECISIONS 212). Hanya baris yang volumenya berubah yang dihitung.
      const tetap = volKontrak != null && Math.abs(vol - volKontrak) < EPS;
      const amount =
        tetap && jumlahKontrak != null
          ? BigInt(Math.round(jumlahKontrak))
          : BigInt(Math.round(vol * (harga ?? 0)));

      nodes.push({
        kind: "item",
        code: kode,
        name: nama,
        volume: vol,
        unit: teks(ws.getCell(r, C_SATUAN).value) || null,
        unitPrice: harga,
        amount,
        lineageKey,
        parentLineageKey: induk || null,
        sortOrder: sortOrder++,
        excelRow: r,
      });
      barisItem.push({ r, induk: induk || null, uraian: uraianBaku(nama), harga, baru: false });
      // Item BISA punya anak (mis. baris rincian di bawah pekerjaan berharga).
      // Tumpukan karena itu memuat item juga — kalau tidak, baris di bawahnya
      // naik satu tingkat dan berpindah induk diam-diam.
      tumpukan.push({ key: lineageKey, depth: kedalaman });
      continue;
    }

    // ── Baris TANPA lineageKey = item baru yang disisipkan user ─────────
    /*
     * Baris bertulisan TAPI tanpa satu angka pun DITOLAK, tidak dilewati.
     *
     * Dulu baris begini dianggap "catatan" dan dilewati diam-diam. Padahal
     * bentuk itu jauh lebih sering berarti item baru yang belum selesai diketik
     * — orang mengisi Uraian, tertunda, lalu mengirim berkasnya. Melewatinya
     * berarti pekerjaan yang sudah dituliskan orang lenyap dari adendum tanpa
     * ada yang memberi tahu, dan barunya ketahuan saat nilai kontrak tidak
     * cocok. Baris yang benar-benar kosong (tanpa kode DAN tanpa uraian) sudah
     * dilewati di atas, jadi yang sampai ke sini memang ada tulisannya.
     */
    if (!adaAngkaItem) {
      throw new AdendumTemplateError(
        `Baris ${r} ("${nama || kode}") ada tulisannya tapi tanpa angka sama sekali. ` +
          `Volume Adendum dan Harga Satuan dua-duanya kosong. Kalau ini item baru, lengkapi ` +
          `Harga Satuan dan VOLUME ADENDUM; kalau bukan, kosongkan barisnya.`,
      );
    }
    const induk = indukBerjalan ?? kategoriBerjalan?.lineageKey ?? null;
    if (!induk) {
      throw new AdendumTemplateError(
        `Baris ${r} ("${nama || kode}") berada di luar kategori mana pun. Sisipkan item baru DI DALAM kategori yang sesuai.`,
      );
    }
    if (harga == null || harga <= 0) {
      throw new AdendumTemplateError(
        `Item baru "${nama || kode}" (baris ${r}) belum diisi Harga Satuan. Item baru wajib punya harga. Hanya item kontrak lama yang harganya sudah tetap.`,
      );
    }
    const urut = (barisBaruPerInduk.get(induk) ?? 0) + 1;
    barisBaruPerInduk.set(induk, urut);
    /*
     * lineageKey item baru dibuat dari kodenya; ditandai "+" supaya tidak pernah
     * bentrok dengan lineage kontrak lama yang sudah punya realisasi.
     *
     * Kodenya BOLEH kembar — "-" sebagai bullet, atau dua baris sama-sama "1" —
     * jadi kuncinya disufiks sampai bebas tabrakan, seperti `dedup` di
     * `flatten.ts`. Tanpa itu keduanya berkunci sama: pratinjau diam, lalu
     * penyimpanan ditolak `@@unique([revisionId, lineageKey])` di tengah jalan
     * dan yang sampai ke user pesan mentah Prisma. Audit 2026-09-15 (F-3).
     *
     * Kuncinya membawa NOMOR REVISI SUMBER template (`induk#+r6.5`). Progres
     * dijumlahkan per lineageKey di seluruh riwayat lokasi, jadi item yang
     * dicabut adendum LAMA – tidak ada lagi di berkas ini – tidak boleh hidup
     * kembali lewat item baru bernomor sama. Nomor revisi yang pernah aktif
     * tidak pernah dipakai ulang (`revisionNo` = maks + 1, revisi aktif tidak
     * bisa dihapus), jadi kunci buatan template revisi lain tidak mungkin sama.
     * Tetap deterministik per berkas. Berkas tanpa penanda revisi jatuh ke
     * bentuk lama. DECISIONS 830.
     */
    const dasarKunci = `${induk}#+${awalanKunciBaru}${kode || `baru${urut}`}`;
    let key = dasarKunci;
    for (let n = 2; kunciTerpakai.has(key); n++) key = `${dasarKunci}#${n}`;
    kunciTerpakai.add(key);
    const vol = volAdendum ?? 0;
    nodes.push({
      kind: "item",
      code: kode || `B${urut}`,
      name: nama,
      volume: vol,
      unit: teks(ws.getCell(r, C_SATUAN).value) || null,
      unitPrice: harga,
      amount: BigInt(Math.round(vol * harga)),
      lineageKey: key,
      parentLineageKey: induk,
      sortOrder: sortOrder++,
      excelRow: r,
    });
    barisItem.push({ r, induk, uraian: uraianBaku(nama), harga, baru: true });
    itemBaru.push({ code: kode || `B${urut}`, name: nama, kategori: kategoriBerjalan?.name ?? induk });
  }

  /*
   * SALINAN TANPA KOLOM IDENTITAS TETAP DITOLAK.
   *
   * Baris yang disalin hanya kolom terlihatnya (A–J) tidak membawa identitas,
   * jadi terbaca item BARU. Sebelum DECISIONS 829 salinan seperti itu kebetulan
   * tertangkap oleh kunci kembar – dan hanya bila nomornya tidak diubah. Sejak
   * kunci item baru tidak lagi bisa bentrok, yang menangkapnya aturan ini:
   * item baru yang uraian DAN harga satuannya sama dengan item lain di induk yang
   * sama adalah pekerjaan yang sama dua kali. Nomor dan volume tidak dibanding –
   * salinan yang nomornya digeser tetap salinan.
   */
  const salinan: string[] = [];
  for (const b of barisItem) {
    if (!b.baru || !b.uraian || b.harga == null) continue;
    const asli = barisItem.find(
      (x) =>
        x !== b &&
        (!x.baru || x.r < b.r) &&
        x.induk === b.induk &&
        x.uraian === b.uraian &&
        x.harga != null &&
        Math.abs(x.harga - b.harga!) < EPS,
    );
    if (asli) salinan.push(`Baris ${b.r} sama dengan item di baris ${asli.r}`);
  }
  if (salinan.length > 0) {
    throw new AdendumTemplateError(
      `${salinan.slice(0, 3).join("; ")}${salinan.length > 3 ? `; +${salinan.length - 3} lainnya` : ""}: ` +
        `uraian dan harga satuannya sama, di bawah induk yang sama. Kalau barisnya salinan, hapus. ` +
        `Kalau maksudnya mengubah volume, ubah VOLUME ADENDUM di baris aslinya saja. ` +
        `Kalau memang pekerjaan lain, bedakan uraiannya.`,
    );
  }

  if (nodes.filter((n) => n.kind === "item").length === 0) {
    throw new AdendumTemplateError("Tidak ada baris pekerjaan yang terbaca di template.");
  }

  // Nilai induk = Σ anak, dihitung dari bawah ke atas. Sengaja TIDAK memakai
  // apportionment seperti `flattenParsedRab`: di sini daunnya sudah bilangan
  // rupiah bulat (sebagian ANGKA DOKUMEN yang wajib dipakai apa adanya), jadi
  // membagi-bagi selisih pembulatan ke bawah justru akan mengubahnya.
  const anakDari = new Map<string, FlatNode[]>();
  for (const n of nodes) {
    if (!n.parentLineageKey) continue;
    const arr = anakDari.get(n.parentLineageKey) ?? [];
    arr.push(n);
    anakDari.set(n.parentLineageKey, arr);
  }
  /*
   * ITEM BISA PUNYA ANAK, dan anaknya ikut dihitung.
   *
   * Versi sebelumnya berhenti begitu bertemu baris ber-harga — `if (kind ===
   * "item") return n.amount` — dengan anggapan item selalu daun. Di RAB KKP
   * anggapan itu tidak berlaku: ada item yang bersarang di bawah item lain
   * (mis. `IX#IX.2#17#2` di bawah `IX#IX.2#17`). Anak-anak itu luput dari
   * kategori mana pun, dan uangnya lenyap dari total tanpa satu pun peringatan
   * — dilaporkan user 2026-09-12 sebagai selisih Rp 35 juta pada berkas yang
   * jumlah kolomnya di Excel justru pas.
   *
   * Nilai item sendiri TIDAK ditimpa: pada sisi aktif nilai induk ber-harga
   * memang tidak mencakup anaknya (keduanya dijumlahkan terpisah), jadi yang
   * ditambahkan ke atas adalah nilai sendiri PLUS anak.
   */
  const hitung = (n: FlatNode): bigint => {
    let t = n.kind === "item" ? n.amount : 0n;
    for (const c of anakDari.get(n.lineageKey) ?? []) t += hitung(c);
    if (n.kind !== "item") n.amount = t;
    return t;
  };
  /*
   * INVARIAN SEBELUM PULANG: tidak ada anak yatim.
   *
   * Baris induk bisa dibuang di tengah jalan — HAPUS di kolom Keterangan,
   * volume negatif, atau baris judul yang dihapus user karena dikira hiasan —
   * sementara anak-anaknya tetap terbaca dengan `parentLineageKey` menunjuk
   * kunci yang sudah tidak ada. `hitung()` hanya berjalan dari akar, jadi
   * rupiah anak itu tidak pernah sampai ke kategori: totalnya menyusut tanpa
   * satu kalimat pun di pratinjau.
   *
   * Yang lebih buruk datang belakangan: `createRevisionFromNodes` menolak
   * "orphan node" — dan penolakan itu terjadi SESUDAH draft adendum lama
   * dihapus. Jadi kegagalannya harus muncul DI SINI, saat berkasnya dibaca,
   * selagi belum ada yang hilang. Audit 2026-09-15 (F-2).
   */
  const kunciNode = new Set(nodes.map((n) => n.lineageKey));
  const yatim = nodes.filter((n) => n.parentLineageKey && !kunciNode.has(n.parentLineageKey));
  if (yatim.length > 0) {
    const contoh = yatim
      .slice(0, 3)
      .map((n) => `"${n.name || n.code}" (induknya "${n.parentLineageKey}")`)
      .join(", ");
    throw new AdendumTemplateError(
      `${yatim.length} baris kehilangan induknya: ${contoh}${yatim.length > 3 ? ", …" : ""}. ` +
        `Baris induknya dihapus, di-HAPUS, atau bervolume negatif sementara rinciannya dibiarkan. ` +
        `Hapus rinciannya sekalian, atau kembalikan baris induknya.`,
    );
  }

  /*
   * Dan tidak ada kunci kembar. Pagar ini berdiri walau `dedup` di atas sudah
   * menjaga item baru: baris LAMA yang tersalin dua kali membawa lineageKey yang
   * sama, dan penolakannya dulu baru datang dari constraint DB — sesudah draft
   * lama hilang, dengan pesan mentah Prisma. Audit 2026-09-15 (F-3).
   */
  if (kunciNode.size !== nodes.length) {
    // Disebut dengan NOMOR BARIS, bukan kunci mesin: yang dibuka orang adalah
    // Excel-nya, dan `XIII#4#+5` tidak menunjuk baris mana pun (DECISIONS 829).
    const barisPerKunci = new Map<string, FlatNode[]>();
    for (const n of nodes) barisPerKunci.set(n.lineageKey, [...(barisPerKunci.get(n.lineageKey) ?? []), n]);
    const kembar = [...barisPerKunci.values()]
      .filter((xs) => xs.length > 1)
      .map((xs) => `baris ${xs.map((x) => x.excelRow ?? `"${x.name || x.code}"`).join(" dan ")}`);
    throw new AdendumTemplateError(
      `Ada baris yang mengaku item yang sama: ${kembar.slice(0, 3).join("; ")}${kembar.length > 3 ? "; …" : ""}. ` +
        `Kemungkinan ada baris yang tersalin dua kali. Hapus salinannya.`,
    );
  }

  for (const n of nodes) if (!n.parentLineageKey) hitung(n);

  return { nodes, dihapus, volumeNol, volumeNegatif, itemBaru };
}
