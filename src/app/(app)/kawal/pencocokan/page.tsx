import { redirect } from "next/navigation";

/** Pencocokan lokasi kini tab di `/kawal` (DECISIONS 810). Tautan lama tetap jalan. */
export default function KawalPencocokanLama() {
  redirect("/kawal?tab=pencocokan");
}
