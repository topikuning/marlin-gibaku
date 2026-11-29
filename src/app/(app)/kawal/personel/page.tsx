import type { Metadata } from "next";
import Link from "next/link";
import { Banner, ButtonLink, Card, CardBody, CardHeader, KpiCard, PageHeader, StatusPill } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { requireCapabilityPage } from "@/lib/auth/page-guard";
import { formatTanggalWaktu } from "@/lib/format";
import { LABEL_STATUS_USULAN, perluTindakan, PETA_PERAN_KAWAL, type StatusUsulan } from "@/lib/kawal/personel";
import { usulanPersonelKawal, type UsulanTampil } from "@/lib/kawal/personel-data";
import { AksiUsulan, UmpanBalikPersonel } from "./personel-client";

export const metadata: Metadata = { title: "Kawal KNMP – Usulan Personel" };
export const dynamic = "force-dynamic";

const TONE: Record<StatusUsulan, "success" | "warning" | "neutral" | "danger" | "info"> = {
  sama: "success",
  beda: "warning",
  marlin_kosong: "info",
  kawal_kosong: "neutral",
  tidak_seragam: "danger",
};

function BarisUsulan({ u }: { u: UsulanTampil }) {
  const label = PETA_PERAN_KAWAL[u.peran].label;
  const bisaDiputuskan = perluTindakan(u);
  return (
    <li className="space-y-2 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-ink">{label}</span>
        <StatusPill tone={u.ditolak ? "neutral" : TONE[u.status]} label={u.ditolak ? "Ditolak" : LABEL_STATUS_USULAN[u.status]} />
      </div>
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs font-medium text-ink-muted">Di MARLIN</dt>
          <dd className="text-ink">
            {u.nilaiMarlin ?? "–"}
            {u.asalMarlin === "kontrak" ? <span className="ml-1.5 text-ink-muted">(ikut kontrak)</span> : null}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-ink-muted">Di Kawal</dt>
          <dd className="text-ink">
            {u.status === "tidak_seragam" ? (
              <ul className="space-y-0.5">
                {u.sebaran.map((s) => (
                  <li key={`${s.userId}-${s.nama}`}>
                    {s.nama} <span className="text-ink-muted">– {s.lokasi.join(", ")}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <>
                {u.nilaiKawal ?? "–"}
                {u.keteranganKawal ? <span className="ml-1.5 text-ink-muted">({u.keteranganKawal})</span> : null}
              </>
            )}
          </dd>
        </div>
      </dl>
      {u.status === "tidak_seragam" ? (
        <p className="text-[13px] text-ink-muted">
          Lokasi dalam kontrak ini menyebut orang yang berbeda, jadi tidak diusulkan. Isi sendiri di formulir penanda
          tangan kontrak bila sudah jelas siapa yang benar.
        </p>
      ) : null}
      {bisaDiputuskan && u.nilaiKawal ? (
        <AksiUsulan
          peran={u.peran}
          contractId={u.contractId}
          locationId={u.locationId}
          userIdKawal={u.userIdKawal}
          namaKawal={u.nilaiKawal}
          label={`${label}${u.lokasi ? ` ${u.lokasi.nama}` : ""}`}
        />
      ) : null}
    </li>
  );
}

/**
 * USULAN PERSONEL DARI KAWAL (DECISIONS 808). Nama penanda tangan langsung
 * tercetak di laporan, jadi Kawal tidak pernah menimpanya sendiri: tiap beda
 * ditinjau orang lalu diterima atau ditolak.
 */
export default async function KawalPersonelPage({ searchParams }: { searchParams: Promise<{ semua?: string }> }) {
  const user = await requireUser();
  requireCapabilityPage(user.role, "kawal.manage");
  const semua = (await searchParams).semua === "1";
  const data = await usulanPersonelKawal(user.orgId);

  const seluruh = data.paket.flatMap((p) => p.usulan);
  const perlu = seluruh.filter(perluTindakan);
  const tidakSeragam = seluruh.filter((u) => u.status === "tidak_seragam");
  const tampil = (u: UsulanTampil) => semua || perluTindakan(u) || u.status === "tidak_seragam";
  const paket = data.paket
    .map((p) => ({ ...p, usulan: p.usulan.filter(tampil) }))
    .filter((p) => p.usulan.length > 0);
  const perPeran = (peran: keyof typeof PETA_PERAN_KAWAL) => perlu.filter((u) => u.peran === peran).length;

  return (
    <UmpanBalikPersonel>
      <div className="space-y-4">
        <PageHeader
          title="Kawal KNMP – Usulan Personel"
          description="Penanda tangan menurut Kawal dibandingkan dengan yang tercatat di MARLIN. Tidak ada yang berubah sebelum Anda menekan Terima."
          actions={
            <ButtonLink href="/kawal/pencocokan" variant="secondary">
              Pencocokan lokasi
            </ButtonLink>
          }
        />

        <Banner
          tone="info"
          title="Yang ditulis saat Terima"
          description="Nama dari Kawal masuk ke formulir penanda tangan yang sama dengan isian manual: PPK dan Team Leader di kontrak, Wakil Sah, COTL, dan Pengawas Lapangan di lokasi. Coretan tanda tangan orang sebelumnya dilepas, NIP tidak pernah diisi dari Kawal. Usulan yang ditolak tidak muncul lagi kecuali orangnya berganti di Kawal."
        />

        <div className="grid grid-cols-2 gap-2 lg:grid-cols-6">
          <KpiCard label="Perlu ditinjau" value={perlu.length} tone={perlu.length ? "warning" : "default"} />
          <KpiCard label="PPK" value={perPeran("ppk")} />
          <KpiCard label="Wakil Sah" value={perPeran("wakil_sah")} />
          <KpiCard label="Team Leader" value={perPeran("team_leader")} />
          <KpiCard label="COTL" value={perPeran("co_team_leader")} />
          <KpiCard label="Pengawas Lapangan" value={perPeran("pengawas_lapangan")} />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-ink-muted">Tampilkan:</span>
          <ButtonLink href="/kawal/personel" variant={semua ? "secondary" : "primary"}>
            Perlu ditinjau
          </ButtonLink>
          <ButtonLink href="/kawal/personel?semua=1" variant={semua ? "primary" : "secondary"}>
            Semua
          </ButtonLink>
          {data.snapshotAt ? (
            <span className="text-[13px] text-ink-muted">Data Kawal {formatTanggalWaktu(data.snapshotAt)}</span>
          ) : null}
        </div>

        {tidakSeragam.length > 0 ? (
          <p className="text-[13px] text-ink-muted">
            {tidakSeragam.length} usulan tingkat kontrak tidak seragam antar lokasi – ditandai merah di bawah.
          </p>
        ) : null}

        {paket.length === 0 ? (
          <Card>
            <CardBody>
              <p className="text-sm text-ink-muted">
                {seluruh.length === 0
                  ? "Belum ada data personel dari Kawal. Muncul setelah sinkron Kawal berikutnya untuk lokasi yang sudah berpasangan."
                  : "Tidak ada yang perlu ditinjau. Semua penanda tangan MARLIN sama dengan Kawal, atau bedanya sudah ditolak."}
              </p>
            </CardBody>
          </Card>
        ) : (
          paket.map((p) => {
            const kontrak = p.usulan.filter((u) => u.tingkat === "kontrak");
            const lokasi = new Map<string, UsulanTampil[]>();
            for (const u of p.usulan) if (u.lokasi) lokasi.set(u.lokasi.id, [...(lokasi.get(u.lokasi.id) ?? []), u]);
            return (
              <Card key={p.contractId}>
                <CardHeader
                  title={p.paketNama}
                  action={
                    <Link href={`/paket/${p.paketId}/kontrak`} className="text-[13px] text-primary">
                      Penanda tangan kontrak
                    </Link>
                  }
                />
                <CardBody className="space-y-4">
                  {kontrak.length > 0 ? (
                    <section>
                      <p className="text-xs font-semibold tracking-wide text-ink-muted uppercase">Kontrak</p>
                      <ul className="divide-y divide-border">
                        {kontrak.map((u) => (
                          <BarisUsulan key={u.peran} u={u} />
                        ))}
                      </ul>
                    </section>
                  ) : null}
                  {[...lokasi.values()].map((daftar) => {
                    const l = daftar[0]!.lokasi!;
                    return (
                      <section key={l.id}>
                        <p className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                          <Link href={`/lokasi/${l.slug}/kawal`} className="text-primary normal-case">
                            {l.nama}
                          </Link>
                        </p>
                        <ul className="divide-y divide-border">
                          {daftar.map((u) => (
                            <BarisUsulan key={`${l.id}-${u.peran}`} u={u} />
                          ))}
                        </ul>
                      </section>
                    );
                  })}
                </CardBody>
              </Card>
            );
          })
        )}
      </div>
    </UmpanBalikPersonel>
  );
}
