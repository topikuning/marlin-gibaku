import { describe, expect, it } from "vitest";
import { kunciNama, parseResponsKawal, pisahNamaJabatan, waKawal } from "@/lib/kawal/parser";
import { barisKawal, PERSONEL_LAMA, RAHASIA, responsKawal } from "../fixtures/kawal-sintetis";
import { barisKawal2911, TERLARANG, WA_PENGAWAS } from "../fixtures/kawal-2026-11-29";

/**
 * PERSONEL, KONTRAK PENGAWAS, ADENDUM DARI KAWAL (DECISIONS 808).
 *
 * Keputusan user 2026-11-29: nama personel + `*_user_id` diambil sebagai
 * rujukan, dan nomor WA HANYA untuk tiga peran pengawas. Nomor lain tetap
 * dibuang di parser. Field personel OPSIONAL: hilang = kosong + catatan, tidak
 * pernah menahan sinkron progres.
 */

const serialisasi = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));

describe("pisahNamaJabatan", () => {
  it.each([
    ["Umar Soleh, S.Pi, M.Si (Kepala Balai Besar Penangkapan Ikan)", "Umar Soleh, S.Pi, M.Si", "Kepala Balai Besar Penangkapan Ikan"],
    ["Rusdiantoro Widodo", "Rusdiantoro Widodo", null],
    ["Arulin Temy S. Lolok,ST (K3)", "Arulin Temy S. Lolok,ST", "K3"],
    ["Nama  Bersih ()", "Nama Bersih", null],
    ["  Yanwar   Amri Yasman, S.St.Pi., M.Si.  ( Kepala  PPN Kwandang ) ", "Yanwar Amri Yasman, S.St.Pi., M.Si.", "Kepala PPN Kwandang"],
    ["Budi Santoso, ST, (Pengawas)", "Budi Santoso, ST", "Pengawas"],
    ["Budi (K3", "Budi", "K3"],
    ["(Belum ditunjuk)", null, "Belum ditunjuk"],
    ["", null, null],
    ["   ", null, null],
  ])("%j → nama %j, keterangan %j", (masuk, nama, keterangan) => {
    expect(pisahNamaJabatan(masuk)).toEqual({ nama, keterangan });
  });

  it("null → kosong", () => {
    expect(pisahNamaJabatan(null)).toEqual({ nama: null, keterangan: null });
  });
});

describe("kunciNama – untuk PEMBANDING saja", () => {
  it.each([
    ["Yanwar Amri Yasman", "Yanwar Amri Yasman, S.St.Pi., M.Si. (Kepala PPN Kwandang)"],
    ["ABRAHAM ENDRO GUMADI, S.T", "Abraham Endro Gumadi"],
    ["Achmad Komarudin, ST., MT", "achmad  komarudin"],
    ["Irwan Hardiansyah,ST", "Irwan Hardiansyah S.T."],
    ["Ir. Budi Santoso, M.T", "Budi Santoso"],
    ["Dr. Ir. H. Ahmad Yani, M.Sc", "AHMAD YANI"],
    ["Siti Aminah S.Sos", "Siti Aminah"],
    ["Arulin Temy S. Lolok,ST (K3)", "Arulin Temy S Lolok"],
  ])("%j sama dengan %j", (a, b) => {
    expect(kunciNama(a)).toBe(kunciNama(b));
    expect(kunciNama(a)).not.toBe("");
  });

  it("orang berbeda tetap berbeda; kosong = teks kosong", () => {
    expect(kunciNama("Budi Santoso")).not.toBe(kunciNama("Budi Santosa"));
    expect(kunciNama(null)).toBe("");
    expect(kunciNama("  ")).toBe("");
  });
});

describe("waKawal – memakai normalizeWaTarget yang sudah ada", () => {
  it.each([
    ["082322754188", "6282322754188"],
    ["85255598568", "6285255598568"],
    [85255598568, "6285255598568"],
    ["+62 812-3456-7003", "6281234567003"],
    ["62 812 3456 7003", "6281234567003"],
    ["0812.3456.7003", "6281234567003"],
  ])("%j → %j", (masuk, keluar) => {
    expect(waKawal(masuk)).toEqual({ wa: keluar, rusak: false });
  });

  it.each([[""], [null], [undefined], ["  "]])("kosong %j → null, bukan rusak", (masuk) => {
    expect(waKawal(masuk)).toEqual({ wa: null, rusak: false });
  });

  it.each([["12345"], ["abc"], ["021-555-1234"], ["120363012345678901@g.us"], [true]])("tidak bisa dipakai %j → null + rusak", (masuk) => {
    expect(waKawal(masuk)).toEqual({ wa: null, rusak: true });
  });
});

