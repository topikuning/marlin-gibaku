"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditIn } from "@/lib/audit";
import { ForbiddenError, requestIp, requireCapability } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { namaPenandaTangan } from "@/lib/package/skema-penanda-tangan";
import { kunciTulis, rencanaIsiPaket, type PeranKawal } from "./personel";
import { dataPersonelKontrak } from "./personel-data";

/**
 * "ISI DARI KAWAL" – PRATINJAU LALU KONFIRMASI (DECISIONS 811/812).
 *
 * Ketetapan user 2026-11-29: *"satu panggilan lalu menampilkan sebelum
 * sesudah, lalu konfirmasi"*. Layar menampilkan rencana (`rencanaIsiPaket`)
 * sebagai sebelum → sesudah dengan centang; aksi ini menulis HANYA baris yang
 * dicentang, dan rencananya dihitung ULANG di server – yang dikirim layar
 * hanya kuncinya, tidak pernah namanya.
 *
 * Yang ditulis HANYA nama. NIP dan coretan tanda tangan tidak pernah disentuh
 * (teguran user 2026-11-29: "kalau sebelumnya sudah ada NIP, kenapa malah
 * kamu kosongkan ... bisa jadi orangnya sama"). Pintunya sama dengan formulir
 * penanda tangan kontrak (`contract.manage`), nama lolos aturan yang sama
 * (`namaPenandaTangan`), dan semuanya tetap bisa diubah manual. Sinkron Kawal
 * tidak pernah menulis penanda tangan.
 */

export type IsiKawalState = { error?: string; success?: string } | undefined;

/** Medan NAMA per peran – di kontrak, dan penimpaannya di lokasi bila ada. */
const MEDAN: Record<PeranKawal, { kontrak: string; lokasi: string | null }> = {
  ppk: { kontrak: "ppkName", lokasi: null },
  wakil_sah: { kontrak: "wakilSahName", lokasi: "wakilSahName" },
  team_leader: { kontrak: "teamLeaderName", lokasi: null },
  co_team_leader: { kontrak: "coTeamLeaderName", lokasi: "coTeamLeaderName" },
  pengawas_lapangan: { kontrak: "supervisorName", lokasi: "supervisorName" },
};

const skema = z.object({ contractId: z.uuid(), pilih: z.array(z.string().max(200)).max(2000) });

export async function isiPenandaTanganDariKawalAction(_prev: IsiKawalState, formData: FormData): Promise<IsiKawalState> {
  try {
    const p = skema.safeParse({ contractId: formData.get("contractId"), pilih: formData.getAll("pilih").map(String) });
    if (!p.success) return { error: "Isian tidak dikenali. Muat ulang halaman, lalu coba lagi." };
    if (p.data.pilih.length === 0) return { error: "Belum ada yang dicentang." };
    const actor = await requireCapability("contract.manage");
    const d = await dataPersonelKontrak(actor.orgId, p.data.contractId);
    if (!d) return { error: "Kontrak tidak ditemukan." };
    if (!d.pasangan.some((x) => x.kawal)) {
      return { error: "Belum ada data personel Kawal untuk lokasi paket ini. Pasangkan lokasinya dan sinkron Kawal dulu." };
    }
    const dipilih = new Set(p.data.pilih);
    const tulis = rencanaIsiPaket(d.kontrak, d.pasangan).tulis.filter((t) => dipilih.has(kunciTulis(t)));
    if (tulis.length === 0) return { error: "Data sudah berubah sejak halaman dibuka. Muat ulang, lalu periksa lagi." };
    if (tulis.some((t) => !namaPenandaTangan.safeParse(t.nama).success)) {
      return { error: "Ada nama dari Kawal yang terlalu panjang untuk blok tanda tangan. Hapus centangnya dan isi manual." };
    }

    const ip = await requestIp();
    const lokasiIds = new Set(d.pasangan.map((x) => x.lokasi.id));
    await db.$transaction(
      async (tx) => {
        for (const t of tulis) {
          const nama = namaPenandaTangan.parse(t.nama);
          const m = MEDAN[t.peran];
          if (t.tingkat === "kontrak") {
            await tx.contract.update({ where: { id: d.kontrak.id }, data: { [m.kontrak]: nama } });
            // Penimpaan lokasi yang menyebut orang lain ikut diisi nama yang sama.
            const samakan = m.lokasi ? t.samakanLokasi.filter((id) => lokasiIds.has(id)) : [];
            if (samakan.length) {
              await tx.location.updateMany({ where: { id: { in: samakan } }, data: { [m.lokasi!]: nama } });
            }
            await auditIn(
              tx,
              actor.id,
              "kawal.personel_isi",
              "contract",
              d.kontrak.id,
              { peran: t.peran, sebelum: t.sebelum, sesudah: nama, userIdKawal: t.userIdKawal, lokasiDisamakan: samakan },
              ip,
            );
          } else {
            if (!m.lokasi || !lokasiIds.has(t.locationId)) continue;
            await tx.location.update({ where: { id: t.locationId }, data: { [m.lokasi]: nama } });
            await auditIn(
              tx,
              actor.id,
              "kawal.personel_isi",
              "location",
              t.locationId,
              { peran: t.peran, sebelum: t.sebelum, sesudah: nama, userIdKawal: t.userIdKawal },
              ip,
            );
          }
          await tx.kawalPersonelKeputusan.create({
            data: {
              peran: t.peran,
              tingkat: t.tingkat,
              contractId: d.kontrak.id,
              locationId: t.tingkat === "lokasi" ? t.locationId : null,
              userIdKawal: t.userIdKawal,
              namaKawal: nama,
              keputusan: "diterima",
              namaSebelum: t.sebelum,
              decidedById: actor.id,
            },
          });
        }
      },
      { timeout: 60_000 },
    );

    revalidatePath(`/paket/${d.paketId}`, "layout");
    revalidatePath("/lokasi", "layout");
    return {
      success: `${tulis.length} nama penanda tangan diisi dari Kawal. NIP dan coretan tanda tangan tidak diubah; semuanya tetap bisa diubah manual.`,
    };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: "Anda tidak punya izin untuk tindakan ini." };
    console.error("[kawal] isi penanda tangan dari Kawal gagal:", err);
    return { error: "Tindakan gagal. Coba lagi; bila berulang, laporkan ke admin." };
  }
}
