import { redirect } from "next/navigation";

/** Halaman usulan personel sudah tidak ada (DECISIONS 811): penanda tangan diisi dari Kawal sekali klik di paket. */
export default function KawalPersonelLama() {
  redirect("/kawal");
}
