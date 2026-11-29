import Link from "next/link";
import { Card, CardBody, CardHeader, type ComboOption } from "@/components/ui";
import type { DataPencocokan, KandidatTampil, LokasiPilihan } from "@/lib/kawal/queries";
import { FormPasangkan, TombolKembalikan } from "./pencocokan-client";

function labelLokasi(l: LokasiPilihan): string {
  return `${l.nama} – ${l.paket} · ${l.kabupaten}`;
}

/** Petunjuk kandidat dalam bahasa orang: apa yang sama, apa yang beda. */
function petunjuk(k: KandidatTampil): string {
  const bagian: string[] = [];
  if (k.kontrakSama) bagian.push("nomor kontrak sama");
  if (k.desaSama) bagian.push("desa sama");
  else if (k.namaSama) bagian.push("nama sama");
  bagian.push(k.kabupatenSama ? "kabupaten sama" : "kabupaten beda");
  if (k.jarakKm != null) bagian.push(`${k.jarakKm.toLocaleString("id-ID", { maximumFractionDigits: 1 })} km`);
  return bagian.join(", ");
}

function opsiUntuk(kandidat: KandidatTampil[], bebas: LokasiPilihan[], tambahan?: LokasiPilihan): ComboOption[] {
  const usul = new Set(kandidat.map((k) => k.locationId));
  return [
    ...(tambahan ? [{ value: tambahan.id, label: `${labelLokasi(tambahan)} (pasangan sekarang)` }] : []),
    ...kandidat.map((k) => ({ value: k.locationId, label: `Usulan: ${labelLokasi(k.lokasi)} (${petunjuk(k)})` })),
    ...bebas.filter((l) => !usul.has(l.id)).map((l) => ({ value: l.id, label: labelLokasi(l) })),
  ];
}

function WilayahKawal({ b }: { b: { desa: string | null; kecamatan: string | null; kabupaten: string; provinsi: string | null } }) {
  return <>{[b.desa, b.kecamatan, b.kabupaten, b.provinsi].filter(Boolean).join(", ")}</>;
}

/**
 * Tab Pencocokan lokasi di `/kawal` (DECISIONS 690, dipindah ke satu halaman
 * di DECISIONS 810). Yang menunggu keputusan di atas; yang sudah beres dilipat.
 */
export function TabPencocokan({ data }: { data: DataPencocokan }) {
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title={`Menunggu konfirmasi (${data.antrean.length})`}
          subtitle="Dipasangkan otomatis hanya bila buktinya tunggal. Yang ini punya petunjuk, tapi lebih dari satu kemungkinan atau kabupatennya berbeda."
        />
        <CardBody>
          {data.antrean.length === 0 ? (
            <p className="text-sm text-ink-muted">
              {data.snapshotAt ? "Tidak ada yang menunggu." : "Belum ada data Kawal. Tekan Sinkron sekarang."}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {data.antrean.map(({ baris, kandidat }) => (
                <li key={baris.kawalId} className="space-y-2 py-3 first:pt-0 last:pb-0">
                  <div>
                    <p className="text-sm font-medium text-ink">{baris.namaKnmp}</p>
                    <p className="text-[13px] text-ink-muted">
                      <WilayahKawal b={baris} />
                      {baris.noKontrak ? ` · kontrak ${baris.noKontrak}` : ""}
                    </p>
                  </div>
                  <FormPasangkan
                    kawalId={baris.kawalId}
                    opsi={opsiUntuk(kandidat, data.lokasiBebas)}
                    awal={kandidat[0]?.locationId}
                    label={`Pasangkan ${baris.namaKnmp}`}
                  />
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={`Sudah berpasangan (${data.berpasangan.length})`}
          subtitle="Pasangan yang salah diperbaiki lewat Ubah."
        />
        <CardBody>
          {data.berpasangan.length === 0 ? (
            <p className="text-sm text-ink-muted">Belum ada.</p>
          ) : (
            <details>
              <summary className="cursor-pointer text-[13px] text-primary">Tampilkan daftar</summary>
              <ul className="mt-2 divide-y divide-border">
                {data.berpasangan.map((p) => (
                  <li key={p.baris.kawalId} className="py-2.5 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <div className="min-w-0">
                        <p className="text-sm text-ink">
                          <Link href={`/lokasi/${p.lokasi.slug}/kawal`} className="font-medium">
                            {p.lokasi.nama}
                          </Link>{" "}
                          <span className="text-ink-muted">– {p.lokasi.paket}</span>
                        </p>
                        <p className="text-[13px] text-ink-muted">
                          Kawal: {p.baris.namaKnmp} · <WilayahKawal b={p.baris} />
                        </p>
                      </div>
                      <span className="text-[13px] text-ink-muted">
                        {p.status === "dikonfirmasi" ? "dikonfirmasi orang" : `otomatis – ${p.basis ?? "petunjuk tunggal"}`}
                      </span>
                    </div>
                    <details className="mt-1.5">
                      <summary className="cursor-pointer text-[13px] text-primary">Ubah</summary>
                      <div className="mt-2">
                        <FormPasangkan
                          kawalId={p.baris.kawalId}
                          opsi={opsiUntuk([], data.lokasiBebas, p.lokasi)}
                          awal={p.lokasi.id}
                          label={`Pasangkan ulang ${p.baris.namaKnmp}`}
                        />
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </CardBody>
      </Card>

      {data.bukanMarlin.length > 0 ? (
        <Card>
          <CardHeader
            title={`Bukan lokasi MARLIN (${data.bukanMarlin.length})`}
            subtitle="Baris ini dibuang di setiap tarikan. Kembalikan bila keputusan itu keliru."
          />
          <CardBody>
            <details>
              <summary className="cursor-pointer text-[13px] text-primary">Tampilkan daftar</summary>
              <ul className="mt-2 divide-y divide-border">
                {data.bukanMarlin.map((b) => (
                  <li key={b.kawalId} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                    <div>
                      <p className="text-sm text-ink">{b.namaKnmp}</p>
                      <p className="text-[13px] text-ink-muted">
                        <WilayahKawal b={b} />
                      </p>
                    </div>
                    <TombolKembalikan kawalId={b.kawalId} />
                  </li>
                ))}
              </ul>
            </details>
          </CardBody>
        </Card>
      ) : null}

      {data.lokasiBebas.length > 0 && data.snapshotAt ? (
        <Card>
          <CardHeader
            title={`Lokasi MARLIN tanpa pasangan (${data.lokasiBebas.length})`}
            subtitle="Tidak ada baris Kawal yang menunjuk ke lokasi ini. Bisa karena namanya ditulis jauh berbeda, atau lokasinya memang tidak ada di Kawal."
          />
          <CardBody>
            <details>
              <summary className="cursor-pointer text-[13px] text-primary">Tampilkan daftar</summary>
              <ul className="mt-2 grid gap-x-6 gap-y-1 text-[13px] text-ink-muted sm:grid-cols-2">
                {data.lokasiBebas.map((l) => (
                  <li key={l.id}>{labelLokasi(l)}</li>
                ))}
              </ul>
            </details>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
