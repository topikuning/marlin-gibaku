-- Kontrak KONSULTAN pengawas dibuang (DECISIONS 810, ketetapan user 2026-11-29:
-- "urusan apa kontrak konsultan dengan manajemen proyek pelaksana marlin!").
-- Parser tidak lagi membacanya; kolomnya ikut dihapus. Menghapus kolom tidak
-- memicu trigger baris append-only.
ALTER TABLE "kawal_location_snapshots" DROP COLUMN IF EXISTS "no_kontrak_pengawas";
ALTER TABLE "kawal_location_snapshots" DROP COLUMN IF EXISTS "nilai_kontrak_pengawas";
