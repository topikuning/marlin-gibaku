import type { Metadata } from "next";
import { PelaksanaForm } from "@/components/knmp/pelaksana-form";
import { TtdKetikPanel } from "@/components/knmp/ttd-ketik-panel";
import { presignKeys } from "@/lib/photos";
import Link from "next/link";
import { AlertTriangle, CalendarRange, ClipboardList, Mail } from "lucide-react";
import { Banner, ButtonLink, Card, CardBody, CardHeader, EmptyState, KpiCard, StatusPill } from "@/components/ui";
import { DeltaBadge, deviationTone } from "@/components/ui/stat-delta";
import { ScurveChart } from "@/components/knmp/scurve-chart";
import { UbinSarpras } from "@/components/knmp/ubin-sarpras";
import { susunDokumentasiSarpras } from "@/lib/dokumentasi-sarpras/susun";
import { ubinSarpras } from "@/lib/dokumentasi-sarpras/ubin";
import { db } from "@/lib/db";
import { can } from "@/lib/authz";
import { getLocationProgress, getProgresDraftAdendum } from "@/lib/progress";
import { BarisDraftAdendum } from "./baris-draft-adendum";
import { getScurveSeries } from "@/lib/baseline";
import { contractMismatch, withPpn } from "@/lib/money";
import { formatNumber, formatPct, formatRupiah, formatRupiahShort, formatTanggal } from "@/lib/format";
import {
  LOCATION_STATUS_LABEL,
  LOCATION_STATUS_TONE,
  REPORT_STATUS_LABEL,
  REPORT_STATUS_TONE,
  canTransitionLocation,
} from "@/lib/lifecycle";
import type { LocationStatus } from "@/generated/prisma/enums";
import {
  ARAH_LABEL,
  PIHAK_LABEL,
  STATUS_SURAT_LABEL,
  STATUS_SURAT_TONE,
} from "@/lib/surat/lifecycle";
import { requireLocationPage } from "./get-location";
import { kontakPengawasUntukLokasi } from "@/lib/kawal/queries";
import { LocationStatusForm } from "./status-form";
import { LocationMasterForm } from "./master-form";
import { AksesPanel } from "./akses-panel";
import { aksesLokasi, calonDitugaskan } from "@/lib/users/akses-lokasi";
import { ISSUE_SEVERITY_LABEL, ISSUE_SEVERITY_TONE, ISSUE_STATUS_LABEL, ISSUE_STATUS_TONE } from "./issue-labels";

export const metadata: Metadata = { title: "Ringkasan Lokasi" };
export const dynamic = "force-dynamic";

