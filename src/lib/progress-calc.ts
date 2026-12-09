/**
 * Formula prestasi/bobot — MURNI, tanpa DB. SATU sumber untuk laporan periodik
 * (blanko KKP), kurva-S, dan dashboard. DECISIONS 151.
 *
 * Dua aturan yang harus dipegang bersama, dan dulu saling bertabrakan:
 *
 * 1. **Prestasi satu item tidak boleh > 100%.** Pekerjaan tidak bisa 110%
 *    selesai; blanko KKP juga tidak menyediakan angka di atas 100.
 * 2. **"s/d lalu" + "minggu ini" HARUS sama dengan "s/d".** Itu yang dibaca
 *    pengawas ketika memeriksa baris demi baris.
 *
 * Kalau pembatas 100% dipasang pada TIAP kolom secara terpisah, aturan 2 patah:
 * item dengan volume kumulatif melebihi RAB (mis. setelah adendum mengurangi
 * volume) menampilkan "lalu 50% + ini 60% = s/d 100%". Karena itu pembatas
 * hanya dipasang pada KUMULATIF, lalu kolom periode DITURUNKAN dengan
 * pengurangan — persis pola yang dipakai laporan harian (DECISIONS 147).
 */

/** Prestasi kumulatif (%) satu item, dibatasi 100%. vk ≤ 0 → 0 (bukan bagi nol). */
export function prestasiPct(volume: number, volK: number): number {
  if (!(volK > 0)) return 0;
  const p = (volume / volK) * 100;
  if (!Number.isFinite(p)) return 0;
  return Math.min(100, Math.max(0, p));
}

export type ItemAchievement = {
  prestasiLalu: number;
  prestasiIni: number;
  prestasiSd: number;
  bobotLalu: number;
  bobotIni: number;
  bobotSd: number;
};

/**
 * Prestasi & bobot satu baris laporan periodik.
 *
 * `prestasiIni` = prestasiSd − prestasiLalu (bukan prestasi(volIni)) sehingga
 * kolom selalu berjumlah. Efeknya jujur: item yang sudah 100% sebelum periode
 * ini menambah 0% minggu ini, walau volumenya bertambah di lapangan — volume
 * mentahnya tetap ditampilkan apa adanya di kolom volume.
 */
export function itemAchievement(input: {
  volK: number;
  volLalu: number;
  volIni: number;
  bobot: number;
}): ItemAchievement {
  const { volK, volLalu, volIni, bobot } = input;
  const prestasiLalu = prestasiPct(volLalu, volK);
  const prestasiSd = prestasiPct(volLalu + volIni, volK);
  const prestasiIni = Math.max(0, prestasiSd - prestasiLalu);
  return {
    prestasiLalu,
    prestasiIni,
    prestasiSd,
    bobotLalu: (prestasiLalu / 100) * bobot,
    bobotIni: (prestasiIni / 100) * bobot,
    bobotSd: (prestasiSd / 100) * bobot,
  };
}

/**
 * Realisasi kumulatif (%) seluruh lokasi = Σ (prestasi item × bobot item).
 *
 * Dipakai kurva-S DAN dashboard. Sengaja TIDAK memakai `valueDone` yang
 * tersimpan di laporan: nilai itu dibekukan memakai harga satuan revisi yang
 * aktif SAAT laporan dibuat, jadi begitu ada adendum yang mengubah harga,
 * angka dashboard dan angka blanko KKP berbeda tanpa ada yang salah input.
 */
export function realizedPctFromItems(
  items: { volK: number; volSd: number; bobot: number }[],
): number {
  let sum = 0;
  for (const it of items) sum += (prestasiPct(it.volSd, it.volK) / 100) * it.bobot;
  return sum;
}

/**
 * PROGRES SEBELUM DAN SESUDAH perubahan volume laporan – pratinjau impor
 * rekap harian (DECISIONS 815). Permintaan user 2026-12-08: *"aku butuh kamu
 * memberikan preview ketika data itu diimplementasi bobot/progressnya jadi
 * berapa"*.
 *
 * Rumusnya TIDAK baru: sebelum dan sesudah sama-sama `realizedPctFromItems`
 * atas volume TERHITUNG per item (laporan dikirim/disetujui/final, basis
 * aktif – saringan `cumulativeVolumeByLineage`), jadi angka "sebelum" sama
 * dengan progres resmi di dashboard (diuji di
 * `tests/integration/impor-rekap-progres.test.ts`). Yang dikerjakan di sini
 * hanya menggeser volume terhitung tiap item sebesar perubahan yang AKAN
 * terhitung, lalu menghitung ulang dengan rumus yang sama.
 *
 * `selisih` per baris laporan: `sebelum` = volume baris itu yang terhitung
 * sekarang (0 bila laporannya draft atau barisnya draft adendum), `sesudah` =
 * volume yang terhitung setelah ditulis (0 bila laporannya tetap draft atau
 * barisnya dibuang). Item yang tidak ada di `item` (bukan item RAB berbobot)
 * tidak menggeser progres; kuncinya dikembalikan di `tanpaBobot`.
 */
export type ItemTerbobot = {
  /** Volume RAB aktif. */
  volK: number;
  /** Bobot item (%) terhadap grand total RAB aktif – hasil `bobotPct`. */
  bobot: number;
  /** Volume terhitung sekarang. */
  volTerhitung: number;
};

export type SelisihTerhitung = { lineageKey: string; sebelum: number; sesudah: number };

export type ProgresItemSebelumSesudah = {
  bobot: number;
  volSebelum: number;
  volSesudah: number;
  prestasiSebelum: number;
  prestasiSesudah: number;
  /** Bobot yang sudah tercapai (%), sebelum dan sesudah. */
  bobotSebelum: number;
  bobotSesudah: number;
};

export type ProgresSebelumSesudah = {
  sebelumPct: number;
  sesudahPct: number;
  /** Poin persen; negatif bila impor menurunkan realisasi. */
  selisihPct: number;
  /** Rencana yang dipakai deviasi; null bila tidak diberikan. */
  rencanaPct: number | null;
  /** Deviasi terhadap rencana (`rencanaPct`), null bila rencana tidak diberikan. */
  deviasiSebelum: number | null;
  deviasiSesudah: number | null;
  /** Item berbobot yang disentuh `selisih` – termasuk yang angkanya ternyata tetap. */
  item: Record<string, ProgresItemSebelumSesudah>;
  /** Item yang volumenya berubah tetapi tidak berbobot – progres tidak bergerak. */
  tanpaBobot: string[];
};

