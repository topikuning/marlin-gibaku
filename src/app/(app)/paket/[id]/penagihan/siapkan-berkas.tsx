"use client";

import Link from "next/link";
import { ExternalLink, FolderUp, Images } from "lucide-react";
import { useAksi } from "@/lib/aksi-klien";
import { Banner, Button, Input, Label, buttonClass } from "@/components/ui";
import { isiDokumentasiTerminAction, siapkanBerkasTerminAction, type PenagihanState } from "@/lib/penagihan/actions";

/** Surat penyedia termin ini, untuk tombol Siapkan berkas (DECISIONS 724). */
export type SuratTerminKlien =
  | { jenis: string; nama: string; ada: true; keterangan: string }
  | { jenis: string; nama: string; ada: false; tanggalAwal: string };

/** Tombol "Siapkan berkas Termin n" (DECISIONS 721/724). */
export function SiapkanBerkasTermin({
  packageId,
  terminKe,
  ulang,
  folderDrive,
  surat,
  bolehBuatSurat,
}: {
  packageId: string;
  terminKe: number;
  /** Sudah pernah disiapkan: labelnya "Siapkan ulang". */
  ulang: boolean;
  /** Alamat folder Drive paket, bila ada. */
  folderDrive: string | null;
  surat: SuratTerminKlien[];
  /** Izin kelola kontrak: surat yang belum ada ikut dibuat. */
  bolehBuatSurat: boolean;
}) {
  const [state, action, pending] = useAksi<PenagihanState>(siapkanBerkasTerminAction, undefined);
  // Foto dokumentasi saja (DECISIONS 822): tombol kedua di form yang sama.
  const [stateFoto, actionFoto, pendingFoto] = useAksi<PenagihanState>(isiDokumentasiTerminAction, undefined);
  const belum = surat.filter((s) => !s.ada);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="packageId" value={packageId} />
      <input type="hidden" name="terminKe" value={terminKe} />

      <div className="space-y-2">
        <p className="text-[13px] font-medium text-ink">Surat penyedia termin ini</p>
        <ul className="space-y-1 text-[13px] text-ink-muted">
          {surat
            .filter((s) => s.ada)
            .map((s) => (
              <li key={s.jenis}>
                <span className="text-ink">{s.nama}</span> · {s.ada ? s.keterangan : ""}
              </li>
            ))}
        </ul>
        {belum.length > 0 ? (
          bolehBuatSurat ? (
            <>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
                {belum.map((s) =>
                  s.ada ? null : (
                    <div key={s.jenis}>
                      <Label htmlFor={`tanggal_${s.jenis}`}>{s.nama}</Label>
                      <Input
                        id={`tanggal_${s.jenis}`}
                        name={`tanggal_${s.jenis}`}
                        type="date"
                        defaultValue={s.tanggalAwal}
                      />
                    </div>
                  ),
                )}
              </div>
              <p className="text-[12px] text-ink-muted">
                Surat di atas dibuat saat tombol ditekan, dengan nomor otomatis dari pola nomor perusahaan. Tanggal awalnya
                mengikuti urutan alur KKP: permohonan pemeriksaan (atau hari ini bila belum ada), BA sehari sesudahnya, surat
                pembayaran dua hari sesudahnya. Ubah sesuai kenyataan. Surat yang sudah ada tidak diubah.
              </p>
            </>
          ) : (
            <p className="text-[12px] text-ink-muted">
              {belum.length} surat belum dibuat. Pembuatannya perlu izin kelola kontrak; berkas lain tetap disiapkan.
            </p>
          )
        ) : null}
      </div>

      <KabarAksi state={state} />
      <KabarAksi state={stateFoto} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" loading={pending} disabled={pendingFoto}>
          <FolderUp aria-hidden className="size-4" />
          {ulang ? `Siapkan ulang berkas Termin ${terminKe}` : `Siapkan berkas Termin ${terminKe}`}
        </Button>
        <Button type="submit" size="sm" variant="secondary" formAction={actionFoto} loading={pendingFoto} disabled={pending}>
          <Images aria-hidden className="size-4" />
          Isi foto dokumentasi saja
        </Button>
        {folderDrive ? (
          <a href={folderDrive} target="_blank" rel="noopener" className={buttonClass("secondary", "sm")}>
            <ExternalLink aria-hidden className="size-4" />
            Buka folder Drive
          </a>
        ) : null}
      </div>
      <p className="text-[12px] text-ink-muted">
        Foto dokumentasi diambil dari laporan harian minggu termin ini apa pun statusnya, termasuk yang masih draft. Foto
        yang belum ada di Drive diunggah lebih dulu. &ldquo;Isi foto dokumentasi saja&rdquo; hanya mengisi folder
        dokumentasi pekerjaan per item; berkas termin lain tidak disentuh.
      </p>
    </form>
  );
}

function DaftarKurang({ kurang }: { kurang: NonNullable<NonNullable<PenagihanState>["kurang"]> }) {
  return (
    <ul className="mt-1 list-disc space-y-0.5 pl-4">
      {kurang.map((k) => (
        <li key={k.teks}>
          {k.teks} – isi di{" "}
          <Link href={k.href} className="font-medium text-primary underline underline-offset-2">
            {k.tempat}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Hasil satu tombol: galat, berhasil, dan berhasil-sebagian (surat tertinggal, DECISIONS 822). */
function KabarAksi({ state }: { state: PenagihanState }) {
  if (!state) return null;
  return (
    <>
      {state.error ? (
        <Banner
          tone="error"
          title={state.judul ?? state.error}
          // Daftar kurang milik spanduk peringatan bila ada (surat gagal di samping galat antrean).
          description={state.kurang?.length && !state.peringatan ? <DaftarKurang kurang={state.kurang} /> : undefined}
          action={
            state.tautan ? (
              <Link href={state.tautan.href} className={buttonClass("secondary", "sm")}>
                {state.tautan.teks}
              </Link>
            ) : undefined
          }
        />
      ) : null}
      {state.success ? <Banner tone="success" title={state.success} /> : null}
      {state.peringatan ? (
        <Banner
          tone="warning"
          title={state.peringatan}
          description={state.kurang?.length ? <DaftarKurang kurang={state.kurang} /> : undefined}
        />
      ) : null}
    </>
  );
}