describe("parser: personel dari respons 2026-11-29", () => {
  const respons = () =>
    responsKawal([
      barisKawal2911({ id: 11 }),
      // PPK kosong, Pengawas Lapangan belum ada, pengawasan berupa status.
      barisKawal2911({ id: 12, ppk: "", ppkUserId: null, pengawas: null, pengawasUserId: null, waPengawas: null, pengawasan: "Belum Onsite", adendum: 0 }),
    ]);

  it("respons tanpa kurva_*_json diterima; kurva itu kosong, kurva kontrak kumulatif terbaca", () => {
    const r = parseResponsKawal(respons());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const b = r.baris[0]!;
    expect(b.kurva.k).toEqual([]);
    expect(b.kurva.a1).toEqual([]);
    expect(b.kurva.kontrakKumulatif).toEqual([0, 1.5, 4.25, 9]);
  });

  it("personel: nama dipisah dari keterangan, user id angka, WA tiga peran dinormalisasi", () => {
    const r = parseResponsKawal(respons());
    if (!r.ok) throw new Error(r.masalah.join(" "));
    const p = r.baris[0]!.personel;
    expect(p.ppk).toEqual({ userId: 101, nama: "Umar Contoh, S.Pi, M.Si", keterangan: "Kepala Balai Contoh" });
    expect(p.wakilSah).toEqual({ userId: 2011, nama: "Wakil Contoh 11", keterangan: null });
    expect(p.pengawasPusat).toEqual({ userId: 301, nama: "ABRAHAM CONTOH, S.T", keterangan: null, wa: "6282322754188" });
    expect(p.pengawasWilayah).toEqual({ userId: 401, nama: "Achmad Contoh, ST., MT", keterangan: null, wa: "6285255598568" });
    expect(p.pengawas).toEqual({ userId: 501, nama: "Arulin Contoh S. Lolok,ST", keterangan: "K3", wa: "6281234567003" });
    expect(p.picWilayah).toEqual({ userId: null, nama: "Fauzie Contoh", label: "Wilayah II" });
    expect(p.direktur).toEqual({ userId: 601, nama: "Direktur Contoh" });
    expect(p.pengawasanMentah).toBe("Arulin Contoh S. Lolok,ST (K3)");
  });

  it("baris dengan PPK kosong, pengawas null, pengawasan 'Belum Onsite' tetap diterima", () => {
    const r = parseResponsKawal(respons());
    if (!r.ok) throw new Error(r.masalah.join(" "));
    const p = r.baris[1]!.personel;
    expect(p.ppk).toEqual({ userId: null, nama: null, keterangan: null });
    expect(p.pengawas).toEqual({ userId: null, nama: null, keterangan: null, wa: null });
    expect(p.pengawasanMentah).toBe("Belum Onsite");
    expect(r.baris[1]!.adendum.ada).toBe(false);
  });

  it("adendum terbaca; kontrak konsultan TIDAK dibaca (DECISIONS 810)", () => {
    const r = parseResponsKawal(respons());
    if (!r.ok) throw new Error(r.masalah.join(" "));
    // Kontrak konsultan bukan urusan MARLIN (DECISIONS 810): tidak dibaca sama sekali.
    expect(r.baris[0]).not.toHaveProperty("kontrakPengawas");
    expect(serialisasi(r)).not.toContain("KONSULTAN/CONTOH/1");
    expect(serialisasi(r)).not.toContain("12500000000");
    expect(r.baris[0]!.adendum).toEqual({ ada: true, label: "Adendum 1", tanggal: "2026-10-05" });
  });

  it("HANYA tiga nomor pengawas yang keluar dari parser; nomor PPK, Wakil Sah, pelaksana, direktur, PIC, penyuluh tidak", () => {
    const r = parseResponsKawal(respons());
    const keluar = serialisasi(r);
    for (const [k, v] of Object.entries(TERLARANG)) expect(keluar, k).not.toContain(v);
    // Bentuk ternormalisasi nomor terlarang juga tidak boleh ada.
    for (const k of ["hpPpk", "hpWakilSah", "hpPelaksana", "hpPicPelaksana", "pelaksanaHp", "hpDirektur", "direkturHp", "hpPicWilayah", "nomorPenyuluh"] as const)
      expect(keluar, k).not.toContain(`62${TERLARANG[k].slice(1)}`);
    expect(keluar).toContain("6282322754188");
    expect(keluar).toContain("6285255598568");
    expect(keluar).toContain("6281234567003");
    expect(keluar).not.toContain(WA_PENGAWAS.pusat);
    expect(keluar).not.toContain("terlarang");
  });

  it("field no_hp* lain yang muncul di masa depan otomatis terbuang", () => {
    const b = { ...barisKawal2911({ id: 13 }), no_hp_koordinator_baru: "081399998888", hp_kepala_desa: "081399997777" };
    const keluar = serialisasi(parseResponsKawal(responsKawal([b])));
    expect(keluar).not.toContain("081399998888");
    expect(keluar).not.toContain("6281399998888");
    expect(keluar).not.toContain("081399997777");
  });

  it("user id bukan angka → kosong + catatan, tanpa menyebut isinya", () => {
    const r = parseResponsKawal(responsKawal([barisKawal2911({ id: 14, ppkUserId: "ID-RAHASIA-9" })]));
    if (!r.ok) throw new Error(r.masalah.join(" "));
    expect(r.baris[0]!.personel.ppk.userId).toBeNull();
    expect(r.baris[0]!.personel.ppk.nama).toBe("Umar Contoh, S.Pi, M.Si");
    expect(r.catatan.join(" ")).toContain("ppk_user_id");
    expect(r.catatan.join(" ")).not.toContain("ID-RAHASIA-9");
  });

  it("nomor WA yang tidak bisa dipakai → kosong + catatan TANPA nomornya", () => {
    const r = parseResponsKawal(responsKawal([barisKawal2911({ id: 15, waWilayah: "0215551234" })]));
    if (!r.ok) throw new Error(r.masalah.join(" "));
    expect(r.baris[0]!.personel.pengawasWilayah.wa).toBeNull();
    const c = r.catatan.join(" ");
    expect(c).toContain("no_hp_pengawas_wilayah");
    expect(c).not.toContain("0215551234");
    expect(c).not.toContain("215551234");
  });
});

