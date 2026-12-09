"use client";

import Link from "next/link";
import type { ColDef, ICellRendererParams } from "ag-grid-community";
import { MarlinGrid } from "@/components/grid/marlin-grid";
import { StatusPill, type BadgeTone } from "@/components/ui";

/** Satu baris progres Kawal per paket (DECISIONS 817) – semua teks disusun di server. */
export type BarisKawalPaket = {
  paketId: string;
  paket: string;
  kawal: string;
  marlin: string;
  selisih: string;
  /** |selisih| untuk mengurutkan; -1 = tidak dinilai. */
  urutSelisih: number;
  label: string;
  tone: BadgeTone;
  /** "9 dari 12" atau "semua (12)". */
  lokasi: string;
  belumMulai: string;
  dataTertua: string;
  catatan: string;
};

function kolom(): ColDef<BarisKawalPaket>[] {
  return [
    {
      field: "paket",
      headerName: "Paket",
      pinned: "left",
      minWidth: 180,
      flex: 2,
      tooltipField: "paket",
      cellRenderer: (p: ICellRendererParams<BarisKawalPaket>) =>
        p.data ? (
          <Link
            href={`/paket/${p.data.paketId}`}
            prefetch={false}
            className="block truncate py-1.5 font-medium text-primary hover:underline"
          >
            {p.data.paket}
          </Link>
        ) : null,
    },
    {
      field: "kawal",
      headerName: "Kawal",
      headerTooltip: "Progres pengawas di Kawal, ditimbang nilai RAB aktif tiap lokasi",
      minWidth: 110,
      flex: 1,
      type: "numericColumn",
      tooltipField: "catatan",
    },
    {
      field: "marlin",
      headerName: "MARLIN",
      headerTooltip: "Progres MARLIN dari lokasi yang sama dengan angka Kawal, bobot yang sama",
      minWidth: 110,
      flex: 1,
      type: "numericColumn",
      tooltipField: "catatan",
    },
    {
      field: "urutSelisih",
      headerName: "Selisih",
      minWidth: 250,
      flex: 2,
      sort: "desc",
      cellRenderer: (p: ICellRendererParams<BarisKawalPaket>) =>
        p.data ? (
          <span className="flex items-center gap-2">
            <span className="tabular">{p.data.selisih}</span>
            {p.data.label ? <StatusPill tone={p.data.tone} label={p.data.label} /> : null}
          </span>
        ) : null,
      valueFormatter: (p) => (p.data ? `${p.data.selisih} ${p.data.label}`.trim() : ""),
    },
    { field: "lokasi", headerName: "Lokasi ikut", minWidth: 190, flex: 1, tooltipField: "catatan" },
    {
      field: "belumMulai",
      headerName: "Belum mulai",
      headerTooltip: "Lokasi yang menurut Kawal belum mulai – tetap ikut dihitung",
      minWidth: 120,
      flex: 1,
    },
    {
      field: "dataTertua",
      headerName: "Data Kawal paling lama",
      headerTooltip: "Angka Kawal yang paling lama tidak berubah di antara lokasi yang ikut",
      minWidth: 170,
      flex: 1,
    },
  ];
}

export function PerbandinganPaketGrid({ rows }: { rows: BarisKawalPaket[] }) {
  return (
    <MarlinGrid<BarisKawalPaket>
      rowData={rows}
      columnDefs={kolom()}
      getRowId={(d) => d.paketId}
      quickFilter
      csvExport
      pageSize={50}
      emptyText="Belum ada paket dengan lokasi yang bisa dibandingkan."
    />
  );
}
