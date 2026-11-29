"use client";

import { Banner } from "@/components/ui";
import { ConfirmSubmit } from "@/components/ui/confirm-dialog";
import { useAksi } from "@/lib/aksi-klien";
import { isiPenandaTanganDariKawalAction, type IsiKawalState } from "@/lib/kawal/personel-actions";

/**
 * "Isi dari Kawal" – satu klik per paket (DECISIONS 811). Daftar perubahannya
 * disebut di dialog konfirmasi; sesudahnya tetap bisa diubah manual.
 */
export function IsiDariKawal({ contractId, jumlah, rincian }: { contractId: string; jumlah: number; rincian: string }) {
  const [state, aksi, sibuk] = useAksi<IsiKawalState>(isiPenandaTanganDariKawalAction, undefined);
  return (
    <form action={aksi} className="space-y-2">
      <input type="hidden" name="contractId" value={contractId} />
      <ConfirmSubmit
        label={`Isi dari Kawal (${jumlah})`}
        title={`Isi ${jumlah} penanda tangan dari Kawal?`}
        description={`${rincian} Coretan tanda tangan dan NIP orang sebelumnya dilepas. Semua tetap bisa diubah manual sesudahnya.`}
        confirmLabel="Ya, isi dari Kawal"
        variant="secondary"
        loading={sibuk}
      />
      {state?.error ? <Banner tone="error" title={state.error} /> : null}
      {state?.success ? (
        <Banner tone={state.peringatan ? "warning" : "success"} title={state.success} description={state.peringatan} />
      ) : null}
    </form>
  );
}