/** Volume Decimal(15,3): jumlah dikembalikan ke tiga desimal supaya 0,1 + 0,2 tetap 0,3. */
const bulatVolume = (v: number) => Math.round(v * 1000) / 1000;

export function progresSebelumSesudah(
  item: Record<string, ItemTerbobot>,
  selisih: SelisihTerhitung[],
  rencanaPct?: number | null,
): ProgresSebelumSesudah {
  const geser = new Map<string, number>();
  for (const s of selisih) geser.set(s.lineageKey, (geser.get(s.lineageKey) ?? 0) + s.sesudah - s.sebelum);

  const perItem: Record<string, ProgresItemSebelumSesudah> = {};
  const tanpaBobot: string[] = [];
  const sesudahVol = new Map<string, number>();
  for (const [key, d] of geser) {
    const it = item[key];
    if (!it) {
      if (Math.abs(d) > 0.0005) tanpaBobot.push(key);
      continue;
    }
    const volSesudah = bulatVolume(it.volTerhitung + d);
    if (Math.abs(volSesudah - it.volTerhitung) > 0.0005) sesudahVol.set(key, volSesudah);
    const vol = sesudahVol.get(key) ?? it.volTerhitung;
    const prestasiSebelum = prestasiPct(it.volTerhitung, it.volK);
    const prestasiSesudah = prestasiPct(vol, it.volK);
    perItem[key] = {
      bobot: it.bobot,
      volSebelum: it.volTerhitung,
      volSesudah: vol,
      prestasiSebelum,
      prestasiSesudah,
      bobotSebelum: (prestasiSebelum / 100) * it.bobot,
      bobotSesudah: (prestasiSesudah / 100) * it.bobot,
    };
  }

  const semua = Object.entries(item);
  const sebelumPct = realizedPctFromItems(semua.map(([, it]) => ({ volK: it.volK, volSd: it.volTerhitung, bobot: it.bobot })));
  const sesudahPct = realizedPctFromItems(
    semua.map(([key, it]) => ({ volK: it.volK, volSd: sesudahVol.get(key) ?? it.volTerhitung, bobot: it.bobot })),
  );
  const rencana = rencanaPct == null || !Number.isFinite(rencanaPct) ? null : rencanaPct;
  return {
    sebelumPct,
    sesudahPct,
    selisihPct: sesudahPct - sebelumPct,
    rencanaPct: rencana,
    deviasiSebelum: rencana == null ? null : sebelumPct - rencana,
    deviasiSesudah: rencana == null ? null : sesudahPct - rencana,
    item: perItem,
    tanpaBobot: tanpaBobot.sort(),
  };
}

/**
 * Realisasi kumulatif (%) satu KATEGORI = Σ (prestasi item × nilai item) dibagi
 * nilai kategori.
 *
 * Bedanya dengan `realizedPctFromItems`: penyebutnya nilai KATEGORI, bukan grand
 * total lokasi — dipakai bar per kategori di paparan KKP, yang menjawab
 * "kategori ini sudah berapa persen", bukan "menyumbang berapa persen ke lokasi".
 *
 * Diangkat ke sini pada audit 2026-08-28 (I-3): sebelumnya penjumlahannya
 * disusun sendiri di `paparan/snapshot.ts`, di berkas yang justru menyatakan
 * dirinya tidak menulis ulang formula.
 */
export function realisasiKategoriPct(
  items: { volSd: number; volK: number; amount: number }[],
  amountKategori: number,
): number {
  if (!(amountKategori > 0)) return 0;
  let nilai = 0;
  for (const it of items) nilai += (prestasiPct(it.volSd, it.volK) / 100) * it.amount;
  const p = (nilai / amountKategori) * 100;
  if (!Number.isFinite(p)) return 0;
  return Math.min(100, Math.max(0, p));
}

/**
 * REALISASI BOBOT PER MINGGU satu kelompok item (kategori) – laporan Rencana &
 * Realisasi per Kategori (DECISIONS 674).
 *
 * Rumusnya SAMA dengan garis realisasi kurva-S: tiap minggu dihitung prestasi
 * KUMULATIF item × bobotnya (pembatas 100% di kumulatif), lalu angka mingguan =
 * selisih kumulatif, jadi "minggu lalu + minggu ini = s/d" (DECISIONS 151) dan
 * Σ seluruh kategori = realisasi lokasi per minggu.
 */
export function realisasiMingguanKelompok(
  items: { volK: number; bobot: number; volMingguan: number[] }[],
  nMinggu: number,
): number[] {
  const kum = new Array<number>(nMinggu).fill(0);
  for (const it of items) {
    let vol = 0;
    for (let w = 0; w < nMinggu; w++) {
      vol += it.volMingguan[w] ?? 0;
      kum[w] += (prestasiPct(vol, it.volK) / 100) * it.bobot;
    }
  }
  return kum.map((v, w) => v - (w > 0 ? kum[w - 1] : 0));
}

export type RingkasanRencanaRealisasi = {
  /** Σ bobot rencana s/d minggu acuan (% kontrak). */
  rencanaSd: number;
  /** Σ bobot realisasi s/d minggu acuan (% kontrak). */
  realisasiSd: number;
  /** Rencana s/d terhadap kategori itu sendiri (%). */
  rencanaPct: number;
  /** Realisasi s/d terhadap kategori itu sendiri (%) – "bangunan ini sudah berapa persen". */
  realisasiPct: number;
  /** Realisasi − rencana s/d (bobot kontrak). */
  deviasi: number;
};

/**
 * Ringkasan s/d minggu `sampai` (1-based) untuk satu baris kategori atau totalnya.
 *
 * Penyebutnya DUA: rencana dibagi bobot JADWAL kategori (Σ baris rencananya,
 * jadi jadwal yang tuntas = 100%), realisasi dibagi bobot RAB kategori (Σ bobot
 * item, sama dengan kolom PROGRES laporan mingguan). Keduanya hampir selalu
 * sama; bila jadwal dibuat dari RAB lama, membagi rencana dengan bobot RAB
 * baru akan menulis "100,16%" untuk jadwal yang sudah selesai.
 */
