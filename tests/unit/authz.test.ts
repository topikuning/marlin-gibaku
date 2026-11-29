import { describe, expect, it } from "vitest";
import {
  CAPABILITIES,
  can,
  canCreateRole,
  creatableRoles,
  isCrossLocation,
  ALL_ROLES,
  ROLE_CAPABILITIES,
  type Capability,
} from "@/lib/authz";

describe("authz capability matrix", () => {
  it("super_admin punya SEMUA capability", () => {
    for (const cap of CAPABILITIES) {
      expect(can("super_admin", cap)).toBe(true);
    }
  });

  it("field_supervisor hanya view + lapor harian + kegiatan + foto cepat", () => {
    // Daftarnya SENGAJA lengkap, bukan "minimal berisi": role paling bawah adalah
    // tempat kebocoran hak paling mahal, jadi setiap penambahan harus dituliskan
    // di sini secara sadar — bukan lolos karena ujinya cuma memeriksa sebagian.
    const expected = new Set([
      "location.view",
      "rab.view",
      "progress.view",
      // `document.view` DICABUT (DECISIONS 736): Pelaksana fokus ke pelaporan
      // harian, dan kontrak/adendum/berkas pembayaran memuat nilai rupiah.
      "daily_report.create",
      "field_activity.manage",
      // Foto Cepat (DECISIONS 253). Dipisah dari daily_report.create karena
      // justru gunanya memotret TANPA harus punya laporan lebih dulu.
      "photo.quick",
      // Papan temuan terbaca semua pemegang location.view (DECISIONS 426) —
      // temuan yang disembunyikan dari pelaksananya tidak akan ditindaklanjuti.
      "finding.view",
      // Pembanding Kawal KNMP: semua peran boleh melihat (jawaban user
      // 2026-10-18 "semua boleh", DECISIONS 689/691) – tetap sebatas lokasinya.
      "kawal.view",
    ]);
    for (const cap of CAPABILITIES) {
      expect(can("field_supervisor", cap), cap).toBe(expected.has(cap));
    }
  });

  it("money.view: semua peran KECUALI Pelaksana (DECISIONS 735)", () => {
    // Ketetapan user 2026-11-01: "intinya rupiah/uang jangan muncul di level pelaksana".
    for (const role of ALL_ROLES) {
      expect(can(role, "money.view" as Capability), role).toBe(role !== "field_supervisor");
    }
  });

  it("document.view: semua peran KECUALI Pelaksana (DECISIONS 736)", () => {
    for (const role of ALL_ROLES) {
      expect(can(role, "document.view"), role).toBe(role !== "field_supervisor");
    }
  });

  it("program_director TIDAK punya kapabilitas khusus super_admin, sisanya punya", () => {
    // Kapabilitas yang sengaja dikunci super_admin saja.
    const HANYA_SUPER_ADMIN = [
      "system.manage",
      "contract.edit", // koreksi kontrak
      "wa.configure", // set grup WA (sementara)
      "daily_report.unfinalize", // buka kunci laporan final (DECISIONS 149)
      // `daily_report.move_date` TIDAK lagi di sini: sejak 2026-10-22 juga
      // PD, AM, PM (perintah user, DECISIONS 697). Diuji tersendiri di bawah.
      "contact.view_all", // lihat kontak akun lain (DECISIONS 150)
      "document.delete", // hapus permanen dokumen (DECISIONS 183) — batalkan cukup
      "location.correct", // koreksi susunan lokasi paket berkontrak (DECISIONS 187)
      // Arsipkan riwayat pencabutan lokasi dari pandangan umum — dan lihat yang
      // sudah diarsipkan (user 2026-09-06: "hanya bisa dilakukan super admin").
      // Sengaja bukan `package.bypass`, yang juga dipegang Program Director.
      "location_scope.archive",
      // Reset seluruh laporan harian satu lokasi (DECISIONS 630) – aksinya
      // menambah syarat SUPER ADMIN UTAMA di atas kapabilitas ini.
      "daily_report.reset_location",
      "rab.revision_purge",
      // SEMENTARA (DECISIONS 411): menu Keuangan belum siap dipakai siapa pun
      // selain super_admin. Baris-baris ini yang HARUS dihapus saat dibuka lagi
      // — kalau uji ini tetap hijau padahal capability-nya sudah dikembalikan,
      // berarti pengembaliannya tidak pernah sampai ke peran mana pun.
      "finance.view",
      "finance.input",
      "finance.approve",
    ] as const;
    for (const cap of HANYA_SUPER_ADMIN) expect(can("program_director", cap), cap).toBe(false);
    for (const cap of CAPABILITIES) {
      if ((HANYA_SUPER_ADMIN as readonly string[]).includes(cap)) continue;
      expect(can("program_director", cap), cap).toBe(true);
    }
  });

  it("tautan Google Drive: Site Manager ke atas – bukan pelaksana, viewer, Wakil PPK (DECISIONS 809)", () => {
    // Ketetapan user 2026-11-29: "untuk link google drive (bukan manajemen google
    // drive) SM ke atas bisa klik". Akses di Drive-nya sendiri urusan Google.
    for (const role of ["super_admin", "program_director", "regional_manager", "project_manager", "site_manager"] as const) {
      expect(can(role, "gdrive.open_folder"), role).toBe(true);
    }
    for (const role of ["field_supervisor", "exec_viewer", "wakil_ppk"] as const) {
      expect(can(role, "gdrive.open_folder"), role).toBe(false);
    }
    // Pengelolaan folder Drive paket tetap Super Admin (`wa.configure`).
    expect(can("site_manager", "wa.configure")).toBe(false);
    expect(can("program_director", "wa.configure")).toBe(false);
  });

  it("pindah tanggal laporan: SA, PD, AM, PM – bukan SM, pelaksana, viewer, Wakil PPK (DECISIONS 697)", () => {
    for (const role of ["super_admin", "program_director", "regional_manager", "project_manager"] as const) {
      expect(can(role, "daily_report.move_date"), role).toBe(true);
    }
    for (const role of ["site_manager", "field_supervisor", "exec_viewer", "wakil_ppk"] as const) {
      expect(can(role, "daily_report.move_date"), role).toBe(false);
    }
    // Membuka laporan final untuk mengubah isinya TETAP super_admin saja.
    for (const role of ["program_director", "regional_manager", "project_manager"] as const) {
      expect(can(role, "daily_report.unfinalize"), role).toBe(false);
    }
  });

  it("wa.configure hanya super_admin (sementara)", () => {
    expect(can("super_admin", "wa.configure")).toBe(true);
    for (const role of ["program_director", "regional_manager", "project_manager", "site_manager", "field_supervisor", "exec_viewer"] as const) {
      expect(can(role, "wa.configure"), role).toBe(false);
    }
  });

  it("contract.edit hanya super_admin", () => {
    expect(can("super_admin", "contract.edit")).toBe(true);
    for (const role of ["program_director", "regional_manager", "project_manager", "site_manager", "field_supervisor", "exec_viewer"] as const) {
      expect(can(role, "contract.edit"), role).toBe(false);
    }
  });

  it("exec_viewer: baca saja, dan Keuangan sedang ditahan", () => {
    /*
     * Baris `finance.view` di sini dulu berbunyi `true` — itu aturan LAMA.
     * Keuangan ditahan sementara untuk semua peran selain super_admin
     * (DECISIONS 411, "menu keuangan saat ini belum siap"). Saat dibuka lagi,
     * baris inilah yang harus dikembalikan ke `true`.
     */
    expect(can("exec_viewer", "finance.input")).toBe(false);
    expect(can("exec_viewer", "finance.view")).toBe(false);
    expect(can("exec_viewer", "daily_report.create")).toBe(false);
  });

  it("Keuangan SEMENTARA super_admin saja – dan pintunya, bukan cuma menunya", () => {
    /*
     * Permintaan user 2026-08-22: *"menu keuangan saat ini belum siap, jadi
     * selain superadmin, tidak usah ditampilkan dulu."*
     *
     * Diuji sebagai CAPABILITY, bukan sebagai "menu tidak tampil". Menyembunyikan
     * menu saja meninggalkan alamat /keuangan terbuka bagi siapa pun yang pernah
     * membukanya atau menyimpan tautannya — dan fitur yang belum siap akan tetap
     * ditemukan orang.
     */
    for (const cap of ["finance.view", "finance.input", "finance.approve"] as const) {
      expect(can("super_admin", cap), cap).toBe(true);
      for (const role of ALL_ROLES.filter((r) => r !== "super_admin")) {
        expect(can(role, cap), `${role}/${cap}`).toBe(false);
      }
    }
  });

  /**
   * KURVA-S: siapa yang boleh mengubah baseline (DECISIONS 353).
   *
   * Keputusan user 2026-08-17. Sebelumnya Site Manager memegang `rab.manage`
   * (DECISIONS 302) — boleh mengubah BOBOT, bahan baku kurvanya — tapi tidak
   * boleh menyentuh jadwalnya, padahal SM pula yang ditanya ketika realisasi
   * menyimpang dari rencana.
   */
  it("baseline.manage: Site Manager ke atas, Pelaksana TIDAK", () => {
    // Daftarnya lengkap dan eksplisit, bukan "minimal berisi": kurva-S adalah
    // dasar seluruh angka deviasi, jadi setiap perubahan hak di sini harus
    // ditulis sadar — bukan lolos karena ujinya memeriksa sebagian.
    const boleh = new Set(["super_admin", "program_director", "regional_manager", "project_manager", "site_manager"]);
    for (const role of ALL_ROLES) {
      expect(can(role, "baseline.manage"), role).toBe(boleh.has(role));
    }
  });

  it("yang TIDAK ikut terbuka bersama baseline.manage", () => {
    /*
     * Batas keputusan itu. Yang dibuka adalah menyusun ulang RENCANA di dalam
     * kontrak yang sudah ditetapkan — bukan mengubah kontraknya, dan bukan
     * menghapus jejak. Kalau salah satu baris ini ikut hijau untuk SM, artinya
     * pelonggaran merembet melewati yang diputuskan.
     */
    expect(can("site_manager", "contract.manage")).toBe(false);
    expect(can("site_manager", "contract.edit")).toBe(false);
    expect(can("site_manager", "amendment.manage")).toBe(false);
    /*
     * Project Manager KINI memegang contract.manage (DECISIONS 421) — batas itu
     * pindah, bukan hilang. Yang menjaga kisi mingguan kurva sekarang
     * `contract.edit`: KOREKSI nomor/nilai/PPN/tanggal kontrak yang sudah
     * berjalan tetap super_admin saja.
     */
    expect(can("project_manager", "contract.edit")).toBe(false);
    expect(can("regional_manager", "contract.edit")).toBe(false);
    expect(can("program_director", "contract.edit")).toBe(false);
  });

  it("kontrak normal terbuka untuk PM & AM, koreksi kontrak tidak (DECISIONS 421)", () => {
    for (const role of ["project_manager", "regional_manager", "program_director", "super_admin"] as const) {
      // Nama penanda tangan, gambar TTD & stempel, input kontrak, vendor+logo.
      expect(can(role, "contract.manage"), role).toBe(true);
      expect(can(role, "amendment.manage"), role).toBe(true);
    }
    // Di bawah PM tetap tertutup — ini hak kontrak, bukan hak lapangan.
    expect(can("site_manager", "contract.manage")).toBe(false);
    expect(can("field_supervisor", "contract.manage")).toBe(false);
    expect(can("wakil_ppk", "contract.manage")).toBe(false);
    expect(can("exec_viewer", "contract.manage")).toBe(false);
    // Koreksi lokasi paket berkontrak juga tetap super_admin.
    expect(can("project_manager", "location.correct")).toBe(false);
  });

  it("penanda tangan lokasi: SM ke atas boleh, pelaksana tidak (DECISIONS 419)", () => {
    for (const role of ["site_manager", "project_manager", "regional_manager", "program_director", "super_admin"] as const) {
      expect(can(role, "location.signer"), role).toBe(true);
    }
    expect(can("field_supervisor", "location.signer")).toBe(false);
    expect(can("exec_viewer", "location.signer")).toBe(false);
    expect(can("wakil_ppk", "location.signer")).toBe(false);
  });

  it("location.signer TIDAK menyeret hak master lokasi & kontrak ikut terbuka", () => {
    /*
     * Batas keputusan 419. Yang diminta user adalah mengisi NAMA penanda
     * tangan. Kalau salah satu baris ini ikut hijau untuk SM, pelonggarannya
     * merembet: ganti nama lokasi, geser koordinat master (dipakai cap foto
     * sebagai bukti titik), atau ubah penanda tangan tingkat paket yang
     * berlaku untuk SELURUH lokasi.
     */
    expect(can("site_manager", "location.manage")).toBe(false);
    expect(can("site_manager", "location.correct")).toBe(false);
    expect(can("site_manager", "contract.manage")).toBe(false);
  });

  it("baseline.manage DIWARISI dari Site Manager, tidak didaftar dua kali", () => {
    /*
     * Peran atasan membangun kapabilitasnya dengan menyebar SITE_MANAGER.
     * Mendaftar ulang hak yang sama di atasnya membuat pencabutan di SM kelak
     * tidak terlihat efeknya di PM — cara matriks izin diam-diam jadi bohong.
     * Diuji lewat perilaku: setiap peran di atas SM harus ikut punya.
     */
    for (const role of ["project_manager", "regional_manager", "program_director", "super_admin"] as const) {
      expect(can(role, "baseline.manage"), role).toBe(true);
    }
  });

  it("matrix terdefinisi untuk semua role", () => {
    for (const role of Object.keys(ROLE_CAPABILITIES)) {
      expect(ROLE_CAPABILITIES[role as keyof typeof ROLE_CAPABILITIES].size).toBeGreaterThan(0);
    }
  });

  it("cross-location: super_admin & program_director SAJA", () => {
    expect(isCrossLocation("super_admin")).toBe(true);
    expect(isCrossLocation("program_director")).toBe(true);
    expect(isCrossLocation("site_manager")).toBe(false);
    expect(isCrossLocation("project_manager")).toBe(false);
  });

  it("exec_viewer BUTUH penugasan – bukan lintas lokasi (DECISIONS 190)", () => {
    // Permintaan user 2026-07-31: Executive View tidak boleh otomatis melihat
    // semua lokasi. Tanpa penugasan ia melihat NOL, bukan semuanya.
    expect(isCrossLocation("exec_viewer")).toBe(false);
    // Kapabilitas LIHAT-nya tidak dicabut — yang berubah cuma cakupan lokasi.
    expect(can("exec_viewer", "location.view")).toBe(true);
    expect(can("exec_viewer", "progress.view")).toBe(true);
  });
});

