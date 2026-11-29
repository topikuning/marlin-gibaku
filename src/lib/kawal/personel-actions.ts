"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditIn } from "@/lib/audit";
import { ForbiddenError, requestIp, requireCapability, requireLocationAccess } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { namaPenandaTangan } from "@/lib/package/skema-penanda-tangan";
import { kunciNama } from "./parser";
import { kunciOrang, PERAN_KAWAL, PETA_PERAN_KAWAL, type PeranKawal } from "./personel";
import { usulanPersonelKawal, type UsulanTampil } from "./personel-data";

/**
 * TERIMA / TOLAK USULAN PERSONEL DARI KAWAL (DECISIONS 808).
 *
 * SATU-SATUNYA jalur yang menulis nama dari Kawal ke penanda tangan MARLIN,
 * dan hanya lewat klik orang. Usulannya dihitung ULANG di server dari snapshot
 * terbaru – nama yang dikirim layar hanya dipakai memastikan yang diklik
 * masih usulan yang sama, tidak pernah ditulis apa adanya.
 *
 * Nama diperiksa dengan aturan yang sama dengan formulir kontrak & lokasi
 * (`namaPenandaTangan`). Bila nama berubah, coretan tanda tangan di tempat yang
 * ditulis DILEPAS: aturan blok penanda tangan (DECISIONS 409) – coretan satu
 * orang tidak pernah tercetak di bawah nama orang lain. NIP tidak pernah
 * diisi dari Kawal (API tidak menyediakannya).
 */

export type PersonelAksiState = { error?: string; success?: string; peringatan?: string } | undefined;

const skema = z.object({
  peran: z.enum(PERAN_KAWAL as [PeranKawal, ...PeranKawal[]]),
  contractId: z.uuid(),
  locationId: z.uuid().optional(),
  userIdKawal: z.coerce.number().int().positive().optional(),
  namaKawal: z.string().trim().min(1).max(400),
});

function galat(err: unknown): PersonelAksiState {
  if (err instanceof ForbiddenError) return { error: "Anda tidak punya izin untuk tindakan ini." };
  console.error("[kawal] aksi personel gagal:", err);
  return { error: "Tindakan gagal. Coba lagi; bila berulang, laporkan ke admin." };
}

const BASI = "Usulan ini sudah berubah atau tidak berlaku lagi. Muat ulang halaman.";

/** Auth + usulan yang dihitung ulang di server, atau pesan galat. */
async function siapkan(formData: FormData) {
  const p = skema.safeParse({
    peran: formData.get("peran"),
    contractId: formData.get("contractId"),
    locationId: formData.get("locationId") || undefined,
    userIdKawal: formData.get("userIdKawal") || undefined,
    namaKawal: formData.get("namaKawal"),
  });
  if (!p.success) return { error: "Isian tidak dikenali. Muat ulang halaman, lalu coba lagi." } as const;
  const d = p.data;
  const actor = await requireCapability("kawal.manage");
  const tingkat = PETA_PERAN_KAWAL[d.peran].tingkat;
  if (tingkat === "lokasi") {
    if (!d.locationId) return { error: "Isian tidak dikenali. Muat ulang halaman, lalu coba lagi." } as const;
    await requireLocationAccess(actor, d.locationId);
  }
  const data = await usulanPersonelKawal(actor.orgId, { contractId: d.contractId });
  const u = data.paket
    .flatMap((x) => x.usulan)
    .find((x) => x.peran === d.peran && x.locationId === (tingkat === "lokasi" ? d.locationId : null));
  if (!u || !u.nilaiKawal) return { error: BASI } as const;
  // Yang diklik harus orang Kawal yang SAMA dengan usulan saat ini.
  if (kunciOrang({ userId: u.userIdKawal, nama: u.nilaiKawal }) !== kunciOrang({ userId: d.userIdKawal ?? null, nama: d.namaKawal }))
    return { error: BASI } as const;
  return { actor, u, d } as const;
}

function segarkan(u: UsulanTampil) {
  revalidatePath("/kawal/pencocokan");
  revalidatePath(`/paket/${u.paketId}`, "layout");
  if (u.lokasi) revalidatePath(`/lokasi/${u.lokasi.slug}`, "layout");
}

