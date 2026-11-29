import type { Metadata } from "next";
import { Banner, Card, CardBody, KpiCard, PageHeader, SubTabs, type SubTabItem } from "@/components/ui";
import { UmpanBalikPersonel } from "@/components/knmp/kawal-personel-aksi";
import { accessibleLocationIds, requireUser } from "@/lib/auth/session";
import { requireCapabilityPage } from "@/lib/auth/page-guard";
import { can } from "@/lib/authz";
import { db } from "@/lib/db";
import { formatPct, formatTanggal, formatTanggalWaktu } from "@/lib/format";
import { idLokasiDiarsipkan } from "@/lib/package/lingkup-lokasi";
import { getLocationsProgress } from "@/lib/progress";
import {
  bandingkanProgres,
  formatAmbangPp,
  formatSelisihPp,
  LABEL_ARAH,
  labelTingkat,
  TONE_TINGKAT,
} from "@/lib/kawal/compare";
import { perluTindakan } from "@/lib/kawal/personel";
import { usulanPersonelKawal } from "@/lib/kawal/personel-data";
import { dataPencocokanKawal, kawalUntukLokasi, ringkasSinkronKawal } from "@/lib/kawal/queries";
import { akunKawalSiap, getAkunKawalTampil, getAmbangKawal } from "@/lib/kawal/setelan";
import { FormAmbang, TombolSinkron, UmpanBalikKawal } from "./pencocokan-client";
import { PerbandinganGrid, type BarisKawal } from "./perbandingan-grid";
import { TabPencocokan } from "./tab-pencocokan";
import { TabPersonel } from "./tab-personel";

export const metadata: Metadata = { title: "Kawal KNMP" };
export const dynamic = "force-dynamic";

type Tab = "perbandingan" | "personel" | "pencocokan";

/**
 * KAWAL KNMP – SATU HALAMAN (DECISIONS 810).
 *
 * Teguran user 2026-11-29: *"apa gunanya masuk pencocokan lokasi, lalu menu lagi
 * usulan personel, kegoblokan ux macam apa ini. rombak total UX mu, terlalu
 * ribet"*. Sebelumnya Personel ada di balik Pencocokan, dan Pencocokan di balik
 * halaman ini – tiga lapis untuk satu urusan. Sekarang semuanya tab di sini,
 * dengan ANGKA yang perlu dikerjakan di tabnya, dan sinkron di kepala halaman.
 *
 * Data Kawal = rujukan dari aplikasi pengawas KKP, bukan angka resmi.
 */
