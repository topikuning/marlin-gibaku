import Link from "next/link";
import { Card, CardBody, CardHeader } from "@/components/ui";
import { TerimaSemuaPaket } from "@/components/knmp/kawal-personel-aksi";
import { DaftarUsulan } from "@/components/knmp/kawal-usulan";
import { perluTindakan, PETA_PERAN_KAWAL, PERAN_KAWAL } from "@/lib/kawal/personel";
import type { PaketUsulan } from "@/lib/kawal/personel-data";

/**
 * Tab Personel di `/kawal` (DECISIONS 808, diringkas di 810): penanda tangan
 * MARLIN lawan Kawal, per paket. Bawaan hanya yang perlu diputuskan; "Terima
 * semua" per paket untuk yang tidak perlu ditimbang satu per satu.
 */
export function TabPersonel({ paket, semua }: { paket: PaketUsulan[]; semua: boolean }) {
  const seluruh = paket.flatMap((p) => p.usulan);
  const perlu = seluruh.filter(perluTindakan);
  const ringkas = PERAN_KAWAL.map((r) => ({ r, n: perlu.filter((u) => u.peran === r).length })).filter((x) => x.n > 0);
  const tampil = paket
    .map((p) => ({ ...p, usulan: p.usulan.filter((u) => semua || perluTindakan(u) || u.status === "tidak_seragam") }))
    .filter((p) => p.usulan.length > 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <p className="text-ink">
          {perlu.length === 0
            ? "Tidak ada yang perlu ditinjau."
            : `${perlu.length} perlu ditinjau: ${ringkas.map((x) => `${PETA_PERAN_KAWAL[x.r].label} ${x.n}`).join(" · ")}`}
        </p>
        <Link href={semua ? "/kawal?tab=personel" : "/kawal?tab=personel&semua=1"} className="text-[13px] text-primary">
          {semua ? "Sembunyikan yang sudah sama" : "Tampilkan juga yang sudah sama"}
        </Link>
      </div>
      <p className="text-[13px] text-ink-muted">
        Terima = nama Kawal masuk ke penanda tangan MARLIN (yang tercetak di laporan). Coretan tanda tangan orang
        sebelumnya dilepas, NIP tidak diubah. Yang ditolak tidak diusulkan lagi kecuali orangnya berganti di Kawal.
      </p>

      {tampil.length === 0 ? (
        <Card>
          <CardBody>
            <p className="text-sm text-ink-muted">
              {seluruh.length === 0
                ? "Belum ada data personel dari Kawal. Muncul setelah sinkron Kawal berikutnya."
                : "Semua penanda tangan MARLIN sudah sama dengan Kawal, atau bedanya sudah ditolak."}
            </p>
          </CardBody>
        </Card>
      ) : (
        tampil.map((p) => {
          const n = p.usulan.filter(perluTindakan).length;
          return (
            <Card key={p.contractId}>
              <CardHeader
                title={p.paketNama}
                subtitle={n ? `${n} perlu ditinjau` : undefined}
                action={n > 1 ? <TerimaSemuaPaket contractId={p.contractId} jumlah={n} paket={p.paketNama} /> : undefined}
              />
              <CardBody>
                <DaftarUsulan usulan={p.usulan} bolehPutus sebutLokasi />
              </CardBody>
            </Card>
          );
        })
      )}
    </div>
  );
}
