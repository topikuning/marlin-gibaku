"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Check, X } from "lucide-react";
import { Banner, Button } from "@/components/ui";
import { useAksi } from "@/lib/aksi-klien";
import {
  terimaUsulanPersonelAction,
  tolakUsulanPersonelAction,
  type PersonelAksiState,
} from "@/lib/kawal/personel-actions";

/**
 * Pesan hasil di tingkat HALAMAN: begitu usulan diterima, barisnya lenyap dari
 * daftar (statusnya jadi "sama") – pesan yang ditaruh di baris itu ikut lenyap
 * sebelum terbaca. Peringatan (NIP, coretan dilepas) tidak hilang sendiri.
 */
const Lapor = createContext<(s: PersonelAksiState) => void>(() => {});

export function UmpanBalikPersonel({ children }: { children: ReactNode }) {
  const [pesan, setPesan] = useState<PersonelAksiState>(undefined);
  useEffect(() => {
    if (!pesan?.success || pesan.peringatan) return;
    const t = setTimeout(() => setPesan(undefined), 8000);
    return () => clearTimeout(t);
  }, [pesan]);
  return (
    <Lapor.Provider value={setPesan}>
      {children}
      {pesan?.success ? (
        <div className="fixed inset-x-4 bottom-20 z-50 sm:right-6 sm:bottom-6 sm:left-auto sm:w-[26rem]">
          <Banner
            tone={pesan.peringatan ? "warning" : "success"}
            title={pesan.success}
            description={pesan.peringatan}
            action={
              <button
                type="button"
                onClick={() => setPesan(undefined)}
                aria-label="Tutup pesan"
                className="text-ink-muted hover:text-ink"
              >
                <X aria-hidden className="size-4" />
              </button>
            }
          />
        </div>
      ) : null}
    </Lapor.Provider>
  );
}

/** Terima / Tolak satu usulan. Server menghitung ulang usulannya; yang dikirim hanya penanda. */
export function AksiUsulan({
  peran,
  contractId,
  locationId,
  userIdKawal,
  namaKawal,
  label,
}: {
  peran: string;
  contractId: string;
  locationId: string | null;
  userIdKawal: number | null;
  namaKawal: string;
  label: string;
}) {
  const lapor = useContext(Lapor);
  const aksi = useCallback(
    async (prev: PersonelAksiState, data: FormData) => {
      const hasil =
        data.get("aksi") === "tolak" ? await tolakUsulanPersonelAction(prev, data) : await terimaUsulanPersonelAction(prev, data);
      if (hasil?.success) lapor(hasil);
      return hasil;
    },
    [lapor],
  );
  const [state, kirim, sibuk] = useAksi<PersonelAksiState>(aksi, undefined);
  return (
    <form action={kirim} className="space-y-1.5">
      <input type="hidden" name="peran" value={peran} />
      <input type="hidden" name="contractId" value={contractId} />
      {locationId ? <input type="hidden" name="locationId" value={locationId} /> : null}
      {userIdKawal != null ? <input type="hidden" name="userIdKawal" value={userIdKawal} /> : null}
      <input type="hidden" name="namaKawal" value={namaKawal} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="aksi" value="terima" variant="primary" size="sm" loading={sibuk} aria-label={`Terima ${label}`}>
          <Check aria-hidden className="size-4" />
          Terima
        </Button>
        <Button type="submit" name="aksi" value="tolak" variant="secondary" size="sm" loading={sibuk} aria-label={`Tolak ${label}`}>
          <X aria-hidden className="size-4" />
          Tolak
        </Button>
      </div>
      {state?.error ? <Banner tone="error" title={state.error} /> : null}
    </form>
  );
}
