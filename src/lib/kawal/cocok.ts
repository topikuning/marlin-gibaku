import { normalizeName } from "@/lib/gdrive/classify";

/**
 * PENCOCOKAN LOKASI KAWAL ↔ MARLIN (DECISIONS 690). Murni, tanpa basis data.
 *
 * Tidak ada kunci bersama yang pasti: nomor kontrak Kawal menunjuk PAKET
 * (`Contract` satu per paket), dan satu paket bisa memuat beberapa lokasi.
 * Karena itu pencocokan otomatis hanya diambil bila buktinya tunggal:
 *
 * 1. Kontrak cocok → kandidatnya lokasi paket itu. Dari situ:
 *    - desa ATAU nama sama + kabupaten sama, tepat satu lokasi → otomatis;
 *    - paket hanya berisi satu lokasi + kabupaten sama → otomatis.
 * 2. Kontrak tidak cocok → desa ATAU nama sama + kabupaten sama, tepat satu
 *    lokasi di seluruh MARLIN → otomatis.
 * 3. Ada petunjuk tapi tidak tunggal (nama kembar, kabupaten beda, dua baris
 *    Kawal berebut satu lokasi) → ANTREAN konfirmasi orang.
 * 4. Tanpa petunjuk sama sekali → tidak masuk snapshot (milik entitas lain).
 *    Identitasnya saja (nama, wilayah, titik) disimpan di daftar baris
 *    terbaru, supaya lokasi MARLIN yang namanya ditulis jauh berbeda tetap
 *    bisa dipasangkan orang dari sisi MARLIN (DECISIONS 818).
 *
 * Nama dibandingkan TANPA spasi ("Kedung Segog" = "Kedungsegog", 818).
 *
 * Nama kembar di Kawal (Bajo, Ketapang, Kuala, Pasir Putih) karenanya tidak
 * pernah dipetakan otomatis tanpa kontrak atau kabupaten yang cocok. Pasangan
 * yang sudah ada – otomatis maupun keputusan orang – selalu dihormati.
 */

export type BarisCocok = {
  kawalId: number;
  namaKnmp: string;
  desa: string | null;
  kabupaten: string;
  noKontrak: string | null;
  latitude: number | null;
  longitude: number | null;
};

export type LokasiCocok = {
  id: string;
  name: string;
  village: string;
  regency: string;
  packageId: string;
  contractNumber: string | null;
  gpsLat: number | null;
  gpsLng: number | null;
};

export type PetaAda = { kawalId: number; locationId: string | null; status: string };

export type BasisOtomatis = "kontrak_desa" | "kontrak_satu_lokasi" | "desa_kabupaten";

export type Kandidat = {
  locationId: string;
  kontrakSama: boolean;
  desaSama: boolean;
  namaSama: boolean;
  kabupatenSama: boolean;
  /** Jarak titik Kawal ke titik lokasi MARLIN, km; null bila salah satu tanpa koordinat. */
  jarakKm: number | null;
};

export type Keputusan =
  | { kawalId: number; jenis: "berpasangan"; locationId: string; baru: null | { basis: BasisOtomatis } }
  | { kawalId: number; jenis: "antre"; kandidat: Kandidat[] }
  | { kawalId: number; jenis: "bukan_marlin" }
  | { kawalId: number; jenis: "buang" };

const KATA_BUANG = new Set(["desa", "ds", "kelurahan", "kel", "knmp", "kabupaten", "kab"]);

/** Kunci nama desa/lokasi/kabupaten. "Kota" sengaja dipertahankan: Kota Bima ≠ Kabupaten Bima. */
export function kunciWilayah(s: string | null | undefined): string {
  if (!s) return "";
  return normalizeName(s.replace(/kampung\s+nelayan\s+merah\s+putih/gi, " "))
    .split(" ")
    .filter((t) => t && !KATA_BUANG.has(t))
    .join(" ");
}

/**
 * Kunci tanpa spasi. "Kedung Segog" dan "Kedungsegog" adalah desa yang sama
 * yang ditulis dua orang berbeda – beda spasi tidak boleh membuat baris Kawal
 * terbuang (DECISIONS 818).
 */
export function rapat(kunci: string): string {
  return kunci.replace(/ /g, "");
}

/** Jarak edit (Levenshtein), berhenti lebih awal begitu melewati `batas`. */
export function jarakEdit(a: string, b: string, batas: number): number {
  if (Math.abs(a.length - b.length) > batas) return batas + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let terkecil = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < terkecil) terkecil = v;
    }
    if (terkecil > batas) return batas + 1;
    prev = cur;
  }
  return prev[b.length];
}

/**
 * Dua kunci wilayah MIRIP: sama tanpa spasi, salah satu memuat yang lain
 * (yang pendek ≥ 4 huruf), atau beda ketik kecil – 1 huruf untuk nama sampai
 * 7 huruf, 2 untuk yang lebih panjang. Hanya untuk USULAN yang diputuskan
 * orang; tidak pernah memasangkan sendiri.
 */
