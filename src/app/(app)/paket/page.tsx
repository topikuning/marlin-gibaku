import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, KpiCard, Banner } from "@/components/ui";
import { accessibleLocationIds, requireUser } from "@/lib/auth/session";
import { requireCapabilityPage } from "@/lib/auth/page-guard";
import { can } from "@/lib/authz";
import { PACKAGE_STAGE_LABEL } from "@/lib/lifecycle";
import { formatRupiahShort } from "@/lib/format";
import { bigintToString } from "@/lib/money";
import {
  getPackageStats,
  listPackages,
  type PackageListFilter,
} from "@/lib/package/queries";
import { progresPaketDaftar } from "@/lib/package/progres-paket";
import { catatanProgresPaket, teksProgresPaket } from "@/lib/package/progres-paket-teks";
import { progresKawalPaketDaftar } from "@/lib/kawal/paket";
import { ringkasKawalPaket } from "@/lib/kawal/paket-teks";
import { getAmbangKawal } from "@/lib/kawal/setelan";
import type { PackageStage } from "@/generated/prisma/enums";
import { kesiapanPaket } from "@/lib/package/kesiapan";
import { cakupanGrupPaket } from "@/lib/waha/grup";
import { CAKUPAN_KOSONG, ringkasGrupWaPaket } from "@/lib/waha/grup-tujuan";
import { nomorPaket } from "./nomor";
import { FunnelPaket } from "./funnel";
import { PaketGrid, type PaketRow } from "./paket-grid";

export const metadata: Metadata = { title: "Paket" };
export const dynamic = "force-dynamic";

function parseFilter(raw: string | undefined): PackageListFilter | undefined {
  if (!raw) return undefined;
  if (raw === "berkontrak") return "berkontrak";
  return raw in PACKAGE_STAGE_LABEL ? (raw as PackageStage) : undefined;
}

function filterLabel(filter: PackageListFilter): string {
  return filter === "berkontrak" ? "Berkontrak" : PACKAGE_STAGE_LABEL[filter];
}