export function ringkasRencanaRealisasi(
  bobot: { rencana: number; realisasi: number },
  rencana: number[],
  realisasi: (number | null)[],
  sampai: number,
): RingkasanRencanaRealisasi {
  let rencanaSd = 0;
  let realisasiSd = 0;
  for (let w = 0; w < sampai; w++) {
    rencanaSd += rencana[w] ?? 0;
    realisasiSd += realisasi[w] ?? 0;
  }
  const pct = (v: number, b: number) => (b > 0 ? (v / b) * 100 : 0);
  return {
    rencanaSd,
    realisasiSd,
    rencanaPct: pct(rencanaSd, bobot.rencana),
    realisasiPct: pct(realisasiSd, bobot.realisasi),
    deviasi: realisasiSd - rencanaSd,
  };
}

/**
 * Ringkasan satu KELOMPOK pekerjaan – kategori atau sub-kategori – untuk
 * halaman "Progres per Kategori" laporan mingguan (DECISIONS 670).
 *
 * Bobot kelompok = Σ bobot itemnya; progres kelompok = bobot terealisasi ÷
 * bobot kelompok. Hasilnya sama dengan `realisasiKategoriPct` (prestasi
 * tertimbang nilai), tapi diturunkan dari kolom bobot yang SAMA dengan blanko
 * rincian, jadi jumlah halaman ini selalu sama dengan halaman rincian.
 *
 * Sisa ditulis sebagai yang MASIH harus dikerjakan (positif), sama dengan
 * kolom sisa blanko rincian – bukan angka minus seperti contoh berkas termin.
 */
export type RingkasanKelompok = {
  nilai: number;
  bobot: number;
  bobotLalu: number;
  bobotIni: number;
  bobotSd: number;
  bobotRencana: number;
  progresLalu: number;
  progresIni: number;
  progresSd: number;
  sisaProgres: number;
  sisaBobot: number;
};

export function ringkasKelompok(
  rows: { amount: number; bobot: number; bobotLalu: number; bobotIni: number; bobotSd: number; bobotRencana: number }[],
): RingkasanKelompok {
  let nilai = 0;
  let bobot = 0;
  let bobotLalu = 0;
  let bobotIni = 0;
  let bobotSd = 0;
  let bobotRencana = 0;
  for (const r of rows) {
    nilai += r.amount;
    bobot += r.bobot;
    bobotLalu += r.bobotLalu;
    bobotIni += r.bobotIni;
    bobotSd += r.bobotSd;
    bobotRencana += r.bobotRencana;
  }
  const persen = (x: number) => (bobot > 0 && Number.isFinite(x / bobot) ? (x / bobot) * 100 : 0);
  const progresSd = Math.min(100, Math.max(0, persen(bobotSd)));
  return {
    nilai,
    bobot,
    bobotLalu,
    bobotIni,
    bobotSd,
    bobotRencana,
    progresLalu: persen(bobotLalu),
    progresIni: persen(bobotIni),
    progresSd,
    sisaProgres: Math.max(0, 100 - progresSd),
    sisaBobot: Math.max(0, bobot - bobotSd),
  };
}

/**
 * Progres SATU KELOMPOK (sarana/prasarana = kategori RAB tingkat 1) s/d tiap
 * tanggal yang ditanya – untuk dokumentasi foto per sarana (DECISIONS 683).
 *
 * Rumusnya SAMA dengan baris kategori "Progres per Kategori" laporan mingguan:
 * bobot item `bobotPct`, prestasi s/d `prestasiPct` (dibatasi 0–100), lalu
 * `ringkasKelompok` – jadi angka di slide foto pada akhir minggu ke-N sama
 * dengan angka kategori itu di laporan minggu ke-N.
 *
 * `realisasi` = volume per laporan yang SUDAH disaring pemanggil (status
 * terhitung, basis aktif – `volumeHarianByLineage`). Tanggal = kunci
 * `YYYY-MM-DD` Asia/Jakarta, dibandingkan sebagai teks (s/d = `<=`).
 */
export function progresKelompokPerTanggal(
  items: { lineageKey: string; amount: number; volume: number | null }[],
  realisasi: { lineageKey: string; tanggal: string; volume: number }[],
  grandTotal: number,
  tanggal: string[],
): Map<string, number> {
  const milikKelompok = new Set(items.map((i) => i.lineageKey));
  const urut = realisasi.filter((r) => milikKelompok.has(r.lineageKey)).sort((a, b) => a.tanggal.localeCompare(b.tanggal));
  const vol = new Map<string, number>();
  const hasil = new Map<string, number>();
  let j = 0;
  for (const t of [...new Set(tanggal)].sort()) {
    for (; j < urut.length && urut[j].tanggal <= t; j++) {
      vol.set(urut[j].lineageKey, (vol.get(urut[j].lineageKey) ?? 0) + urut[j].volume);
    }
    const rows = items.map((it) => {
      const bobot = bobotPct(it.amount, grandTotal);
      const bobotSd = (prestasiPct(vol.get(it.lineageKey) ?? 0, it.volume ?? 0) / 100) * bobot;
      return { amount: it.amount, bobot, bobotLalu: 0, bobotIni: 0, bobotSd, bobotRencana: 0 };
    });
    hasil.set(t, ringkasKelompok(rows).progresSd);
  }
  return hasil;
}

/** Bobot satu item terhadap grand total (%) — 0 bila grand total tak sah. */
export function bobotPct(amount: number, grandTotal: number): number {
  if (!(grandTotal > 0)) return 0;
  const b = (amount / grandTotal) * 100;
  return Number.isFinite(b) ? b : 0;
}

/**
 * Fraksi rencana kumulatif (0..1) sebuah kategori s/d minggu ke-`week`
 * (1-based) dari matriks increment mingguannya. Dipakai kolom "Bobot Rencana"
 * blanko KKP: rencana bobot item = bobot × fraksi rencana kategorinya
 * (jadwal disimpan per kategori, bukan per item). Total 0 → 0.
 */
export function planFractionFromWeekly(weekly: number[], week: number): number {
  let total = 0;
  let cum = 0;
  for (let i = 0; i < weekly.length; i++) {
    const v = Number.isFinite(weekly[i]) ? weekly[i] : 0;
    total += v;
    if (i < week) cum += v;
  }
  if (!(total > 0)) return 0;
  return Math.min(1, Math.max(0, cum / total));
}

