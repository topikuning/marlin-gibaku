import type { Metadata } from "next";
import { tahapRevisi } from "@/lib/rab/tahap";
import { Calculator, Download, FilePen, History, Link2, Unlink, Upload } from "lucide-react";
import { Banner, ButtonLink, Card, CardBody, CardHeader, SubTabs } from "@/components/ui";
import { db } from "@/lib/db";
import { analisaRevisi, sumberBackupRevisi } from "@/lib/rab/rincian/sumber-backup";
import { jumlahUsulanMenunggu } from "@/lib/rab/padanan-aktif";
import { can, ROLE_LABEL } from "@/lib/authz";
import { requireCapabilityPage } from "@/lib/auth/page-guard";
import { getLocationProgress, COUNTED_REPORT_STATUSES, volumeTidakTerbobotByLineage } from "@/lib/progress";
import { ppnAmount, withPpn } from "@/lib/money";
import { formatRupiah, formatTanggal } from "@/lib/format";
import { bacaBagian, hrefBagian, type BagianRab } from "@/lib/rab/bagian";
import { requireLocationPage } from "../get-location";
import { RabTree, type RabNodeRow } from "./rab-tree";
import { RevisionList, type HapusRevisiView, type PersetujuanRow, type RevisionRow } from "./revision-list";
import { adalahAkar, parseAkar } from "@/lib/akar";
import { env } from "@/lib/env";
import { ringkasPersetujuan } from "@/lib/rab/persetujuan";
import { belumDipetakan as belumDipetakanDraft } from "@/lib/rab/padanan-draft";
import { pratinjauKoreksiDraft } from "@/lib/rab/koreksi-timpa-simpan";
import { permintaanWaMenunggu } from "@/lib/rab/persetujuan-wa";
import { bolehMenyetujui } from "@/lib/rab/persetujuan-aturan";
import { getRencanaMingguan } from "@/lib/plan/rencana-mingguan";
import { bacaJadwalAi } from "@/lib/plan/jadwal-ai";
import { itemDinolkan } from "@/lib/rab/item-nol";
import { akhirKontrakBerlaku, weekDateRange } from "@/lib/progress-calc";
import {
  WeeklyPlanSection,
  type AnalisaAiView,
  type LeafOption,
  type PlanItemRow,
  type RingkasRencana,
} from "./weekly-plan";

export const metadata: Metadata = { title: "Rencana & RAB" };
export const dynamic = "force-dynamic";

/**
 * RENCANA & RAB — tiga bagian setara, dipisah SUB-TAB (DECISIONS 362).
 *
 * Sebelumnya ketiganya ditumpuk sebagai tiga kartu di satu halaman, dengan
 * pohon RAB — ratusan item — sebagai kartu pertama. Akibatnya "Rencana
 * mingguan" dan "Riwayat revisi" ada di bawah gulungan yang sangat panjang.
 * Laporan user 2026-08-18: *"ada pengguna yang bilang baru tau kalau ternyata
 * ada fitur rencana, karena terlalu ke bawah menunya."* Fitur yang tidak pernah
 * terlihat sama dengan fitur yang tidak ada.
 *
 * Alur RAB → adendum → rencana TIDAK berubah: aksi, gerbang izin, dan halaman
 * adendum tetap persis seperti sebelumnya. Yang berubah hanya di mana ketiganya
 * diletakkan, dan bagian mana yang dikirim ke peramban.
 */

