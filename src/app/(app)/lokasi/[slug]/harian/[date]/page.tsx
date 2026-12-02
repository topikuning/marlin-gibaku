import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Camera, ClipboardList, History, Printer, TriangleAlert } from "lucide-react";
import { Badge, Banner, ButtonLink, Card, CardBody, CardHeader, PageHeader, StatusPill } from "@/components/ui";
import { PhotoGallery } from "@/components/knmp/photo-gallery";
import { KeteranganStatus, Strip7Hari } from "@/components/knmp/strip-7-hari";
import { isR2Configured } from "@/lib/r2";
import { requireUser, hasLocationAccess } from "@/lib/auth/session";
import { can } from "@/lib/authz";
import { ISSUE_SEVERITY_TONE, REPORT_STATUS_LABEL, REPORT_STATUS_TONE } from "@/lib/lifecycle";
import { formatNumber, formatRupiah, formatTanggal, jakartaDateKey, parseDateKey } from "@/lib/format";
import { getLeafNodeOptions, getWorkspaceData, type WorkspaceItem } from "@/lib/daily-report/queries";
import { pisahVolumeNol } from "@/lib/daily-report/volume-nol";
import { ISSUE_SEVERITY_LABEL, WEATHER_LABEL, WORKER_ROLE_LABEL } from "@/lib/daily-report/constants";
import { ReportEditor, TambahFotoSusulan } from "./report-editor";
import { KumulatifItem, PenandaDraftAdendum } from "./kumulatif-item";
import { TabelItemLipat } from "./tabel-item-lipat";
import { PekerjaanLuarRab } from "./luar-rab";
import { ImporLaporanPelaksana } from "./impor-pelaksana";
import { bolehUrusFotoOrangLain, STATUS_FOTO_SUSULAN } from "@/lib/daily-report/foto-susulan";
import { removeReportPhotoAction, returnPhotoToKantongAction } from "@/lib/daily-report/actions";
import type { PhotoView } from "@/lib/photos";
import type { SessionUser } from "@/lib/auth/session";
import { EnrichmentForm } from "./enrichment-form";
import { FinalizePanel, PanelKendala, ReviewActions } from "./review-actions";
import { PindahTanggalForm } from "./pindah-tanggal-form";
import { PindahHari } from "./pindah-hari";
import { PanelVerifikasiWakil } from "./panel-verifikasi-wakil";
import { UsulanWa } from "./usulan-wa";
import { labelPekerjaanUsulan } from "@/lib/wa-usulan/label";
import { usulanMenunggu } from "@/lib/wa-usulan/service";
import { riwayatVerifikasi } from "@/lib/verifikasi/service";
import { isiPelengkapTersimpan } from "@/lib/daily-report/syarat-kirim";
import { withBackTo } from "@/lib/print-back";

export const metadata: Metadata = { title: "Laporan Harian" };
export const dynamic = "force-dynamic";


/**
 * Foto satu pekerjaan di laporan yang sudah dikirim. Foto SUSULAN (DECISIONS
 * 696) dipisah dan diberi keterangan supaya pemeriksa tahu bukti itu masuk
 * sesudah laporannya dikirim; tombol hapus hanya untuknya, dan hanya bagi
 * pengunggahnya, atau Site Manager dan atasannya (DECISIONS 792).
 */
function FotoItemTerkirim({
  photos,
  user,
  bolehHapusSusulan,
  kembalikanIds = [],
}: {
  photos: PhotoView[];
  user: SessionUser;
  bolehHapusSusulan: boolean;
  /** Foto yang boleh dikembalikan ke Foto Cepat (baris bervolume 0, DECISIONS 791). */
  kembalikanIds?: string[];
}) {
  const kembalikan =
    kembalikanIds.length > 0 ? { label: "Kembalikan ke Foto Cepat", run: returnPhotoToKantongAction } : undefined;
  const asli = photos.filter((p) => !p.susulanAt);
  const susulan = photos.filter((p) => p.susulanAt);
  const dapatDihapus = bolehHapusSusulan
    ? susulan
        .filter((p) => p.uploadedById === user.id || bolehUrusFotoOrangLain(user.role))
        .map((p) => p.id)
    : [];
  return (
    <>
      {asli.length > 0 ? (
        <div className="mt-1.5">
          <PhotoGallery photos={asli} thumbClass="h-14 w-14" reuse={kembalikan} reusableIds={kembalikanIds} />
        </div>
      ) : null}
      {susulan.length > 0 ? (
        <div className="mt-1.5 space-y-1">
          <div className="text-[11px] font-medium text-warning">
            Foto susulan – ditambahkan sesudah laporan dikirim
          </div>
          <PhotoGallery
            photos={susulan}
            thumbClass="h-14 w-14"
            canDelete={dapatDihapus.length > 0}
            deletableIds={dapatDihapus}
            deleteAction={removeReportPhotoAction}
            reuse={kembalikan}
            reusableIds={kembalikanIds}
          />
        </div>
      ) : null}
    </>
  );
}