export default async function LokasiRingkasanPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { user, location } = await requireLocationPage(slug);
  const contract = location.package.contract;

  // Pratinjau tanda tangan/stempel pelaksana lokasi ini. Satu presign untuk
  // keduanya; yang belum diunggah tidak ikut diminta.
  const kunciPelaksana = [
    location.pelaksanaTtdKey,
    location.supervisorTtdKey,
    location.wakilSahTtdKey,
    location.coTeamLeaderTtdKey,
  ].filter(
    (k): k is string => !!k,
  );
  const urlsPelaksana =
    kunciPelaksana.length > 0 ? await presignKeys(kunciPelaksana) : new Map<string, string>();
  const urlTtdPelaksana = (k: string | null) => (k ? (urlsPelaksana.get(k) ?? null) : null);

  /*
   * Siapa yang bisa membuka lokasi ini (DECISIONS 571). Daftar calonnya hanya
   * ditarik untuk yang memang boleh mengelola — kueri yang hasilnya tidak akan
   * pernah ditampilkan tetap membebani setiap kali halaman dibuka.
   */
  const bolehKelolaAkses = can(user.role, "user.manage");
  const [aksesRows, calonAkses] = await Promise.all([
    /*
     * Akun Executive View hanya boleh diketahui Super Admin + Program Director
     * (ketetapan user 2026-09-24) — dan itu persis `user.manage`. Disaring di
     * server: barisnya tidak ikut terkirim ke klien.
     */
    aksesLokasi(location.id, user.orgId, { sembunyikanEksekutif: !bolehKelolaAkses }),
    bolehKelolaAkses ? calonDitugaskan(location.id, user.orgId) : Promise.resolve([]),
  ]);

  const [progress, series, packageLocationCount, dokSarpras] = await Promise.all([
    getLocationProgress(location.id),
    getScurveSeries(location.id),
    db.location.count({ where: { packageId: location.package.id } }),
    // Ubin sarana & prasarana di bawah Kurva-S, seperti kawal-knmp (DECISIONS 683).
    susunDokumentasiSarpras(location.id),
  ]);
  const ubin = dokSarpras ? await ubinSarpras(dokSarpras, slug) : [];
  // Bobot menurut DRAFT adendum di kartu Terpasang (DECISIONS 732) – kartu ini
  // juga terlihat di ponsel, tempat kepala lokasi disembunyikan.
  const draftProg = await getProgresDraftAdendum(location.id, undefined, {
    realizedValueResmi: progress.realizedValue,
  });

  const [weeklyPlan, openIssues, lastReport, statusHistory, surat] = await Promise.all([
    db.weeklyPlan.findUnique({
      where: { locationId_weekNumber: { locationId: location.id, weekNumber: progress.weekNumber } },
      select: {
        weekNumber: true,
        items: {
          orderBy: { priority: "asc" },
          take: 8,
          select: {
            id: true,
            targetVolume: true,
            picName: true,
            rabNode: { select: { code: true, name: true, unit: true } },
          },
        },
      },
    }),
    db.issue.findMany({
      where: { locationId: location.id, status: { not: "selesai" }, mergedIntoId: null },
      orderBy: [{ severity: "desc" }, { createdAt: "desc" }],
      take: 5,
      select: { id: true, title: true, severity: true, status: true, createdAt: true },
    }),
    db.dailyReport.findFirst({
      where: { locationId: location.id },
      orderBy: { reportDate: "desc" },
      select: { id: true, reportDate: true, status: true },
    }),
    db.locationStatusHistory.findMany({
      where: { locationId: location.id },
      orderBy: { changedAt: "desc" },
      take: 5,
      select: { id: true, fromStatus: true, toStatus: true, changedAt: true, note: true },
    }),
    /*
     * Riwayat surat lokasi ini (DECISIONS 436). Surat yang menunjuk lokasi
     * secara langsung DAN surat paket ikut, karena surat paket tetap mengikat
     * lokasi ini — dipisahkan penandanya supaya tidak terbaca seolah semuanya
     * menyebut kampung ini.
     */
    db.letter.findMany({
      // locationId/packageId sudah mengunci ke organisasi ini.
      // Surat yang dibatalkan tidak ikut (DECISIONS 437).
      where: {
        status: { not: "dibatalkan" },
        OR: [{ locationId: location.id }, { packageId: location.package.id }],
      },
      orderBy: [{ handledDate: "desc" }, { agendaNo: "desc" }],
      take: 8,
      select: {
        id: true,
        agendaNo: true,
        agendaYear: true,
        direction: true,
        subject: true,
        partyName: true,
        party: true,
        handledDate: true,
        status: true,
        locationId: true,
        fileR2Key: true,
        fileName: true,
      },
    }),
  ]);

  const ppnPercent = contract ? Number(contract.ppnPercent) : 11;
  const rabWithPpn = withPpn(progress.grandTotal, ppnPercent);
  // Nilai kontrak bersifat PAKET (bisa mencakup banyak lokasi). Perbandingan
  // kontrak vs RAB+PPN hanya sahih bila paket = 1 lokasi. Untuk paket multi-
  // lokasi, rekonsiliasi dilakukan di level paket (halaman paket), bukan per-lokasi.
  const singleLocationPackage = packageLocationCount <= 1;
  const mismatch =
    singleLocationPackage && contract && progress.grandTotal > 0n
      ? contractMismatch(contract.contractValue, progress.grandTotal, ppnPercent)
      : false;

  const canManageLocation = can(user.role, "location.manage");
  // Pelaksana: tanpa rupiah sama sekali – progres dalam persen saja (DECISIONS 735).
  const lihatUang = can(user.role, "money.view");
  // Penanda tangan lokasi punya pagar sendiri (DECISIONS 419) — Site Manager
  // boleh mengisinya tanpa ikut memegang master lokasi.
  const canSigner = can(user.role, "location.signer");
  // Kontak WA pengawas dari Kawal (DECISIONS 808): data pribadi – `kawal.view`
  // + akses lokasi (requireLocationPage di atas). Tidak ada di paparan/ekspor.
  const kontakPengawas = can(user.role, "kawal.view") ? await kontakPengawasUntukLokasi(location.id) : [];
  const targets = (Object.keys(LOCATION_STATUS_LABEL) as LocationStatus[])
    .filter((s) => canTransitionLocation(location.status, s))
    .map((s): [LocationStatus, string] => [s, LOCATION_STATUS_LABEL[s]]);

  return (
    <div className="space-y-4">
      {lihatUang && mismatch && contract ? (
        <Banner
          tone="warning"
          title="Nilai kontrak tidak cocok dengan RAB + PPN"
          description={`Kontrak ${formatRupiah(contract.contractValue)} vs RAB ${formatRupiah(progress.grandTotal)} + PPN ${formatPct(ppnPercent, 0)} = ${formatRupiah(rabWithPpn)}. Periksa adendum atau revisi RAB.`}
        />
      ) : null}

      {lihatUang ? (
      <section className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <KpiCard label="Nilai RAB aktif" value={formatRupiahShort(progress.grandTotal)} sub="pra-PPN" />
        <KpiCard
          label="RAB + PPN"
          value={formatRupiahShort(rabWithPpn)}
          sub={
            !contract
              ? "belum ada kontrak"
              : singleLocationPackage
                ? `kontrak ${formatRupiahShort(contract.contractValue)}`
                : `paket ${packageLocationCount} lokasi`
          }
          tone={mismatch ? "warning" : "default"}
        />
        <KpiCard
          label="Terpasang"
          value={formatRupiahShort(progress.realizedValue)}
          sub={
            <>
              {formatPct(progress.realizedPct)}
              {draftProg ? <BarisDraftAdendum slug={slug} draft={draftProg} /> : null}
            </>
          }
        />
        <KpiCard
          label="Deviasi"
          value={formatPct(progress.deviationPct)}
          tone={deviationTone(progress.deviationPct)}
          sub={`rencana ${formatPct(progress.planPct)} · minggu ${progress.weekNumberElapsed}/${progress.totalWeeks}`}
        />
      </section>
      ) : (
        <section className="grid grid-cols-2 gap-2 lg:grid-cols-3">
          <KpiCard
            label="Terpasang"
            value={formatPct(progress.realizedPct)}
            sub={draftProg ? <BarisDraftAdendum slug={slug} draft={draftProg} /> : "dari seluruh pekerjaan"}
          />
          <KpiCard
            label="Rencana"
            value={formatPct(progress.planPct)}
            sub={`minggu ${progress.weekNumberElapsed}/${progress.totalWeeks}`}
          />
          <KpiCard
            label="Deviasi"
            value={formatPct(progress.deviationPct)}
            tone={deviationTone(progress.deviationPct)}
            sub="terpasang − rencana"
          />
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Kurva-S"
            subtitle="Rencana (baseline aktif) vs realisasi (laporan harian terkirim)"
            action={
              <ButtonLink href={`/lokasi/${slug}/progress`} variant="ghost" size="sm">
                Detail progress
              </ButtonLink>
            }
          />
          <CardBody>
            <ScurveChart series={series} />
          </CardBody>
        </Card>

        {/* Samping kurva hanya yang dibaca setiap hari dan pendek: laporan
            terakhir, rencana minggu ini, kendala terbuka. Daftar pengguna yang
            panjang pindah ke bawah, bersebelahan dengan penanda tangan
            (permintaan user 2026-10-19). */}
        <div className="space-y-4">
          <Card>
            <CardHeader title="Laporan terakhir" />
            <CardBody>
              {lastReport ? (
                <div className="flex items-center justify-between gap-2 text-sm">
                  <Link href={`/lokasi/${slug}/harian`} className="text-primary hover:underline">
                    {formatTanggal(lastReport.reportDate)}
                  </Link>
                  <StatusPill
                    tone={REPORT_STATUS_TONE[lastReport.status]}
                    label={REPORT_STATUS_LABEL[lastReport.status]}
                  />
                </div>
              ) : (
                <p className="text-sm text-ink-muted">Belum ada laporan harian.</p>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader
              title={`Rencana minggu ${progress.weekNumber}`}
              action={
                <ButtonLink href={`/lokasi/${slug}/rab`} variant="ghost" size="sm">
                  Kelola
                </ButtonLink>
              }
            />
            <CardBody>
              {!weeklyPlan || weeklyPlan.items.length === 0 ? (
                <EmptyState
                  icon={CalendarRange}
                  title="Belum ada rencana minggu ini"
                  description="Susun rencana mingguan di tab Rencana & RAB."
                  className="py-6"
                />
              ) : (
                <ul className="divide-y divide-border text-sm">
                  {weeklyPlan.items.map((it) => (
                    <li key={it.id} className="flex items-baseline justify-between gap-2 py-1.5">
                      <span className="min-w-0 truncate text-ink" title={it.rabNode.name}>
                        <span className="mr-1.5 text-xs text-ink-faint">{it.rabNode.code}</span>
                        {it.rabNode.name}
                      </span>
                      <span className="tabular shrink-0 text-ink-muted">
                        {formatNumber(Number(it.targetVolume))} {it.rabNode.unit ?? ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Kendala terbuka"
              action={
                <ButtonLink href={`/lokasi/${slug}/progress`} variant="ghost" size="sm">
                  Kelola kendala
                </ButtonLink>
              }
            />
            <CardBody>
              {openIssues.length === 0 ? (
                <EmptyState icon={AlertTriangle} title="Tidak ada kendala terbuka" className="py-6" />
              ) : (
                <ul className="divide-y divide-border">
                  {openIssues.map((issue) => (
                    <li key={issue.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">{issue.title}</p>
                        <p className="text-xs text-ink-muted">{formatTanggal(issue.createdAt)}</p>
                      </div>
                      <div className="flex shrink-0 gap-1.5">
                        <StatusPill tone={ISSUE_SEVERITY_TONE[issue.severity]} label={ISSUE_SEVERITY_LABEL[issue.severity]} />
                        <StatusPill tone={ISSUE_STATUS_TONE[issue.status]} label={ISSUE_STATUS_LABEL[issue.status]} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          {kontakPengawas.length > 0 ? (
            <Card>
              <CardHeader
                title="Pengawas"
                subtitle={`Dari Kawal, ${formatTanggal(kontakPengawas[0]!.dilihatTerakhir)}`}
                action={
                  <ButtonLink href={`/lokasi/${slug}/kawal`} variant="ghost" size="sm">
                    Selengkapnya
                  </ButtonLink>
                }
              />
              <CardBody>
                <ul className="divide-y divide-border text-sm">
                  {kontakPengawas.map((c) => (
                    <li key={c.peran} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5">
                      <span className="min-w-0">
                        <span className="block text-xs text-ink-muted">{c.label}</span>
                        <span className="text-ink">{c.nama ?? "–"}</span>
                      </span>
                      {c.waNumber ? (
                        <a
                          href={`https://wa.me/${c.waNumber}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="tabular shrink-0 text-[13px] text-primary"
                        >
                          +{c.waNumber}
                        </a>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>

      {ubin.length > 0 ? (
        <Card>
          <CardHeader
            title="Sarana & Prasarana"
            subtitle={`${ubin.length} item · ${ubin.filter((u) => u.progres >= 100).length} tuntas · foto terkini dari laporan harian`}
            action={
              <ButtonLink href={`/lokasi/${slug}/foto-sarpras`} variant="ghost" size="sm">
                Foto per sarana
              </ButtonLink>
            }
          />
          <CardBody>
            <UbinSarpras items={ubin} />
          </CardBody>
        </Card>
      ) : null}

      {/* items-start: formulir penanda tangan jauh lebih tinggi daripada daftar
          pengguna; tanpa ini kartu di sebelahnya ikut memanjang kosong. */}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Akses pengguna"
            action={
              bolehKelolaAkses ? (
                <ButtonLink href="/master/pengguna" variant="ghost" size="sm">
                  Semua pengguna
                </ButtonLink>
              ) : undefined
            }
          />
          <CardBody>
            {/*
             * Siapa yang bisa membuka lokasi ini, dan sebagai apa
             * (DECISIONS 571). Ditaruh di halaman lokasinya sendiri karena
             * di situlah pertanyaannya muncul — bukan di layar Master yang
             * mengurus pengguna satu per satu.
             */}
            <AksesPanel
              locationId={location.id}
              slug={slug}
              baris={aksesRows}
              calon={calonAkses}
              bolehKelola={bolehKelolaAkses}
              eksekutifDisembunyikan={!bolehKelolaAkses}
            />
          </CardBody>
        </Card>

        {canSigner ? (
          <Card>
            <CardHeader
              title="Penanda tangan lokasi ini"
              subtitle="Isi HANYA bila orang di lokasi ini berbeda dari paketnya. Yang berlaku umum diatur di Paket › Kontrak › Penanda tangan dokumen KKP."
            />
            <CardBody className="space-y-5">
              {/* Sakelar tanda tangan ketik lokasi ini (DECISIONS 766, bawaan mati). */}
              <TtdKetikPanel locationId={location.id} aktif={location.ttdKetik} />
              <PelaksanaForm
                ttdKetik={location.ttdKetik}
                locationId={location.id}
                nama={location.pelaksanaName}
                jabatan={location.pelaksanaTitle}
                ttdUrl={urlTtdPelaksana(location.pelaksanaTtdKey)}
                warisan={{
                  nama: location.package.pelaksanaName,
                  jabatan: location.package.pelaksanaTitle,
                }}
                pengawasNama={location.supervisorName}
                pengawasFirma={location.supervisorFirm}
                pengawasTtdUrl={urlTtdPelaksana(location.supervisorTtdKey)}
                warisanPengawas={{
                  nama: contract?.supervisorName ?? null,
                  firma: contract?.supervisorFirm ?? null,
                }}
                wakilSahNama={location.wakilSahName}
                wakilSahNip={location.wakilSahNip}
                wakilSahTtdUrl={urlTtdPelaksana(location.wakilSahTtdKey)}
                warisanWakilSah={{
                  nama: contract?.wakilSahName ?? null,
                  nip: contract?.wakilSahNip ?? null,
                }}
                koordinatorTlNama={location.coTeamLeaderName}
                koordinatorTlTtdUrl={urlTtdPelaksana(location.coTeamLeaderTtdKey)}
                warisanKoordinatorTl={{ nama: contract?.coTeamLeaderName ?? null }}
              />
            </CardBody>
          </Card>
        ) : null}



        {/*
          Riwayat surat lokasi ini (DECISIONS 436). Sebelum ini surat hanya
          hidup di /surat, jadi orang yang membuka lokasi tidak pernah tahu ada
          korespondensi yang menyangkut kampungnya.
        */}
        <Card>
          <CardHeader
            title="Surat terkait"
            subtitle="Surat untuk lokasi ini atau paketnya, yang terbaru di atas."
            action={
              <ButtonLink href="/surat" variant="ghost" size="sm">
                Buka register
              </ButtonLink>
            }
          />
          <CardBody>
            {surat.length === 0 ? (
              <EmptyState icon={Mail} title="Belum ada surat terkait lokasi ini" className="py-6" />
            ) : (
              <ul className="divide-y divide-border">
                {surat.map((l) => (
                  <li key={l.id} className="py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="min-w-0 truncate text-sm font-medium text-ink">{l.subject}</p>
                      <StatusPill tone={STATUS_SURAT_TONE[l.status]} label={STATUS_SURAT_LABEL[l.status]} />
                    </div>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      {[
                        `#${l.agendaNo}/${l.agendaYear}`,
                        ARAH_LABEL[l.direction],
                        l.partyName || PIHAK_LABEL[l.party],
                        formatTanggal(l.handledDate),
                        // Surat paket yang tidak menyebut kampung ini DIKATAKAN
                        // begitu, supaya tidak terbaca sebagai surat lokasi.
                        l.locationId === location.id ? null : "lewat paket",
                      ]
                        .filter(Boolean)
                        .join(" \u00b7 ")}
                    </p>
                    {l.fileR2Key ? (
                      <a
                        href={`/api/surat/${l.id}/berkas`}
                        target="_blank"
                        rel="noopener"
                        className="mt-0.5 inline-block text-xs text-primary hover:underline"
                      >
                        {l.fileName || "Buka berkas surat"}
                      </a>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>

        {canManageLocation ? (
          <Card>
            <CardHeader
              title="Alamat & koordinat"
              subtitle="Titik GPS proyek. Dipakai untuk Peta, cuaca otomatis, cap foto, dan pemeriksaan jarak foto lapangan."
            />
            <CardBody>
              <LocationMasterForm
                locationId={location.id}
                village={location.village}
                district={location.district}
                regency={location.regency}
                province={location.province}
                gpsLat={location.gpsLat != null ? location.gpsLat.toString() : null}
                gpsLng={location.gpsLng != null ? location.gpsLng.toString() : null}
              />
            </CardBody>
          </Card>
        ) : null}


        <Card>
          <CardHeader
            title="Status lokasi"
            subtitle={canManageLocation ? "Ubah status sesuai tahapan proyek" : "Riwayat perubahan status"}
          />
          <CardBody className="space-y-4">
            {canManageLocation ? (
              <LocationStatusForm locationId={location.id} targets={targets} />
            ) : null}
            {statusHistory.length === 0 ? (
              <EmptyState icon={ClipboardList} title="Belum ada riwayat status" className="py-6" />
            ) : (
              <ul className="divide-y divide-border text-sm">
                {statusHistory.map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                    <span className="flex items-center gap-1.5">
                      {h.fromStatus ? (
                        <>
                          <StatusPill tone={LOCATION_STATUS_TONE[h.fromStatus]} label={LOCATION_STATUS_LABEL[h.fromStatus]} />
                          <span aria-hidden className="text-ink-faint">→</span>
                        </>
                      ) : null}
                      <StatusPill tone={LOCATION_STATUS_TONE[h.toStatus]} label={LOCATION_STATUS_LABEL[h.toStatus]} />
                    </span>
                    <span className="text-xs text-ink-muted">
                      {formatTanggal(h.changedAt)}
                      {h.note ? ` – ${h.note}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
