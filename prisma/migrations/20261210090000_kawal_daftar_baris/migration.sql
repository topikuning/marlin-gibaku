-- Daftar semua baris lokasi Kawal dari sinkron berhasil terakhir (DECISIONS 818).
-- Identitas saja (nama, wilayah, titik) – tanpa angka, kontrak, atau data
-- pribadi. Diganti seluruhnya tiap putaran; dipakai untuk memasangkan lokasi
-- MARLIN yang tidak dikenali pencocok otomatis.
CREATE TABLE IF NOT EXISTS "kawal_latest_rows" (
    "kawal_id" INTEGER NOT NULL,
    "nama_knmp" TEXT NOT NULL,
    "desa" TEXT,
    "kecamatan" TEXT,
    "kabupaten" TEXT NOT NULL,
    "provinsi" TEXT,
    "latitude" DECIMAL(10,7),
    "longitude" DECIMAL(10,7),
    "synced_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "kawal_latest_rows_pkey" PRIMARY KEY ("kawal_id")
);
