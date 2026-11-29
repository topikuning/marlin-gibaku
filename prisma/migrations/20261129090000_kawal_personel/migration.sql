-- PERSONEL, KONTRAK PENGAWAS, ADENDUM DARI KAWAL (DECISIONS 808). Additive saja.
-- Menambah kolom ke tabel append-only tidak mengubah baris lama (tidak memicu
-- trigger UPDATE); snapshot sebelum 808 berisi kosong = belum diambil.

ALTER TABLE "kawal_location_snapshots"
  ADD COLUMN IF NOT EXISTS "ada_adendum" BOOLEAN,
  ADD COLUMN IF NOT EXISTS "direktur_nama" TEXT,
  ADD COLUMN IF NOT EXISTS "direktur_user_id" INTEGER,
  ADD COLUMN IF NOT EXISTS "label_adendum" TEXT,
  ADD COLUMN IF NOT EXISTS "nilai_kontrak_pengawas" BIGINT,
  ADD COLUMN IF NOT EXISTS "no_kontrak_pengawas" TEXT,
  ADD COLUMN IF NOT EXISTS "pengawas_keterangan" TEXT,
  ADD COLUMN IF NOT EXISTS "pengawas_nama" TEXT,
  ADD COLUMN IF NOT EXISTS "pengawas_pusat_keterangan" TEXT,
  ADD COLUMN IF NOT EXISTS "pengawas_pusat_nama" TEXT,
  ADD COLUMN IF NOT EXISTS "pengawas_pusat_user_id" INTEGER,
  ADD COLUMN IF NOT EXISTS "pengawas_user_id" INTEGER,
  ADD COLUMN IF NOT EXISTS "pengawas_wilayah_keterangan" TEXT,
  ADD COLUMN IF NOT EXISTS "pengawas_wilayah_nama" TEXT,
  ADD COLUMN IF NOT EXISTS "pengawas_wilayah_user_id" INTEGER,
  ADD COLUMN IF NOT EXISTS "pengawasan_mentah" TEXT,
  ADD COLUMN IF NOT EXISTS "pic_wilayah_label" TEXT,
  ADD COLUMN IF NOT EXISTS "pic_wilayah_nama" TEXT,
  ADD COLUMN IF NOT EXISTS "pic_wilayah_user_id" INTEGER,
  ADD COLUMN IF NOT EXISTS "ppk_jabatan" TEXT,
  ADD COLUMN IF NOT EXISTS "ppk_nama" TEXT,
  ADD COLUMN IF NOT EXISTS "ppk_user_id" INTEGER,
  ADD COLUMN IF NOT EXISTS "tgl_adendum" DATE,
  ADD COLUMN IF NOT EXISTS "wakil_sah_keterangan" TEXT,
  ADD COLUMN IF NOT EXISTS "wakil_sah_nama" TEXT,
  ADD COLUMN IF NOT EXISTS "wakil_sah_user_id" INTEGER;

-- Kontak WA pengawas (TL, COTL, Pengawas Lapangan) – rujukan, diganti tiap sinkron.
CREATE TABLE IF NOT EXISTS "kontak_pengawas_kawal" (
    "id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "peran" TEXT NOT NULL,
    "kawal_id" INTEGER NOT NULL,
    "kawal_user_id" INTEGER,
    "nama" TEXT,
    "wa_number" TEXT,
    "keterangan" TEXT,
    "dilihat_terakhir" TIMESTAMPTZ NOT NULL,
    "snapshot_id" UUID,
    CONSTRAINT "kontak_pengawas_kawal_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "kontak_pengawas_kawal_location_id_peran_key" ON "kontak_pengawas_kawal"("location_id", "peran");
ALTER TABLE "kontak_pengawas_kawal" DROP CONSTRAINT IF EXISTS "kontak_pengawas_kawal_location_id_fkey";
ALTER TABLE "kontak_pengawas_kawal" ADD CONSTRAINT "kontak_pengawas_kawal_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Keputusan orang atas usulan personel – baris tidak pernah diubah.
CREATE TABLE IF NOT EXISTS "kawal_personel_keputusan" (
    "id" UUID NOT NULL,
    "peran" TEXT NOT NULL,
    "tingkat" TEXT NOT NULL,
    "contract_id" UUID,
    "location_id" UUID,
    "user_id_kawal" INTEGER,
    "nama_kawal" TEXT NOT NULL,
    "keputusan" TEXT NOT NULL,
    "nama_sebelum" TEXT,
    "decided_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "kawal_personel_keputusan_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "kawal_personel_keputusan_contract_id_peran_idx" ON "kawal_personel_keputusan"("contract_id", "peran");
CREATE INDEX IF NOT EXISTS "kawal_personel_keputusan_location_id_peran_idx" ON "kawal_personel_keputusan"("location_id", "peran");
ALTER TABLE "kawal_personel_keputusan" DROP CONSTRAINT IF EXISTS "kawal_personel_keputusan_contract_id_fkey";
ALTER TABLE "kawal_personel_keputusan" ADD CONSTRAINT "kawal_personel_keputusan_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "kawal_personel_keputusan" DROP CONSTRAINT IF EXISTS "kawal_personel_keputusan_location_id_fkey";
ALTER TABLE "kawal_personel_keputusan" ADD CONSTRAINT "kawal_personel_keputusan_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- UPDATE ditolak; DELETE dibiarkan supaya penghapusan lokasi/kontrak (cascade) tetap jalan.
DROP TRIGGER IF EXISTS kawal_personel_keputusan_tanpa_ubah ON "kawal_personel_keputusan";
CREATE TRIGGER kawal_personel_keputusan_tanpa_ubah
  BEFORE UPDATE ON "kawal_personel_keputusan"
  FOR EACH ROW EXECUTE FUNCTION marlin_forbid_mutation();