describe("parser: field personel OPSIONAL", () => {
  it("bentuk LAMA (2026-10-18) tetap diterima; personel yang ada terbaca, yang hilang kosong + catatan", () => {
    const r = parseResponsKawal(responsKawal([barisKawal({ id: 1 }), barisKawal({ id: 2 })]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const p = r.baris[0]!.personel;
    expect(p.ppk.nama).toBe(PERSONEL_LAMA.nama);
    expect(p.ppk.userId).toBeNull();
    expect(p.pengawas).toMatchObject({ nama: PERSONEL_LAMA.nama, userId: 4242, wa: "6281277770003" });
    expect(p.pengawasPusat).toEqual({ userId: null, nama: null, keterangan: null, wa: null });
    expect(r.baris[0]!.adendum).toEqual({ ada: false, label: null, tanggal: "2026-09-01" });
    const c = r.catatan.join(" ");
    expect(c).toMatch(/tidak ada di respons/);
    expect(c).toContain("pengawas_pusat");
    expect(c).toContain("ppk_user_id");
    // Satu catatan ringkas untuk semua baris, bukan satu per baris.
    expect(r.catatan.filter((x) => x.includes("pengawas_pusat"))).toHaveLength(1);
    // Nilai rahasia bentuk lama tetap tidak keluar.
    const keluar = serialisasi(r);
    for (const v of Object.values(RAHASIA)) expect(keluar, v).not.toContain(v);
  });

  it("semua field personel hilang → tetap diterima, progres utuh", () => {
    const b = barisKawal2911({ id: 21 });
    for (const k of Object.keys(b)) if (/^(ppk|wakil_sah|pengawas|nama_pengawas|no_hp|pic_wilayah|direktur)/.test(k)) delete b[k];
    const r = parseResponsKawal(responsKawal([b]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.baris[0]!.actualPct).toBe(12.5);
    expect(r.baris[0]!.personel.ppk).toEqual({ userId: null, nama: null, keterangan: null });
    expect(r.catatan.length).toBeGreaterThan(0);
  });

  it("tipe personel yang aneh (objek, daftar) → kosong + catatan, bukan gagal", () => {
    const r = parseResponsKawal(responsKawal([barisKawal2911({ id: 22, wakilSah: { nama: "x" } as never, pusat: ["y"] as never })]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.baris[0]!.personel.wakilSah.nama).toBeNull();
    expect(r.baris[0]!.personel.pengawasPusat.nama).toBeNull();
    expect(r.catatan.join(" ")).toContain("wakil_sah");
  });

  it("has_adendum berbagai bentuk; kurva kontrak teks JSON juga diterima; isi rusak → kosong + catatan", () => {
    const bentuk: [unknown, boolean][] = [[true, true], [1, true], ["1", true], ["true", true], ["Ya", true], [false, false], [0, false], ["0", false], [null, false], ["", false]];
    for (const [v, harap] of bentuk) {
      const r = parseResponsKawal(responsKawal([barisKawal2911({ id: 30, adendum: v })]));
      if (!r.ok) throw new Error(r.masalah.join(" "));
      expect(r.baris[0]!.adendum.ada, String(v)).toBe(harap);
    }
    const json = { ...barisKawal2911({ id: 31 }), kurva_kontrak_kumulatif: "[0, 2.5, 7]" };
    const rusak = { ...barisKawal2911({ id: 32 }), kurva_kontrak_kumulatif: "0,dua,7" };
    const r = parseResponsKawal(responsKawal([json, rusak]));
    if (!r.ok) throw new Error(r.masalah.join(" "));
    expect(r.baris[0]!.kurva.kontrakKumulatif).toEqual([0, 2.5, 7]);
    expect(r.baris[1]!.kurva.kontrakKumulatif).toEqual([]);
    expect(r.catatan.join(" ")).toContain("kurva_kontrak_kumulatif");
    expect(r.catatan.join(" ")).not.toContain("dua");
  });
});