/**
 * Bagikan `target` ke n item proporsional `weights` dengan PLAFON per item
 * (`caps`), gaya waterfilling: item yang mentok plafon dipatok, sisa target
 * dibagi ulang ke item lain; bila bobot habis, sisa dibagi proporsional
 * headroom. Σ hasil = min(target, Σ caps) — dipakai kolom "Bobot Rencana"
 * blanko KKP agar JUMLAH kolom == rencana resmi kurva (satu dokumen, satu
 * angka) tanpa ada item melebihi bobotnya sendiri.
 */
export function distributeWithCaps(weights: number[], caps: number[], target: number): number[] {
  const n = weights.length;
  const out = new Array<number>(n).fill(0);
  if (!(target > 0) || n === 0) return out;
  const capOf = (i: number) => Math.max(0, caps[i]);
  let remaining = Math.min(
    target,
    caps.reduce((s, c) => s + Math.max(0, c), 0),
  );
  let active = weights.map((w, i) => ({ i, w: Math.max(0, Number.isFinite(w) ? w : 0) })).filter((a) => a.w > 0);
  for (let guard = 0; guard <= n && remaining > 1e-12 && active.length > 0; guard++) {
    const sumW = active.reduce((s, a) => s + a.w, 0);
    if (!(sumW > 0)) break;
    const clipped = active.filter((a) => (a.w / sumW) * remaining >= capOf(a.i) - out[a.i] - 1e-12);
    if (clipped.length === 0) {
      for (const a of active) out[a.i] += (a.w / sumW) * remaining;
      remaining = 0;
      break;
    }
    for (const a of clipped) {
      const room = capOf(a.i) - out[a.i];
      out[a.i] += room;
      remaining -= room;
    }
    const clippedIdx = new Set(clipped.map((a) => a.i));
    active = active.filter((a) => !clippedIdx.has(a.i));
  }
  if (remaining > 1e-12) {
    const head = out.map((v, i) => capOf(i) - v);
    const sumH = head.reduce((s, h) => s + h, 0);
    if (sumH > 0) {
      const give = Math.min(remaining, sumH);
      for (let i = 0; i < n; i++) out[i] += (head[i] / sumH) * give;
    }
  }
  return out;
}

export type LaggingInput = {
  lineageKey: string;
  /** Volume kontrak item. */
  volK: number;
  /** Nilai item (rupiah) pada revisi aktif. */
  amount: number;
  /** Volume yang sudah direalisasi s/d sekarang. */
  volSd: number;
  /**
   * Fraksi rencana SELESAI item INI pada minggu berjalan (0..1) — DECISIONS 391.
   *
   * Dulu parameter ini satu angka untuk SELURUH item: fraksi kurva-S global.
   * Artinya setiap item dianggap berjalan serentak sejak minggu 1 dengan laju
   * yang sama, dan itu tidak pernah benar di konstruksi. Akibatnya di produksi:
   * *"Pekerjaan Tarik Kabel NYY"* – pekerjaan ME yang jadwalnya di ujung –
   * muncul sebagai item PALING tertinggal pada **minggu ke-3**, dengan
   * "kekurangan" 47,846 m dan Rp 6,6 jt. Padahal menurut jadwalnya sendiri ia
   * memang belum boleh dimulai.
   *
   * `0` = belum dijadwalkan minggu ini ⇒ item TIDAK bisa tertinggal, dan
   * disaring keluar. Item yang belum jatuh tempo bukan item yang terlambat;
   * menyebutnya terlambat membuat daftar ini menuntut orang mengejar pekerjaan
   * yang justru belum boleh dikerjakan.
   */
  planFrac: number;
};

export type LaggingItem = {
  lineageKey: string;
  volK: number;
  /** Volume yang SEHARUSNYA tercapai pada fraksi rencana ini. */
  expected: number;
  realized: number;
  /** Nilai rupiah dari kekurangan volume — dasar pengurutan "paling tertinggal". */
  gapValue: number;
};

/**
 * Fraksi rencana SELESAI satu item pada akhir minggu ke-N, dari jadwal yang
 * BENAR-BENAR tersimpan (DECISIONS 391).
 *
 * `weekly` adalah increment bobot per minggu milik item itu di
 * `BaselineScheduleItem` — nol berarti minggu jeda. Yang dikembalikan porsi
 * kumulatifnya terhadap total bobot item, jadi:
 *
 *   - minggu sebelum item mulai   → 0   (belum dijadwalkan, tidak bisa telat)
 *   - minggu sesudah item selesai → 1
 *
 * Mengembalikan `null` bila jadwalnya tidak ada atau kosong — pemanggil yang
 * memutuskan cadangannya. Sengaja TIDAK diam-diam jatuh ke 1 atau ke fraksi
 * global: keduanya menghasilkan angka yang terlihat sah padahal tidak berdasar.
 */
export function itemPlanFracDariJadwal(weekly: number[], weekNumber: number): number | null {
  if (!Array.isArray(weekly) || weekly.length === 0) return null;
  let total = 0;
  let sd = 0;
  for (let i = 0; i < weekly.length; i++) {
    const v = typeof weekly[i] === "number" && Number.isFinite(weekly[i]) ? weekly[i] : 0;
    total += v;
    if (i < weekNumber) sd += v;
  }
  if (!(total > 0)) return null;
  return Math.max(0, Math.min(1, sd / total));
}

/**
 * Item yang tertinggal terhadap fraksi rencana (0..1) — dipakai panel
 * "paling tertinggal" di halaman Progress.
 *
 * Nilai kekurangan sengaja dihitung dari `amount` (nilai item pada revisi
 * aktif) × porsi volume yang kurang, BUKAN dari harga satuan. Harga satuan
 * boleh kosong di RAB hasil impor, dan menambalnya dengan `amount / volume`
 * berarti mengarang angka yang tidak ada di dokumen RAB (audit 2026-07-27, M6).
 */
export function laggingItems(items: LaggingInput[], limit = 10): LaggingItem[] {
  return items
    .filter((it) => it.volK > 0 && it.planFrac > 0)
    .map((it) => {
      const expected = it.volK * Math.min(1, it.planFrac);
      const shortfall = Math.max(0, expected - it.volSd);
      return {
        lineageKey: it.lineageKey,
        volK: it.volK,
        expected,
        realized: it.volSd,
        gapValue: (shortfall / it.volK) * Math.max(0, it.amount),
      };
    })
    .filter((it) => it.realized < it.expected - 1e-9)
    .sort((a, b) => b.gapValue - a.gapValue)
    .slice(0, limit);
}


