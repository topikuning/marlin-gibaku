"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditIn } from "@/lib/audit";
import { ForbiddenError, requestIp, requireCapability } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { namaPenandaTangan } from "@/lib/package/skema-penanda-tangan";
import { kunciNama } from "./parser";
import { PETA_PERAN_KAWAL, rencanaIsiPaket, type PeranKawal } from "./personel";
import { dataPersonelKontrak } from "./personel-data";

/**
 * "ISI DARI KAWAL" – SATU KLIK PER PAKET (DECISIONS 811).
 *
 * Menulis penanda tangan MARLIN menurut personel Kawal: seragam di semua lokasi
 * → kontrak; tidak seragam → per lokasi (`rencanaIsiPaket`). Pintunya sama
 * dengan formulir penanda tangan kontrak (`contract.manage`), nama lolos aturan
 * yang sama (`namaPenandaTangan`), dan semuanya tetap bisa diubah manual
 * sesudahnya. Sinkron Kawal tidak pernah menulis penanda tangan.
 *
 * Orang berganti → coretan tanda tangan dan NIP orang sebelumnya dilepas
 * (aturan blok 409). NIP tidak ada di data Kawal yang ditarik.
 */

export type IsiKawalState = { error?: string; success?: string; peringatan?: string } | undefined;

/** Medan per peran: nama, coretan, NIP (bila ada) – di kontrak dan di lokasi. */
const MEDAN: Record<
  PeranKawal,
  { kontrak: { nama: string; ttd: string; nip?: string }; lokasi: { nama: string; ttd: string; nip?: string } | null }
> = {
  ppk: { kontrak: { nama: "ppkName", ttd: "ppkTtdKey", nip: "ppkNip" }, lokasi: null },
  wakil_sah: {
    kontrak: { nama: "wakilSahName", ttd: "wakilSahTtdKey", nip: "wakilSahNip" },
    lokasi: { nama: "wakilSahName", ttd: "wakilSahTtdKey", nip: "wakilSahNip" },
  },
  team_leader: { kontrak: { nama: "teamLeaderName", ttd: "teamLeaderTtdKey" }, lokasi: null },
  co_team_leader: {
    kontrak: { nama: "coTeamLeaderName", ttd: "coTeamLeaderTtdKey" },
    lokasi: { nama: "coTeamLeaderName", ttd: "coTeamLeaderTtdKey" },
  },
  pengawas_lapangan: {
    kontrak: { nama: "supervisorName", ttd: "supervisorTtdKey" },
    lokasi: { nama: "supervisorName", ttd: "supervisorTtdKey" },
  },
};

type Baris = Record<string, string | null>;

/** Data baru untuk satu blok: nama + lepas coretan/NIP bila orangnya berganti. */
function blokBaru(lama: Baris, m: { nama: string; ttd: string; nip?: string }, nama: string | null) {
  const ganti = kunciNama(lama[m.nama]) !== kunciNama(nama);
  const ttd = ganti && lama[m.ttd] != null;
  const nip = ganti && !!m.nip && !!lama[m.nip]?.trim();
  return {
    data: { [m.nama]: nama, ...(ttd ? { [m.ttd]: null } : {}), ...(nip ? { [m.nip!]: null } : {}) },
    ttd,
    nip,
  };
}