export default async function RabPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ minggu?: string; bagian?: string }>;
}) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const { user, location } = await requireLocationPage(slug);
  requireCapabilityPage(user.role, "rab.view");
  const canManage = can(user.role, "rab.manage");
  const canPlan = can(user.role, "weekly_plan.manage");
  // Pelaksana: item, volume, satuan – tanpa harga & jumlah rupiah. Nilainya
  // tidak dikirim ke peramban sama sekali (DECISIONS 735).
  const lihatUang = can(user.role, "money.view");
  const lihatBerkas = can(user.role, "document.view");
  const bagian = bacaBagian(sp.bagian);

  const [progress, revisions] = await Promise.all([
    getLocationProgress(location.id),
    db.rabRevision.findMany({
      where: { locationId: location.id },
      orderBy: { revisionNo: "desc" },
      select: {
        id: true,
        revisionNo: true,
        source: true,
        status: true,
        totalValue: true,
        createdAt: true,
        note: true,
        sourceDocument: { select: { id: true, fileName: true, status: true } },
      },
    }),
  ]);
  const active = revisions.find((r) => r.status === "aktif") ?? null;
  const draft = revisions.find((r) => r.status === "draft") ?? null;
  // Item ber-realisasi yang tidak ada di RAB aktif – laporannya tetap ada tapi
  // tidak dibobot (permintaan user 2026-10-04). Disebut di semua bagian karena
  // progres lokasi ini lebih rendah dari yang sudah dikerjakan.
  const jumlahTidakTerbobot = active ? (await volumeTidakTerbobotByLineage(location.id)).size : 0;
  // Usulan pemasangan realisasi sesudah aktivasi yang menunggu dua persetujuan (DECISIONS 777).
  const usulanPasangMenunggu = active ? await jumlahUsulanMenunggu(location.id) : 0;
  // Catatan pekerjaan di luar RAB yang belum dipadankan ke mana pun (DECISIONS 780).
  const catatanLuarRab = active
    ? await db.pekerjaanLuarRab.count({ where: { locationId: location.id, dibatalkanAt: null, reportItemId: null } })
    : 0;

  /*
   * Pohon RAB HANYA diambil saat memang dipakai.
   *
   * Isinya ratusan baris yang ikut diserialisasi ke klien. Selama ketiganya
   * ditumpuk, ongkos itu dibayar bahkan oleh orang yang cuma mau mengisi
   * rencana minggu ini. Jumlah itemnya tetap disebut di judul lewat `count()`,
   * yang tidak menarik satu baris pun.
   */
  const butuhNode = bagian === "rab" || bagian === "rencana";
  const [itemCount, nodes] = await Promise.all([
    active
      ? // Item yang dinolkan tidak ikut dihitung (DECISIONS 798).
        db.rabNode.count({
          where: { revisionId: active.id, kind: "item", NOT: { OR: [{ volume: null }, { volume: 0 }], amount: 0 } },
        })
      : Promise.resolve(0),
    active && butuhNode
      ? db.rabNode.findMany({
          where: { revisionId: active.id },
          orderBy: { sortOrder: "asc" },
          select: {
            id: true,
            parentId: true,
            kind: true,
            code: true,
            name: true,
            volume: true,
            unit: true,
            unitPrice: true,
            amount: true,
            sortOrder: true,
            lineageKey: true,
          },
        })
      : Promise.resolve([]),
  ]);
  /*
   * Backup volume & analisa (DECISIONS 651, pewarisan baru 2026-10-07): hanya
   * daftar lineage yang PUNYA backup (berkas, warisan, atau isian) dan yang
   * punya analisa – isinya dibuka di halaman backup-analisa, tidak dikirim ke
   * pohon RAB. Item tanpa backup tetap bertaut, ditandai, supaya bisa diisi.
   */
  const [sumberBv, sumberAnalisa] =
    active && bagian === "rab"
      ? await Promise.all([sumberBackupRevisi(active.id), analisaRevisi(active.id)])
      : [null, null];
  const backupAda = sumberBv ? [...sumberBv.peta].filter(([, v]) => v.jenis !== "belum").map(([k]) => k) : [];
  const analisaAda = sumberAnalisa ? [...sumberAnalisa.keys()] : [];

  // Serialisasi SEKALI untuk boundary client (BigInt → string, Decimal → number).
  const nodeRows: RabNodeRow[] = nodes.map((n) => ({
    id: n.id,
    parentId: n.parentId,
    kind: n.kind,
    code: n.code,
    name: n.name,
    volume: n.volume == null ? null : Number(n.volume),
    unit: n.unit,
    unitPrice: !lihatUang || n.unitPrice == null ? null : Number(n.unitPrice),
    amount: lihatUang ? n.amount.toString() : "0",
    sortOrder: n.sortOrder,
    lineageKey: n.lineageKey,
  }));

  const contract = location.package.contract;
  const ppnPercent = contract ? Number(contract.ppnPercent) : 11;
  const grand = active?.totalValue ?? 0n;
  const ppnValue = ppnAmount(grand, ppnPercent);
  const totalWithPpn = withPpn(grand, ppnPercent);

  /*
   * Hapus revisi keliru (DECISIONS 636) – dampaknya dihitung di SINI supaya
   * layar menyebut apa yang akan terjadi sebelum tombolnya bisa ditekan. Hanya
   * untuk super admin utama, dan hanya di bagian Riwayat revisi.
   */
  const hapusRevisi: Record<string, HapusRevisiView> = {};
  if (
    bagian === "revisi" &&
    can(user.role, "rab.revision_purge") &&
    adalahAkar(user, parseAkar(env.SUPER_ADMIN_UTAMA))
  ) {
    const { ringkasHapusRevisi } = await import("@/lib/rab/hapus-revisi");
    for (const r of revisions.filter((x) => x.status === "digantikan" && x.source !== "hps_awal")) {
      const h = await ringkasHapusRevisi(r.id);
      hapusRevisi[r.id] = {
        pengganti: h.pengganti?.revisionNo ?? null,
        laporanDipindah: h.laporanDipindah,
        rencanaDipindah: h.rencanaDipindah,
        kurvaS: h.kurvaS,
        pemulihan: h.pemulihan.map(({ tanggal, item, sekarang, kembaliKe }) => ({ tanggal, item, sekarang, kembaliKe })),
        pemulihanDilewati: h.pemulihanDilewati,
        alasanTolak: h.alasanTolak,
      };
    }
  }

  /*
   * Revisi yang diaktifkan super admin utama TANPA dua persetujuan
   * (DECISIONS 682) ditandai di riwayat – sumbernya jejak audit, bukan kolom
   * baru: audit itu append-only, jadi tandanya tidak bisa dihapus diam-diam.
   */
  const tanpaPersetujuanIds = new Set(
    (
      await db.auditLog.findMany({
        where: { action: "rab.aktivasi_tanpa_persetujuan", resourceId: { in: revisions.map((r) => r.id) } },
        select: { resourceId: true },
      })
    ).map((a) => a.resourceId),
  );
  const bolehTanpaPersetujuan =
    can(user.role, "rab.manage") && adalahAkar(user, parseAkar(env.SUPER_ADMIN_UTAMA));

  const tahap = tahapRevisi(revisions);
  const revisionRows: RevisionRow[] = revisions.map((r) => ({
    tahap: tahap.get(r.id)?.label ?? "",
    tanpaPersetujuan: tanpaPersetujuanIds.has(r.id),
    id: r.id,
    revisionNo: r.revisionNo,
    source: r.source,
    status: r.status,
    totalValue: lihatUang ? r.totalValue.toString() : null,
    createdAt: r.createdAt.toISOString(),
    note: r.note,
    // Berkas Excel yang diimpor menjadi revisi ini (DECISIONS 816). Hanya untuk
    // peran yang boleh membuka dokumen – berkas RAB memuat rupiah (736).
    ...(lihatBerkas
      ? {
          berkas:
            r.sourceDocument && r.sourceDocument.status !== "dibatalkan"
              ? { id: r.sourceDocument.id, nama: r.sourceDocument.fileName }
              : null,
        }
      : {}),
  }));

  /*
   * Keadaan empat mata dibawa ke daftar revisi — di sinilah tombol "Aktifkan"
   * berada, jadi di sini pula keadaannya harus terbaca. `null` bila belum ada
   * RAB aktif: itu HPS awal, bukan adendum, dan tidak menuntut dua tanda tangan
   * (DECISIONS 234).
   */
  const persetujuanDraft: PersetujuanRow | null =
    draft && active
      ? await (async () => {
          const r = await ringkasPersetujuan(draft.id);
          return {
            lengkap: r.lengkap,
            kurang: r.kurang,
            berlaku: r.berlaku.map((v) => ({
              nama: v.nama,
              peran: ROLE_LABEL[v.role],
              waktu: formatTanggal(v.approvedAt, "d MMM yyyy HH.mm"),
            })),
            gugur: r.gugur.map((v) => ({ nama: v.nama, peran: ROLE_LABEL[v.role] })),
            // Permintaan WA ke Program Director yang belum dibalas (DECISIONS 714).
            menungguWa: (await permintaanWaMenunggu(draft.id)).map((w) => ({
              nama: w.nama,
              waktu: formatTanggal(w.dikirimAt, "d MMM yyyy HH.mm"),
            })),
            bolehTtd: bolehMenyetujui(user.role),
            sudahTtd: r.berlaku.some((v) => v.userId === user.id),
          };
        })()
      : null;

  // Item terlapor yang belum dipasangkan ke item draft (DECISIONS 754) –
  // disebut di samping tombol Aktifkan dan wajib dikonfirmasi.
  const belumDipetakan =
    draft && active
      ? (await belumDipetakanDraft(draft.id)).map((b) => ({
          lineageKey: b.lineageKey,
          jalur: b.jalur,
          name: b.name,
          realisasi: b.realisasi,
          unit: b.unit,
          catatan: b.catatan,
          sebab: b.sebab,
        }))
      : [];
  // Apa yang dilakukan "Terapkan sebagai koreksi" – hanya untuk yang boleh menekannya (DECISIONS 790).
  const koreksiDraft = draft && active && bolehTanpaPersetujuan ? await pratinjauKoreksiDraft(draft.id) : null;

  // ── Rencana mingguan (minggu terpilih, default berjalan) ─────────────────
  const parsedWeek = Number.parseInt(sp.minggu ?? "", 10);
  const weekNumber =
    Number.isInteger(parsedWeek) && parsedWeek >= 1 && parsedWeek <= 520
      ? parsedWeek
      : progress.weekNumber;

  // Rentang minggu dari GRID KONTRAK (`weekMode`) — sama dengan yang disimpan
  // WeeklyPlan dan dengan nomor minggu di tab ini. Aritmetika tujuh-hari dari
  // SPMK hanya kebetulan sama saat SPMK jatuh Senin. Audit 2026-09-15 (G-3).
  const startDate = contract?.startDate ?? null;
  const rentang = startDate
    ? weekDateRange(startDate, weekNumber, contract!.weekMode, akhirKontrakBerlaku(contract!.endDate, contract!.amendments))
    : null;
  const weekStart = rentang?.start ?? null;
  const weekEnd = rentang?.end ?? null;

  // Kueri rencana ikut hanya saat tabnya dibuka — tiga kueri + rekap kurva-S
  // yang tidak murah, dan tidak ada yang membacanya dari tab lain.
  const perluRencana = bagian === "rencana" && active !== null;

  const [plan, realizedRows] = await Promise.all([
    perluRencana
      ? db.weeklyPlan.findUnique({
          where: { locationId_weekNumber: { locationId: location.id, weekNumber } },
          select: {
            items: {
              orderBy: { priority: "asc" },
              select: {
                id: true,
                targetVolume: true,
                priority: true,
                picName: true,
                note: true,
                rabNode: { select: { code: true, name: true, unit: true, lineageKey: true } },
              },
            },
          },
        })
      : Promise.resolve(null),
    perluRencana && weekStart && weekEnd
      ? db.dailyReportItem.groupBy({
          by: ["lineageKey"],
          where: {
            // Target rencana mingguan bersumber dari RAB aktif, jadi
            // realisasinya pun basis aktif (DECISIONS 211).
            basis: "aktif",
            report: {
              locationId: location.id,
              status: { in: [...COUNTED_REPORT_STATUSES] },
              reportDate: { gte: weekStart, lte: weekEnd },
            },
          },
          _sum: { volumeDone: true },
        })
      : Promise.resolve([]),
  ]);
  const realizedByLineage = new Map(
    realizedRows.map((r) => [r.lineageKey, Number(r._sum.volumeDone ?? 0)]),
  );

  const planItems: PlanItemRow[] = (plan?.items ?? []).map((it) => ({
    id: it.id,
    code: it.rabNode.code,
    name: it.rabNode.name,
    unit: it.rabNode.unit,
    targetVolume: Number(it.targetVolume),
    priority: it.priority,
    picName: it.picName,
    note: it.note,
    realizedVolume: realizedByLineage.get(it.rabNode.lineageKey) ?? 0,
  }));

  // Item yang dinolkan adendum/CCO tidak bisa direncanakan (DECISIONS 798).
  const leafOptions: LeafOption[] = nodeRows
    .filter((n) => n.kind === "item" && !itemDinolkan(n))
    .map((n) => ({ id: n.id, code: n.code, name: n.name, unit: n.unit, volume: n.volume }));

  const weekPeriod =
    weekStart && weekEnd ? `${formatTanggal(weekStart)} – ${formatTanggal(weekEnd)}` : null;

  // Ringkasan + proyeksi: SUMBER YANG SAMA dengan formulir cetak & Excel, supaya
  // angka di layar tidak pernah berbeda dari berkas yang beredar (DECISIONS 258).
  // null bila prasyarat dokumen belum ada (SPMK/baseline/RAB aktif) — panelnya
  // disembunyikan, bukan diisi angka tebakan.
  const rencana = perluRencana ? await getRencanaMingguan(location.id, weekNumber) : null;
  const ringkas: RingkasRencana | null = rencana
    ? {
        actualPct: rencana.actualPct,
        targetPct: rencana.targetPct,
        deviationPct: rencana.deviationPct,
        status: rencana.status,
        tambahanPct: rencana.proyeksi.tambahanPct,
        proyeksiPct: rencana.proyeksi.proyeksiPct,
        selisihPct: rencana.proyeksi.selisihPct,
        masihTertinggal: rencana.proyeksi.masihTertinggal,
        totalNilai: lihatUang ? rencana.totalNilai : null,
        totalBobot: rencana.totalBobot,
        jumlahKomitmen: rencana.baris.length,
        ppc: rencana.ppc,
        cetakHref: `/cetak/rencana/${slug}/${weekNumber}`,
        excelHref: `/lokasi/${slug}/rab/rencana-export?minggu=${weekNumber}`,
      }
    : null;

  // Keadaan analisa AI urutan RAB aktif (DECISIONS 667) – tampil tanpa menunggu
  // orang menekan "Sarankan otomatis".
  const jadwalAi = perluRencana && active ? await bacaJadwalAi(active.id) : null;
  const analisaAi: AnalisaAiView | null = jadwalAi
    ? {
        status: jadwalAi.ringkas.status,
        model: jadwalAi.ringkas.model,
        galat: jadwalAi.ringkas.galat,
        selesaiAt: jadwalAi.ringkas.selesaiAt?.toISOString() ?? null,
        bangunan: jadwalAi.ringkas.bangunan,
        pekerjaan: jadwalAi.peta.size,
        catatan: jadwalAi.ringkas.catatan,
      }
    : null;
  const canAnalisaAi = canPlan && can(user.role, "ai.generate");
  // RAB berganti sejak analisa terakhir: analisa lama milik revisi lama dan
  // tidak dipakai lagi – layar mengatakannya, bukan diam (DECISIONS 669).
  const analisaRevisiLama =
    perluRencana && active && !jadwalAi
      ? (await db.rabJadwalAi.count({
          where: { locationId: location.id, revisionId: { not: active.id }, status: { in: ["selesai", "sebagian"] } },
        })) > 0
      : false;

  // Minggu yang sedang dilihat ikut dibawa saat berpindah bagian: kembali ke
  // "Rencana" setelah melihat RAB harus mendarat di minggu yang sama, bukan
  // melompat ke minggu berjalan.
  const href = (b: BagianRab) => hrefBagian(slug, b, sp.minggu);

  return (
    <div className="space-y-3">
      {/* Draft menggantung diumumkan di SEMUA bagian, bukan cuma di tab revisi.
          Selama ia ada, angka resmi di seluruh sistem masih memakai revisi
          aktif — dan orang yang sedang membaca pohon RAB berhak tahu bahwa ada
          versi lain yang sedang disiapkan. */}
      {jumlahTidakTerbobot > 0 ? (
        <Banner
          tone="warning"
          title={`${jumlahTidakTerbobot} item yang sudah dilaporkan tidak ikut dihitung di progres`}
          description={
            <span className="flex flex-wrap items-center gap-2">
              <span>
                Itemnya sudah tidak ada di RAB aktif, biasanya karena dihapus lewat adendum. Laporan hariannya
                tetap ada, tapi volumenya tidak dibobot.
              </span>
              <ButtonLink href={`/lokasi/${slug}/rab/tidak-terbobot`} variant="secondary" size="sm">
                Lihat itemnya
              </ButtonLink>
              <ButtonLink href={`/lokasi/${slug}/rab/pasangkan`} variant="secondary" size="sm">
                Pasangkan
              </ButtonLink>
            </span>
          }
        />
      ) : null}
      {catatanLuarRab > 0 ? (
        <Banner
          tone="info"
          title={`${catatanLuarRab} catatan pekerjaan di luar RAB belum dipasangkan`}
          description={
            <span className="flex flex-wrap items-center gap-2">
              <span>Belum masuk progres. Pasangkan ke item RAB aktif, atau padankan ke item draft adendum.</span>
              <ButtonLink href={`/lokasi/${slug}/rab/pasangkan`} variant="secondary" size="sm">
                Pasangkan
              </ButtonLink>
            </span>
          }
        />
      ) : null}
      {usulanPasangMenunggu > 0 ? (
        <Banner
          tone="info"
          title={`${usulanPasangMenunggu} usulan pemasangan realisasi menunggu persetujuan`}
          description={
            <span className="flex flex-wrap items-center gap-2">
              <span>Berlaku sesudah disetujui Program Director dan Area Manager, Project Manager, atau Site Manager.</span>
              <ButtonLink href={`/lokasi/${slug}/rab/pasangkan`} variant="secondary" size="sm">
                Buka usulannya
              </ButtonLink>
            </span>
          }
        />
      ) : null}
      {draft ? (
        <Banner
          tone="warning"
          title={`Ada draft revisi #${draft.revisionNo} yang belum diaktifkan`}
          description={
            <span className="flex flex-wrap items-center gap-2">
              <span>
                {active
                  ? `Progress, laporan, dan seluruh perhitungan resmi masih memakai revisi aktif #${active.revisionNo}. Draft baru menjadi resmi setelah diaktifkan.`
                  : "Belum ada revisi aktif. Aktifkan draft ini supaya RAB bisa dipakai."}
              </span>
              <ButtonLink href={href("revisi")} variant="secondary" size="sm">
                Lihat revisi
              </ButtonLink>
            </span>
          }
        />
      ) : null}

      <Card>
        <CardHeader
          title="Rencana & RAB"
          subtitle={
            active
              ? lihatUang
                ? `Revisi aktif #${active.revisionNo} · ${itemCount} item · ${formatRupiah(Number(grand))} pra-PPN`
                : `Revisi aktif #${active.revisionNo} · ${itemCount} item`
              : "Belum ada revisi aktif. Impor HPS dulu."
          }
          action={
            // Aksi = TOMBOL, bukan teks biru bergaris bawah di sebelah judul.
            // Yang lama terbaca seperti keterangan kartu, bukan seperti sesuatu
            // yang bisa ditekan. DECISIONS 232.
            <span className="flex flex-wrap items-center gap-2">
              {active && lihatUang ? (
                <ButtonLink
                  href={`/lokasi/${slug}/rab/export`}
                  unduhan
                  labelSibuk="Menyiapkan Excel…"
                  variant="secondary"
                  size="sm"
                >
                  <Download aria-hidden className="size-4" />
                  Unduh Excel
                </ButtonLink>
              ) : null}
              {active ? (
                <ButtonLink href={`/lokasi/${slug}/rab/backup-analisa`} variant="secondary" size="sm">
                  <Calculator aria-hidden className="size-4" />
                  Backup & analisa
                </ButtonLink>
              ) : null}
              {active ? (
                <ButtonLink href={`/lokasi/${slug}/rab/tidak-terbobot`} variant="secondary" size="sm">
                  <Unlink aria-hidden className="size-4" />
                  {jumlahTidakTerbobot > 0 ? `Tidak terbobot (${jumlahTidakTerbobot})` : "Tidak terbobot"}
                </ButtonLink>
              ) : null}
              {active ? (
                <ButtonLink href={`/lokasi/${slug}/rab/pasangkan`} variant="secondary" size="sm">
                  <Link2 aria-hidden className="size-4" />
                  {usulanPasangMenunggu > 0 ? `Pasangkan realisasi (${usulanPasangMenunggu})` : "Pasangkan realisasi"}
                </ButtonLink>
              ) : null}
              {canManage ? (
                <>
                  <ButtonLink href={`/lokasi/${slug}/rab/adendum`} variant="secondary" size="sm">
                    <FilePen aria-hidden className="size-4" />
                    Adendum
                  </ButtonLink>
                  {/* Riwayat input item – permintaan user 2026-09-21
                      (DECISIONS 602). Ditaruh di sini karena yang dicari orang
                      adalah ITEM, dan item tinggalnya di layar RAB.

                      `secondary` + ikon `size-4` MENGIKUTI tetangganya, bukan
                      pilihan sendiri: `ghost` tidak berbingkai dan berwarna
                      `text-ink-muted`, jadi di antara tombol berbingkai ia
                      terbaca MATI. DECISIONS 603. */}
                  <ButtonLink href={`/lokasi/${slug}/rab/riwayat`} variant="secondary" size="sm">
                    <History aria-hidden className="size-4" />
                    Riwayat input item
                  </ButtonLink>
                  <ButtonLink href={`/lokasi/${slug}/rab/import`} variant="primary" size="sm">
                    <Upload aria-hidden className="size-4" />
                    Impor
                  </ButtonLink>
                </>
              ) : null}
            </span>
          }
        />

        <SubTabs
          label="Bagian Rencana & RAB"
          active={bagian}
          items={[
            { key: "rab", label: "RAB Aktif", labelPendek: "RAB", href: href("rab") },
            { key: "rencana", label: "Rencana Mingguan", labelPendek: "Rencana", href: href("rencana") },
            {
              key: "revisi",
              label: "Revisi & Adendum",
              labelPendek: "Revisi",
              href: href("revisi"),
              // Angkanya muncul HANYA saat ada yang menunggu dikerjakan.
              badge: draft ? 1 : undefined,
            },
          ]}
        />

        <CardBody>
          {bagian === "rab" ? (
            active ? (
              <RabTree
                nodes={nodeRows}
                grandTotal={lihatUang ? grand.toString() : "0"}
                ppnPercent={ppnPercent}
                ppnValue={lihatUang ? ppnValue.toString() : "0"}
                totalWithPpn={lihatUang ? totalWithPpn.toString() : "0"}
                tanpaUang={!lihatUang}
                canEdit={canManage}
                rincian={sumberBv ? { slug, backup: backupAda, analisa: analisaAda } : null}
              />
            ) : (
              <p className="text-sm text-ink-muted">
                Belum ada revisi RAB aktif. Impor HPS terlebih dahulu.
              </p>
            )
          ) : null}

          {bagian === "rencana" ? (
            active ? (
              <WeeklyPlanSection
                locationId={location.id}
                weekNumber={weekNumber}
                currentWeek={progress.weekNumber}
                totalWeeks={progress.totalWeeks}
                weekPeriod={weekPeriod}
                items={planItems}
                options={leafOptions}
                ringkas={ringkas}
                canManage={canPlan}
                analisaAi={analisaAi}
                analisaRevisiLama={analisaRevisiLama}
                canAnalisaAi={canAnalisaAi}
              />
            ) : (
              <p className="text-sm text-ink-muted">
                Rencana mingguan baru bisa dibuat setelah ada revisi RAB aktif. Impor HPS dulu.
              </p>
            )
          ) : null}

          {bagian === "revisi" ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="text-[13px] text-ink-muted">
                  Aktifkan draft untuk menggantikan revisi aktif. Realisasi otomatis tersambung ke revisi
                  baru, dan revisi lama tetap disimpan sebagai riwayat.
                </p>
                {revisions.filter((r) => r.status !== "draft").length >= 2 ? (
                  <ButtonLink href={`/lokasi/${slug}/rab/bandingkan`} size="sm" variant="secondary">
                    <History aria-hidden className="size-3.5" />
                    Bandingkan RAB aktif dengan sebelumnya
                  </ButtonLink>
                ) : null}
              </div>
              <RevisionList
                slug={slug}
                revisions={revisionRows}
                canManage={canManage}
                persetujuan={persetujuanDraft}
                hapus={hapusRevisi}
                bolehTanpaPersetujuan={bolehTanpaPersetujuan}
                belumDipetakan={belumDipetakan}
                pratinjauKoreksi={
                  koreksiDraft
                    ? { pindah: koreksiDraft.pindah, kunciPindah: koreksiDraft.kunciPindah, terhalang: koreksiDraft.terhalang }
                    : null
                }
              />
            </div>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
