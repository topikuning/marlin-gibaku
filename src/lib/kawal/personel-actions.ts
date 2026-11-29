"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditIn } from "@/lib/audit";
import {
  ForbiddenError,
  hasLocationAccess,
  requestIp,
  requireCapability,
  requireLocationAccess,
} from "@/lib/auth/session";
import { db } from "@/lib/db";
import { namaPenandaTangan } from "@/lib/package/skema-penanda-tangan";
import { kunciNama } from "./parser";
import { kunciOrang, PERAN_KAWAL, perluTindakan, PETA_PERAN_KAWAL, type PeranKawal } from "./personel";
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
  revalidatePath("/kawal");
  revalidatePath(`/paket/${u.paketId}`, "layout");
  if (u.lokasi) revalidatePath(`/lokasi/${u.lokasi.slug}`, "layout");
}

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
type Aktor = { id: string; orgId: string };
type HasilTulis = { nama: string; ttdDilepas: boolean; nipLama: boolean; nipKosong: boolean };

/**
 * Tulis SATU usulan ke penanda tangan MARLIN + catat keputusan + audit, di
 * dalam transaksi pemanggil. Dipakai "Terima" dan "Terima semua" – satu jalur
 * tulis. `null` = nama Kawal tidak lolos aturan nama penanda tangan.
 */
async function terapkanUsulan(tx: Tx, actor: Aktor, u: UsulanTampil, ip: string | null | undefined): Promise<HasilTulis | null> {
  const nama = namaPenandaTangan.safeParse(u.nilaiKawal);
  if (!nama.success || !nama.data) return null;
  const baru = nama.data;
  let sebelum: string | null;
  let ttdDilepas = false;
  let nipLama = false;
  let nipKosong = false;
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
      nipKosong = !nipLama;
    }
    await tx.location.update({
      where: { id: u.locationId! },
      data: { [medan.nama]: baru, ...(ttdDilepas ? { [medan.ttd]: null } : {}) },
    });
  }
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
  return { nama: baru, ttdDilepas, nipLama, nipKosong };
}

export async function terimaUsulanPersonelAction(_prev: PersonelAksiState, formData: FormData): Promise<PersonelAksiState> {
  try {
    const s = await siapkan(formData);
    if ("error" in s) return { error: s.error };
    const { actor, u } = s;
    if (!perluTindakan(u)) return { error: BASI };
    const ip = await requestIp();
    const hasil = await db.$transaction((tx) => terapkanUsulan(tx, actor, u, ip));
    if (!hasil) {
      return { error: "Nama dari Kawal terlalu panjang untuk blok tanda tangan. Isi manual di formulir penanda tangan." };
    }
    const peringatan: string[] = [];
    if (hasil.ttdDilepas) peringatan.push("Coretan tanda tangan lama dilepas karena orangnya berganti – unggah coretan orang ini.");
    if (hasil.nipLama) peringatan.push("NIP lama mungkin milik orang sebelumnya – periksa di formulir penanda tangan.");
    if (hasil.nipKosong) peringatan.push("NIP Wakil Sah untuk nama ini belum ada – isi di halaman lokasi bila perlu.");
    segarkan(u);
    return {
      success: `${PETA_PERAN_KAWAL[u.peran].label}${u.lokasi ? ` ${u.lokasi.nama}` : ""} sekarang ${hasil.nama}, sesuai Kawal.`,
      ...(peringatan.length ? { peringatan: peringatan.join(" ") } : {}),
    };
  } catch (err) {
    return galat(err);
  }
}

/**
 * "Terima semua" satu paket: semua usulan yang BEDA atau BELUM DIISI dan belum
 * ditolak, sekali klik (yang diklik orang setelah melihat daftarnya). Yang
 * tidak seragam tidak pernah ikut; lokasi yang tidak boleh diakses dilewati dan
 * disebut jumlahnya. Satu transaksi: semua masuk, atau tidak ada.
 */
export async function terimaSemuaPersonelAction(_prev: PersonelAksiState, formData: FormData): Promise<PersonelAksiState> {
  try {
    const p = z.object({ contractId: z.uuid() }).safeParse({ contractId: formData.get("contractId") });
    if (!p.success) return { error: "Isian tidak dikenali. Muat ulang halaman, lalu coba lagi." };
    const actor = await requireCapability("kawal.manage");
    const data = await usulanPersonelKawal(actor.orgId, { contractId: p.data.contractId });
    const semua = data.paket.flatMap((x) => x.usulan).filter(perluTindakan);
    const boleh: UsulanTampil[] = [];
    let tanpaAkses = 0;
    for (const u of semua) {
      if (u.locationId && !(await hasLocationAccess(actor, u.locationId))) tanpaAkses++;
      else boleh.push(u);
    }
    if (boleh.length === 0) {
      return {
        success: "Tidak ada usulan yang perlu diisi di paket ini.",
        ...(tanpaAkses ? { peringatan: `${tanpaAkses} usulan dilewati: Anda tanpa akses ke lokasinya.` } : {}),
      };
    }
    const ip = await requestIp();
    const hasil = await db.$transaction(
      async (tx) => {
        const out: (HasilTulis | null)[] = [];
        for (const u of boleh) out.push(await terapkanUsulan(tx, actor, u, ip));
        return out;
      },
      { timeout: 60_000 },
    );
    const masuk = hasil.filter((h): h is HasilTulis => h !== null);
    const peringatan: string[] = [];
    const ttd = masuk.filter((h) => h.ttdDilepas).length;
    const nip = masuk.filter((h) => h.nipLama).length;
    const tolak = hasil.length - masuk.length;
    if (ttd) peringatan.push(`${ttd} coretan tanda tangan lama dilepas karena orangnya berganti.`);
    if (nip) peringatan.push(`${nip} NIP lama mungkin milik orang sebelumnya – periksa.`);
    if (tolak) peringatan.push(`${tolak} nama terlalu panjang untuk blok tanda tangan – isi manual.`);
    if (tanpaAkses) peringatan.push(`${tanpaAkses} usulan dilewati: Anda tanpa akses ke lokasinya.`);
    for (const u of boleh) segarkan(u);
    return {
      success: `${masuk.length} penanda tangan di ${boleh[0]!.paketNama} diisi sesuai Kawal.`,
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
