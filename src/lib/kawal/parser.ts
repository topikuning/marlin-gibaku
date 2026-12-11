import { z } from "zod";
import { normalizeWaTarget } from "@/lib/contacts/model";
import { PETA_PERAN_KAWAL, PERAN_PENGAWAS } from "./peran";

/**
 * PARSER KETAT RESPONS KAWAL `/api/knmp/locations` (DECISIONS 690).
 *
 * Bentuknya dibuktikan dari uji sambungan ke Kawal sungguhan (2026-10-18:
 * 96 baris × 110 field), bukan ditebak. Aturannya:
 *
 * - Yang diambil HANYA field di bawah. Sisanya – nomor HP, nama personel,
 *   `*_user_id`, `token_id`, CCTV, gambar – tidak pernah keluar dari fungsi
 *   ini, jadi tidak mungkin tersimpan.
 * - Field yang dipakai HILANG dari respons, atau tipenya BERUBAH, = gagal keras
 *   untuk seluruh tarikan. Tidak ada yang disimpan setengah. Endpoint ini tidak
 *   berdokumen; perubahan diam-diam harus terdengar, bukan ditoleransi.
 * - Nilai KOSONG (null / teks kosong) boleh: lokasi baru di Kawal wajar belum
 *   punya SPMK atau kurva.
 * - Angka boleh datang sebagai angka atau teks angka – Kawal sendiri memakai
 *   keduanya (mis. `nilai_lokasi` angka, `nilai_add1_kontrak_penyedia` teks).
 *   Rupiah boleh berformat (`1.250.000`, `Rp 1.250.000,-`) – DECISIONS 700.
 * - Pengecualian dari "gagal keras": `nilai` sarana (DECISIONS 700) dan
 *   `nilai_add1..3_kontrak_penyedia` (DECISIONS 819) berupa teks yang bukan
 *   angka sama sekali disimpan kosong dan DICATAT. Field itu tidak dipakai di
 *   layar mana pun, dan satu nilai tidak boleh menahan seluruh tarikan.
 * - PERSONEL dan adendum (DECISIONS 808) dibaca LONGGAR:
 *   hilang atau tipenya aneh = kosong + catatan, tidak pernah menahan sinkron
 *   progres. Nomor HP hanya dari daftar putih tiga peran pengawas
 *   (`FIELD_WA_DIAMBIL`); field `no_hp*` lain – termasuk yang baru muncul kelak
 *   – tidak pernah dibaca.
 *
 * Murni, tanpa jaringan dan basis data.
 */

/** Nama kurva di MARLIN → nama field di Kawal. */
export const KURVA_KAWAL = {
  rencanaKumulatif: "kurva_rencana_kumulatif",
  realisasiKumulatif: "kurva_realisasi_kumulatif",
  pelaksanaKumulatif: "kurva_pelaksana_kumulatif",
  rencanaMingguan: "kurva_rencana_mingguan",
  realisasiMingguan: "kurva_realisasi_mingguan",
  pelaksanaMingguan: "kurva_pelaksana_mingguan",
  // Enam kurva berikut dikirim sebagai TEKS JSON. Maknanya belum terbukti
  // (dugaan: k = kontrak, r = realisasi, a1–a3 = adendum); disimpan supaya
  // jalur "Relatif" bisa dibuktikan dari data, bukan dari namanya.
  k: "kurva_k_json",
  r: "kurva_r_json",
  a1: "kurva_a1_json",
  a2: "kurva_a2_json",
  a3: "kurva_a3_json",
  pelaksana: "kurva_pelaksana_json",
} as const;

export type NamaKurva = keyof typeof KURVA_KAWAL;
/**
 * `kontrakKumulatif` (DECISIONS 808) dibaca terpisah dan longgar dari
 * `kurva_kontrak_kumulatif` – teks angka dipisah koma, bukan JSON.
 */
export type Kurva = Record<NamaKurva | "kontrakKumulatif", (number | null)[]>;

/** Kurva yang wajib ada. Sisanya boleh hilang (dianggap kosong) – belum dipakai di layar. */
const KURVA_WAJIB = new Set<NamaKurva>(["rencanaKumulatif", "realisasiKumulatif", "pelaksanaKumulatif"]);

export type SaranaKawal = {
  kawalItemId: number;
  sarprasId: number | null;
  nama: string;
  jenis: string | null;
  nilai: bigint | null;
  status: number | null;
  bobot: number | null;
  progresPct: number | null;
  realisasiKumulatif: number | null;
};