export async function terimaUsulanPersonelAction(_prev: PersonelAksiState, formData: FormData): Promise<PersonelAksiState> {
  try {
    const s = await siapkan(formData);
    if ("error" in s) return { error: s.error };
    const { actor, u } = s;
    if (u.ditolak || (u.status !== "beda" && u.status !== "marlin_kosong")) return { error: BASI };
    const nama = namaPenandaTangan.safeParse(u.nilaiKawal);
    if (!nama.success || !nama.data) {
      return { error: "Nama dari Kawal terlalu panjang untuk blok tanda tangan. Isi manual di formulir penanda tangan." };
    }
    const baru = nama.data;
    const label = PETA_PERAN_KAWAL[u.peran].label;
    const ip = await requestIp();
    const peringatan: string[] = [];

    await db.$transaction(async (tx) => {
      let sebelum: string | null;
      let ttdDilepas = false;
      let nipLama = false;
      if (u.tingkat === "kontrak") {
        const k = await tx.contract.findFirstOrThrow({
          where: { id: u.contractId, package: { orgId: actor.orgId } },
          select: { ppkName: true, ppkNip: true, ppkTtdKey: true, teamLeaderName: true, teamLeaderTtdKey: true },
        });
        if (u.peran === "ppk") {
          sebelum = k.ppkName;
          ttdDilepas = k.ppkTtdKey !== null && kunciNama(k.ppkName) !== kunciNama(baru);
          nipLama = !!k.ppkNip?.trim();
          await tx.contract.update({ where: { id: u.contractId }, data: { ppkName: baru, ...(ttdDilepas ? { ppkTtdKey: null } : {}) } });
        } else {
          sebelum = k.teamLeaderName;
          ttdDilepas = k.teamLeaderTtdKey !== null && kunciNama(k.teamLeaderName) !== kunciNama(baru);
          await tx.contract.update({
            where: { id: u.contractId },
            data: { teamLeaderName: baru, ...(ttdDilepas ? { teamLeaderTtdKey: null } : {}) },
          });
        }
      } else {
        const l = await tx.location.findFirstOrThrow({
          where: { id: u.locationId!, package: { orgId: actor.orgId } },
          select: {
            wakilSahName: true,
            wakilSahNip: true,
            wakilSahTtdKey: true,
            supervisorName: true,
            supervisorTtdKey: true,
            coTeamLeaderName: true,
            coTeamLeaderTtdKey: true,
          },
        });
        // Nama penentu blok (DECISIONS 409): coretan yang tersimpan di lokasi ini
        // milik nama LOKASI sebelumnya – bila orangnya lain, dilepas.
        const medan =
          u.peran === "wakil_sah"
            ? { nama: "wakilSahName", ttd: "wakilSahTtdKey", lama: l.wakilSahName, ttdLama: l.wakilSahTtdKey }
            : u.peran === "co_team_leader"
              ? { nama: "coTeamLeaderName", ttd: "coTeamLeaderTtdKey", lama: l.coTeamLeaderName, ttdLama: l.coTeamLeaderTtdKey }
              : { nama: "supervisorName", ttd: "supervisorTtdKey", lama: l.supervisorName, ttdLama: l.supervisorTtdKey };
        sebelum = u.nilaiMarlin;
        ttdDilepas = medan.ttdLama !== null && kunciNama(medan.lama) !== kunciNama(baru);
        if (u.peran === "wakil_sah") {
          nipLama = !!l.wakilSahNip?.trim();
          if (!nipLama) peringatan.push("NIP Wakil Sah untuk nama ini belum ada – isi di halaman lokasi bila perlu.");
        }
        await tx.location.update({
          where: { id: u.locationId! },
          data: { [medan.nama]: baru, ...(ttdDilepas ? { [medan.ttd]: null } : {}) },
        });
      }
      if (nipLama) peringatan.unshift("NIP lama mungkin milik orang sebelumnya – periksa di formulir penanda tangan.");
      if (ttdDilepas) peringatan.unshift("Coretan tanda tangan lama dilepas karena orangnya berganti – unggah coretan orang ini.");
      await tx.kawalPersonelKeputusan.create({
        data: {
          peran: u.peran,
          tingkat: u.tingkat,
          contractId: u.contractId,
          locationId: u.locationId,
          userIdKawal: u.userIdKawal,
          namaKawal: u.nilaiKawal!,
          keputusan: "diterima",
          namaSebelum: sebelum,
          decidedById: actor.id,
        },
      });
      await auditIn(
        tx,
        actor.id,
        "kawal.personel_diterima",
        u.tingkat === "kontrak" ? "contract" : "location",
        u.tingkat === "kontrak" ? u.contractId : u.locationId,
        { peran: u.peran, sebelum, sesudah: baru, userIdKawal: u.userIdKawal, ttdDilepas, nipLama },
        ip,
      );
    });
    segarkan(u);
    return {
      success: `${label}${u.lokasi ? ` ${u.lokasi.nama}` : ""} sekarang ${baru}, sesuai Kawal.`,
      ...(peringatan.length ? { peringatan: peringatan.join(" ") } : {}),
    };
  } catch (err) {
    return galat(err);
  }
}

export async function tolakUsulanPersonelAction(_prev: PersonelAksiState, formData: FormData): Promise<PersonelAksiState> {
  try {
    const s = await siapkan(formData);
    if ("error" in s) return { error: s.error };
    const { actor, u } = s;
    if (u.ditolak) return { success: "Usulan ini sudah ditolak sebelumnya." };
    const ip = await requestIp();
    await db.$transaction(async (tx) => {
      await tx.kawalPersonelKeputusan.create({
        data: {
          peran: u.peran,
          tingkat: u.tingkat,
          contractId: u.contractId,
          locationId: u.locationId,
          userIdKawal: u.userIdKawal,
          namaKawal: u.nilaiKawal!,
          keputusan: "ditolak",
          namaSebelum: u.nilaiMarlin,
          decidedById: actor.id,
        },
      });
      await auditIn(
        tx,
        actor.id,
        "kawal.personel_ditolak",
        u.tingkat === "kontrak" ? "contract" : "location",
        u.tingkat === "kontrak" ? u.contractId : u.locationId,
        { peran: u.peran, nilaiMarlin: u.nilaiMarlin, namaKawal: u.nilaiKawal, userIdKawal: u.userIdKawal },
        ip,
      );
    });
    segarkan(u);
    return {
      success: `Usulan ${PETA_PERAN_KAWAL[u.peran].label} "${u.nilaiKawal}" ditolak. Tidak akan diusulkan lagi kecuali orangnya berganti di Kawal.`,
    };
  } catch (err) {
    return galat(err);
  }
}