export async function isiPenandaTanganDariKawalAction(_prev: IsiKawalState, formData: FormData): Promise<IsiKawalState> {
  try {
    const p = z.object({ contractId: z.uuid() }).safeParse({ contractId: formData.get("contractId") });
    if (!p.success) return { error: "Isian tidak dikenali. Muat ulang halaman, lalu coba lagi." };
    const actor = await requireCapability("contract.manage");
    const d = await dataPersonelKontrak(actor.orgId, p.data.contractId);
    if (!d) return { error: "Kontrak tidak ditemukan." };
    if (!d.pasangan.some((x) => x.kawal)) {
      return { error: "Belum ada data personel Kawal untuk lokasi paket ini. Pasangkan lokasinya dan sinkron Kawal dulu." };
    }
    const rencana = rencanaIsiPaket(d.kontrak, d.pasangan);
    const tidakSeragam = rencana.tidakSeragam.map(
      (t) =>
        `${PETA_PERAN_KAWAL[t.peran].label} tidak diisi karena Kawal menyebut orang berbeda: ` +
        t.sebaran.map((s) => `${s.nama} (${s.lokasi.join(", ")})`).join("; ") +
        ".",
    );
    const tulis = rencana.tulis.filter((t) => namaPenandaTangan.safeParse(t.nama).success);
    const terlaluPanjang = rencana.tulis.length - tulis.length;
    if (tulis.length === 0) {
      return {
        success: "Penanda tangan paket ini sudah sesuai Kawal.",
        ...(tidakSeragam.length ? { peringatan: tidakSeragam.join(" ") } : {}),
      };
    }

    const ip = await requestIp();
    const lokasiIds = d.pasangan.map((x) => x.lokasi.id);
    let jumlah = 0;
    let ttdLepas = 0;
    let nipLepas = 0;
    await db.$transaction(
      async (tx) => {
        for (const t of tulis) {
          const nama = namaPenandaTangan.parse(t.nama);
          const m = MEDAN[t.peran];
          if (t.tingkat === "kontrak") {
            const lama = (await tx.contract.findUniqueOrThrow({ where: { id: d.kontrak.id } })) as unknown as Baris;
            const b = blokBaru(lama, m.kontrak, nama);
            await tx.contract.update({ where: { id: d.kontrak.id }, data: b.data });
            ttdLepas += b.ttd ? 1 : 0;
            nipLepas += b.nip ? 1 : 0;
            jumlah++;
            // Penimpaan lokasi yang menyebut orang LAIN dikosongkan, beserta coretan/NIP-nya.
            for (const locationId of t.kosongkanLokasi) {
              if (!m.lokasi || !lokasiIds.includes(locationId)) continue;
              const ll = (await tx.location.findUniqueOrThrow({ where: { id: locationId } })) as unknown as Baris;
              const bl = blokBaru(ll, m.lokasi, null);
              await tx.location.update({
                where: { id: locationId },
                data: { ...bl.data, [m.lokasi.ttd]: null, ...(m.lokasi.nip ? { [m.lokasi.nip]: null } : {}) },
              });
              ttdLepas += ll[m.lokasi.ttd] != null ? 1 : 0;
              nipLepas += m.lokasi.nip && ll[m.lokasi.nip]?.trim() ? 1 : 0;
            }
            await auditIn(
              tx,
              actor.id,
              "kawal.personel_isi",
              "contract",
              d.kontrak.id,
              { peran: t.peran, sebelum: lama[m.kontrak.nama], sesudah: nama, userIdKawal: t.userIdKawal, lokasiDikosongkan: t.kosongkanLokasi },
              ip,
            );
          } else {
            if (!m.lokasi || !lokasiIds.includes(t.locationId)) continue;
            const lama = (await tx.location.findUniqueOrThrow({ where: { id: t.locationId } })) as unknown as Baris;
            const b = blokBaru(lama, m.lokasi, nama);
            await tx.location.update({ where: { id: t.locationId }, data: b.data });
            ttdLepas += b.ttd ? 1 : 0;
            nipLepas += b.nip ? 1 : 0;
            jumlah++;
            await auditIn(
              tx,
              actor.id,
              "kawal.personel_isi",
              "location",
              t.locationId,
              { peran: t.peran, sebelum: lama[m.lokasi.nama], sesudah: nama, userIdKawal: t.userIdKawal },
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
              decidedById: actor.id,
            },
          });
        }
      },
      { timeout: 60_000 },
    );

    revalidatePath(`/paket/${d.paketId}`, "layout");
    revalidatePath("/lokasi", "layout");
    const peringatan = [
      ttdLepas || nipLepas
        ? `${[ttdLepas ? `${ttdLepas} coretan tanda tangan` : null, nipLepas ? `${nipLepas} NIP` : null].filter(Boolean).join(" dan ")} milik orang sebelumnya dilepas – isi lagi untuk orang yang baru.`
        : null,
      terlaluPanjang ? `${terlaluPanjang} nama dari Kawal terlalu panjang untuk blok tanda tangan – isi manual.` : null,
      ...tidakSeragam,
    ].filter((x): x is string => !!x);
    return {
      success: `${jumlah} penanda tangan diisi dari Kawal. Masih bisa diubah manual di formulir penanda tangan.`,
      ...(peringatan.length ? { peringatan: peringatan.join(" ") } : {}),
    };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: "Anda tidak punya izin untuk tindakan ini." };
    console.error("[kawal] isi penanda tangan dari Kawal gagal:", err);
    return { error: "Tindakan gagal. Coba lagi; bila berulang, laporkan ke admin." };
  }
}
