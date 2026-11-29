import { StatusPill } from "@/components/ui";
import {
  LABEL_STATUS_USULAN,
  perluTindakan,
  PETA_PERAN_KAWAL,
  type StatusUsulan,
} from "@/lib/kawal/personel";
import type { UsulanTampil } from "@/lib/kawal/personel-data";
import { AksiUsulan } from "./kawal-personel-aksi";

const TONE: Record<
  StatusUsulan,
  "success" | "warning" | "neutral" | "danger" | "info"
> = {
  sama: "success",
  beda: "warning",
  marlin_kosong: "info",
  kawal_kosong: "neutral",
  tidak_seragam: "danger",
};

/**
 * Daftar penanda tangan MARLIN lawan Kawal, satu baris per peran, dengan
 * Terima/Tolak di barisnya sendiri (DECISIONS 810). Dipakai tab Personel di
 * `/kawal` DAN halaman lokasi – keputusan diambil di tempat orang melihatnya,
 * tanpa pindah halaman.
 */
export function DaftarUsulan({
  usulan,
  bolehPutus,
  sebutLokasi,
}: {
  usulan: UsulanTampil[];
  bolehPutus: boolean;
  /** Tulis nama lokasi di tiap baris (tab Personel); tidak perlu di halaman lokasi. */
  sebutLokasi: boolean;
}) {
  const kolom =
    "sm:grid-cols-[minmax(9rem,1fr)_minmax(0,1.3fr)_minmax(0,1.3fr)_auto]";
  return (
    <div>
      <div
        aria-hidden
        className={`hidden gap-x-4 border-b border-border pb-1.5 text-[11px] font-semibold tracking-wide text-ink-muted uppercase sm:grid ${kolom}`}
      >
        <span>Peran</span>
        <span>Di MARLIN</span>
        <span>Menurut Kawal</span>
        <span />
      </div>
      <ul className="divide-y divide-border">
        {usulan.map((u) => {
          const label = PETA_PERAN_KAWAL[u.peran].label;
          const tempat = u.lokasi ? u.lokasi.nama : "Kontrak";
          return (
            <li
              key={`${u.locationId ?? "k"}-${u.peran}`}
              className={`grid gap-x-4 gap-y-1.5 py-2.5 last:pb-0 sm:items-center ${kolom}`}
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">{label}</p>
                <p className="text-[12px] text-ink-muted">
                  {sebutLokasi
                    ? `${tempat} · `
                    : u.tingkat === "kontrak"
                      ? "berlaku untuk kontrak · "
                      : ""}
                  <StatusPill
                    tone={u.ditolak ? "neutral" : TONE[u.status]}
                    label={
                      u.ditolak ? "Ditolak" : LABEL_STATUS_USULAN[u.status]
                    }
                  />
                </p>
              </div>
              <div className="min-w-0 text-sm">
                <span className="text-[11px] font-semibold tracking-wide text-ink-muted uppercase sm:hidden">
                  MARLIN{" "}
                </span>
                <span className="text-ink">{u.nilaiMarlin ?? "–"}</span>
                {u.asalMarlin === "kontrak" ? (
                  <span className="ml-1 text-[12px] text-ink-muted">
                    (ikut kontrak)
                  </span>
                ) : null}
              </div>
              <div className="min-w-0 text-sm">
                <span className="text-[11px] font-semibold tracking-wide text-ink-muted uppercase sm:hidden">
                  Kawal{" "}
                </span>
                {u.status === "tidak_seragam" ? (
                  <span className="text-ink">
                    {u.sebaran
                      .map((s) => `${s.nama} (${s.lokasi.join(", ")})`)
                      .join(" · ")}
                  </span>
                ) : (
                  <>
                    <span className="text-ink">{u.nilaiKawal ?? "–"}</span>
                    {u.keteranganKawal ? (
                      <span className="ml-1 text-[12px] text-ink-muted">
                        ({u.keteranganKawal})
                      </span>
                    ) : null}
                  </>
                )}
              </div>
              <div className="sm:justify-self-end">
                {bolehPutus && perluTindakan(u) && u.nilaiKawal ? (
                  <AksiUsulan
                    peran={u.peran}
                    contractId={u.contractId}
                    locationId={u.locationId}
                    userIdKawal={u.userIdKawal}
                    namaKawal={u.nilaiKawal}
                    label={`${label} ${tempat}`}
                  />
                ) : u.status === "tidak_seragam" ? (
                  <span className="text-[12px] text-ink-muted">
                    Isi manual di formulir kontrak
                  </span>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