describe("pembuatan user berjenjang (creatableRoles / canCreateRole)", () => {
  it("PM boleh bikin Site Manager & Mandor, bukan PM/atasan", () => {
    expect(creatableRoles("project_manager")).toEqual(["site_manager", "field_supervisor"]);
    expect(canCreateRole("project_manager", "site_manager")).toBe(true);
    expect(canCreateRole("project_manager", "field_supervisor")).toBe(true);
    expect(canCreateRole("project_manager", "project_manager")).toBe(false);
    expect(canCreateRole("project_manager", "super_admin")).toBe(false);
  });

  it("Site Manager hanya boleh bikin Mandor", () => {
    expect(creatableRoles("site_manager")).toEqual(["field_supervisor"]);
    expect(canCreateRole("site_manager", "field_supervisor")).toBe(true);
    expect(canCreateRole("site_manager", "site_manager")).toBe(false);
  });

  it("Mandor & exec tidak boleh bikin user", () => {
    expect(creatableRoles("field_supervisor")).toEqual([]);
    expect(creatableRoles("exec_viewer")).toEqual([]);
    expect(canCreateRole("field_supervisor", "field_supervisor")).toBe(false);
  });

  it("PM & Site Manager punya capability user.create", () => {
    expect(can("project_manager", "user.create")).toBe(true);
    expect(can("site_manager", "user.create")).toBe(true);
    expect(can("field_supervisor", "user.create")).toBe(false);
  });
});
