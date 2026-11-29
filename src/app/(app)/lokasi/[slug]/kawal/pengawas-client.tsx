"use client";

import { MessageCircle, Tag, UserPlus } from "lucide-react";
import { Banner, Button } from "@/components/ui";
import { buttonClass } from "@/components/ui/button";
import { useAksi } from "@/lib/aksi-klien";
import { addContactAction, type ContactState } from "@/lib/contacts/actions";
import { saveSenderAliasAction, type ChatSummaryState } from "@/lib/waha/summary-actions";

/**
 * Tombol kartu Pengawas (DECISIONS 808). Semuanya KLIK orang – tidak ada yang
 * dikirim atau disimpan otomatis. Dua tombol simpan memakai jalur kontak yang
 * SUDAH ada (DECISIONS 150/138), jadi aturan, audit, dan halaman kontaknya
 * sama. Nomor dari Kawal tetap tidak dianggap terverifikasi (DECISIONS 570).
 */
export function AksiPengawas({
  nama,
  wa,
  peranLabel,
  lokasiNama,
  bolehSimpan,
}: {
  nama: string | null;
  wa: string;
  peranLabel: string;
  lokasiNama: string;
  bolehSimpan: boolean;
}) {
  const [kontak, aksiKontak, sibukKontak] = useAksi<ContactState>(addContactAction, undefined);
  const [alias, aksiAlias, sibukAlias] = useAksi<ChatSummaryState>(saveSenderAliasAction, undefined);
  const namaTampil = nama ?? `${peranLabel} ${lokasiNama}`;
  const hasil = kontak ?? alias;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <a
          href={`https://wa.me/${wa}`}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClass("secondary", "sm")}
        >
          <MessageCircle aria-hidden className="size-4" />
          WhatsApp
        </a>
        {bolehSimpan ? (
          <>
            <form action={aksiKontak}>
              <input type="hidden" name="name" value={namaTampil.slice(0, 120)} />
              <input type="hidden" name="chatId" value={wa} />
              <input type="hidden" name="note" value={`Dari Kawal: ${peranLabel}, ${lokasiNama}`.slice(0, 200)} />
              <Button type="submit" variant="secondary" size="sm" loading={sibukKontak}>
                <UserPlus aria-hidden className="size-4" />
                Jadikan kontak tujuan
              </Button>
            </form>
            <form action={aksiAlias}>
              <input type="hidden" name="senderKey" value={`${wa}@c.us`} />
              <input type="hidden" name="displayName" value={namaTampil.slice(0, 120)} />
              <input type="hidden" name="role" value={peranLabel.slice(0, 60)} />
              <Button type="submit" variant="secondary" size="sm" loading={sibukAlias}>
                <Tag aria-hidden className="size-4" />
                Beri nama di grup
              </Button>
            </form>
          </>
        ) : null}
      </div>
      {hasil?.error ? <Banner tone="error" title={hasil.error} /> : null}
      {hasil?.success ? <Banner tone="success" title={hasil.success} /> : null}
    </div>
  );
}