/**
 * Agregat progress banyak lokasi = rata-rata TERTIMBANG grandTotal
 * (audit 2026-07-27, B13 — sebelumnya di-fork 4× dengan penanganan div-0 dan
 * pembulatan yang berbeda-beda, termasuk varian BigInt yang memotong desimal).
 * Ini SATU-SATUNYA tempat rumusnya ditulis; dipakai dashboard, halaman
 * Progress, halaman Paket, dan gate transisi serah_terima.
 */
export function weightedRealizedPct(rows: { grandTotal: bigint; realizedValue: bigint }[]): number {
  let grand = 0n;
  let realized = 0n;
  for (const r of rows) {
    grand += r.grandTotal;
    realized += r.realizedValue;
  }
  if (grand <= 0n) return 0;
  return (Number(realized) / Number(grand)) * 100;
}

/** Rata-rata tertimbang deret persen apa pun (mis. planPct) dgn bobot grandTotal. */
export function weightedPct(rows: { grandTotal: bigint; pct: number }[]): number {
  let grand = 0;
  let acc = 0;
  for (const r of rows) {
    const w = Number(r.grandTotal);
    grand += w;
    acc += r.pct * w;
  }
  return grand > 0 ? acc / grand : 0;
}

/* ────────────────────────────────────────────────────────────────────────────
 * PROGRES KAWAL PER PAKET (DECISIONS 817) — MURNI, tanpa DB.
 *
 * Kawal hanya mengirim angka per lokasi; angka paket disusun di sini dengan
 * bobot yang SAMA dengan progres agregat MARLIN (`grandTotal` RAB aktif tiap
 * lokasi, ketetapan user 2026-12-09). Dengan bobot yang sama, selisih MARLIN
 * vs Kawal per paket murni selisih progres – tidak tercampur beda bobot.
 *
 * Populasi:
 * - lokasi tanpa RAB aktif (grandTotal ≤ 0) tidak bisa ditimbang → keluar;
 * - lokasi belum berpasangan dengan Kawal → keluar;
 * - lokasi berpasangan tanpa `progres_final` → keluar;
 * Tiap lokasi jatuh ke tepat SATU golongan di atas atau ikut dihitung, jadi
 * cacahnya selalu menjumlah ke banyaknya lokasi masukan.
 *
 * `marlinPct` dihitung dari lokasi yang SAMA dengan `kawalPct`. Itu belum
 * tentu sama dengan progres agregat paket (yang juga memuat lokasi tanpa
 * pasangan Kawal) – pembandingnya harus dari populasi yang sama.
 *
 * Lokasi yang menurut Kawal belum mulai (minggu < 1) TETAP ikut, seperti
 * lokasi yang belum dikerjakan tetap ikut di agregat MARLIN; cacahnya dibawa
 * supaya layar bisa menyebutnya. Angka Kawal dipakai apa adanya, tanpa dijepit.
 * ──────────────────────────────────────────────────────────────────────────── */

export type LokasiKawalPaket = {
  grandTotal: bigint;
  realizedValue: bigint;
  /** null = lokasi belum berpasangan dengan Kawal. */
  kawal: {
    /** `progres_final` (Actual pengawas); null = Kawal tidak mengirim angka. */
    pct: number | null;
    /** `current_week`; < 1 = belum mulai menurut Kawal. */
    minggu: number | null;
    /** Kapan angka lokasi ini terakhir berubah di Kawal. */
    berubah: Date;
  } | null;
};

export type ProgresKawalPaket = {
  /** null = tidak ada satu lokasi pun yang ikut. */
  kawalPct: number | null;
  /** Progres MARLIN dari lokasi yang sama persis; null bila tak ada yang ikut. */
  marlinPct: number | null;
  lokasiIkut: number;
  lokasiTanpaRab: number;
  lokasiBelumBerpasangan: number;
  lokasiTanpaAngkaKawal: number;
  /** Di antara yang ikut: minggu Kawal < 1 atau tak diketahui. */
  lokasiBelumMulai: number;
  /** Minggu Kawal terjauh di antara yang ikut – pagar minggu-0 `bandingkanProgres`. */
  mingguTerjauh: number | null;
  /** Angka Kawal yang paling lama tidak berubah, di antara yang ikut. */
  berubahTertua: Date | null;
};

export function progresKawalPaket(lokasi: LokasiKawalPaket[]): ProgresKawalPaket {
  const ikut: { grandTotal: bigint; realizedValue: bigint; pct: number; minggu: number | null; berubah: Date }[] = [];
  let lokasiTanpaRab = 0;
  let lokasiBelumBerpasangan = 0;
  let lokasiTanpaAngkaKawal = 0;
  for (const l of lokasi) {
    if (l.grandTotal <= 0n) lokasiTanpaRab++;
    else if (l.kawal == null) lokasiBelumBerpasangan++;
    else if (l.kawal.pct == null || !Number.isFinite(l.kawal.pct)) lokasiTanpaAngkaKawal++;
    else ikut.push({ ...l, pct: l.kawal.pct, minggu: l.kawal.minggu, berubah: l.kawal.berubah });
  }
  let mingguTerjauh: number | null = null;
  let berubahTertua: Date | null = null;
  let lokasiBelumMulai = 0;
  for (const r of ikut) {
    if (r.minggu == null || r.minggu < 1) lokasiBelumMulai++;
    if (r.minggu != null && (mingguTerjauh == null || r.minggu > mingguTerjauh)) mingguTerjauh = r.minggu;
    if (berubahTertua == null || r.berubah < berubahTertua) berubahTertua = r.berubah;
  }
  const ada = ikut.length > 0;
  return {
    kawalPct: ada ? weightedPct(ikut) : null,
    marlinPct: ada ? weightedRealizedPct(ikut) : null,
    lokasiIkut: ikut.length,
    lokasiTanpaRab,
    lokasiBelumBerpasangan,
    lokasiTanpaAngkaKawal,
    lokasiBelumMulai,
    mingguTerjauh,
    berubahTertua,
  };
}

