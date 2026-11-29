import "server-only";
import { db } from "@/lib/db";
import type { PersonelKawal } from "./parser";
import type { KontrakPersonel, PasanganPersonel } from "./personel";

/**
 * Bacaan personel Kawal lawan penanda tangan MARLIN (DECISIONS 808/811). Hanya
 * MEMBACA snapshot Kawal terbaru per lokasi berpasangan dan penanda tangan
 * MARLIN; yang menulis aksi "Isi dari Kawal" (`personel-actions.ts`).
 */

const PILIH_PERSONEL = {
  kawalId: true,
  adaAdendum: true,
  ppkUserId: true,
  ppkNama: true,
  ppkJabatan: true,
  wakilSahUserId: true,
  wakilSahNama: true,
  wakilSahKeterangan: true,
  pengawasPusatUserId: true,
  pengawasPusatNama: true,
  pengawasPusatKeterangan: true,
  pengawasWilayahUserId: true,
  pengawasWilayahNama: true,
  pengawasWilayahKeterangan: true,
  pengawasUserId: true,
  pengawasNama: true,
  pengawasKeterangan: true,
  picWilayahUserId: true,
  picWilayahNama: true,
  picWilayahLabel: true,
  direkturUserId: true,
  direkturNama: true,
  pengawasanMentah: true,
  snapshot: { select: { capturedAt: true } },
} as const;

type BarisPersonel = {
  adaAdendum: boolean | null;
  ppkUserId: number | null;
  ppkNama: string | null;
  ppkJabatan: string | null;
  wakilSahUserId: number | null;
  wakilSahNama: string | null;
  wakilSahKeterangan: string | null;
  pengawasPusatUserId: number | null;
  pengawasPusatNama: string | null;
  pengawasPusatKeterangan: string | null;
  pengawasWilayahUserId: number | null;
  pengawasWilayahNama: string | null;
  pengawasWilayahKeterangan: string | null;
  pengawasUserId: number | null;
  pengawasNama: string | null;
  pengawasKeterangan: string | null;
  picWilayahUserId: number | null;
  picWilayahNama: string | null;
  picWilayahLabel: string | null;
  direkturUserId: number | null;
  direkturNama: string | null;
  pengawasanMentah: string | null;
};

/**
 * Personel dari satu baris snapshot. Snapshot sebelum 808 (`adaAdendum`
 * null – kolom yang selalu diisi sejak 808) BELUM memuat personel → `null`,
 * supaya "belum diambil" tidak terbaca "kosong di Kawal". Nomor WA tidak ada
 * di snapshot; untuk itu `KontakPengawasKawal`.
 */
export function personelDariSnapshot(b: BarisPersonel): PersonelKawal | null {
  if (b.adaAdendum === null) return null;
  return {
    ppk: { userId: b.ppkUserId, nama: b.ppkNama, keterangan: b.ppkJabatan },
    wakilSah: { userId: b.wakilSahUserId, nama: b.wakilSahNama, keterangan: b.wakilSahKeterangan },
    pengawasPusat: { userId: b.pengawasPusatUserId, nama: b.pengawasPusatNama, keterangan: b.pengawasPusatKeterangan, wa: null },
    pengawasWilayah: {
      userId: b.pengawasWilayahUserId,
      nama: b.pengawasWilayahNama,
      keterangan: b.pengawasWilayahKeterangan,
      wa: null,
    },
    pengawas: { userId: b.pengawasUserId, nama: b.pengawasNama, keterangan: b.pengawasKeterangan, wa: null },
    picWilayah: { userId: b.picWilayahUserId, nama: b.picWilayahNama, label: b.picWilayahLabel },
    direktur: { userId: b.direkturUserId, nama: b.direkturNama },
    pengawasanMentah: b.pengawasanMentah,
  };
}

/** Snapshot TERBARU per id Kawal, kolom personel saja. */
export async function personelKawalTerbaru(kawalIds: number[]) {
  if (kawalIds.length === 0) return new Map<number, { personel: PersonelKawal | null; snapshotAt: Date }>();
  const rows = await db.kawalLocationSnapshot.findMany({
    where: { kawalId: { in: kawalIds } },
    orderBy: { snapshot: { capturedAt: "desc" } },
    distinct: ["kawalId"],
    select: PILIH_PERSONEL,
  });
  return new Map(rows.map((r) => [r.kawalId, { personel: personelDariSnapshot(r), snapshotAt: r.snapshot.capturedAt }]));
}

/**
 * Penanda tangan MARLIN satu kontrak + personel Kawal tiap lokasi
 * berpasangannya – bahan `rencanaIsiPaket`. `null` = kontrak tidak ada di
 * organisasi ini.
 */
export async function dataPersonelKontrak(
  orgId: string,
  contractId: string,
): Promise<{ kontrak: KontrakPersonel; paketId: string; paketNama: string; pasangan: PasanganPersonel[]; snapshotAt: Date | null } | null> {
  const k = await db.contract.findFirst({
    where: { id: contractId, package: { orgId } },
    select: {
      id: true,
      ppkName: true,
      wakilSahName: true,
      supervisorName: true,
      coTeamLeaderName: true,
      teamLeaderName: true,
      package: {
        select: {
          id: true,
          name: true,
          locations: {
            select: {
              id: true,
              name: true,
              wakilSahName: true,
              supervisorName: true,
              coTeamLeaderName: true,
              kawalMap: { select: { kawalId: true, status: true } },
            },
            orderBy: { name: "asc" },
          },
        },
      },
    },
  });
  if (!k) return null;
  const berpasangan = k.package.locations.filter((l) => l.kawalMap && l.kawalMap.status !== "bukan_marlin");
  const personel = await personelKawalTerbaru(berpasangan.map((l) => l.kawalMap!.kawalId));
  let snapshotAt: Date | null = null;
  const pasangan: PasanganPersonel[] = k.package.locations.map((l) => {
    const d = l.kawalMap && l.kawalMap.status !== "bukan_marlin" ? personel.get(l.kawalMap.kawalId) : undefined;
    if (d && (!snapshotAt || d.snapshotAt > snapshotAt)) snapshotAt = d.snapshotAt;
    return {
      lokasi: { id: l.id, name: l.name, wakilSahName: l.wakilSahName, supervisorName: l.supervisorName, coTeamLeaderName: l.coTeamLeaderName },
      kawal: d?.personel ?? null,
    };
  });
  const { package: pkg, ...kontrak } = k;
  return { kontrak, paketId: pkg.id, paketNama: pkg.name, pasangan, snapshotAt };
}