export type BarisKawal = {
  kawalId: number;
  namaKnmp: string;
  desa: string | null;
  kecamatan: string | null;
  kabupaten: string;
  provinsi: string | null;
  tahap: number | null;
  kategori: number | null;
  penyedia: string | null;
  noKontrak: string | null;
  /** YYYY-MM-DD */
  tglKontrak: string | null;
  noSpmk: string | null;
  mulai: string | null;
  selesai: string | null;
  estimasiHari: number | null;
  nilaiKontrak: bigint | null;
  nilaiLokasi: bigint | null;
  nilaiAdd1: bigint | null;
  nilaiAdd2: bigint | null;
  nilaiAdd3: bigint | null;
  statusKontrak: string | null;
  latitude: number | null;
  longitude: number | null;
  actualPct: number | null;
  pelaksanaPct: number | null;
  targetPct: number | null;
  deviasiPct: number | null;
  realisasiPengawasPct: number | null;
  realisasiPelaksanaPct: number | null;
  weekNo: number | null;
  maxWeeks: number | null;
  lastActualWeek: number | null;
  lastPelaksanaWeek: number | null;
  kurva: Kurva;
  remarkKondisiUmum: string | null;
  remarkHambatan: string | null;
  remarkSaranInstruksi: string | null;
  sarana: SaranaKawal[];
  personel: PersonelKawal;
  adendum: { ada: boolean; label: string | null; tanggal: string | null };
};

/** Satu orang menurut Kawal. `keterangan` = isi kurung di belakang nama (PPK: jabatannya). */
export type Personel = { userId: number | null; nama: string | null; keterangan: string | null };
/** Tiga peran pengawas membawa nomor WA (format `62…`, tanpa `@c.us`). */
export type PersonelPengawas = Personel & { wa: string | null };

export type PersonelKawal = {
  ppk: Personel;
  wakilSah: Personel;
  /** Team Leader. */
  pengawasPusat: PersonelPengawas;
  /** Koordinator Team Leader (COTL). */
  pengawasWilayah: PersonelPengawas;
  /** Pengawas Lapangan. */
  pengawas: PersonelPengawas;
  picWilayah: { userId: number | null; nama: string | null; label: string | null };
  /** Pihak penyedia – rujukan saja, tidak dipetakan ke penanda tangan. */
  direktur: { userId: number | null; nama: string | null };
  /** `pengawasan` apa adanya: kadang nama, kadang status ("Belum Onsite"). */
  pengawasanMentah: string | null;
};

/* ── Penyusun skema ──────────────────────────────────────────────────────── */

const ANGKA_TEKS = /^-?\d+([.,]\d+)?$/;

function keAngka(s: string): number {
  return Number(s.replace(",", "."));
}

/** Angka, teks angka, null, atau teks kosong (→ null). Selain itu: tipe berubah. */
const angka = z.union([z.number(), z.string(), z.null()]).transform((v, ctx) => {
  if (v === null) return null;
  if (typeof v === "number") {
    if (Number.isFinite(v)) return v;
    ctx.addIssue({ code: "custom", message: "angka tidak sah" });
    return z.NEVER;
  }
  const s = v.trim();
  if (s === "") return null;
  if (ANGKA_TEKS.test(s)) return keAngka(s);
  ctx.addIssue({ code: "custom", message: "harus angka" });
  return z.NEVER;
});

const bulat = angka.transform((v, ctx) => {
  if (v === null) return null;
  if (Number.isInteger(v)) return v;
  ctx.addIssue({ code: "custom", message: "harus bilangan bulat" });
  return z.NEVER;
});

/**
 * Teks rupiah → angka; `undefined` = tidak terbaca. Selain teks angka biasa,
 * diterima format tulisan rupiah yang ISINYA sama (DECISIONS 700): awalan
 * `Rp`/`IDR`, ekor `,-`, titik ribuan (`1.250.000,50`), koma ribuan
 * (`1,250,000`). Teks angka biasa dibaca lebih dulu, jadi `12,5` tetap 12,5.
 */
export function bacaRupiahTeks(teksMentah: string): number | undefined {
  const s = teksMentah
    .trim()
    .replace(/^(rp\.?|idr)\s*/i, "")
    .replace(/[,.]-$/, "")
    .replace(/\s+/g, "");
  if (ANGKA_TEKS.test(s)) return keAngka(s);
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return Number(s.replace(/\./g, "").replace(",", "."));
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return Number(s.replace(/,/g, ""));
  return undefined;
}

/** Rupiah: dibulatkan ke rupiah utuh, disimpan BigInt. */
const rupiah = z.union([z.number(), z.string(), z.null()]).transform((v, ctx) => {
  if (v === null) return null;
  if (typeof v === "number") {
    if (Number.isFinite(v)) return BigInt(Math.round(v));
    ctx.addIssue({ code: "custom", message: "angka tidak sah" });
    return z.NEVER;
  }
  if (v.trim() === "") return null;
  const n = bacaRupiahTeks(v);
  if (n !== undefined) return BigInt(Math.round(n));
  ctx.addIssue({ code: "custom", message: "harus angka" });
  return z.NEVER;
});

const teks = z.union([z.string(), z.null()]).transform((v) => {
  if (v === null) return null;
  const s = v.trim();
  return s === "" ? null : s;
});

const teksWajib = z.string().transform((v, ctx) => {
  const s = v.trim();
  if (s) return s;
  ctx.addIssue({ code: "custom", message: "tidak boleh kosong" });
  return z.NEVER;
});

