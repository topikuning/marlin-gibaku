import "server-only";
import { db } from "@/lib/db";
import type { PersonelKawal } from "./parser";
import {
  bandingkanPersonel,
  tandaiDitolak,
  type KontrakPersonel,
  type PasanganPersonel,
  type Usulan,
} from "./personel";

/**
 * Bacaan usulan personel Kawal (DECISIONS 808). Hanya MEMBACA: snapshot
 * Kawal terbaru per lokasi berpasangan, penanda tangan MARLIN, dan keputusan
 * orang yang sudah diambil.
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

export type UsulanTampil = Usulan & {
  ditolak: boolean;
  paketId: string;
  paketNama: string;
  lokasi: { id: string; slug: string; nama: string } | null;
};

export type PaketUsulan = { paketId: string; paketNama: string; contractId: string; usulan: UsulanTampil[] };

/**
 * Usulan personel per paket berkontrak di organisasi ini. Kesepakatan tingkat
 * kontrak dihitung dari SEMUA lokasi berpasangan kontrak itu.
 */
export async function usulanPersonelKawal(
  orgId: string,
  opsi: { contractId?: string } = {},
): Promise<{ snapshotAt: Date | null; paket: PaketUsulan[] }> {
  const peta = await db.kawalLocationMap.findMany({
    where: {
      status: { in: ["otomatis", "dikonfirmasi"] },
      location: {
        package: { orgId, contract: opsi.contractId ? { id: opsi.contractId } : { isNot: null } },
      },
    },
    select: {
      kawalId: true,
      location: {
        select: {
          id: true,
          slug: true,
          name: true,
          wakilSahName: true,
          supervisorName: true,
          coTeamLeaderName: true,
          package: {
            select: {
              id: true,
              name: true,
              contract: {
                select: {
                  id: true,
                  ppkName: true,
                  wakilSahName: true,
                  supervisorName: true,
                  coTeamLeaderName: true,
                  teamLeaderName: true,
                },
              },
            },
          },
        },
      },
    },
  });
  const personel = await personelKawalTerbaru(peta.map((p) => p.kawalId));
  let snapshotAt: Date | null = null;

  type Kelompok = { paket: { id: string; name: string }; kontrak: KontrakPersonel; pasangan: PasanganPersonel[]; slug: Map<string, string> };
  const perKontrak = new Map<string, Kelompok>();
  for (const p of peta) {
    const l = p.location;
    const k = l?.package.contract;
    if (!l || !k) continue;
    const g: Kelompok = perKontrak.get(k.id) ?? { paket: l.package, kontrak: k, pasangan: [], slug: new Map() };
    const data = personel.get(p.kawalId);
    if (data && (!snapshotAt || data.snapshotAt > snapshotAt)) snapshotAt = data.snapshotAt;
    g.pasangan.push({
      lokasi: { id: l.id, name: l.name, wakilSahName: l.wakilSahName, supervisorName: l.supervisorName, coTeamLeaderName: l.coTeamLeaderName },
      kawal: data?.personel ?? null,
    });
    g.slug.set(l.id, l.slug);
    perKontrak.set(k.id, g);
  }

  const kontrakIds = [...perKontrak.keys()];
  const keputusan = kontrakIds.length
    ? await db.kawalPersonelKeputusan.findMany({
        where: { OR: [{ contractId: { in: kontrakIds } }, { location: { package: { contract: { id: { in: kontrakIds } } } } }] },
        select: { peran: true, contractId: true, locationId: true, userIdKawal: true, namaKawal: true, keputusan: true, createdAt: true },
      })
    : [];

  const paket: PaketUsulan[] = [];
  for (const [contractId, g] of perKontrak) {
    g.pasangan.sort((a, b) => a.lokasi.name.localeCompare(b.lokasi.name, "id"));
    const namaLokasi = new Map(g.pasangan.map((p) => [p.lokasi.id, p.lokasi.name]));
    const usulan = tandaiDitolak(bandingkanPersonel(g.kontrak, g.pasangan), keputusan).map((u) => ({
      ...u,
      paketId: g.paket.id,
      paketNama: g.paket.name,
      lokasi: u.locationId ? { id: u.locationId, slug: g.slug.get(u.locationId)!, nama: namaLokasi.get(u.locationId)! } : null,
    }));
    if (usulan.length) paket.push({ paketId: g.paket.id, paketNama: g.paket.name, contractId, usulan });
  }
  paket.sort((a, b) => a.paketNama.localeCompare(b.paketNama, "id"));
  return { snapshotAt, paket };
}
