import { z } from "zod";

/**
 * Aturan NAMA penanda tangan dokumen KKP – SATU tempat untuk formulir kontrak,
 * penimpaan lokasi, dan usulan personel Kawal yang diterima (DECISIONS 808).
 * Usulan Kawal tidak boleh punya jalur tulis dengan aturan sendiri: nama yang
 * ditolak formulir juga ditolak di sana.
 *
 * Berkas biasa, bukan `"use server"`: berkas aksi server hanya boleh
 * mengekspor fungsi async (DECISIONS 572).
 */
export const NAMA_PENANDA_TANGAN_MAKS = 150;

export const namaPenandaTangan = z.string().trim().max(NAMA_PENANDA_TANGAN_MAKS);