/* ────────────────────────────────────────────────────────────────────────────
 * PERIODE MINGGU LAPORAN (user 2026-08-24, DECISIONS 427/708) — MURNI, tanpa DB.
 *
 * Cara menghitung "minggu ke-n" sejak SPMK, dipilih per kontrak
 * (`Contract.weekMode`):
 *
 * - `tujuh_hari`: minggu ke-n = [SPMK + (n−1)×7 hari, +6 hari]. Semua minggu
 *   7 hari; hari mulainya mengikuti hari SPMK.
 * - minggu KALENDER yang dimulai hari tertentu (`senin_minggu`, `jumat_kamis`,
 *   … tujuh pilihan, DECISIONS 708). Minggu pertama bisa pendek: Senin–Minggu
 *   dengan SPMK hari Kamis ⇒ M1 = Kamis–Minggu (4 hari). Minggu terakhir juga
 *   bisa pendek bila kontrak berakhir sebelum hari akhir minggunya.
 *
 * Hari mulai dibaca dari SATU tabel (`HARI_MULAI`), bukan dicabangkan per
 * mode: hari mulai yang diminta kelak sudah ada di daftar, tanpa kode baru.
 *
 * Semua tanggal di sini adalah TANGGAL KERJA @db.Date (UTC-midnight), jadi
 * `getUTCDay()` adalah hari kalender tanggal itu — bukan hari di zona lain.
 * Deret baseline kurva-S TIDAK ditafsirkan ulang: titik ke-n tetap "akhir
 * minggu ke-n"; yang berubah hanya tanggal kalender batas minggunya.
 * ──────────────────────────────────────────────────────────────────────────── */

/** Semua periode minggu yang bisa dipilih kontrak – SAMA dengan enum `WeekMode` di skema (dijaga uji). */
export const WEEK_PERIOD_MODES = [
  "senin_minggu",
  "selasa_senin",
  "rabu_selasa",
  "kamis_rabu",
  "jumat_kamis",
  "sabtu_jumat",
  "minggu_sabtu",
  "tujuh_hari",
] as const;

export type WeekPeriodMode = (typeof WEEK_PERIOD_MODES)[number];

/** Hari mulai minggu kalender menurut `getUTCDay()` (0 = Minggu … 6 = Sabtu); null = 7 hari sejak SPMK. */
const HARI_MULAI: Record<WeekPeriodMode, number | null> = {
  minggu_sabtu: 0,
  senin_minggu: 1,
  selasa_senin: 2,
  rabu_selasa: 3,
  kamis_rabu: 4,
  jumat_kamis: 5,
  sabtu_jumat: 6,
  tujuh_hari: null,
};

/** Hari mulai minggu kalender (0 = Minggu … 6 = Sabtu), atau null untuk 7 hari sejak SPMK. */
export function hariMulaiMinggu(mode: WeekPeriodMode): number | null {
  return HARI_MULAI[mode];
}

/** Minggu KALENDER (hari mulai tetap; M1 bisa pendek), bukan 7 hari sejak SPMK. */
export function modeKalender(mode: WeekPeriodMode): boolean {
  return HARI_MULAI[mode] !== null;
}

const DAY_MS = 24 * 3600 * 1000;

/**
 * TANGGAL SELESAI KONTRAK – satu rumus untuk aksi SPMK, koreksi kontrak, dan
 * jadwal sebelum SPMK.
 *
 * Akhir = SPMK + masa pelaksanaan; SPMK adalah TITIK NOL (keputusan user
 * 2026-09-15, DECISIONS 578).
 *
 * Kontrak TAHUN TUNGGAL wajib selesai di tahun anggaran yang sama, jadi bila
 * hasilnya melewati 31 Desember tahun SPMK, tanggalnya DIBATASI 31 Desember
 * (laporan user 2026-10-13: SPMK 18 September + 105 hari jatuh 1 Januari).
 * Kontrak tahun jamak tidak dibatasi. `tanpaBatas` dikembalikan supaya layar
 * bisa mengatakan pembatasannya, bukan diam-diam (DECISIONS 672).
 */
export function akhirKontrak(
  mulai: Date,
  durasiHari: number,
  tahunJamak: boolean,
): { akhir: Date; tanpaBatas: Date; dibatasi: boolean } {
  const tanpaBatas = new Date(mulai.getTime() + durasiHari * DAY_MS);
  const akhirTahun = new Date(Date.UTC(mulai.getUTCFullYear(), 11, 31));
  if (tahunJamak || tanpaBatas.getTime() <= akhirTahun.getTime()) {
    return { akhir: tanpaBatas, tanpaBatas, dibatasi: false };
  }
  return { akhir: akhirTahun, tanpaBatas, dibatasi: true };
}

/**
 * AKHIR KONTRAK YANG BERLAKU = akhir awal (SPMK + durasi, `Contract.endDate`) +
 * Σ hari adendum (DECISIONS 773). Satu rumus untuk SEMUA penghitung minggu,
 * sisa hari, dan batas laporan: grid kurva-S, impor TS, laporan periodik,
 * kalender harian. Keluhan user 2026-11-24: *"sudah adendum waktu, tapi kenapa
 * minggu masih sama?!"* – dulu hanya EWS & ringkasan lokasi yang menambahkannya.
 * null = SPMK belum terbit.
 */
export function akhirKontrakBerlaku(akhirAwal: Date | null, adendum: { endDateDelta: number }[]): Date | null {
  if (!akhirAwal) return null;
  return tambahHari(akhirAwal, adendum.reduce((s, a) => s + a.endDateDelta, 0));
}

/** Masa pelaksanaan yang berlaku (hari) = durasi awal + Σ hari adendum. */
export function durasiKontrakBerlaku(durasiAwal: number, adendum: { endDateDelta: number }[]): number {
  return durasiAwal + adendum.reduce((s, a) => s + a.endDateDelta, 0);
}

/** Tanggal (UTC-midnight) + n hari kalender; n boleh negatif. */
export function tambahHari(d: Date, hari: number): Date {
  return new Date(d.getTime() + hari * DAY_MS);
}

/** Jumlah hari kalender dari `dari` ke `ke` (negatif bila `ke` lebih awal). */
export function selisihHari(dari: Date, ke: Date): number {
  return Math.round((ke.getTime() - dari.getTime()) / DAY_MS);
}

