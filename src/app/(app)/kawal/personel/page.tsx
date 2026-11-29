import { redirect } from "next/navigation";

/** Usulan personel kini tab di `/kawal` (DECISIONS 810). Tautan lama tetap jalan. */
export default function KawalPersonelLama() {
  redirect("/kawal?tab=personel");
}
