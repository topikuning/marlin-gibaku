"use client";

import { useAksi } from "@/lib/aksi-klien";


import { FolderTree, HardDriveUpload, Images } from "lucide-react";
import { Banner, Button, HelpText, Input, Label } from "@/components/ui";
import {
  setPackageDriveFolderAction,
  siapkanFolderDriveAction,
  unggahSemuaFotoDokumentasiAction,
  type GDriveActionState,
} from "@/lib/gdrive/actions";

/**
 * Atur folder Google Drive paket (pemberian KKP) — tujuan upload PDF/Excel
 * laporan harian & mingguan. Tempel link folder atau ID-nya. DECISIONS 141.
 */
export function DriveFolderForm({
  packageId,
  currentFolderId,
  driveConnected,
}: {
  packageId: string;
  currentFolderId: string | null;
  driveConnected: boolean;
}) {
  const [state, action, pending] = useAksi<GDriveActionState>(
    setPackageDriveFolderAction,
    undefined,
  );
  return (
    <form action={action} className="space-y-3">
      {state?.error ? <Banner tone="error" title={state.error} /> : null}
      {state?.success ? <Banner tone="success" title={state.success} /> : null}
      {!driveConnected ? (
        <Banner
          tone="warning"
          title="Akun Google belum terhubung"
          description="Hubungkan dulu di Sistem → Integrasi → Google Drive. Folder tetap bisa disimpan sekarang."
        />
      ) : null}
      <input type="hidden" name="packageId" value={packageId} />
      <div>
        <Label htmlFor="drive-folder">Link / ID folder Drive</Label>
        <Input
          id="drive-folder"
          name="folder"
          defaultValue={currentFolderId ?? ""}
          placeholder="https://drive.google.com/drive/folders/…"
        />
        <HelpText>
          Folder dari KKP untuk paket ini. Akun Google MARLIN harus terdaftar sebagai editor di folder
          tersebut. Untuk melepas folder, kosongkan isian ini lalu simpan.
        </HelpText>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" variant="secondary" loading={pending}>
          <HardDriveUpload aria-hidden className="size-4" /> Simpan folder
        </Button>
        {currentFolderId ? (
          <a
            href={`https://drive.google.com/drive/folders/${currentFolderId}`}
            target="_blank"
            rel="noopener"
            className="text-[13px] font-medium text-primary hover:underline"
          >
            Buka folder di Drive →
          </a>
        ) : null}
      </div>
    </form>
  );
}

/**
 * Buat kerangka folder baku KKP yang belum ada (DECISIONS 715). Aman ditekan
 * berulang: folder yang sudah ada dilewati. Butir ganda BERKAS DOKUMEN TEKNIS
 * = pintasan ke folder utama termin (DECISIONS 776).
 */
export function SiapkanFolderDrive({ packageId }: { packageId: string }) {
  const [state, action, pending] = useAksi<GDriveActionState>(siapkanFolderDriveAction, undefined);
  return (
    <form action={action} className="space-y-2">
      {state?.error ? <Banner tone="error" title={state.error} /> : null}
      {state?.success ? <Banner tone="success" title={state.success} /> : null}
      <input type="hidden" name="packageId" value={packageId} />
      <p className="text-[13px] text-ink-muted">
        Membuat folder baku KKP yang belum ada: 9 folder utama, folder tiap lokasi untuk laporan dan
        dokumentasi, dan TERMIN 1–4 lengkap dengan isinya. Di BERKAS DOKUMEN TEKNIS, butir yang sama
        dengan folder utama termin (Kurva S, Laporan Mingguan, SSUK, dan lainnya) dibuat sebagai pintasan
        ke folder itu, jadi isinya cukup sekali. Folder yang sudah ada tidak diubah atau dipindah, kecuali
        folder ganda lama buatan MARLIN yang masih kosong: diganti pintasan.
      </p>
      <Button type="submit" size="sm" variant="secondary" loading={pending}>
        {pending ? null : <FolderTree aria-hidden className="size-4" />}
        Siapkan folder Drive
      </Button>
    </form>
  );
}

/**
 * Unggah semua foto dokumentasi paket ke Drive, APA PUN status laporannya
 * (DECISIONS 821) – draft dan dikirim ikut, bukan hanya final. PDF laporan
 * tidak ikut. Aman ditekan berulang: foto yang sudah ada di Drive dilewati.
 */
export function UnggahFotoDokumentasi({ packageId }: { packageId: string }) {
  const [state, action, pending] = useAksi<GDriveActionState>(unggahSemuaFotoDokumentasiAction, undefined);
  return (
    <form action={action} className="space-y-2">
      {state?.error ? <Banner tone="error" title={state.error} /> : null}
      {state?.success ? <Banner tone="success" title={state.success} /> : null}
      <input type="hidden" name="packageId" value={packageId} />
      <p className="text-[13px] text-ink-muted">
        Semua foto laporan harian paket ini naik ke Drive, apa pun status laporannya: draft, dikirim, perlu
        koreksi, disetujui, atau final. Fotonya masuk ke folder Foto di 3. LAPORAN HARIAN, dan pintasannya ke
        6. DOKUMENTASI per bangunan. PDF laporan tidak ikut; itu tetap naik saat laporannya final. Foto yang
        sudah ada di Drive dilewati, jadi tombol ini aman ditekan lagi.
      </p>
      <Button type="submit" size="sm" variant="secondary" loading={pending}>
        {pending ? null : <Images aria-hidden className="size-4" />}
        Unggah semua foto dokumentasi
      </Button>
    </form>
  );
}