/**
 * Tanggal YYYY-MM-DD (boleh berekor jam). `0000-00-00` – nilai kosong khas
 * aplikasi PHP – dibaca kosong. Format lain = tipe berubah.
 */
const tanggal = z.union([z.string(), z.null()]).transform((v, ctx) => {
  if (v === null) return null;
  const s = v.trim();
  if (s === "" || s.startsWith("0000-00-00")) return null;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T].*)?$/);
  if (m) {
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    if (!Number.isNaN(d.getTime()) && d.getUTCDate() === Number(m[3])) return `${m[1]}-${m[2]}-${m[3]}`;
  }
  ctx.addIssue({ code: "custom", message: "harus tanggal YYYY-MM-DD" });
  return z.NEVER;
});

const unsurKurva = z.union([z.number(), z.string(), z.null()]).transform((v, ctx) => {
  if (v === null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = v.trim();
  if (s === "") return null;
  if (ANGKA_TEKS.test(s)) return keAngka(s);
  ctx.addIssue({ code: "custom", message: "isi kurva harus angka" });
  return z.NEVER;
});

/** Kurva: array, ATAU teks JSON berisi array (pola `kurva_*_json`). Kosong → []. */
const kurva = z.union([z.array(z.unknown()), z.string(), z.null()]).transform((v, ctx) => {
  let isi: unknown = v;
  if (v === null) return [];
  if (typeof v === "string") {
    const s = v.trim();
    if (s === "") return [];
    try {
      isi = JSON.parse(s);
    } catch {
      ctx.addIssue({ code: "custom", message: "teks kurva bukan JSON" });
      return z.NEVER;
    }
    if (isi === null) return [];
  }
  const hasil = z.array(unsurKurva).safeParse(isi);
  if (hasil.success) return hasil.data;
  ctx.addIssue({ code: "custom", message: "kurva harus array angka" });
  return z.NEVER;
});

const bentukSarana = z.object({
  id: bulat,
  sarpras_id: bulat,
  nama_sarpras: teksWajib,
  jenis_sarpras: teks,
  nilai: rupiah,
  status: bulat,
  bobot: angka,
  progres: angka,
  realisasi_kumulatif: angka,
});

const sarana = bentukSarana.transform((s, ctx): SaranaKawal => {
  if (s.id === null) {
    ctx.addIssue({ code: "custom", message: "id sarana kosong", path: ["id"] });
    return z.NEVER;
  }
  return {
    kawalItemId: s.id,
    sarprasId: s.sarpras_id,
    nama: s.nama_sarpras,
    jenis: s.jenis_sarpras,
    nilai: s.nilai,
    status: s.status,
    bobot: s.bobot,
    progresPct: s.progres,
    realisasiKumulatif: s.realisasi_kumulatif,
  };
});

const objek = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** Nama tipe untuk pesan masalah – tidak pernah nilainya. */
function namaTipe(v: unknown): string {
  if (v === undefined) return "tidak ada";
  if (v === null) return "null";
  if (Array.isArray(v)) return "daftar";
  if (typeof v === "string") return "teks";
  if (typeof v === "number") return "angka";
  if (typeof v === "boolean") return "benar/salah";
  return typeof v === "object" ? "objek" : typeof v;
}

/** Objek berkunci nomor yang semua isinya objek → daftar isinya (urut kunci). */
function objekBernomor(v: unknown): unknown[] | null {
  if (!objek(v)) return null;
  const kunci = Object.keys(v);
  if (!kunci.every((k) => /^\d+$/.test(k))) return null;
  const isi = Object.values(v);
  return isi.every(objek) ? isi : null;
}

/**
 * `sarpras` sebagai daftar mentah. Selain array, diterima tiga bentuk yang
 * ISINYA SAMA (DECISIONS 695) – bukan pelonggaran makna:
 * - objek berkunci nomor (`{"0": {...}, "2": {...}}`): array PHP yang kuncinya
 *   bolong di-encode sebagai objek, khas `filter()` tanpa `values()`;
 * - teks JSON berisi daftar (pola yang sama dengan `kurva_*_json`);
 * - teks kosong = tidak ada sarana, sama dengan null.
 * `null` = tidak ada sarana; `undefined` = bentuk lain (tipe berubah).
 */
export function daftarSarpras(v: unknown): unknown[] | null | undefined {
  if (v === null) return null;
  if (Array.isArray(v)) return v;
  if (typeof v === "string") {
    const s = v.trim();
    if (s === "") return null;
    let isi: unknown;
    try {
      isi = JSON.parse(s);
    } catch {
      return undefined;
    }
    if (isi === null) return null;
    return Array.isArray(isi) ? isi : (objekBernomor(isi) ?? undefined);
  }
  return objekBernomor(v) ?? undefined;
}

/** Nilai di dalam `mentah` menurut path masalah zod – untuk menyebut tipenya. */
function nilaiDi(mentah: unknown, path: PropertyKey[]): unknown {
  let v = mentah;
  for (const k of path) {
    if (v === null || typeof v !== "object") return undefined;
    v = (v as Record<PropertyKey, unknown>)[k];
  }
  return v;
}

/** Sebab satu masalah: pesan sendiri, atau "tipenya berubah (sekarang …)". */
function sebabMasalah(iss: z.core.$ZodIssue, mentah: unknown): string {
  return iss.code === "custom" ? iss.message : `tipenya berubah (sekarang ${namaTipe(nilaiDi(mentah, iss.path))})`;
}

/**
 * Daftar sarana. Diparse SATU per SATU, bukan lewat `z.union`: union zod
 * melipat semua masalah di dalam daftar menjadi satu "sarpras: tipenya
 * berubah" – nama kosong di satu sarana tidak bisa dibedakan dari bentuk
 * daftar yang berubah (tarikan 2026-10-22 gagal persis begitu).
 */
const daftarSarana = z.unknown().transform((v, ctx): SaranaKawal[] => {
  const daftar = daftarSarpras(v);
  if (daftar === undefined) {
    ctx.addIssue({ code: "custom", message: `tipenya berubah (sekarang ${namaTipe(v)})` });
    return z.NEVER;
  }
  if (daftar === null) return [];
  const hasil: SaranaKawal[] = [];
  let rusak = false;
  daftar.forEach((s, i) => {
    const r = sarana.safeParse(s);
    if (r.success) {
      hasil.push(r.data);
      return;
    }
    rusak = true;
    const id = objek(s) && typeof s.id === "number" ? ` (id ${s.id})` : "";
    for (const iss of r.error.issues) {
      const field = iss.path.map(String).join(".");
      ctx.addIssue({
        code: "custom",
        message: `sarana ke-${i + 1}${id}${field ? `, ${field}` : ""} ${sebabMasalah(iss, s)}`,
      });
    }
  });
  return rusak ? z.NEVER : hasil;
});

const kolomKurva = Object.fromEntries(
  (Object.entries(KURVA_KAWAL) as [NamaKurva, string][]).map(([nama, field]) => [
    field,
    KURVA_WAJIB.has(nama) ? kurva : kurva.optional(),
  ]),
);

/**
 * Satu baris lokasi. `z.object` membuang field yang tidak disebut – itulah
 * pagar data pribadi. Field yang disebut TANPA `.optional()` wajib ADA di
 * respons (boleh kosong).
 */
const bentukBaris = z.object({
  id: bulat,
  nama_knmp: teksWajib,
  desa_kelurahan: teks,
  kecamatan: teks,
  nama_kabupaten: teksWajib,
  nama_provinsi: teks,
  tahap: bulat,
  kategori_knmp: bulat,
  penyedia: teks,
  no_kontrak_penyedia: teks,
  tgl_kontrak_penyedia: tanggal,
  no_spmk_penyedia: teks,
  start_date_penyedia: tanggal,
  end_date_penyedia: tanggal,
  estimasi_pengerjaan: bulat,
  nilai_kontrak_penyedia: rupiah,
  nilai_lokasi: rupiah,
  nilai_add1_kontrak_penyedia: rupiah,
  nilai_add2_kontrak_penyedia: rupiah,
  nilai_add3_kontrak_penyedia: rupiah,
  status_kontrak: teks,
  latitude: angka,
  longitude: angka,
  progres_final: angka,
  progres_pelaksana: angka,
  target_fisik: angka,
  deviasi: angka,
  realisasi_pengawas: angka.optional(),
  realisasi_pelaksana: angka.optional(),
  current_week: bulat,
  max_weeks: bulat,
  last_realisasi_m: bulat,
  last_pelaksana_m: bulat.optional(),
  remark_kondisi_umum: teks,
  remark_hambatan: teks,
  remark_saran_instruksi: teks,
  sarpras: daftarSarana,
  ...kolomKurva,
});

type BarisInti = Omit<BarisKawal, "personel" | "adendum">;

const baris = bentukBaris.transform((b, ctx): BarisInti => {
  if (b.id === null) {
    ctx.addIssue({ code: "custom", message: "id kosong", path: ["id"] });
    return z.NEVER;
  }
  const k = b as unknown as Record<string, (number | null)[] | undefined>;
  const kurvaBaris: Kurva = {
    ...(Object.fromEntries(
      (Object.entries(KURVA_KAWAL) as [NamaKurva, string][]).map(([nama, field]) => [nama, k[field] ?? []]),
    ) as Record<NamaKurva, (number | null)[]>),
    kontrakKumulatif: [],
  };
  return {
    kawalId: b.id,
    namaKnmp: b.nama_knmp,
    desa: b.desa_kelurahan,
    kecamatan: b.kecamatan,
    kabupaten: b.nama_kabupaten,
    provinsi: b.nama_provinsi,
    tahap: b.tahap,
    kategori: b.kategori_knmp,
    penyedia: b.penyedia,
    noKontrak: b.no_kontrak_penyedia,
    tglKontrak: b.tgl_kontrak_penyedia,
    noSpmk: b.no_spmk_penyedia,
    mulai: b.start_date_penyedia,
    selesai: b.end_date_penyedia,
    estimasiHari: b.estimasi_pengerjaan,
    nilaiKontrak: b.nilai_kontrak_penyedia,
    nilaiLokasi: b.nilai_lokasi,
    nilaiAdd1: b.nilai_add1_kontrak_penyedia,
    nilaiAdd2: b.nilai_add2_kontrak_penyedia,
    nilaiAdd3: b.nilai_add3_kontrak_penyedia,
    statusKontrak: b.status_kontrak,
    latitude: b.latitude,
    longitude: b.longitude,
    actualPct: b.progres_final,
    pelaksanaPct: b.progres_pelaksana,
    targetPct: b.target_fisik,
    deviasiPct: b.deviasi,
    realisasiPengawasPct: b.realisasi_pengawas ?? null,
    realisasiPelaksanaPct: b.realisasi_pelaksana ?? null,
    weekNo: b.current_week,
    maxWeeks: b.max_weeks,
    lastActualWeek: b.last_realisasi_m,
    lastPelaksanaWeek: b.last_pelaksana_m ?? null,
    kurva: kurvaBaris,
    remarkKondisiUmum: b.remark_kondisi_umum,
    remarkHambatan: b.remark_hambatan,
    remarkSaranInstruksi: b.remark_saran_instruksi,
    sarana: b.sarpras,
  };
});

/* ── Personel dan adendum (DECISIONS 808; kontrak konsultan dibuang, 810) ──── */

const spasiTunggal = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * `"Nama, Gelar (Jabatan)"` → nama (tanpa kurung) + keterangan (isi kurung).
 * Kurung kosong dibuang; kurung yang tidak ditutup dianggap ditutup di akhir.
 * Murni.
 */
export function pisahNamaJabatan(teksMentah: string | null | undefined): { nama: string | null; keterangan: string | null } {
  if (teksMentah == null) return { nama: null, keterangan: null };
  let s = spasiTunggal(teksMentah);
  if (s === "") return { nama: null, keterangan: null };
  const isi: string[] = [];
  s = s.replace(/\(([^()]*)\)/g, (_m, dalam: string) => {
    const t = spasiTunggal(dalam);
    if (t) isi.push(t);
    return " ";
  });
  const buka = s.indexOf("(");
  if (buka >= 0) {
    const t = spasiTunggal(s.slice(buka + 1).replace(/[()]/g, " "));
    if (t) isi.push(t);
    s = s.slice(0, buka);
  }
  const nama = spasiTunggal(s.replace(/[()]/g, " ")).replace(/[\s,]+$/, "");
  return { nama: nama || null, keterangan: isi.length ? isi.join("; ") : null };
}

/** Gelar di DEPAN nama (tanpa titik). */
const GELAR_DEPAN = new Set(["IR", "DR", "DRS", "DRA", "H", "HJ", "PROF"]);
/** Gelar di BELAKANG nama (tanpa titik) – hanya dibuang dari ujung. */
const GELAR_BELAKANG = new Set([
  "ST", "MT", "SPI", "MSI", "SSTPI", "MSC", "SSOS", "SE", "MM", "SH", "MH", "SKOM", "MKOM", "SP", "MP",
  "SPD", "MPD", "SKM", "SSI", "STP", "SAP", "MAP", "SIP", "MENG", "PHD", "IR", "AMD", "AMDT", "SSTP",
  "MSTPI", "SPWK", "MPWK", "SARS", "MARS", "SHUT", "MKES", "MBA", "SAK", "MAK", "MPA", "SKEL", "MPI", "SST",
]);

/**
 * Kunci PEMBANDING nama – tidak pernah disimpan atau ditampilkan. Isi kurung,
 * gelar (di belakang koma pertama, di depan, dan di ujung), titik, dan beda
 * huruf/spasi diabaikan: "Yanwar Amri Yasman" = "Yanwar Amri Yasman, S.St.Pi.,
 * M.Si. (Kepala PPN Kwandang)". Kosong → "". Murni.
 */
export function kunciNama(teksMentah: string | null | undefined): string {
  const nama = pisahNamaJabatan(teksMentah).nama;
  if (!nama) return "";
  let s = nama.toUpperCase().split(",")[0]!.trim();
  // Gelar depan bertitik, mis. "IR.BUDI" / "DR. IR. H. AHMAD".
  for (;;) {
    const m = s.match(/^([A-Z]+)\.\s*/);
    if (!m || !GELAR_DEPAN.has(m[1]!)) break;
    s = s.slice(m[0].length);
  }
  const token = s
    .split(/\s+/)
    .map((t) => t.replace(/[^A-Z0-9']/g, ""))
    .filter(Boolean);
  while (token.length > 1 && GELAR_DEPAN.has(token[0]!)) token.shift();
  while (token.length > 1 && GELAR_BELAKANG.has(token[token.length - 1]!)) token.pop();
  return token.join(" ");
}

/**
 * Nomor WA pengawas dari Kawal → `62…` lewat `normalizeWaTarget` yang sama
 * dengan formulir pengguna (tidak ada normalisasi kedua). Bentuk mentah Kawal
 * tidak seragam: `0823…`, `852…` tanpa 0, angka, `+62` berspasi/strip.
 * Yang bukan nomor seluler Indonesia → `rusak` (nomornya TIDAK disebut di
 * catatan). Murni.
 */
export function waKawal(v: unknown): { wa: string | null; rusak: boolean } {
  if (v === null || v === undefined) return { wa: null, rusak: false };
  let s: string;
  if (typeof v === "number" && Number.isInteger(v) && v > 0) s = String(v);
  else if (typeof v === "string") s = v.trim();
  else return { wa: null, rusak: true };
  if (s === "") return { wa: null, rusak: false };
  let hasil: string;
  try {
    hasil = normalizeWaTarget(s);
  } catch {
    return { wa: null, rusak: true };
  }
  const m = hasil.match(/^(628\d{7,12})@c\.us$/);
  return m ? { wa: m[1]!, rusak: false } : { wa: null, rusak: true };
}

/** Penghitung catatan per field – dirangkum sekali untuk seluruh tarikan. */
type Lacak = { hilang: Map<string, number>; aneh: Map<string, number> };
const tambah = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

function teksLonggar(mentah: Record<string, unknown>, field: string, lacak: Lacak, wajibAda = true): string | null {
  if (!(field in mentah)) {
    if (wajibAda) tambah(lacak.hilang, field);
    return null;
  }
  const v = mentah[field];
  if (v === null || v === undefined) return null;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v !== "string") {
    tambah(lacak.aneh, field);
    return null;
  }
  const s = spasiTunggal(v);
  return s === "" ? null : s;
}

function userIdLonggar(mentah: Record<string, unknown>, field: string, lacak: Lacak, wajibAda = true): number | null {
  if (!(field in mentah)) {
    if (wajibAda) tambah(lacak.hilang, field);
    return null;
  }
  const v = mentah[field];
  if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) return null;
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN;
  if (Number.isSafeInteger(n) && n > 0 && n <= 2_147_483_647) return n;
  tambah(lacak.aneh, field);
  return null;
}

function orang(mentah: Record<string, unknown>, fieldNama: string, fieldUserId: string, lacak: Lacak): Personel {
  const { nama, keterangan } = pisahNamaJabatan(teksLonggar(mentah, fieldNama, lacak));
  return { userId: userIdLonggar(mentah, fieldUserId, lacak), nama, keterangan };
}

function pengawasKawal(
  mentah: Record<string, unknown>,
  peran: (typeof PERAN_PENGAWAS)[number],
  lacak: Lacak,
): PersonelPengawas {
  const p = PETA_PERAN_KAWAL[peran];
  const dasar = orang(mentah, p.fieldNama, p.fieldUserId, lacak);
  if (!(p.fieldWa in mentah)) {
    tambah(lacak.hilang, p.fieldWa);
    return { ...dasar, wa: null };
  }
  const wa = waKawal(mentah[p.fieldWa]);
  if (wa.rusak) tambah(lacak.aneh, p.fieldWa);
  return { ...dasar, wa: wa.wa };
}

function personelKawal(mentah: Record<string, unknown>, lacak: Lacak): PersonelKawal {
  const P = PETA_PERAN_KAWAL;
  const adaDirektur = "direktur_nama" in mentah || "direktur" in mentah;
  if (!adaDirektur) tambah(lacak.hilang, "direktur_nama");
  const direkturNama =
    teksLonggar(mentah, "direktur_nama", lacak, false) ?? teksLonggar(mentah, "direktur", lacak, false);
  return {
    ppk: orang(mentah, P.ppk.fieldNama, P.ppk.fieldUserId, lacak),
    wakilSah: orang(mentah, P.wakil_sah.fieldNama, P.wakil_sah.fieldUserId, lacak),
    pengawasPusat: pengawasKawal(mentah, "team_leader", lacak),
    pengawasWilayah: pengawasKawal(mentah, "co_team_leader", lacak),
    pengawas: pengawasKawal(mentah, "pengawas_lapangan", lacak),
    picWilayah: {
      userId: userIdLonggar(mentah, "pic_wilayah_user_id", lacak, false),
      nama: teksLonggar(mentah, "pic_wilayah", lacak),
      label: teksLonggar(mentah, "pic_wilayah_label", lacak),
    },
    direktur: { userId: userIdLonggar(mentah, "direktur_user_id", lacak), nama: direkturNama },
    pengawasanMentah: teksLonggar(mentah, "pengawasan", lacak),
  };
}

const BENAR = new Set(["1", "true", "ya", "y", "yes", "ada"]);
const SALAH = new Set(["0", "false", "tidak", "t", "no", "n", "tidak ada", ""]);

function adendumKawal(mentah: Record<string, unknown>, lacak: Lacak): BarisKawal["adendum"] {
  let ada = false;
  if (!("has_adendum" in mentah)) tambah(lacak.hilang, "has_adendum");
  else {
    const v = mentah.has_adendum;
    if (typeof v === "boolean") ada = v;
    else if (typeof v === "number") ada = v !== 0;
    else if (typeof v === "string" && BENAR.has(v.trim().toLowerCase())) ada = true;
    else if (v !== null && !(typeof v === "string" && SALAH.has(v.trim().toLowerCase()))) tambah(lacak.aneh, "has_adendum");
  }
  let tanggalAdendum: string | null = null;
  if (!("adendum_date_penyedia" in mentah)) tambah(lacak.hilang, "adendum_date_penyedia");
  else {
    const t = tanggal.safeParse(mentah.adendum_date_penyedia);
    if (t.success) tanggalAdendum = t.data;
    else tambah(lacak.aneh, "adendum_date_penyedia");
  }
  return { ada, label: teksLonggar(mentah, "latest_adendum_label", lacak), tanggal: tanggalAdendum };
}

/** `kurva_kontrak_kumulatif`: teks angka dipisah koma (bentuk 2026-11-29), daftar, atau teks JSON. */
function kurvaKontrakKawal(mentah: Record<string, unknown>, lacak: Lacak): (number | null)[] {
  const field = "kurva_kontrak_kumulatif";
  if (!(field in mentah)) {
    tambah(lacak.hilang, field);
    return [];
  }
  const v = mentah[field];
  if (v === null) return [];
  let isi: unknown = v;
  if (typeof v === "string") {
    const s = v.trim();
    if (s === "") return [];
    if (s.startsWith("[")) {
      try {
        isi = JSON.parse(s);
      } catch {
        isi = undefined;
      }
    } else isi = s.split(",").map((x) => x.trim());
  }
  const r = z.array(unsurKurva).safeParse(isi);
  if (r.success) return r.data;
  tambah(lacak.aneh, field);
  return [];
}

/** Rangkuman catatan personel untuk seluruh tarikan – nama field + jumlah baris, tanpa nilai. */
function catatanPersonel(lacak: Lacak, jumlahBaris: number): string[] {
  const sebut = (m: Map<string, number>) =>
    [...m.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([f, n]) => (n === jumlahBaris ? f : `${f} (${n} dari ${jumlahBaris} baris)`))
      .join(", ");
  const hasil: string[] = [];
  if (lacak.hilang.size)
    hasil.push(`Field personel/adendum tidak ada di respons: ${sebut(lacak.hilang)} – dianggap kosong, sinkron progres tetap jalan.`);
  if (lacak.aneh.size)
    hasil.push(`Isi field personel/adendum tidak bisa dipakai: ${sebut(lacak.aneh)} – disimpan kosong.`);
  return hasil;
}

const respons = z.object({ data: z.array(z.unknown()) });

/** Field yang wajib ADA (boleh kosong) – yang menolak `undefined`. */
function fieldWajib(bentuk: z.ZodObject): string[] {
  return Object.entries(bentuk.shape)
    .filter(([, skema]) => !(skema as z.ZodType).safeParse(undefined).success)
    .map(([nama]) => nama);
}
const WAJIB_BARIS = fieldWajib(bentukBaris);
const WAJIB_SARANA = fieldWajib(bentukSarana);

/** Field wajib yang tidak ada di satu baris, termasuk di dalam `sarpras`. */
function fieldHilang(mentah: Record<string, unknown>): string[] {
  const hilang = WAJIB_BARIS.filter((f) => !(f in mentah));
  const sarpras = daftarSarpras(mentah.sarpras);
  if (sarpras) {
    const diSarana = new Set<string>();
    for (const s of sarpras) {
      if (objek(s)) for (const f of WAJIB_SARANA) if (!(f in s)) diSarana.add(`sarpras[].${f}`);
    }
    hilang.push(...diSarana);
  }
  return hilang;
}

export type HasilParse =
  | {
      ok: true;
      baris: BarisKawal[];
      /** Yang diterima dengan penyesuaian (DECISIONS 700) – disebut, tanpa nilainya. */
      catatan: string[];
    }
  | { ok: false; masalah: string[] };

/**
 * `nilai` sarana berupa teks yang bukan rupiah sama sekali → kosong + catatan
 * (DECISIONS 700). Dikerjakan SEBELUM skema ketat, supaya semua field lain –
 * termasuk tipe `nilai` yang berubah jadi objek/daftar – tetap diperiksa
 * seketat biasa. Catatan hanya menyebut letaknya, tidak pernah isinya.
 */
function longgarkanNilaiSarana(
  mentah: Record<string, unknown>,
  label: string,
): { mentah: Record<string, unknown>; catatan: string[] } {
  const daftar = daftarSarpras(mentah.sarpras);
  if (!daftar) return { mentah, catatan: [] };
  const catatan: string[] = [];
  const baru = daftar.map((s, i) => {
    if (!objek(s) || typeof s.nilai !== "string") return s;
    if (s.nilai.trim() === "" || bacaRupiahTeks(s.nilai) !== undefined) return s;
    const id = typeof s.id === "number" ? ` (id ${s.id})` : "";
    catatan.push(`${label}: nilai sarana ke-${i + 1}${id} bukan angka – disimpan kosong.`);
    return { ...s, nilai: null };
  });
  return catatan.length ? { mentah: { ...mentah, sarpras: baru }, catatan } : { mentah, catatan };
}

/**
 * Nilai adendum tingkat lokasi (DECISIONS 819). Rujukan saja seperti adendum
 * lain di 808: hanya disimpan di snapshot, tidak dipakai di layar atau angka
 * mana pun.
 */
const RUPIAH_ADENDUM = [
  "nilai_add1_kontrak_penyedia",
  "nilai_add2_kontrak_penyedia",
  "nilai_add3_kontrak_penyedia",
] as const;

/**
 * Nilai adendum berupa teks yang bukan rupiah → kosong + catatan, sama dengan
 * `nilai` sarana (DECISIONS 700 → 819). Tipe lain (objek/daftar) tetap ditolak
 * skema ketat. Catatan hanya menyebut letaknya, tidak pernah isinya.
 */
function longgarkanNilaiAdendum(
  mentah: Record<string, unknown>,
  label: string,
): { mentah: Record<string, unknown>; catatan: string[] } {
  const catatan: string[] = [];
  let baru = mentah;
  for (const field of RUPIAH_ADENDUM) {
    const v = mentah[field];
    if (typeof v !== "string" || v.trim() === "" || bacaRupiahTeks(v) !== undefined) continue;
    catatan.push(`${label}: ${field} bukan angka – disimpan kosong.`);
    baru = { ...baru, [field]: null };
  }
  return { mentah: baru, catatan };
}

/** Batas masalah yang dilaporkan – sisanya diringkas jumlahnya. */
const MASALAH_MAKS = 8;

/**
 * Parse seluruh respons. Satu baris saja yang rusak = seluruh tarikan ditolak.
 *
 * Pesan masalah hanya menyebut NOMOR BARIS, id Kawal, dan NAMA field – tidak
 * pernah nilainya, karena pesan ini disimpan dan tampil di layar.
 */
export function parseResponsKawal(body: unknown): HasilParse {
  const atas = respons.safeParse(body);
  if (!atas.success) return { ok: false, masalah: ["Respons Kawal tidak memuat daftar data lokasi."] };

  const hasil: BarisKawal[] = [];
  const masalah: string[] = [];
  const catatan: string[] = [];
  let lebih = 0;
  const catat = (m: string) => {
    if (masalah.length < MASALAH_MAKS) masalah.push(m);
    else lebih++;
  };
  const idTerlihat = new Set<number>();
  const lacak: Lacak = { hilang: new Map(), aneh: new Map() };

  atas.data.data.forEach((mentah, i) => {
    const label = `Baris ${i + 1}${objek(mentah) && typeof mentah.id === "number" ? ` (id Kawal ${mentah.id})` : ""}`;
    if (!objek(mentah)) {
      catat(`${label}: bukan data lokasi.`);
      return;
    }
    // Field yang HILANG dilaporkan sebagai hilang, bukan sebagai "tipe salah":
    // keduanya butuh tindakan berbeda dari orang yang membacanya.
    const hilang = fieldHilang(mentah);
    if (hilang.length) {
      catat(`${label}: field ${hilang.join(", ")} tidak ada.`);
      return;
    }
    const longgarSarana = longgarkanNilaiSarana(mentah, label);
    const longgarAdendum = longgarkanNilaiAdendum(longgarSarana.mentah, label);
    const r = baris.safeParse(longgarAdendum.mentah);
    if (!r.success) {
      for (const iss of r.error.issues) {
        const field = iss.path.map(String).join(".") || "(baris)";
        catat(`${label}, field ${field}: ${sebabMasalah(iss, mentah)}.`);
      }
      return;
    }
    if (idTerlihat.has(r.data.kawalId)) {
      catat(`${label}: id Kawal ${r.data.kawalId} muncul dua kali.`);
      return;
    }
    idTerlihat.add(r.data.kawalId);
    hasil.push({
      ...r.data,
      kurva: { ...r.data.kurva, kontrakKumulatif: kurvaKontrakKawal(mentah, lacak) },
      personel: personelKawal(mentah, lacak),
      adendum: adendumKawal(mentah, lacak),
    });
    catatan.push(...longgarSarana.catatan, ...longgarAdendum.catatan);
  });
  if (lebih > 0) masalah.push(`…dan ${lebih} masalah lain.`);
  if (masalah.length) return { ok: false, masalah };
  const ringkasCatatan =
    catatan.length > MASALAH_MAKS
      ? [...catatan.slice(0, MASALAH_MAKS), `…dan ${catatan.length - MASALAH_MAKS} catatan lain.`]
      : catatan;
  return { ok: true, baris: hasil, catatan: [...ringkasCatatan, ...catatanPersonel(lacak, hasil.length)] };
}