export default async function KawalPage({ searchParams }: { searchParams: Promise<{ tab?: string; semua?: string }> }) {
  const user = await requireUser();
  requireCapabilityPage(user.role, "kawal.view");
  const sp = await searchParams;
  const kelola = can(user.role, "kawal.manage");
  const tab: Tab = kelola && (sp.tab === "personel" || sp.tab === "pencocokan") ? sp.tab : "perbandingan";

  const [sinkron, ambang, akun, usulan, pencocokan] = await Promise.all([
    ringkasSinkronKawal(),
    getAmbangKawal(),
    kelola ? getAkunKawalTampil() : Promise.resolve(null),
    kelola ? usulanPersonelKawal(user.orgId) : Promise.resolve(null),
    kelola ? dataPencocokanKawal(user.orgId) : Promise.resolve(null),
  ]);
  const jumlahPersonel = usulan ? usulan.paket.flatMap((p) => p.usulan).filter(perluTindakan).length : 0;
  const tabs: SubTabItem[] = [
    { key: "perbandingan", label: "Perbandingan progres", labelPendek: "Progres", href: "/kawal" },
    ...(kelola
      ? [
          {
            key: "personel",
            label: "Personel",
            href: "/kawal?tab=personel",
            badge: jumlahPersonel || undefined,
          },
          {
            key: "pencocokan",
            label: "Pencocokan lokasi",
            labelPendek: "Pencocokan",
            href: "/kawal?tab=pencocokan",
            badge: pencocokan?.antrean.length || undefined,
          },
        ]
      : []),
  ];

  const t = sinkron.terakhir;
  const statusSinkron = !t
    ? "Belum pernah sinkron."
    : t.outcome === "gagal"
      ? `Sinkron ${formatTanggalWaktu(t.startedAt)} gagal.`
      : t.outcome === "berjalan"
        ? `Sinkron sedang berjalan sejak ${formatTanggalWaktu(t.startedAt)}.`
        : `Tarikan terakhir ${formatTanggalWaktu(t.startedAt)}. Otomatis tiap pagi 06.13 WIB.`;

  return (
    <UmpanBalikKawal>
      <UmpanBalikPersonel>
        <div className="space-y-4">
          <PageHeader
            title="Kawal KNMP"
            description="Progres, personel, dan lokasi menurut Kawal KNMP dibandingkan dengan MARLIN. Pembanding, bukan angka resmi."
          />

          <div className="flex flex-wrap items-start justify-between gap-3 text-[13px]">
            <p className={t?.outcome === "gagal" ? "text-danger" : "text-ink-muted"}>{statusSinkron}</p>
            {kelola && akun ? <TombolSinkron bisa={akunKawalSiap(akun)} /> : null}
          </div>
          {kelola && akun && !akunKawalSiap(akun) ? (
            <Banner
              tone="warning"
              title="Akun Kawal belum diisi"
              description={
                can(user.role, "system.manage")
                  ? "Isi alamat dan cookie atau akun Kawal di Sistem › Integrasi › Kawal KNMP."
                  : "Minta Super Admin mengisi akun Kawal di Sistem › Integrasi › Kawal KNMP."
              }
            />
          ) : null}
          {t?.outcome === "gagal" && t.error ? <Banner tone="error" title="Sinkron terakhir gagal" description={t.error} /> : null}
          {t && t.outcome !== "gagal" && t.catatan ? (
            <Banner tone="warning" title="Sinkron berhasil, dengan catatan dari data Kawal" description={t.catatan} />
          ) : null}

          <Card>
            {tabs.length > 1 ? <SubTabs items={tabs} active={tab} label="Bagian Kawal KNMP" /> : null}
            <CardBody>
              {tab === "personel" && usulan ? (
                <TabPersonel paket={usulan.paket} semua={sp.semua === "1"} />
              ) : tab === "pencocokan" && pencocokan ? (
                <TabPencocokan data={pencocokan} />
              ) : (
                <TabPerbandingan userOrg={user} ambang={ambang} kelola={kelola} berhasilTerakhir={sinkron.berhasilTerakhir} />
              )}
            </CardBody>
          </Card>
        </div>
      </UmpanBalikPersonel>
    </UmpanBalikKawal>
  );
}