/**
 * AKHIR KONTRAK TEPAT SEBELUM SEBUAH CCO (DECISIONS 771): akhir awal + hari CCO
 * yang DICATAT lebih dulu. `dicatatSebelum` null = CCO baru, semua CCO yang ada
 * ikut dihitung. Dipakai untuk mengubah "tanggal akhir sesudah CCO ini" yang
 * diketik orang menjadi jumlah hari yang disimpan.
 */
export function akhirSebelumAdendum(
  akhirAwal: Date,
  adendum: { endDateDelta: number; createdAt: Date }[],
  dicatatSebelum: Date | null,
): Date {
  const hari = adendum
    .filter((a) => dicatatSebelum === null || a.createdAt.getTime() < dicatatSebelum.getTime())
    .reduce((s, a) => s + a.endDateDelta, 0);
  return tambahHari(akhirAwal, hari);
}

/** Hari pertama (UTC-midnight) minggu kalender yang memuat `d`, untuk minggu yang mulai hari `hariMulai`. */
function awalPekan(d: Date, hariMulai: number): Date {
  const mundur = (d.getUTCDay() - hariMulai + 7) % 7; // hari mulai = 0 … sehari sebelumnya = 6
  return new Date(d.getTime() - mundur * DAY_MS);
}

/**
 * Minggu ke berapa `date` jatuh, dihitung dari `start` menurut `mode`.
 * 0 = sebelum mulai. TIDAK di-clamp ke total minggu — pemanggil yang tahu
 * batasnya (lihat `currentWeekNumber` di progress.ts).
 */
export function weekOfDate(start: Date, date: Date, mode: WeekPeriodMode): number {
  // Sebelum SPMK = belum mulai (DECISIONS 202) — juga pada mode kalender,
  // walau tanggalnya berada di minggu kalender yang sama dengan SPMK.
  if (date.getTime() < start.getTime()) return 0;
  const hariMulai = HARI_MULAI[mode];
  if (hariMulai !== null) {
    return Math.floor((awalPekan(date, hariMulai).getTime() - awalPekan(start, hariMulai).getTime()) / (7 * DAY_MS)) + 1;
  }
  return Math.floor((date.getTime() - start.getTime()) / (7 * DAY_MS)) + 1;
}

/** Jumlah minggu (kolom M) yang menutup [start, end] menurut `mode`. Min 1. */
export function totalWeeksBetween(start: Date, end: Date, mode: WeekPeriodMode): number {
  if (end.getTime() < start.getTime()) return 1;
  return Math.max(1, weekOfDate(start, end, mode));
}

/**
 * Rentang tanggal minggu ke-n (date-only, UTC-midnight).
 * Awal M1 selalu = `start` (mode kalender: M1 pendek). Bila `end` diberikan,
 * akhir minggu terakhir dipangkas ke `end`.
 */
/**
 * Fraksi HARI kumulatif pada AKHIR tiap minggu, relatif total hari kontrak —
 * grid evaluasi generator kurva-S untuk mode kalender (M1/minggu akhir
 * pendek menyumbang fraksi lebih kecil). Naik ketat; elemen terakhir = 1.
 * Mode `tujuh_hari` TIDAK memakai grid ini (generator tetap grid seragam
 * lamanya) supaya angka baseline yang sudah beredar tidak bergeser.
 */
export function weekEndFractions(start: Date, end: Date, mode: WeekPeriodMode): number[] {
  const totalDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1);
  const n = totalWeeksBetween(start, end, mode);
  const out: number[] = [];
  for (let k = 1; k <= n; k++) {
    const r = weekDateRange(start, k, mode, end);
    const days = Math.round((r.end.getTime() - start.getTime()) / DAY_MS) + 1;
    out.push(Math.min(1, days / totalDays));
  }
  out[n - 1] = 1;
  return out;
}

export function weekDateRange(
  start: Date,
  n: number,
  mode: WeekPeriodMode,
  end?: Date | null,
): { start: Date; end: Date } {
  let s: Date;
  let e: Date;
  const hariMulai = HARI_MULAI[mode];
  if (hariMulai !== null) {
    const awal1 = awalPekan(start, hariMulai);
    s = new Date(awal1.getTime() + (n - 1) * 7 * DAY_MS);
    e = new Date(s.getTime() + 6 * DAY_MS);
    if (s.getTime() < start.getTime()) s = start; // M1 pendek
  } else {
    s = new Date(start.getTime() + (n - 1) * 7 * DAY_MS);
    e = new Date(s.getTime() + 6 * DAY_MS);
  }
  if (end && e.getTime() > end.getTime() && end.getTime() >= s.getTime()) e = end;
  return { start: s, end: e };
}

/* ── Kurva-S GABUNGAN satu paket ─────────────────────────────────────────── */

/**
 * Satu lokasi sebagai bahan kurva paket.
 *
 * Bentuknya sengaja sama dengan `ScurveSeries` (lib/baseline) supaya deret yang
 * sudah dipakai layar lokasi bisa dipakai ulang apa adanya — dua deret berbeda
 * untuk pekerjaan yang sama adalah cacat, bukan sudut pandang.
 */
export type KurvaLokasi = {
  totalWeeks: number;
  currentWeek: number;
  planPct: number[];
  actualPct: (number | null)[];
  /** Bobot lokasi di dalam paket = nilai RAB aktifnya. */
  grandTotal: bigint;
};

export type KurvaPaket = {
  totalWeeks: number;
  currentWeek: number;
  planPct: number[];
  actualPct: (number | null)[];
  /** Σ RAB lokasi yang IKUT dihitung. */
  grandTotal: bigint;
  /** Banyak lokasi yang ikut. */
  dihitung: number;
};

