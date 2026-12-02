-- "Tidak ada material masuk hari ini" dinyatakan (DECISIONS 814): syarat kirim
-- laporan harian = material masuk diisi ATAU ini dicentang.
ALTER TABLE "daily_reports" ADD COLUMN IF NOT EXISTS "tanpa_material" BOOLEAN NOT NULL DEFAULT false;
