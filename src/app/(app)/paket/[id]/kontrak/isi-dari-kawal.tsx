"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { Banner, Button } from "@/components/ui";
import { useAksi } from "@/lib/aksi-klien";
import { isiPenandaTanganDariKawalAction, type IsiKawalState } from "@/lib/kawal/personel-actions";

export type BarisPratinjau = {
  /** Kunci baris (`kunciTulis`) – satu-satunya yang dikirim ke server. */
  kunci: string;
  peran: string;
  sebelum: string | null;
  sesudah: string;
  /** Lokasi yang isian khususnya ikut diganti (baris tingkat kontrak). */
  ikutLokasi: string[];
};

export type KelompokPratinjau = { judul: string; keterangan: string; baris: BarisPratinjau[] };

/**
 * Pratinjau "Isi dari Kawal": sebelum → sesudah per peran, dicentang, lalu
 * Terapkan (DECISIONS 812). Hanya NAMA yang diganti; NIP dan coretan tanda
 * tangan tidak pernah disentuh.
 */
export function IsiDariKawal({
  contractId,
  dataKawal,
  kelompok,
  tidakDiisi,
}: {
  contractId: string;
  /** "29 Nov 2026 19.05" – kapan data Kawal yang dipakai ditarik. */
  dataKawal: string | null;
  kelompok: KelompokPratinjau[];
  tidakDiisi: string[];
}) {
  const semua = kelompok.flatMap((k) => k.baris.map((b) => b.kunci));
  const [pilih, setPilih] = useState<Set<string>>(() => new Set(semua));
  const [state, aksi, sibuk] = useAksi<IsiKawalState>(isiPenandaTanganDariKawalAction, undefined);
  const ubah = (kunci: string, on: boolean) =>
    setPilih((s) => {
      const n = new Set(s);
      if (on) n.add(kunci);
      else n.delete(kunci);
      return n;
    });

  if (state?.success) return <Banner tone="success" title={state.success} />;

  return (
    <form action={aksi} className="space-y-4">
      <input type="hidden" name="contractId" value={contractId} />
      <p className="text-[13px] text-ink-muted">
        {dataKawal ? `Data Kawal ${dataKawal}. ` : ""}Centang yang mau dipakai, lalu Terapkan. Hanya nama yang diganti –
        NIP dan coretan tanda tangan tidak diubah, dan semuanya tetap bisa diubah manual.
      </p>

      {semua.length === 0 ? (
        <p className="text-sm text-ink">Semua penanda tangan paket ini sudah sama dengan Kawal.</p>
      ) : (
        kelompok.map((k) => (
          <section key={k.judul} className="space-y-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <h3 className="text-sm font-semibold text-ink">{k.judul}</h3>
              <span className="text-[12px] text-ink-muted">{k.keterangan}</span>
            </div>
            <ul className="divide-y divide-border rounded-md border border-border">
              {k.baris.map((b) => (
                <li key={b.kunci}>
                  <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-surface-muted">
                    <input
                      type="checkbox"
                      name="pilih"
                      value={b.kunci}
                      checked={pilih.has(b.kunci)}
                      onChange={(e) => ubah(b.kunci, e.target.checked)}
                      className="mt-0.5 size-4 shrink-0"
                    />
                    <span className="min-w-0 flex-1 space-y-0.5">
                      <span className="block text-[12px] font-medium text-ink-muted">{b.peran}</span>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                        <span className={b.sebelum ? "text-ink-muted line-through" : "text-ink-faint italic"}>
                          {b.sebelum ?? "kosong"}
                        </span>
                        <ArrowRight aria-hidden className="size-3.5 shrink-0 text-ink-faint" />
                        <span className="font-medium text-ink">{b.sesudah}</span>
                      </span>
                      {b.ikutLokasi.length ? (
                        <span className="block text-[12px] text-ink-muted">
                          Isian khusus di {b.ikutLokasi.join(", ")} ikut diganti.
                        </span>
                      ) : null}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      {tidakDiisi.length ? (
        <section className="space-y-1 rounded-md bg-surface-muted px-3 py-2.5">
          <h3 className="text-[13px] font-semibold text-ink">Tidak diisi</h3>
          <ul className="list-disc space-y-0.5 pl-4 text-[13px] text-ink-muted">
            {tidakDiisi.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {state?.error ? <Banner tone="error" title={state.error} /> : null}
      {semua.length ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <span className="text-[13px] text-ink-muted">
            {pilih.size} dari {semua.length} dipilih
          </span>
          <Button type="submit" variant="primary" loading={sibuk} disabled={pilih.size === 0}>
            Terapkan ({pilih.size})
          </Button>
        </div>
      ) : null}
    </form>
  );
}