/**
 * Gabungkan kurva-S beberapa lokasi jadi SATU kurva paket, ditimbang nilai RAB.
 *
 * Keluhan user 2026-09-05 di halaman paket: *"tidak ada informasi kurva S sama
 * sekali yang bisa menjelaskan progress keseluruhan lokasi"*. Betul — angka
 * agregat yang ada cuma satu persen tunggal; ia tidak bisa menjawab "telat atau
 * tidak", karena tidak ada rencananya di sebelahnya.
 *
 * Aturannya sedikit dan semuanya berpihak pada kejujuran:
 *
 * 1. **Lokasi tanpa baseline atau tanpa nilai RAB TIDAK dipaksa masuk.**
 *    Bobotnya tidak diketahui dan rencananya tidak ada; memasukkannya sebagai
 *    nol berarti menuduh lokasi itu tertinggal 100%. Yang ikut dihitung disebut
 *    jumlahnya di layar, supaya "kurva paket" tidak terbaca "seluruh paket".
 * 2. **Grid minggu = minggu terpanjang.** Lokasi yang jadwalnya lebih pendek
 *    rencananya sudah 100% sesudah minggu terakhirnya — itu memang yang
 *    dikatakan jadwalnya, jadi diteruskan 100%, bukan dianggap kosong.
 * 3. **Realisasi diteruskan mendatar** sesudah minggu terakhir lokasi itu:
 *    realisasi kumulatif tidak pernah berkurang. Minggu yang belum punya angka
 *    di SEMUA lokasi tetap `null` — garis realisasi berhenti di minggu
 *    berjalan, tidak dijatuhkan ke nol.
 */
/** Lokasi yang ikut kurva-S paket: punya baseline dan RAB aktif bernilai. */
export function ikutKurvaPaket(l: KurvaLokasi): boolean {
  return l.totalWeeks > 0 && l.planPct.length > 0 && l.grandTotal > 0n;
}

/**
 * Rincian kurva-S paket per LOKASI untuk tabel Time Schedule paket
 * (DECISIONS 678): tiap lokasi jadi satu baris, bobotnya = porsi RAB-nya di
 * paket (%), dan isi minggu ke-w = porsi × kenaikan rencana lokasi itu pada
 * minggu w. Σ baris pada minggu w = kenaikan rencana `gabungKurvaS` pada
 * minggu yang sama – dengan aturan yang sama: sesudah minggu terakhirnya,
 * jadwal lokasi itu menyatakan 100% (jadi tidak naik lagi). MURNI.
 */
export function rincianKurvaPaket(lokasi: KurvaLokasi[]): { bobotPct: number; weekly: number[] }[] {
  const ikut = lokasi.filter(ikutKurvaPaket);
  const total = ikut.reduce((t, l) => t + l.grandTotal, 0n);
  if (ikut.length === 0 || total === 0n) return [];
  const minggu = Math.max(...ikut.map((l) => l.totalWeeks));
  return ikut.map((l) => {
    const porsi = Number(l.grandTotal) / Number(total);
    const rencana = (w: number) => (w < 0 ? 0 : w < l.planPct.length ? l.planPct[w] : 100);
    const weekly = Array.from({ length: minggu }, (_, w) => porsi * (rencana(w) - rencana(w - 1)));
    return { bobotPct: porsi * 100, weekly };
  });
}

export function gabungKurvaS(lokasi: KurvaLokasi[]): KurvaPaket {
  const ikut = lokasi.filter(ikutKurvaPaket);
  const total = ikut.reduce((t, l) => t + l.grandTotal, 0n);
  if (ikut.length === 0 || total === 0n)
    return { totalWeeks: 0, currentWeek: 1, planPct: [], actualPct: [], grandTotal: 0n, dihitung: 0 };

  const minggu = Math.max(...ikut.map((l) => l.totalWeeks));
  const currentWeek = Math.min(minggu, Math.max(...ikut.map((l) => l.currentWeek)));
  const planPct = new Array<number>(minggu).fill(0);
  const actualPct = new Array<number | null>(minggu).fill(null);

  for (let w = 0; w < minggu; w++) {
    let rencana = 0;
    let realisasi = 0;
    let adaAngka = false;
    for (const l of ikut) {
      const bobot = Number(l.grandTotal) / Number(total);
      // Rencana: sesudah minggu terakhirnya, jadwal lokasi itu menyatakan 100%.
      const p = w < l.planPct.length ? l.planPct[w] : 100;
      rencana += bobot * p;
      // Realisasi: pakai angka minggu ini; kalau kosong, teruskan angka terakhir
      // yang diketahui (realisasi kumulatif tidak turun). Belum ada sama sekali
      // → 0, tapi tidak membuat minggu ini dianggap "sudah ada angkanya".
      let nilai: number | null = w < l.actualPct.length ? l.actualPct[w] : null;
      if (nilai == null) {
        for (let k = Math.min(w, l.actualPct.length) - 1; k >= 0; k--) {
          const v = l.actualPct[k];
          if (v != null) {
            nilai = v;
            break;
          }
        }
      } else {
        adaAngka = true;
      }
      if (w < l.actualPct.length && l.actualPct[w] != null) adaAngka = true;
      realisasi += bobot * (nilai ?? 0);
    }
    planPct[w] = rencana;
    actualPct[w] = adaAngka ? realisasi : null;
  }

  return { totalWeeks: minggu, currentWeek, planPct, actualPct, grandTotal: total, dihitung: ikut.length };
}

/**
 * Kurva paket PER MINGGU `sampaiMinggu` (DECISIONS 722): realisasi sesudah
 * minggu itu dikosongkan dan minggu berjalannya jadi `sampaiMinggu`. Dipakai
 * berkas termin: Kurva S termin 1 berhenti di minggu prestasi termin 1, berapa
 * pun minggu saat berkasnya disiapkan. Rencana tetap utuh sampai akhir kontrak.
 */
export function potongKurvaPaket<K extends { currentWeek: number; actualPct: (number | null)[] }>(
  kurva: K,
  sampaiMinggu: number,
): K {
  const m = Math.max(1, Math.min(sampaiMinggu, kurva.currentWeek));
  return { ...kurva, currentWeek: m, actualPct: kurva.actualPct.map((v, i) => (i < m ? v : null)) };
}

/**
 * Minggu PERTAMA realisasi kumulatif mencapai `ambangPct` (mis. 25% termin 1);
 * null bila belum pernah. Dipakai sebagai usulan "minggu ke-" di isian progres
 * laporan konsultan – usulan, bukan angka resmi: yang dipakai tetap pilihan orang.
 */
export function mingguTercapai(actualPct: readonly (number | null)[], ambangPct: number): number | null {
  // Toleransi pembulatan: 24,9999999 dari penjumlahan berbobot = 25.
  const i = actualPct.findIndex((v) => v != null && v >= ambangPct - 1e-9);
  return i < 0 ? null : i + 1;
}