export function namaMirip(a: string, b: string): boolean {
  const x = rapat(a);
  const y = rapat(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [pendek, panjang] = x.length <= y.length ? [x, y] : [y, x];
  if (pendek.length < 4) return false;
  if (panjang.includes(pendek)) return true;
  const batas = panjang.length >= 8 ? 2 : 1;
  return jarakEdit(x, y, batas) <= batas;
}

/** Nomor kontrak: huruf besar, tanpa spasi. */
export function kunciKontrak(s: string | null | undefined): string {
  return (s ?? "").toUpperCase().replace(/\s+/g, "");
}

export function jarakKm(
  a: { lat: number | null; lng: number | null },
  b: { lat: number | null; lng: number | null },
): number | null {
  if (a.lat == null || a.lng == null || b.lat == null || b.lng == null) return null;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

function nilaiKandidat(k: Kandidat): number {
  return (k.kontrakSama ? 8 : 0) + (k.kabupatenSama ? 4 : 0) + (k.desaSama ? 2 : 0) + (k.namaSama ? 2 : 0);
}

function kandidatUntuk(b: BarisCocok, lokasi: LokasiCocok[]): Kandidat[] {
  const kontrak = kunciKontrak(b.noKontrak);
  const desa = rapat(kunciWilayah(b.desa));
  const nama = rapat(kunciWilayah(b.namaKnmp));
  const kab = kunciWilayah(b.kabupaten);
  const hasil: Kandidat[] = [];
  for (const l of lokasi) {
    const kontrakSama = !!kontrak && kunciKontrak(l.contractNumber) === kontrak;
    const kunciDesaL = rapat(kunciWilayah(l.village));
    const kunciNamaL = rapat(kunciWilayah(l.name));
    const desaSama = !!desa && (kunciDesaL === desa || kunciNamaL === desa);
    const namaSama = !!nama && (kunciNamaL === nama || kunciDesaL === nama);
    if (!kontrakSama && !desaSama && !namaSama) continue;
    hasil.push({
      locationId: l.id,
      kontrakSama,
      desaSama,
      namaSama,
      kabupatenSama: !!kab && kunciWilayah(l.regency) === kab,
      jarakKm: jarakKm({ lat: b.latitude, lng: b.longitude }, { lat: l.gpsLat, lng: l.gpsLng }),
    });
  }
  return hasil.sort((x, y) => nilaiKandidat(y) - nilaiKandidat(x) || (x.jarakKm ?? 1e9) - (y.jarakKm ?? 1e9));
}

/** Usulan otomatis untuk satu baris, atau null bila buktinya tidak tunggal. */
function usulOtomatis(kandidat: Kandidat[], lokasiPaket: Map<string, number>, lokasi: Map<string, LokasiCocok>) {
  const sekontrak = kandidat.filter((k) => k.kontrakSama);
  if (sekontrak.length > 0) {
    const pas = sekontrak.filter((k) => (k.desaSama || k.namaSama) && k.kabupatenSama);
    if (pas.length === 1) return { locationId: pas[0].locationId, basis: "kontrak_desa" as const };
    if (pas.length === 0 && sekontrak.length === 1 && sekontrak[0].kabupatenSama) {
      const paket = lokasi.get(sekontrak[0].locationId)!.packageId;
      if (lokasiPaket.get(paket) === 1)
        return { locationId: sekontrak[0].locationId, basis: "kontrak_satu_lokasi" as const };
    }
    return null;
  }
  const pas = kandidat.filter((k) => (k.desaSama || k.namaSama) && k.kabupatenSama);
  return pas.length === 1 ? { locationId: pas[0].locationId, basis: "desa_kabupaten" as const } : null;
}

/**
 * Putuskan nasib setiap baris Kawal. Deterministik: urutan baris tidak
 * mengubah hasil – usulan yang berebut lokasi yang sama SEMUANYA masuk
 * antrean, bukan dimenangkan yang datang duluan.
 */
export function cocokkanLokasi(baris: BarisCocok[], lokasi: LokasiCocok[], peta: PetaAda[]): Keputusan[] {
  const petaPerKawal = new Map(peta.map((p) => [p.kawalId, p]));
  const lokasiTerpakai = new Set(peta.filter((p) => p.locationId).map((p) => p.locationId!));
  const lokasiPerId = new Map(lokasi.map((l) => [l.id, l]));
  const lokasiPaket = new Map<string, number>();
  for (const l of lokasi) lokasiPaket.set(l.packageId, (lokasiPaket.get(l.packageId) ?? 0) + 1);

  const keputusan = new Map<number, Keputusan>();
  let sisa: BarisCocok[] = [];
  for (const b of baris) {
    const ada = petaPerKawal.get(b.kawalId);
    if (!ada) {
      sisa.push(b);
      continue;
    }
    keputusan.set(
      b.kawalId,
      ada.locationId
        ? { kawalId: b.kawalId, jenis: "berpasangan", locationId: ada.locationId, baru: null }
        : { kawalId: b.kawalId, jenis: "bukan_marlin" },
    );
  }

  // Kandidat dihitung terhadap lokasi yang BELUM berpasangan: lokasi yang
  // sudah dipegang baris Kawal lain bukan pilihan, otomatis maupun manual.
  //
  // Diulang sampai tidak ada pasangan baru: pasangan yang diterima di satu
  // ronde bisa membuat baris lain tinggal punya SATU kandidat (atau nol).
  // Tanpa pengulangan, tarikan pertama dan kedua atas data yang sama memberi
  // hasil berbeda – baris yang kemarin antre hari ini mendadak terbuang.
  const bebas = new Map(lokasi.filter((l) => !lokasiTerpakai.has(l.id)).map((l) => [l.id, l]));
  for (;;) {
    const ronde = sisa.map((b) => {
      const kandidat = kandidatUntuk(b, [...bebas.values()]);
      return { b, kandidat, usul: usulOtomatis(kandidat, lokasiPaket, lokasiPerId) };
    });
    const peminat = new Map<string, number>();
    for (const r of ronde) if (r.usul) peminat.set(r.usul.locationId, (peminat.get(r.usul.locationId) ?? 0) + 1);
    const diterima = ronde.filter((r) => r.usul && peminat.get(r.usul.locationId) === 1);
    if (diterima.length === 0) {
      for (const { b, kandidat } of ronde) {
        keputusan.set(
          b.kawalId,
          kandidat.length > 0
            ? { kawalId: b.kawalId, jenis: "antre", kandidat }
            : { kawalId: b.kawalId, jenis: "buang" },
        );
      }
      break;
    }
    for (const { b, usul } of diterima) {
      keputusan.set(b.kawalId, {
        kawalId: b.kawalId,
        jenis: "berpasangan",
        locationId: usul!.locationId,
        baru: { basis: usul!.basis },
      });
      bebas.delete(usul!.locationId);
    }
    const sudah = new Set(diterima.map((r) => r.b.kawalId));
    sisa = sisa.filter((b) => !sudah.has(b.kawalId));
  }
  return baris.map((b) => keputusan.get(b.kawalId)!);
}

/* ── Arah sebaliknya: baris Kawal untuk lokasi MARLIN tanpa pasangan (818) ── */

export type UsulanBaris = {
  kawalId: number;
  /** Desa atau nama sama persis (tanpa memandang spasi). */
  namaSama: boolean;
  /** Mirip saja (memuat / beda ketik kecil) – dihitung hanya di kabupaten yang sama atau titik yang dekat. */
  mirip: boolean;
  kabupatenSama: boolean;
  jarakKm: number | null;
};

/** Titik Kawal sejauh ini dari titik lokasi MARLIN masih dianggap petunjuk. */
export const DEKAT_KM = 10;

function nilaiUsulan(u: UsulanBaris): number {
  const j = u.jarakKm;
  return (
    (u.namaSama ? 8 : 0) +
    (u.mirip ? 5 : 0) +
    (u.kabupatenSama ? 3 : 0) +
    (j != null && j <= 2 ? 4 : j != null && j <= DEKAT_KM ? 2 : 0)
  );
}

/**
 * Usulan baris Kawal untuk SATU lokasi MARLIN yang belum berpasangan, terbaik
 * di atas. Petunjuknya: nama/desa sama (di kabupaten mana pun – penulisan
 * kabupaten pun bisa beda), nama mirip di kabupaten yang sama atau titik yang
 * dekat, atau titik yang dekat saja. Tanpa satu pun petunjuk → bukan usulan;
 * baris itu tetap bisa dipilih manual dari daftar lengkap.
 */
export function usulanKawalUntukLokasi(l: LokasiCocok, baris: BarisCocok[], batas = 5): UsulanBaris[] {
  const kunciL = [kunciWilayah(l.village), kunciWilayah(l.name)].filter(Boolean);
  const kabL = kunciWilayah(l.regency);
  const hasil: UsulanBaris[] = [];
  for (const b of baris) {
    const kunciB = [kunciWilayah(b.desa), kunciWilayah(b.namaKnmp)].filter(Boolean);
    const kabupatenSama = !!kabL && kunciWilayah(b.kabupaten) === kabL;
    const jarak = jarakKm({ lat: b.latitude, lng: b.longitude }, { lat: l.gpsLat, lng: l.gpsLng });
    const dekat = jarak != null && jarak <= DEKAT_KM;
    const namaSama = kunciB.some((x) => kunciL.some((y) => rapat(x) === rapat(y)));
    const mirip = !namaSama && (kabupatenSama || dekat) && kunciB.some((x) => kunciL.some((y) => namaMirip(x, y)));
    if (!namaSama && !mirip && !dekat) continue;
    hasil.push({ kawalId: b.kawalId, namaSama, mirip, kabupatenSama, jarakKm: jarak });
  }
  return hasil
    .sort(
      (x, y) =>
        nilaiUsulan(y) - nilaiUsulan(x) || (x.jarakKm ?? 1e9) - (y.jarakKm ?? 1e9) || x.kawalId - y.kawalId,
    )
    .slice(0, batas);
}

export const LABEL_BASIS: Record<BasisOtomatis, string> = {
  kontrak_desa: "nomor kontrak + desa/nama + kabupaten",
  kontrak_satu_lokasi: "nomor kontrak (paket satu lokasi) + kabupaten",
  desa_kabupaten: "desa/nama + kabupaten",
};
