import { NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/authz";
import { susunZipFotoTerakhir } from "@/lib/foto-zip/susun";
import { JUMLAH_FOTO_TERAKHIR } from "@/lib/foto-zip/murni";
import { kepalaDisposisi, namaUnduhan } from "@/lib/penyimpanan/nama-unduhan";

export const dynamic = "force-dynamic";

/**
 * Unduh ZIP 10 foto terakhir tiap lokasi satu paket, satu folder per lokasi
 * (DECISIONS 823). Izinnya sama dengan galeri Foto Lapangan (`location.view`)
 * + melihat paket; lokasi dibatasi penugasan pengguna.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const tolak = (error: string, status: number) => NextResponse.json({ error }, { status });
  if (!z.uuid().safeParse(id).success) return tolak("Paket tidak ditemukan.", 404);
  const user = await getCurrentUser();
  if (user?.mustChangePassword) return tolak("Ganti password terlebih dahulu.", 403);
  if (!user) return tolak("Anda belum masuk. Silakan masuk dulu.", 401);
  if (!can(user.role, "location.view") || !can(user.role, "package.view")) {
    return tolak("Tidak punya izin melihat foto paket ini.", 403);
  }

  const r = await susunZipFotoTerakhir(id, user);
  if (!r.ok) return tolak(r.error, r.status);
  await audit(user.id, "photo.unduh_zip_terakhir", "package", id, {
    lokasi: r.lokasi,
    foto: r.foto,
    terlewat: r.terlewat || undefined,
  });
  const mime = "application/zip";
  return new NextResponse(new Uint8Array(r.buffer), {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": kepalaDisposisi(namaUnduhan(`${JUMLAH_FOTO_TERAKHIR} foto terakhir per lokasi – ${r.paket}`, mime), mime),
      "Cache-Control": "private, no-store",
    },
  });
}