/** Portofolio: progres MARLIN vs Kawal per lokasi yang boleh dilihat (DECISIONS 691). */
async function TabPerbandingan({
  userOrg,
  ambang,
  kelola,
  berhasilTerakhir,
}: {
  userOrg: Awaited<ReturnType<typeof requireUser>>;
  ambang: Awaited<ReturnType<typeof getAmbangKawal>>;
  kelola: boolean;
  berhasilTerakhir: Date | null;
}) {
  const scope = await accessibleLocationIds(userOrg);
  const lokasiSemua = await db.location.findMany({
    where: { package: { orgId: userOrg.orgId }, ...(scope === null ? {} : { id: { in: scope } }) },
    select: { id: true, name: true, slug: true, regency: true, package: { select: { name: true } } },
    orderBy: { name: "asc" },
  });
  const arsip = can(userOrg.role, "location_scope.archive")
    ? new Set<string>()
    : await idLokasiDiarsipkan(lokasiSemua.map((l) => l.id));
  const lokasi = lokasiSemua.filter((l) => !arsip.has(l.id));
  const kawalPer = await kawalUntukLokasi(lokasi.map((l) => l.id));
  const berpasangan = lokasi.filter((l) => kawalPer.has(l.id));
  const progresPer = await getLocationsProgress(berpasangan.map((l) => l.id));

  const rows: BarisKawal[] = berpasangan.map((l) => {
    const k = kawalPer.get(l.id)!;
    const p = progresPer.get(l.id);
    const b = bandingkanProgres(p?.realizedPct ?? null, k.actualPct, k.weekNo, ambang);
    return {
      slug: l.slug,
      lokasi: l.name,
      paket: l.package.name,
      kabupaten: l.regency,
      marlin: p ? formatPct(p.realizedPct, 2) : "–",
      kawal: k.actualPct != null ? formatPct(k.actualPct, 2) : "–",
      selisih: b.selisihPp != null ? formatSelisihPp(b.selisihPp) : "–",
      urutSelisih: b.tingkat === "tidak_dinilai" || b.selisihPp == null ? -1 : Math.abs(b.selisihPp),
      arah: b.tingkat === "tidak_dinilai" ? labelTingkat(b.tingkat) : b.arah ? LABEL_ARAH[b.arah] : "",
      tingkat: labelTingkat(b.tingkat, ambang),
      tone: TONE_TINGKAT[b.tingkat],
      minggu:
        k.weekNo != null
          ? `ke-${k.weekNo}${k.lastActualWeek != null && k.lastActualWeek !== k.weekNo ? ` · isi s/d ${k.lastActualWeek}` : ""}`
          : "–",
      kontraktor: k.pelaksanaPct != null ? formatPct(k.pelaksanaPct, 2) : "–",
      adendumKawal: k.adendum.ada
        ? [k.adendum.label, k.adendum.tanggal ? formatTanggal(k.adendum.tanggal) : null].filter(Boolean).join(", ") || "ada"
        : "",
    };
  });
  rows.sort((a, b) => b.urutSelisih - a.urutSelisih || a.lokasi.localeCompare(b.lokasi));
  const kritis = rows.filter((r) => r.tone === "danger").length;
  const tinggi = rows.filter((r) => r.tone === "warning").length;

  return (
    <div className="space-y-4">
      {!berhasilTerakhir ? (
        <Banner tone="warning" title="Data Kawal belum pernah ditarik" description="Sinkron berjalan otomatis setiap pagi." />
      ) : null}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <KpiCard label="Lokasi berpasangan" value={rows.length} sub={`dari ${lokasi.length} lokasi Anda`} />
        <KpiCard
          label={`Selisih ≥ ${formatAmbangPp(ambang.kritisPp)}`}
          value={kritis}
          sub="perlu ditanyakan"
          tone={kritis ? "danger" : "default"}
        />
        <KpiCard
          label={`Selisih ${ambang.tinggiPp.toLocaleString("id-ID")}–${formatAmbangPp(ambang.kritisPp)}`}
          value={tinggi}
          sub="perlu diperhatikan"
          tone={tinggi ? "warning" : "default"}
        />
        <KpiCard label="Belum berpasangan" value={lokasi.length - berpasangan.length} sub="belum ada padanannya di Kawal" />
      </div>
      <PerbandinganGrid rows={rows} />
      <p className="text-[13px] text-ink-muted">
        Selisih = MARLIN − Kawal, diurut dari yang terbesar. <span className="text-ink">Kawal</span> = progres menurut
        pengawas KKP; <span className="text-ink">Isian kontraktor</span> = angka yang diisi kontraktor sendiri di Kawal.
        Selisih tidak selalu berarti salah lapor: Kawal membobot per sarana, MARLIN per item RAB.
      </p>
      {kelola ? (
        <details>
          <summary className="cursor-pointer text-[13px] text-primary">Atur ambang peringatan selisih</summary>
          <div className="mt-2 space-y-2">
            <p className="text-[13px] text-ink-muted">
              Berlaku untuk halaman ini dan Perlu Tindakan. Dinilai dari besarnya selisih ke arah mana pun.
            </p>
            <FormAmbang tinggiPp={ambang.tinggiPp} kritisPp={ambang.kritisPp} />
          </div>
        </details>
      ) : null}
    </div>
  );
}