export default async function PaketPage({
  searchParams,
}: {
  searchParams: Promise<{ stage?: string }>;
}) {
  const user = await requireUser();
  requireCapabilityPage(user.role, "package.view");
  const { stage } = await searchParams;
  const filter = parseFilter(stage);

  const scoped = await accessibleLocationIds(user);
  const [stats, packages] = await Promise.all([
    getPackageStats(user, scoped),
    listPackages(user, scoped, filter),
  ]);
  // Grup kabupaten ikut dihitung – kolom "Grup WA" dulu membaca grup paket
  // saja, jadi paket yang seluruh lokasinya lewat grup kabupaten tertulis
  // "Belum" (DECISIONS 747).
  const cakupanGrup = await cakupanGrupPaket(packages.map((p) => p.id));

  /*
   * PROGRES AGREGAT tiap paket — SATU putaran untuk seluruh daftar, bukan satu
   * per baris. Angkanya keluar dari lapisan kanonik yang sama dengan KPI
   * "Progress agregat" di halaman ringkasan paket, dengan populasi yang ditiru
   * persis; halaman ini tidak menghitung apa pun sendiri.
   */
  const lihatKawal = can(user.role, "kawal.view");
  const [progres, kawalPaket, ambangKawal] = await Promise.all([
    progresPaketDaftar(
      packages.map((p) => ({
        id: p.id,
        locationIds: p.locations.map((l) => l.id),
        lokasiTotal: p._count.locations,
      })),
      // Pencabutan lokasi yang sudah diarsipkan hanya boleh DISEBUT kepada yang
      // berwenang melihat arsipnya – aturan yang sama dengan halaman ringkasan
      // paket. Angkanya sendiri tidak bergeser karenanya.
      { bolehLihatArsip: can(user.role, "location_scope.archive") },
    ),
    // Progres Kawal per paket (DECISIONS 817): lokasi yang sama, bobot RAB yang
    // sama dengan progres agregat. Hanya untuk pemegang `kawal.view`.
    lihatKawal
      ? progresKawalPaketDaftar(packages.map((p) => ({ id: p.id, locationIds: p.locations.map((l) => l.id) })))
      : Promise.resolve(null),
    lihatKawal ? getAmbangKawal() : Promise.resolve(undefined),
  ]);

  // BigInt → string di boundary server→client (JSON tidak dukung BigInt).
  const rows = bigintToString(
    packages.map((p) => {
      const vendorName = p.contract?.vendor.name ?? p.candidateVendorName ?? null;
      const grupWa = ringkasGrupWaPaket(p, cakupanGrup.get(p.id) ?? CAKUPAN_KOSONG);
      const hasDrive = p.driveFolderId != null && p.driveFolderId !== "";
      // Kesiapan dihitung di SERVER — komponen grid hanya menampilkan.
      const kesiapan = kesiapanPaket({
        stage: p.stage,
        locationCount: p._count.locations,
        adaVendor: vendorName != null,
      });
      /*
       * Kalimat selnya disusun di SERVER, sama seperti lencana kesiapan di
       * atas: komponen grid hanya menampilkan. `progresPct` tetap dibawa
       * mentah supaya urutan & saringan kolomnya numerik, bukan leksikografis
       * atas teks "12,3%".
       */
      const ringkas = progres.get(p.id);
      const kawal = kawalPaket?.get(p.id);
      const kawalRingkas = kawal
        ? ringkasKawalPaket(
            kawal,
            {
              lokasiTersembunyi: Math.max(0, p._count.locations - p.locations.length),
              lokasiTotal: p._count.locations,
            },
            ambangKawal,
          )
        : null;
      return {
        id: p.id,
        packageNumber: nomorPaket(p.packageNumber, p.contract?.contractNumber),
        name: p.name,
        stage: p.stage,
        province: p.province ?? "–",
        hpsValue: p.hpsValue,
        contractValue: p.contract?.contractValue ?? null,
        vendorName: vendorName ?? "–",
        locationCount: p._count.locations,
        progresPct: ringkas?.pct ?? null,
        progresTeks: ringkas ? teksProgresPaket(ringkas) : "–",
        progresCatatan: ringkas ? catatanProgresPaket(ringkas) : "",
        kawalPct: kawal?.kawalPct ?? null,
        kawalTeks: kawalRingkas?.teks ?? "–",
        kawalCatatan: kawalRingkas?.catatan ?? "",
        grupWa,
        hasDrive,
        kesiapan: kesiapan.status,
        kurang: kesiapan.kurang,
        updatedAt: p.updatedAt.toISOString(),
      };
    }),
  ) as unknown as PaketRow[];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Paket"
        /*
         * Funnel-nya MENGGANTIKAN deskripsi, bukan berdiri di bawahnya.
         *
         * Kalimat lamanya berbunyi "Funnel paket pekerjaan: prospek → tender →
         * penetapan → kontrak → pelaksanaan." — persis kata demi kata dengan
         * lencana di bawahnya, hanya tanpa angka dan tidak bisa diklik. Dua
         * baris yang mengatakan hal yang sama membuat yang berguna terlihat
         * seperti hiasan. Keberatan user 2026-08-19.
         */
        description={<FunnelPaket perStage={stats.perStage} aktif={filter} />}
        actions={
          <div className="flex flex-wrap gap-2">
            {can(user.role, "contract.manage") ? (
              <Link
                href="/master/perusahaan"
                className="inline-flex h-9 items-center rounded-md border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-muted"
              >
                Master Perusahaan
              </Link>
            ) : null}
            {can(user.role, "package.bypass") ? (
              <>
                <Link
                  href="/master/lokasi"
                  className="inline-flex h-9 items-center rounded-md border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-muted"
                >
                  Katalog Lokasi
                </Link>
                <Link
                  href="/paket/bypass"
                  className="inline-flex h-9 items-center rounded-md border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-muted"
                >
                  Buat Cepat (Bypass)
                </Link>
              </>
            ) : null}
            {can(user.role, "package.create") ? (
              <Link
                href="/paket/baru"
                className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-white hover:bg-primary-800"
              >
                Paket Baru
              </Link>
            ) : null}
          </div>
        }
      />

      <section className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <KpiCard label="Total paket" value={stats.total} href="/paket" />
        <KpiCard label="Dalam tender" value={stats.tender} href="/paket?stage=tender" />
        <KpiCard label="Berkontrak" value={stats.berkontrak} href="/paket?stage=berkontrak" />
        <KpiCard
          label="Nilai HPS total"
          value={formatRupiahShort(stats.totalHps)}
          sub="tanpa paket batal"
        />
      </section>

      {filter ? (
        <Banner
          tone="info"
          title={`Menampilkan ${rows.length} paket dengan filter "${filterLabel(filter)}".`}
          description={
            <Link href="/paket" className="font-medium text-primary hover:underline">
              Hapus filter
            </Link>
          }
        />
      ) : null}

      <PaketGrid rows={rows} kawal={lihatKawal} />
    </div>
  );
}
