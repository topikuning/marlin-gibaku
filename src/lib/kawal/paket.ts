import "server-only";
import { getLocationsProgress, type LocationProgress } from "@/lib/progress";
import { progresKawalPaket, type ProgresKawalPaket } from "@/lib/progress-calc";
import { lingkupLokasi } from "@/lib/package/lingkup-lokasi";
import { angkaKawalLokasi, type AngkaKawalLokasi } from "./queries";

/**
 * PROGRES KAWAL PER PAKET (DECISIONS 817) – bahan daftar paket dan `/kawal`.
 *
 * Populasinya ditiru dari `progresPaketDaftar` (progres agregat MARLIN):
 * lokasi yang diberikan pemanggil (sudah ter-scope), dikurangi yang dicabut
 * adendum. Rumusnya `progresKawalPaket` di lapisan kanonik; berkas ini hanya
 * mengelompokkan dan membaca keadaan. Satu putaran kueri untuk semua paket.
 *
 * Pemanggil WAJIB sudah memastikan `kawal.view` dan menyaring `locationIds`
 * ke lokasi yang boleh dilihat.
 */
export type KawalPaket = ProgresKawalPaket & {
  /** Lokasi yang diperiksa: dalam penugasan dan tidak dicabut adendum. */
  lokasiDihitung: number;
};

export async function progresKawalPaketDaftar(
  paket: { id: string; locationIds: string[] }[],
): Promise<Map<string, KawalPaket>> {
  const hasil = new Map<string, KawalPaket>();
  const semuaId = paket.flatMap((p) => p.locationIds);
  if (semuaId.length === 0) {
    for (const p of paket) hasil.set(p.id, { ...progresKawalPaket([]), lokasiDihitung: 0 });
    return hasil;
  }
  const lingkup = await lingkupLokasi(semuaId);
  const idIkut = semuaId.filter((id) => !lingkup.dicabut.has(id));
  const [progres, kawal] = await Promise.all([getLocationsProgress(idIkut), angkaKawalLokasi(idIkut)]);
  for (const p of paket) {
    const ids = p.locationIds.filter((id) => !lingkup.dicabut.has(id));
    hasil.set(p.id, { ...kawalPaketDari(ids, progres, kawal), lokasiDihitung: ids.length });
  }
  return hasil;
}

/**
 * Satu paket dari peta yang SUDAH dibaca – dipakai ringkasan paket, yang
 * sudah memegang progres lokasinya sendiri. `ids` = lokasi yang ikut (sudah
 * tanpa yang dicabut). Lokasi tanpa baris progres dianggap tanpa RAB aktif,
 * sama seperti `getLocationsProgress` mengembalikan grandTotal 0.
 */
export function kawalPaketDari(
  ids: string[],
  progres: Map<string, Pick<LocationProgress, "grandTotal" | "realizedValue">>,
  kawal: Map<string, AngkaKawalLokasi>,
): ProgresKawalPaket {
  return progresKawalPaket(
    ids.map((id) => {
      const p = progres.get(id);
      return {
        grandTotal: p?.grandTotal ?? 0n,
        realizedValue: p?.realizedValue ?? 0n,
        kawal: kawal.get(id) ?? null,
      };
    }),
  );
}