/**
 * WORKSPACE HARIAN SATU LAYAR — draft/koreksi (input SM), verifikasi (PM/SM),
 * finalisasi + cetak. Halaman berdiri sendiri (tidak bergantung layout lokasi).
 */
export default async function HarianWorkspacePage({
  params,
}: {
  params: Promise<{ slug: string; date: string }>;
}) {
  const { slug, date } = await params;
  if (!parseDateKey(date)) notFound();

  const user = await requireUser();
  const data = await getWorkspaceData(slug, date);
  if (!data) notFound();
  if (!(await hasLocationAccess(user, data.location.id))) notFound();

  const todayKey = jakartaDateKey(new Date());
  const isFuture = date > todayKey;
  // Pelaksana tidak melihat rupiah (DECISIONS 735): nilai per item & nilai
  // hari ini dikosongkan di SINI, sebelum ada yang dikirim ke peramban.
  const lihatUang = can(user.role, "money.view");
  const report = data.report && !lihatUang
    ? {
        ...data.report,
        totalValueToday: "0",
        totalValueDraft: "0",
        items: data.report.items.map((it) => ({ ...it, valueDone: "0" })),
      }
    : data.report;
  const status = report?.status ?? null;

  const canCreate = can(user.role, "daily_report.create");
  const canReview = can(user.role, "daily_report.review");
  // Verifikasi EKSTERNAL Wakil PPK (DECISIONS 426) — jejak pemeriksaan pemberi
  // kerja; tidak menyentuh status laporan maupun angka resmi.
  const canVerifyExternal = can(user.role, "report.verify_external");
  const riwayatWakil = report ? await riwayatVerifikasi(report.id) : [];
  const canFinalize = can(user.role, "daily_report.finalize");
  const canUnfinalize = can(user.role, "daily_report.unfinalize");
  const canMoveDate = can(user.role, "daily_report.move_date");

  const editable = canCreate && !isFuture && (!report || status === "draft" || status === "perlu_koreksi");
  // Pelengkap KKP (cuaca, jam kerja, tenaga kerja, material, alat). Dulu hanya
  // muncul untuk pemegang review, padahal server action SUDAH mengizinkan
  // PEMBUAT laporan mengisinya saat draft/perlu_koreksi
  // (CREATOR_ENRICHABLE_STATUSES) — akibatnya mandor yang menulis laporan tidak
  // pernah melihat kolom cuaca & tenaga kerja. Laporan user 2026-07-31.
  const enrichable =
    !!report &&
    ((canReview && (status === "draft" || status === "perlu_koreksi" || status === "dikirim")) ||
      (canCreate && (status === "draft" || status === "perlu_koreksi")));
  const showReadOnlyItems = !!report && report.items.length > 0 && !editable;
  // Foto susulan ke pekerjaan yang belum berfoto di laporan yang sudah
  // dikirim (DECISIONS 696). Server tetap penegaknya.
  const bisaFotoSusulan =
    canCreate && !!status && STATUS_FOTO_SUSULAN.includes(status) && isR2Configured();
  // Usulan dari WhatsApp (DECISIONS 707): diputus di sini oleh yang boleh
  // mengisi laporan, selama laporannya masih bisa diubah.
  const usulanWa = await usulanMenunggu(data.location.id, date);
  // Daftar pekerjaan RAB – SATU kali, dipakai formulir laporan dan pilihan
  // pekerjaan di kotak usulan WA (DECISIONS 709).
  const nodes = editable ? await getLeafNodeOptions(data.location.id) : [];
  const volumeDiLaporan = new Map((report?.items ?? []).map((it) => [it.lineageKey, it.volumeDone]));
  const alasanUsulanTertahan = !canCreate
    ? "Usulan ini dimasukkan oleh yang boleh mengisi laporan harian."
    : status && !editable
      ? `Laporan ini berstatus ${REPORT_STATUS_LABEL[status]}, jadi isinya tidak bisa diubah. Usulan hanya bisa dimasukkan selama laporan masih Draft atau Perlu Koreksi.`
      : null;
  // Baris bervolume dulu; baris 0 dilipat di bawahnya (DECISIONS 787).
  const terkirim = pisahVolumeNol(report?.items ?? []);
  const fotoNol = terkirim.nol.filter((it) => it.photos.length > 0).length;
  /*
   * Foto yang tidak menopang angka resmi boleh kembali ke Foto Cepat di laporan
   * yang sudah dikirim juga – oleh pengunggahnya, Site Manager, atau Super
   * Admin (DECISIONS 791). Server memeriksa ulang lewat `izinKembalikanFoto`.
   */
  const bolehKembalikan = (p: PhotoView) =>
    canCreate && (p.uploadedById === user.id || bolehUrusFotoOrangLain(user.role));
  const idKembali = (photos: PhotoView[]) => photos.filter(bolehKembalikan).map((p) => p.id);
  const barisTerkirim = (it: WorkspaceItem) => (
    <tr key={it.id}>
      <td className="py-2 pr-3 pl-4">
        <div className="font-medium text-ink">{it.name}</div>
        {/* Laporan user 2026-09-23: *"masuk kategori atau sub
            kategori apa tidak diketahui"*. `code` sendiri tidak
            menunjuk apa pun — nomor item hanya unik di dalam
            induknya, jadi "1" ada di setiap kategori.
            DECISIONS 605. */}
        <div className="text-xs text-ink-muted">{it.jalurKode}</div>
        {it.jalurNama ? (
          <div className="text-[11px] text-ink-faint">{it.jalurNama}</div>
        ) : null}
        {it.diLuarRabAktif ? (
          <div className="mt-0.5 inline-block rounded bg-warning-soft px-1.5 py-0.5 text-[11px] font-medium text-warning">
            Tidak ada di RAB aktif – tidak dihitung di progres
          </div>
        ) : null}
        <PenandaDraftAdendum item={it} />
        {it.notes ? <div className="text-xs text-ink-faint">“{it.notes}”</div> : null}
        {/* Foto bukti per item — reviewer bisa verifikasi tiap pekerjaan. */}
        <FotoItemTerkirim
          photos={it.photos}
          user={user}
          bolehHapusSusulan={bisaFotoSusulan}
          kembalikanIds={it.volumeDone <= 0.0005 ? idKembali(it.photos) : []}
        />
        {bisaFotoSusulan && it.photos.length === 0 ? (
          <TambahFotoSusulan reportId={report?.id ?? ""} itemId={it.id} locationId={data.location.id} />
        ) : null}
      </td>
      <td className="py-2 pr-3 text-right tabular whitespace-nowrap">
        {formatNumber(it.volumeDone)} {it.unit ?? ""}
      </td>
      <td className="py-2 pr-3 text-right tabular whitespace-nowrap">
        <KumulatifItem item={it} />
      </td>
      {lihatUang ? (
        <td className="py-2 pr-4 text-right tabular whitespace-nowrap">
          {formatRupiah(BigInt(it.valueDone))}
          {it.basis === "draft_adendum" ? (
            <div className="text-[11px] font-medium text-warning">belum resmi</div>
          ) : null}
        </td>
      ) : null}
    </tr>
  );

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader
        // Halaman ini tugasnya MENGISI. Di ponsel kepala halaman diringkas
        // supaya kolom pertama tidak terdorong keluar layar (DECISIONS 227).
        compactMobile
        breadcrumb={[
          { label: "Hari Ini", href: "/hari-ini" },
          { label: data.location.name },
          { label: formatTanggal(parseDateKey(date)!) },
        ]}
        eyebrow={data.location.name}
        title={`Laporan ${formatTanggal(parseDateKey(date)!, "EEEE, d MMMM yyyy")}`}
        description={
          report
            ? lihatUang
              ? `${report.items.length} item · nilai hari ini ${formatRupiah(BigInt(report.totalValueToday))}` +
                (BigInt(report.totalValueDraft) > 0n
                  ? ` · draft adendum ${formatRupiah(BigInt(report.totalValueDraft))} (belum resmi)`
                  : "")
              : `${report.items.length} item`
            : "Belum ada laporan untuk tanggal ini."
        }
        actions={<StatusPill tone={status ? REPORT_STATUS_TONE[status] : "neutral"} label={status ? REPORT_STATUS_LABEL[status] : "Belum Ada"} />}
      />

      {/* Sekali klik ke hari sebelum/sesudah – tanpa kembali ke kalender. */}
      <PindahHari slug={slug} dateKey={date} todayKey={todayKey} hari={data.hariSekitar} />

      {isFuture ? (
        <Banner
          tone="info"
          title="Tanggal ini belum terjadi"
          description={
            <Link href={`/lokasi/${slug}/harian/${todayKey}`} className="font-medium text-primary hover:underline">
              Buka laporan hari ini →
            </Link>
          }
        />
      ) : null}

      {usulanWa.length > 0 ? (
        <UsulanWa
          usulan={usulanWa.map((u) => ({
            id: u.id,
            namaPekerjaan: u.namaPekerjaan,
            satuan: u.satuan,
            volume: u.volume,
            pengusul: u.pengusul,
            jam: new Date(u.diperbaruiAt).toLocaleTimeString("id-ID", {
              hour: "2-digit",
              minute: "2-digit",
              timeZone: "Asia/Jakarta",
            }),
            lineageKey: u.lineageKey,
            volumeDiLaporan: u.volumeDiLaporan,
            masihDiRab: u.masihDiRab,
            fotos: u.fotos,
          }))}
          pilihan={nodes.map((n) => ({
            value: n.lineageKey,
            label: labelPekerjaanUsulan(n),
            satuan: n.unit,
            volumeDiLaporan: volumeDiLaporan.get(n.lineageKey) ?? null,
          }))}
          bolehPutus={editable}
          alasanTidakBisa={alasanUsulanTertahan}
        />
      ) : null}

      {/* Laporan harian buatan pelaksana → draft ini (DECISIONS 733). */}
      {editable ? <ImporLaporanPelaksana locationId={data.location.id} slug={slug} dateKey={date} /> : null}

      {/* Input item (draft / perlu_koreksi) */}
      {editable ? (
        <ReportEditor
          locationId={data.location.id}
          slug={slug}
          dateKey={date}
          reportId={report?.id ?? null}
          nodes={nodes}
          items={report?.items ?? []}
          photosTanpaItem={report?.photosTanpaItem ?? []}
          // Foto hanya bisa dihapus selama laporan masih bisa diedit; siapa yang
          // boleh (pengunggah / Site Manager / Super Admin) ditegakkan di server.
          bolehHapusFoto={editable}
          nihil={{
            aktif: report?.noActivity ?? false,
            alasan: report?.noActivityReason ?? null,
            catatan: report?.noActivityNote ?? null,
          }}
          pelengkap={
            report
              ? isiPelengkapTersimpan(report)
              : { jumlahTenaga: 0, jumlahMaterial: 0, tanpaMaterial: false }
          }
          correctionReason={status === "perlu_koreksi" ? report?.lastCorrectionReason ?? null : null}
          photoEnabled={isR2Configured()}
          tanpaUang={!lihatUang}
          jumlahLuarRab={(report?.luarRab ?? []).filter((c) => c.status !== "dibatalkan").length}
          luarRab={
            <PekerjaanLuarRab
              locationId={data.location.id}
              dateKey={date}
              reportId={report?.id ?? null}
              catatan={report?.luarRab ?? []}
              bisaCatat={!(report?.noActivity ?? false)}
              photoEnabled={isR2Configured()}
              fotoBisaKembali={(report?.luarRab ?? [])
                .filter((c) => c.status !== "dipadankan")
                .flatMap((c) => idKembali(c.photos))}
            />
          }
        />
      ) : null}

      {/* Daftar item read-only (≥ dikirim atau viewer) */}
      {showReadOnlyItems && report ? (
        <Card>
          <CardHeader
            title={`Item pekerjaan (${terkirim.ada.length})`}
            subtitle={
              lihatUang
                ? `Nilai hari ini ${formatRupiah(BigInt(report.totalValueToday))}` +
                  (BigInt(report.totalValueDraft) > 0n
                    ? ` · draft adendum ${formatRupiah(BigInt(report.totalValueDraft))} (belum resmi)`
                    : "")
                : undefined
            }
          />
          <CardBody className="px-0 py-0">
            {/* Sekali di atas daftar, bukan di tiap pekerjaan: laporan lapangan
                bisa memuat ratusan pekerjaan tanpa foto. DECISIONS 696. */}
            {bisaFotoSusulan && terkirim.ada.some((it) => it.photos.length === 0) ? (
              <p className="border-b border-border px-4 py-2 text-xs text-ink-muted">
                Laporan ini sudah dikirim. Pekerjaan yang belum berfoto masih bisa diberi foto, dan fotonya
                ditandai sebagai foto susulan. Volume dan progres tidak berubah.
              </p>
            ) : null}
            <TabelItemLipat
              kolom={lihatUang ? 4 : 3}
              kepala={
                <tr className="border-b border-border text-left text-xs text-ink-muted uppercase">
                  <th className="py-2 pr-3 pl-4">Uraian</th>
                  <th className="py-2 pr-3 text-right">Hari ini</th>
                  <th className="py-2 pr-3 text-right">Kumulatif</th>
                  {lihatUang ? <th className="py-2 pr-4 text-right">Nilai</th> : null}
                </tr>
              }
              utama={
                terkirim.ada.length > 0
                  ? terkirim.ada.map(barisTerkirim)
                  : [
                      <tr key="kosong">
                        <td colSpan={lihatUang ? 4 : 3} className="px-4 py-3 text-sm text-ink-muted">
                          Tidak ada pekerjaan bervolume hari ini.
                        </td>
                      </tr>,
                    ]
              }
              /* Baris 0 dilipat, tidak dibuang: bisa membawa foto atau catatan.
                 Blanko cetak tidak memuatnya. DECISIONS 787. */
              lipat={terkirim.nol.map(barisTerkirim)}
              labelLipat={`${terkirim.nol.length} pekerjaan bervolume 0${fotoNol > 0 ? ` (${fotoNol} berfoto)` : ""} – tidak ikut dicetak`}
            />
          </CardBody>
        </Card>
      ) : null}

      {/* Foto tanpa pekerjaan di laporan terkirim – bisa kembali ke Foto Cepat (DECISIONS 791). */}
      {report && !editable && report.photosTanpaItem.length > 0 && idKembali(report.photosTanpaItem).length > 0 ? (
        <Card>
          <CardHeader
            title={`Foto tanpa pekerjaan (${report.photosTanpaItem.length})`}
            subtitle="Pekerjaannya sudah dihapus. Kembalikan ke Foto Cepat supaya bisa dipakai untuk pekerjaan lain."
          />
          <CardBody>
            <PhotoGallery
              photos={report.photosTanpaItem}
              tataLetak="baris"
              reuse={{ label: "Kembalikan ke Foto Cepat", run: returnPhotoToKantongAction }}
              reusableIds={idKembali(report.photosTanpaItem)}
            />
          </CardBody>
        </Card>
      ) : null}

      {/* Catatan pekerjaan di luar RAB, baca saja (DECISIONS 738); fotonya bisa kembali ke Foto Cepat (791). */}
      {report && !editable && report.luarRab.length > 0 ? (
        <PekerjaanLuarRab
          locationId={data.location.id}
          dateKey={date}
          reportId={report.id}
          catatan={report.luarRab}
          bisaCatat={false}
          photoEnabled={isR2Configured()}
          fotoBisaKembali={report.luarRab.filter((c) => c.status !== "dipadankan").flatMap((c) => idKembali(c.photos))}
        />
      ) : null}

      {/* Verifikasi (dikirim) */}
      {report && status === "dikirim" && canReview ? (
        <ReviewActions reportId={report.id} mode="verifikasi" />
      ) : null}
      {/* Disetujui = terkunci dari editan. Satu-satunya jalan mengedit lagi
          (termasuk setelah final dibuka kuncinya) adalah mengembalikannya. */}
      {report && status === "disetujui" && canReview ? (
        <ReviewActions reportId={report.id} mode="koreksi" />
      ) : null}

      {/* Pelengkap KKP.
          TANPA `key` di sini — sengaja. Pemasangan ulang tetap dibutuhkan agar
          id baris material/alat yang baru dibuat server masuk ke form, tapi
          sekarang diurus DI DALAM EnrichmentForm supaya kabar "tersimpan"
          tidak ikut musnah bersamanya (lihat catatan di berkas itu). */}
      {report && enrichable ? (
        /* Foto material/alat TIDAK lagi berupa kartu terpisah di bawah form.
           Pemicunya menempel pada barisnya masing-masing; lembar unggahnya
           di-portal ke body supaya form-nya tidak bersarang (DECISIONS 341,
           menggantikan susunan DECISIONS 304). */
        <EnrichmentForm report={report} locationId={data.location.id} fotoAktif={isR2Configured()} />
      ) : report && (report.weather || report.workers.length || report.materials.length || report.equipment.length || report.workStart) ? (
        <Card>
          <CardHeader title="Pelengkap laporan KKP" />
          <CardBody className="space-y-2 text-sm">
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              <span>
                <span className="text-ink-muted">Cuaca:</span>{" "}
                {report.weather ? WEATHER_LABEL[report.weather] : "–"}
              </span>
              <span>
                <span className="text-ink-muted">Jam kerja:</span> {report.workStart ?? "…"}–{report.workEnd ?? "…"}
              </span>
              <span>
                <span className="text-ink-muted">Tenaga:</span>{" "}
                {report.workers.reduce((n, w) => n + w.count, 0)} orang
              </span>
            </div>
            {report.workers.length ? (
              <p className="text-xs text-ink-muted">
                {report.workers.map((w) => `${WORKER_ROLE_LABEL[w.role]} ${w.count}`).join(" · ")}
              </p>
            ) : null}
            {report.materials.length ? (
              <p className="text-xs text-ink-muted">
                Material: {report.materials.map((m) => `${m.name}${m.qty != null ? ` ${formatNumber(m.qty)} ${m.unit ?? ""}` : ""}`).join(" · ")}
              </p>
            ) : null}
            {report.equipment.length ? (
              <p className="text-xs text-ink-muted">
                Alat: {report.equipment.map((e) => `${e.name}${e.count > 1 ? ` (${e.count})` : ""}`).join(" · ")}
              </p>
            ) : null}
            {report.notes ? <p className="text-xs text-ink-muted">Catatan: {report.notes}</p> : null}
          </CardBody>
        </Card>
      ) : null}

      {/* Finalisasi (disetujui) + link cetak (final) */}
      {report && status === "disetujui" && canFinalize ? (
        <FinalizePanel reportId={report.id} slug={slug} dateKey={date} isFinal={false} />
      ) : null}
      {report && status === "final" ? (
        <FinalizePanel reportId={report.id} slug={slug} dateKey={date} isFinal canUnfinalize={canUnfinalize} />
      ) : null}
      {report && (status === "dikirim" || status === "disetujui") ? (
        <p className="text-right">
          <ButtonLink
            href={withBackTo(`/cetak/harian/${slug}/${date}`, `/lokasi/${slug}/harian/${date}`)}
            target="_blank"
            variant="secondary"
            size="sm"
          >
            <Printer aria-hidden className="size-3.5" />
            Pratinjau format KKP
          </ButtonLink>
        </p>
      ) : null}

      {/* Verifikasi eksternal Wakil PPK — tampil bila sudah pernah diperiksa,
          atau bila pembacanya sendiri pemeriksa & laporannya sudah terkirim. */}
      {report &&
      (riwayatWakil.length > 0 ||
        (canVerifyExternal && (status === "dikirim" || status === "disetujui" || status === "final"))) ? (
        <PanelVerifikasiWakil
          reportId={report.id}
          bolehVerifikasi={canVerifyExternal && (status === "dikirim" || status === "disetujui" || status === "final")}
          riwayat={riwayatWakil.map((r) => ({
            id: r.id,
            status: r.status,
            note: r.note,
            oleh: r.verifiedByName,
            pada: r.createdAt.toISOString(),
          }))}
        />
      ) : null}

      {/*
        Pindah tanggal (DECISIONS 415/697) — Super Admin + PM ke atas, berlaku di SEMUA
        status. Salah tanggal paling sering ketahuan saat verifikasi (laporan
        dikembalikan dengan alasan "salah penginputan tanggal"), tapi bisa juga
        baru ketahuan setelah final; yang final dibuka & difinalkan ulang
        otomatis. Ditaruh di dasar halaman, di balik pengungkap: ini koreksi,
        bukan langkah dalam alur normal.
      */}
      {report && canMoveDate ? (
        <PindahTanggalForm reportId={report.id} tanggalSekarang={date} hariIni={todayKey} />
      ) : null}

      {/* Foto */}
      {report && report.photos.length > 0 ? (
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-1.5">
                <Camera aria-hidden className="size-4 text-ink-muted" />
                Foto lapangan ({report.photos.length})
              </span>
            }
          />
          <CardBody>
            <PhotoGallery photos={report.photos} />
          </CardBody>
        </Card>
      ) : null}

      {/* Kendala hari itu */}
      {report ? (
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-1.5">
                <TriangleAlert aria-hidden className="size-4 text-ink-muted" />
                Kendala hari ini ({report.issues.length})
              </span>
            }
          />
          <CardBody className="space-y-3">
            {report.issues.length ? (
              <ul className="space-y-2">
                {report.issues.map((i) => (
                  <li key={i.id} className="flex items-start justify-between gap-3 rounded-md border border-border px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink">{i.title}</p>
                      {i.description ? <p className="text-xs text-ink-muted">{i.description}</p> : null}
                    </div>
                    <Badge tone={ISSUE_SEVERITY_TONE[i.severity]} label={ISSUE_SEVERITY_LABEL[i.severity]} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-muted">Tidak ada kendala tercatat.</p>
            )}
            {/* Formulirnya TIDAK lagi menganga di dasar halaman.
                Pelapor ditanya saat MENGIRIM (lihat lembar kirim di editor);
                di sini tinggal jalan tambahan untuk pemeriksa yang menemukan
                kendala saat verifikasi. DECISIONS 341. */}
            {canCreate || canReview ? <PanelKendala reportId={report.id} /> : null}
          </CardBody>
        </Card>
      ) : null}

      {/* Riwayat status */}
      {report && report.history.length > 0 ? (
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-1.5">
                <History aria-hidden className="size-4 text-ink-muted" />
                Riwayat status
              </span>
            }
          />
          <CardBody className="px-0 py-0">
            <ul className="divide-y divide-border">
              {report.history.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2 text-sm">
                  <span className="inline-flex items-center gap-1.5">
                    {h.fromStatus ? (
                      <>
                        <StatusPill tone={REPORT_STATUS_TONE[h.fromStatus]} label={REPORT_STATUS_LABEL[h.fromStatus]} />
                        <span aria-hidden className="text-ink-faint">→</span>
                      </>
                    ) : null}
                    <StatusPill tone={REPORT_STATUS_TONE[h.toStatus]} label={REPORT_STATUS_LABEL[h.toStatus]} />
                  </span>
                  <span className="text-ink-muted">
                    oleh {h.changedByName} · {formatTanggal(new Date(h.changedAt), "d MMM yyyy HH.mm")}
                  </span>
                  {h.reason ? <span className="w-full text-xs text-warning">Alasan: {h.reason}</span> : null}
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}

      {/* RIWAYAT: strip 7 hari + tautan ke kalender penuh.

          Dulu di sini ada daftar 14 baris tanggal — ±700px di dasar halaman
          yang sudah empat layar, dan sejak DECISIONS 340 ia juga duplikat:
          riwayat lengkapnya sudah punya rumah sendiri berupa kalender yang
          menjangkau seluruh masa kontrak, bukan cuma 14 hari. Yang berguna
          DI SINI cuma satu hal — melompat ke hari sebelah tanpa keluar dari
          alur mengisi. Tujuh sel cukup untuk itu.

          Sejak 2026-10-08 stripnya BERPUSAT pada tanggal ini (tiga sebelum,
          tiga sesudah, tidak melewati hari ini) dan sel tanggal yang sedang
          dibuka yang bercincin. Dulu ia berhenti di tanggal ini, jadi hari
          berikutnya tidak pernah ada di sini. */}
      <Card>
        <CardHeader
          title={
            <span className="inline-flex items-center gap-1.5">
              <ClipboardList aria-hidden className="size-4 text-ink-muted" />
              Hari sekitar
            </span>
          }
          action={
            <Link
              href={`/lokasi/${slug}/harian?tgl=${date}`}
              className="text-[13px] font-medium text-primary hover:underline"
            >
              Riwayat lengkap →
            </Link>
          }
        />
        <CardBody className="space-y-2">
          <Strip7Hari slug={slug} hari={data.hariSekitar} todayKey={todayKey} dibukaKey={date} />
          <KeteranganStatus />
        </CardBody>
      </Card>
    </div>
  );
}
