# DECISIONS.md

Decision log · **append-only**. Setiap keputusan design/arsitektur/produk
yang di-lock, catat di sini dengan konteks + alasan + alternatif yang di-reject.

Format:
```
## DDD · YYYY-MM-DD · Keputusan Singkat

**Konteks**: kenapa harus mutuskan
**Keputusan**: apa yang dipilih
**Alternatif direject**: apa saja
**Konsekuensi**: side effect
**Bisa di-revisit**: kapan boleh review ulang
```

DDD = decision ID sequential.

## Penomoran: PENULIS TIDAK MEMILIH NOMOR

Tulis judulnya begini, tanpa nomor:

```
## (baru) · Judul keputusan (YYYY-MM-DD)
```

Nomornya diberikan **pemeriksa terakhir saat merge ke `dev`**, mengikuti urutan
masuk. Alasannya kejadian nyata 2026-08-29: dua agen bekerja bersamaan, keduanya
menambah entri, keduanya memilih 473 dan 474. Git tidak mengeluh — bagi git itu
cuma konflik teks biasa — dan yang tersisa dua keputusan berbeda bernomor sama,
sementara 21 komentar kode menunjuk "DECISIONS 473" tanpa cara tahu yang mana.
Cabang yang sama bahkan sudah pernah digeser sekali (470/471 → 473/474) lalu
tertabrak lagi.

Selama nomor dipilih penulis, tabrakan itu berulang tiap kali dua orang menulis
di hari yang sama. Diberikan saat merge, ia mustahil.

Dijaga `tests/unit/decisions-nomor.test.ts`: nomor tidak boleh kembar, urutannya
tidak boleh mundur, dan tidak boleh ada `(baru)` yang lolos merge.

Penjaga `(baru)` itu HANYA menggigit di `dev`/`main`. Di cabang penulis, `(baru)`
justru bentuk yang benar, jadi yang diperiksa di sana bentuk judulnya. Versi
pertamanya menolak `(baru)` di mana saja, dan itu membuat aturan ini melawan
gerbangnya sendiri: penulis disuruh menulis `(baru)`, lalu setiap PR yang
menambah keputusan otomatis merah. Terbukti pada dua cabang pertama sesudah
aturannya berlaku — yang satu menyiasati dengan memilih nomor sendiri, persis
yang hendak dicegah.

**Merujuk keputusan dari kode**: tulis nomornya SESUDAH ia diberikan. Kalau
komentarmu perlu menunjuk keputusan yang masih `(baru)`, sebut judulnya; nomornya
ditambahkan pemeriksa terakhir bersama penomorannya.

**Sejak 2026-10-17 hanya satu agen yang menulis, langsung ke `dev`** (DECISIONS 688):
tabrakan yang dicegah aturan di atas tidak terjadi lagi, jadi nomor diberikan penulis
saat menulis – nomor tertinggi di `origin/dev` + 1, entri dan baris indeksnya dalam
commit yang sama. `(baru)` tetap sah di cabang selain `dev`/`main`, dan penjaganya tidak
berubah.

---

## Berkasnya dipecah: INDEKS di sini, ISI di `docs/decisions/`

Berkas ini tadinya memuat seluruh entri dan tumbuh jadi **1,5 MB / 566 entri**.
Instruksi di `CLAUDE.md` menyuruh tiap agen membacanya lebih dulu — dan menuruti
itu berarti menghabiskan ±425 ribu token sebelum satu baris kode pun dikerjakan.
Log yang terlalu mahal untuk dibaca berhenti menjadi log; ia jadi beban yang
dilewati diam-diam, dan keputusan yang tidak pernah dibaca sama saja dengan
keputusan yang tidak pernah ditulis.

Sekarang: **indeks ini** (judul + tanggal, ±60 KB) yang dibaca lebih dulu, dan
arsip per seratus nomor di `docs/decisions/` hanya dibuka kalau nomornya sudah
diketahui. Tidak satu pun keputusan dibuang — 563 entri pindah utuh, judul dan
urutannya dibuktikan sama.

### Menambah keputusan baru

1. Tulis entrinya di **arsip nomor tertinggi** (`docs/decisions/801-900.md`),
   judulnya `## (baru) · Judul (YYYY-MM-DD)` — tetap **tanpa memilih nomor**.
2. Pemeriksa terakhir memberi nomornya saat merge, lalu menambahkan **satu
   baris** ke tabel di bawah.
3. Nomor melewati kelipatan seratus ⇒ arsip baru (`801-900.md`), dan bagian
   barunya ditambahkan di indeks ini.

Dijaga `tests/unit/decisions-nomor.test.ts`: nomor unik, urutannya tidak mundur,
tidak ada `(baru)` yang lolos merge, **dan setiap entri di arsip punya barisnya
di indeks ini** — indeks yang ketinggalan sama menyesatkannya dengan entri yang
hilang.

---

## Indeks keputusan (terbaru di atas)

### [801-900](./decisions/801-900.md)

| # | Tanggal | Keputusan |
|---|---|---|
| 831 | 2027-01-02 | Galat yang ditelan diam-diam, empat tempat: unduhan WhatsApp menyebut API key ditolak/tak terbaca, bukan "kedaluwarsa"; hak akses yang gagal dimuat sejak awal menolak permintaan bersesi (webhook 503), bukan jatuh ke bawaan; layar Sistem tidak menampilkan matriks bawaan saat gagal dibaca; estimasi harga paket mencatat lokasi yang gagal |
| 830 | 2027-01-01 | Kunci item baru template adendum membawa nomor revisi sumber (`XIII#4#+r6.5`): item yang dicabut adendum lama tidak bisa dihidupkan kembali oleh item baru bernomor sama beserta progresnya; deterministik per berkas, kunci lama tetap sah. Menutup `ADD-KUNCI-RIWAYAT` |
| 829 | 2027-01-01 | Template adendum: item baru tidak lagi meminjam identitas item adendum lama bernomor sama (Kemadang rev6 ditolak "identitas kembar XIII#4#+5"), dan tidak mewarisi identitas item yang di-HAPUS; semua identitas di berkas dibaca dulu. Salinan tanpa kolom identitas (uraian + harga sama, induk sama) tetap ditolak dengan nomor baris. Sisa: identitas item yang dicabut di revisi lebih lama → OPEN_ISSUES `ADD-KUNCI-RIWAYAT` |
| 828 | 2026-12-31 | Dua bug dari 826 (hasil review): dokumen `.html` asli dari tautan S3 bertanda tangan tidak lagi ditolak sebagai "bukan API WAHA" (pemeriksaan halaman web hanya untuk server WAHA sendiri); `getGroupInfo` membaca 404 dari kode status, bukan teks pesan yang kini memuat alamat server (port 4040 dulu terbaca "grup tidak ditemukan") |
| 827 | 2027-01-01 | Produksi pindah dari Railway ke server sendiri, rilis lewat image `main` |
| 826 | 2026-12-31 | Server WAHA pindah: berkas media WhatsApp diambil dari URL server di Sistem (bukan host `media.url` yang bisa `localhost:3000`/alamat lama), API key hanya ke server itu; saran galat koneksi menurut jenis alamat (tidak lagi selalu "pakai Railway internal"); halaman login Cloudflare Access/HTML dikenali, bukan galat parse atau "foto" palsu; `WAHA_SETUP.md` §3a langkah pindah server |
| 825 | 2026-12-31 | Peringatan arsip dingin menyebut "disk mesin arsip penuh" apa adanya (galat 507/509, atau sisa < `minFreeBytes` gateway dari `/v1/status`) dan tidak lagi menyuruh memeriksa Tunnel/penjadwal; "menipis" berbunyi di bawah max(20 GB, batas gateway + 10 GB), bukan tepat saat arsip mulai menolak; angka `/v1/status` yang dikirim gateway sebagai teks kini terbaca (dulu selalu "tidak diketahui", pagar disk pemindahan berkas lama ikut buta) |
| 824 | 2026-12-24 | Teks dan waktu pesan WhatsApp dibaca juga dari bentuk mentah NOWEB (`conversation`, `extendedTextMessage`, keterangan, pembungkus pesan sementara; `messageTimestamp` angka/teks/Long, milidetik); tanpa waktu sama sekali → jam diterima, bukan 1970 yang menghilangkan pesan dari ringkasan harian |
| 823 | 2026-12-16 | Unduh ZIP 10 foto terakhir per lokasi dari kartu "Lokasi paket": satu folder per lokasi aktif yang boleh dilihat, foto laporan/kegiatan apa pun statusnya (versi ber-cap, urut waktu potret), yang terlewat disebut di Catatan.txt |
| 822 | 2026-12-16 | Foto dokumentasi termin sekali klik: foto laporan harian rentang termin APA PUN statusnya, yang belum di Drive diunggah dulu (dokumentasi ditunda sampai fotonya naik); surat yang kurang data tidak lagi menghentikan berkas lain (ubah 724); tombol "Isi foto dokumentasi saja"; PDF harian termin tetap final saja |
| 821 | 2026-12-15 | Tombol "Unggah semua foto dokumentasi" (laci Folder Drive paket): foto semua laporan harian, APA PUN statusnya, naik ke folder Foto harian + shortcut 6. DOKUMENTASI per bangunan; PDF tidak ikut; yang sudah tepat dilewati, berkas usang milik MARLIN dibuang; jalur 666/termin tetap final saja |
| 820 | 2026-12-15 | Minggu prestasi termin mengikuti persen yang diketik di Progres laporan konsultan (minggu pertama kurva-S MARLIN mencapainya, dibandingkan seperti tampil satu desimal); berkas termin diisi sampai akhir minggu itu; kosong → ambang (722); pilihan manual tidak lagi digeser; server tidak berubah |
| 819 | 2026-12-11 | Sinkron Kawal: `nilai_add1..3_kontrak_penyedia` berupa teks bukan angka disimpan kosong + catatan (seperti nilai sarana 700), tidak lagi menggagalkan tarikan; tipe objek/daftar dan field lain tetap ketat |
| 818 | 2026-12-10 | Lokasi MARLIN tanpa pasangan dipasangkan dari sisinya sendiri (usulan: nama sama/mirip, titik dekat; baris yang sudah diputuskan ditolak); nama dibandingkan tanpa spasi; semua baris Kawal disimpan identitasnya saja di `kawal_latest_rows` (tanpa kontrak, angka, data pribadi) |
| 817 | 2026-12-09 | Progres Kawal per paket: ditimbang RAB aktif (bobot = progres agregat MARLIN), populasi = progres agregat tanpa lokasi tanpa RAB/belum berpasangan/tanpa angka (disebut), MARLIN pembanding dari lokasi yang sama, belum mulai tetap ikut; kolom di daftar paket, kartu di ringkasan paket, tabel per paket di `/kawal`; hanya `kawal.view` |
| 816 | 2026-12-08 | Berkas Excel impor RAB/draft adendum bisa diunduh dari daftar revisi (kolom "Berkas impor") dan kartu draft adendum ("Unduh berkas impor"), khusus `document.view`; pesan impor menyebut bila arsip berkas gagal |
| 815 | 2026-12-08 | Impor rekap harian: pratinjau progres lokasi sekarang → sesudah (+ deviasi) dan progres/bobot tercapai per item, live mengikuti pilihan; hanya yang terhitung resmi (dikirim/disetujui/final, basis aktif; draft disebut); `progresSebelumSesudah` + `itemTerbobotLokasi`; SQL realisasi tidak lagi membaca item volume 0/kosong sebagai 100% (`COALESCE`) |
| 814 | 2026-11-30 | Laporan harian tidak bisa dikirim sebelum tenaga (> 0) dan material terisi – baris material masuk ATAU centang "Tidak ada material masuk hari ini"; hari nihil & impor rekap lama dikecualikan; lembar Kirim menampilkan daftar periksa + "Isi di Pelengkap"; `submitReport` wajib `{ syaratPelengkap }` |
| 813 | 2026-11-30 | Nama lokasi (+ paket) ikut menempel di bilah tab begitu digulir – hanya saat menempel, tanpa lompatan isi; halaman paket menampilkan nama paket |
| 812 | 2026-11-29 | Isi dari Kawal: panel pratinjau sebelum → sesudah dengan centang lalu Terapkan; hanya nama yang ditulis (NIP & coretan tak pernah disentuh); `orangSama` (gelar, inisial, nama tengah diabaikan); peran per lokasi baru diisi di kontrak bila SETIAP lokasi paket punya data Kawal dan sepakat – mengubah 811 |
| 811 | 2026-11-29 | Penanda tangan dari Kawal: tanpa usulan/Terima-Tolak; satu tombol "Isi dari Kawal" per paket (semua lokasi satu orang → kontrak, tidak seragam → per lokasi, PPK/TL tidak seragam disebut); tetap bisa diubah manual, sinkron tidak menulis; coretan & NIP orang sebelumnya dilepas; NIP tidak ada di data lokasi Kawal – mengubah 808/810 |
| 810 | 2026-11-29 | Kawal UX dirombak: `/kawal` satu halaman tiga tab berangka (Perbandingan · Personel · Pencocokan), sinkron di kepala halaman; Personel diringkas + "Terima semua (N)" per paket (ditanya dulu, tidak seragam/ditolak tidak ikut); Terima/Tolak langsung di halaman lokasi; kontrak konsultan dibuang seluruhnya (parser, kolom, layar) – mengubah 808 |
| 809 | 2026-11-29 | Tautan Google Drive ("Lihat di Drive", "Buka folder Drive" penagihan) bisa diklik Site Manager ke atas (mengubah aturan super admin saja 2026-08-22); pengelolaan folder Drive paket tetap Super Admin; akses di Drive urusan Google, MARLIN tidak membagikan folder |
| 808 | 2026-11-29 | Kawal: personel (nama + `*_user_id`) diambil sebagai USULAN yang diterima/ditolak orang, tidak pernah menimpa penanda tangan; pemetaan peran dikonfirmasi user (TL = `pengawas_pusat`, COTL = `pengawas_wilayah`, Pengawas Lapangan = `nama_pengawas`); nomor WA HANYA tiga peran pengawas (mengubah sebagian 689/690), disimpan hanya di `KontakPengawasKawal`, tidak terverifikasi; coretan dilepas bila orang berganti, NIP tidak diisi; kontrak pengawas, adendum (EWS informasi), kurva kontrak sebagai rujukan; `kurva_*_json` sudah tidak dikirim |
| 807 | 2026-11-28 | RAPL: templat prototipe dicabut dari rincian (mencabut 802); item tanpa analisa = belum terurai; "Urai semua item" = analisa AI per URAIAN (12 sekali jalan sampai habis, uraian kembar sekali, sesuai spesifikasi uraian), "Terima semua"; analisa diterima dipakai ulang oleh uraian sama di semua lokasi organisasi; nama sumber daya organisasi jadi kosakata AI |
| 806 | 2026-11-28 | Katalog harga wilayah: harga per kabupaten dicari di web lewat AI (Claude + `web_search`, sumber disaring terhadap hasil pencarian, tanpa sumber = estimasi), disimpan 90 hari dan dipakai bersama lokasi sekabupaten; urutan usulan lapangan → katalog → riset; HSD mencatat asal & alamat sumber; sekali klik per paket; halaman `/katalog-harga` + riset ulang |
| 805 | 2026-11-28 | RAPL: koreksi user – harga prototipe referensi (katalog Sulut, K3, faktor RAB, gaji staf) tidak dipakai di mana pun; 804 dicabut; harga diestimasi per lokasi sekali klik ("Estimasi semua harga", berputar 25 sekali jalan sampai habis, konteks desa/kabupaten/provinsi, harga sampai di lokasi), tetap draf sampai "Pakai semua usulan"; Excel memuat usulan lokasi itu, biaya di luar RAB tanpa angka |
| 804 | 2026-11-28 | RAPL: kolom Harga acuan di layar Kebutuhan & harga + tombol "Pakai harga acuan" (dicentang atau semua yang kosong, selalu ditanya); server membaca ulang acuan dari templat, hanya mengisi yang belum berharga, sumber harga menyebut asal (katalog Sulut / perkiraan RAB), audit `rapl.harga_acuan.pakai`; acuan berbeda untuk satu sumber daya tidak dipilihkan |
| 803 | 2026-11-28 | RAPL siap isi harga: sekali klik jadi Excel per lokasi / per paket (Rekapitulasi, Isi Harga satu baris per sumber daya, Rincian per lokasi berumus ke Isi Harga); harga hanya yang sudah disetujui (HSD, analisa kontrak), acuan sebagai rujukan, HSD berbeda antar-lokasi tidak dipilihkan; biaya di luar item RAB & tak terduga 1,5% kuning |
| 802 | 2026-11-28 | RAPL: templat jadi sumber rincian keempat (sesudah analisa kontrak, AHSP disetujui, draf AI diterima) dan dipakai langsung tanpa persetujuan per uraian (keputusan user, menggeser 326/652), selalu ditandai "templat"; harga acuan & perkiraan dari RAB hanya rujukan, tidak masuk biaya; kategori baru jasa & biaya umum; draf AI hanya untuk item templat GEN |
| 801 | 2026-11-28 | RAPL: mesin templat pengurai item RAB ditulis ulang dari prototipe referensi user (145 templat, 200 sumber daya, aturan pengenal berurutan); harga acuan dan perkiraan dari RAB dipisah sebagai rujukan, bukan harga dipakai; 376/376 uraian keluaran prototipe terurai sama persis |

### [701-800](./decisions/701-800.md)

| # | Tanggal | Keputusan |
|---|---|---|
| 800 | 2026-11-27 | Panel lokasi di peta menampilkan angka Kawal KNMP (progres, minggu, rencana, deviasi, tanggal data – apa adanya) hanya untuk peran ber-`kawal.view`; tombol jadi "Detail →" dan "Maps", sebaris dan berukuran sama |
| 799 | 2026-11-27 | Peta lokasi: penanda bergaya baru (tepi putih + bayangan, ukuran ikut perbesaran, sudah lapor = lingkaran cahaya sewarna, belum lapor = cincin abu tipis, bukan hitam tebal); legenda jadi satu baris chip di bawah peta di semua ukuran layar, tidak lagi menutupi titik |
| 798 | 2026-11-27 | Item bervolume 0 di RAB aktif tidak muncul di mana pun kecuali di perbandingan (ketetapan user; satu definisi `item-nol.ts`): pohon RAB tanpa tombol tampilkan, pemilih laporan harian/WA/rencana/impor pelaksana/Pasangkan, Excel RAB & Time Schedule rinci & templat rekap, RAPL, backup, kategori bernilai 0 di laporan lokasi/paparan/sarpras/Kawal; barisnya tetap tersimpan |
| 797 | 2026-11-27 | Tombol "Samakan kurva-S semua lokasi dengan RAB aktif" (halaman Progress): per lokasi = simpan kurva manual 795 dengan titik kurva yang sama – jadwal per pekerjaan disusun ulang dari RAB aktif, rencana & deviasi tetap; lokasi yang sudah sesuai tidak disentuh; hasil per lokasi disebut |
| 796 | 2026-11-27 | Baris judul tabel RAB = label VOL dan SAT di baris yang sama (`barisJudulTabel`); "SATKER" di sampul tidak lagi menggeser kolom nomor ke kolom A (MC0 MINANGA TIGA: 10 dari 13 kategori tertelan). Bacaan yang ≥10 pekerjaan dan ≥5% bernama nomor ditolak dengan menyebut barisnya |
| 795 | 2026-11-26 | "Simpan kurva manual" (penyesuaian halus %-mingguan) menyusun ulang jadwal per pekerjaan dari RAB aktif bila RAB berubah sejak jadwal disusun (revisi lain, atau isinya tidak cocok sesudah koreksi): baris = kategori RAB bernilai, bobot = porsi RAB, bentuk waktu lama dipertahankan, pekerjaan baru berjendela otomatis, yang hilang keluar – disebut di pesan; jadwal yang masih cocok (impor apa adanya) tetap |
| 794 | 2026-11-26 | Lembar kurva-S tidak mencetak baris berbobot 0 untuk pekerjaan yang tidak ada/bernilai 0 di RAB aktif (kategori bayangan "judul tidak ada di file"); ketidakcocokan jadwal tersimpan vs RAB aktif (mis. Tambatan 29,83% padahal 0 di RAB CCO, Genset tanpa jadwal) disebut di layar laporan dengan tombol ke Perbarui Kurva-S; Time Schedule di berkas sumber RAB aktif bisa diperiksa & diterapkan tanpa unggah ulang |
| 793 | 2026-11-26 | Hak akses per peran diatur Super Admin dari Sistem › Akses & Keamanan: centang memberi/mencabut, tersimpan sebagai selisih dari bawaan (tabel `hak_akses_peran`), diaudit, jenjang otomatis (beri naik ke atasan, cabut turun ke bawahan), sel terkunci untuk pengaman (Super Admin, pengaturan sistem, rupiah Pelaksana, AI/keuangan Wakil PPK); `photo.manage_others` jadi kewenangan sendiri |
| 792 | 2026-11-26 | Foto milik orang lain (hapus, hapus susulan, kembalikan ke Foto Cepat) boleh diurus semua pemeriksa laporan harian – Site Manager, Project Manager, Area Manager, Program Director, Super Admin – diturunkan dari `daily_report.review`; daftar lama [site_manager, super_admin] menolak atasan Site Manager |
| 791 | 2026-11-26 | Foto laporan yang tidak menopang angka resmi (tanpa pekerjaan, pekerjaan bervolume 0, catatan luar RAB belum dipadankan) bisa kembali ke Foto Cepat di status apa pun tanpa membuka kunci laporan – oleh pengunggahnya, Site Manager, atau Super Admin; foto terakhir catatan luar RAB membatalkan catatannya; laporan final: Drive, PDF, dan potret ikut |
| 790 | 2026-11-26 | Koreksi RAB aktif mengenali sub/grup yang hanya pindah tempat (nama + seluruh isi sama, tunggal): node tetap, kuncinya diganti di semua rujukan lokasi (laporan harian, revisi lain, temuan, RAPL, WA, pemasangan, kurva-S, backup) dalam satu transaksi, disebut di pratinjau, tidak lagi ditolak atau dihitung "belum dipasangkan" (BUYAT III.2 → IV.2); nomor kembar di antara saudara dicocokkan menurut urutan kembarnya; angka koreksi dibandingkan sebagaimana disimpan (tanpa "45,313 → 45,313") |
| 789 | 2026-11-26 | Kurva laporan bulanan/mingguan hanya menghitung realisasi sampai tanggal akhir periode (bulan ke-2 s/d 17 Nov tidak lagi memuat 18–22 Nov; ujung kurva = kolom s/d tabel); item bervolume kontrak 0 dan kategori yang seluruhnya 0 tidak dicetak di laporan periodik; pembaca Time Schedule melewati kolom sela kosong dan kolom tersembunyi (berkas CCO terbaca 16 minggu, bukan 6) |
| 788 | 2026-11-26 | Impor RAB/adendum: sub-kode yang romawinya sudah dipakai atau mundur (BUYAT "III.2 Pasangan Batu" di dalam IV) = salah tulis – tetap di kategori berjalan sesuai letak dan JUMLAH berkas, disebut di peringatan; kategori sisipan "judul tidak ada di file" hanya untuk romawi maju yang belum pernah ada. Pohon RAB menyembunyikan item bervolume 0 (tombol tampilkan + jumlahnya), item itu tetap tersimpan |
| 787 | 2026-11-26 | Baris bervolume 0 tidak dicetak (layar cetak, PDF, Excel) dan dilipat di layar laporan per hari ("N pekerjaan bervolume 0 – tidak ikut dicetak"); tidak perlu impor ulang maupun tombol pembersih; impor rekap hanya membuang baris 0 yang terbukti dinolkannya sendiri dan tidak pernah baris item bervolume kontrak 0 (bahan Pasangkan realisasi) |
| 786 | 2026-11-26 | Impor rekap harian: "bentrok" dipecah jadi "Melebihi kontrak" (volume kontrak batasnya – bawaannya dipotong rata sampai pas kontrak, Lewati tetap bisa, asal totalnya disebut per tanggal) dan "Tanggal berbeda" (tetap ditanyakan, bawaannya dilewati); tiap pilihan menyebut total hasilnya; baris yang dinolkan dan tidak membawa foto/catatan/catatan luar RAB/pemasangan DIBUANG, yang masih berisi tetap 0 dengan sebabnya |
| 785 | 2026-11-26 | Nomor item di laporan = nomor dari RAB, bukan urut 1…n: laporan mingguan/bulanan dan rencana mingguan (layar, PDF, Excel) mencetak kategori → judul sub-kategori/kelompok (tanpa angka) → item dengan nomornya sendiri ("a" di bawah "1"), menjorok per tingkat; rencana mingguan urut RAB, bukan prioritas; sufiks kode kembar "#2" tidak tampil; titik penutup berkas dipertahankan; daftar realisasi blanko harian tetap nomor baris |
| 784 | 2026-11-25 | Impor rekap harian "ikut Excel" berarti ikut Excel: hari yang dinyatakan nihil dibatalkan pernyataannya bila Excel mencatat pekerjaan, baris draft adendum jadi baris kontrak, baris hasil pemasangan ditulis (pasangannya tak bisa dilepas lagi), laporan terkirim/disetujui/FINAL ikut ditulis oleh Site Manager ke atas (pengecualian 697 khusus impor); yang tetap ditahan hanya pelaksana atas laporan terkirim/final dan lokasi yang dicabut |
| 783 | 2026-11-25 | Impor rekap harian: pilihan "Pindahkan foto ke tanggal Excel" (mati sebagai bawaan) – foto di baris yang dinolkan pindah ke baris pekerjaan yang sama di tanggal Excel terdekat dengan waktu jepretnya; seri/tanpa tujuan/foto catatan luar RAB tetap dan disebut; cap tanggal foto tidak diubah; jumlah foto ikut sidik |
| 782 | 2026-11-25 | Impor rekap harian dari Excel (sheet "REKAP HARIAN", matriks pekerjaan × tanggal): kolom/baris terlihat saja (kolom harian tersembunyi = "kolom lompat"), pencocokan lewat urutan RAB (nama berulang dibedakan letaknya; ragu = dipilih orang), mode tambah/timpa (timpa menolkan tanpa menghapus baris), bentrok beda tanggal & melebihi kontrak ditanyakan per item, selisih pembulatan disamakan dan disebut, laporan final/terkirim ditahan sesuai hak, sidik pratinjau = simpan, foto tidak disentuh |
| 781 | 2026-11-25 | Pasangkan realisasi: tujuannya SEMUA item pekerjaan RAB aktif (tanpa saring satuan/kategori, sisa 0 ikut sebagai "hanya dipetakan"); satuan ikut item tujuan, volume yang masuk diisi paling banyak sebesar sisa (beda satuan wajib diisi) lalu dibagi ke laporan sesuai angka yang dicatat; laporan yang memuat item lama dan item tujuan ditampung baris item tujuan; Lepas mengembalikan angka dan nilai asli |
| 780 | 2026-11-25 | Pasangkan realisasi: sisa volume item tujuan yang kurang tidak lagi menolak – kelebihannya dipotong dibagi rata (745), disebut, dan kembali saat Lepas; hanya sisa 0 yang ditolak. Catatan pekerjaan di luar RAB (738) bisa dipasangkan langsung ke item RAB aktif di menu yang sama (jenis `luar_rab`, dua persetujuan): jadi baris laporan pada tanggal aslinya dengan fotonya, Lepas mengembalikannya; jalannya ditunjukkan di RAB, Adendum, dan kabar aktivasi |
| 779 | 2026-11-25 | Berkas termin butir "8. Dokumentasi Pekerjaan Per Item" = pintasan ke foto laporan harian FINAL di rentang minggu termin (sesudah prestasi termin sebelumnya s.d. prestasi termin ini), per item pekerjaan RAB aktif, ke berkas foto yang sama dengan "6. DOKUMENTASI" – menggantikan PDF dokumentasi 0–50–100; foto keluar rentang dibuang (milik MARLIN), foto yang hilang di Drive dilewati dan disebut |
| 778 | 2026-11-25 | Berkas termin: dokumen yang ditarik dari Drive KKP (SPK, SPMK, SSUK, …) dipasang sebagai PINTASAN ke berkas aslinya di folder butir termin (dulu dilewati, folder kosong); berkas asli diperiksa dulu; unggahan MARLIN tetap disalin; SSUK/SSKK dikenali dari namanya → butir 2, bukan SPK (diturunkan saat dibaca, dokumen tidak diubah) |
| 777 | 2026-11-25 | Menu RAB › Pasangkan realisasi: item terlapor yang hilang/dinolkan saat aktivasi dipasangkan ke item RAB aktif SESUDAH aktivasi – kunci baris laporan dipindah (RAB aktif & CCO tidak disentuh), volume dinolkan dipulihkan dari jejak aktivasi; usulan berlaku dengan dua persetujuan PD + AM/PM/SM, diperiksa ulang saat berlaku; penolakan tegas (satuan, kategori, sisa volume, satu laporan memuat keduanya, belum dikirim, revisi berganti); Lepas mengembalikan persis |
| 776 | 2026-11-25 | BERKAS DOKUMEN TEKNIS: 9 butir yang sama dengan folder utama termin (T1–T4, T6, T8, T9, T12, T13) dibuat sebagai pintasan Drive ke folder itu, bukan folder kosong; folder ganda lama diganti hanya bila kosong, tak diubah orang, dan terbukti buatan MARLIN (penanda atau dibuat saat MARLIN tercatat menulis); yang lain dibiarkan dan disebut; folder buatan MARLIN kini bertanda |
| 775 | 2026-11-24 | Editor "Penyesuaian halus %-mingguan" membuka sebanyak minggu kontrak yang berlaku (adendum waktu), bukan sebanyak titik baseline; minggu tambahan diisi angka terakhir dan disebut; Simpan aktif; kontrak lebih pendek tidak memotong titik; masa baseline manual = masa kontrak berlaku |
| 774 | 2026-11-24 | Impor jadwal: diukur, kode < 0,5 dtk; Periksa memberi tiket HMAC (lokasi + orang, 30 menit) berisi jadwal terbaca, Terapkan mengirim tiket – berkas tidak diunggah & dibaca dua kali; server tetap memeriksa jumlah minggu; hasil Periksa menyebut ukuran berkas & lama proses server |
| 773 | 2026-11-24 | Minggu kontrak ikut adendum waktu: `akhirKontrakBerlaku` / `durasiKontrakBerlaku` (progress-calc) = akhir/masa awal + Σ hari CCO, dipakai grid kurva-S & impor TS, template & laporan periodik (kop masa/selesai), kalender harian, sisa hari, rencana mingguan, berkas KKP WA, paparan, peta, AI hub, pindah lokasi, konversi mode minggu; `Contract.endDate` tetap akhir awal; baseline lama tidak diatur ulang (698); penjaga repo-lebar menolak `.endDate` mentah di penghitung minggu |
| 772 | 2026-11-24 | Koordinat lokasi diambil dari GPS HP (kartu Alamat & koordinat, `location.manage`): posisi diikuti s.d. 20 detik, bacaan terbaik dipakai; ≤30 m baik, ≤100 m dengan peringatan, >100 m ditolak layar DAN server; hanya mengisi kolom, tersimpan setelah Simpan; layar menyebut akurasi & jarak dari titik lama; audit mencatat sumber HP + akurasi |
| 771 | 2026-11-23 | CCO bisa dikoreksi (nomor, tanggal berlaku, nilai resmi, waktu, alasan; wajib alasan koreksi; tidak melepas draft yang ikut): trigger DB menyalin versi lama ke `contract_amendment_history` (append-only), identitas & turunan RAB tetap, CCO tetap tak bisa dihapus (mengganti append-only CCO dari rebuild); tanggal berlaku dikunci bila ada lokasi masuk/dicabut lewatnya; perubahan waktu boleh diisi hari ATAU tanggal selesai (dihitung server dari jadwal tepat sebelum CCO); kabar galat Catat CCO di dekat tombol |
| 770 | 2026-11-15 | Peta Dasbor Eksekutif: warna isi titik = kondisi proyek dari deviasi saja (hijau/oranye/merah < −10 pp/abu tanpa angka/pucat belum mulai), cincin = laporan hari ini (tebal gelap = belum lapor); menggantikan "merah menang" (235); legenda dua kelompok |
| 769 | 2026-11-15 | Kawal bisa masuk memakai cookie "ingat saya" dari peramban (isian di Sistem, tersimpan tersandi `kawal.cookie.password`, tidak pernah di audit); alamat + cookie cukup; bila cookie ada, formulir masuk tidak pernah dikirim, juga saat cookie ditolak, supaya akun tidak terkunci |
| 768 | 2026-11-15 | Foto lama dibuka langsung dari Lenovo seperti presign R2: alamat MARLIN tetap (`/api/berkas`, `/api/foto-asli`), dialihkan ke link `/v1/unduh` bertanda tangan HMAC di `server.mjs`; sakelar bawaan mati, nyala hanya lewat uji sambungan (gateway baru + Bypass Access); dokumen tetap lewat MARLIN (676) |
| 767 | 2026-11-15 | RAM produksi dihemat: `MALLOC_ARENA_MAX=2` di Dockerfile + `sharp.cache(false)` saat server mulai; diukur pada beban foto: memori sesudah diam 704 → 373 MB (−47%), kecepatan sama. Railway menagih RAM terpakai (rata-rata ±1,8 GB), bukan batas 4 GB |
| 766 | 2026-11-14 | Tanda tangan ketik (763) dinyalakan PER LOKASI, bawaan MATI (semua lokasi lama ikut mati) – kotak Nyala/Mati di kartu Penanda tangan halaman lokasi (`location.signer` + audit); berlaku di semua dokumen termasuk laporan harian, lewat dua pemuat; Kurva S paket ikut lokasi acuan |
| 765 | 2026-11-12 | Tampilan HP tidak melebar ke samping: isi grid boleh menyempit (`.grid > * { min-width: 0 }`) dan kata kepanjangan dipatahkan (`overflow-wrap: break-word`), global di `globals.css`; kalender harian, Laporan Lengkap, kotak di luar RAB dirapikan di 360 px; sapuan E2E +360 px |
| 764 | 2026-11-12 | Kurva S paket gabungan >1 lokasi diteken PPK kontrak + penyedia (Manajer Proyek) saja – jenis `kurva_paket`, tanpa konsultan, bukan Wakil Sah lokasi acuan; satu lokasi tetap penanda tangan lokasinya |
| 763 | 2026-11-12 | Tanda tangan ketik (huruf tulisan tangan OFL, lebar mengikuti nama) untuk slot bernama yang coretannya belum diunggah – semua jabatan, stempel tidak, 760 tetap; garis pijak PDF diukur ke baris nama (dulu menimpa nama) |
| 762 | 2026-11-11 | Semua Excel buatan MARLIN dicetak di A4 lewat satu pintu `siapCetakA4` (muat 1 halaman ke samping); orientasi dinilai per sheet: huruf cetak ≥ 7 pt, halaman lebih sedikit menang, seri → potret bila ≥ 8 pt; termasuk laporan mingguan |
| 761 | 2026-11-11 | Berkas WA di chat pribadi Pelaksana tetap tanpa rupiah (keputusan user, menjawab pertanyaan 753); di grup tetap ada rupiah |
| 760 | 2026-11-11 | Tanda tangan & stempel laporan harian hanya untuk status disetujui/final (cetak, PDF, rekap seminggu per hari, Excel WA) lewat satu pintu `ttdHarian` + pagar uji; mingguan/bulanan, jadwal, rencana tetap bertanda tangan (pilihan user); menutup TTD-01 |
| 759 | 2026-11-11 | Buang draft adendum tidak lagi ditolak: baris laporan isian langsung jadi catatan di luar RAB (asal draft, foto ikut), baris dari catatan dilepas – sama dengan impor pengganti (755) |
| 758 | 2026-11-11 | Peringatan "Penanda tangan belum diisi" di halaman Laporan: tiap jabatan kosong punya tombol isian nama + tanda tangan (aksi satu slot, `contract.manage`, kolom dari `MEDAN_SLOT`, tidak menimpa nama lain; gagal unggah tidak menulis nama); pengolah gambar tanda tangan jadi satu helper |
| 757 | 2026-11-11 | Tanda tangan & stempel ditempel di Excel yang PDF-nya bertanda tangan (mingguan/bulanan semua lembar, Time Schedule, Kurva S paket, rencana-realisasi, harian WA) dengan ukuran, urutan, dan orang yang sama dengan PDF (`tempelTtdXlsx` + `muatTtdPdf`) |
| 756 | 2026-11-10 | Item kontrak terlapor yang volumenya 0 di draft ikut di panel pemetaan halaman draft (koreksi 754, sebelumnya ditolak sebagai "masih ada di draft" lalu laporannya diturunkan jadi 0 saat aktivasi): bisa dipasangkan ke item baru (baris bervolume 0 menyerahkan kuncinya, kolom `lineage_tergeser`) dan dilepas lagi; konfirmasi aktivasi di semua jalur menyebutnya beserta akibatnya |
| 755 | 2026-11-10 | Impor pengganti draft tidak lagi berhenti bila item draft yang sudah dilaporkan tidak ada di berkas: barisnya jadi catatan pekerjaan di luar RAB berikut fotonya di laporan dan tanggal yang sama (kolom `asal_draft_no`), bisa dipadankan ke item draft baru, dan ikut disebut di konfirmasi aktivasi; koreksi 754 (pagar simpan dibuang); tombol Buang draft tidak diubah |
| 754 | 2026-11-10 | Item terlapor yang tidak ada di draft adendum bisa dipasangkan ke item baru draft kapan saja sebelum aktivasi (panel di halaman draft, bisa dilepas; kunci diwariskan, kolom `lineage_semula`); aktivasi dengan item belum dipasangkan minta konfirmasi di semua jalur (web, super admin, CCO paket, pesan WA); impor pengganti draft ikut mencocokkan item draft lama yang sudah dilaporkan (perbaikan galat "Impor dihentikan … TIDAK ADA di berkas ini") |
| 753 | 2026-11-09 | Tanya MARLIN di grup tidak membuang rupiah dari berkas apa pun, siapa pun yang bertanya (koreksi 735: aturan grup itu perluasan agen); web untuk Pelaksana tetap tanpa rupiah; chat pribadi Pelaksana belum diubah, ditanyakan |
| 752 | 2026-11-09 | Tanya MARLIN di grup: "laporan hari ini" → blanko KKP per lokasi, "laporan mingguan" → laporan mingguan KKP per lokasi, niat baru `rekap_harian` ("rekap harian seminggu") → berkas rekap laporan harian KKP; hanya laporan terkirim, minggu kontrak dari SPMK, maks 15 berkas; hari belum tiba ≠ belum lapor; koreksi 735: rupiah di grup bukan larangan user |
| 751 | 2026-11-09 | Tanya MARLIN WA per kanal: grup (mention) punya sakelar sendiri `waha.tanya_grup_aktif`, bawaan HIDUP; `waha.tanya_aktif` kini hanya chat pribadi (bawaan tetap mati); dua baris sakelar di Sistem → WhatsApp |
| 750 | 2026-11-08 | Daftar Lokasi menyembunyikan lokasi dicabut adendum / berstatus Batal / di paket Batal kecuali `?tampil=semua`; jumlah yang disembunyikan disebut per sebab; status menyebut sebabnya (Dicabut / Batal / Paket batal); arsip pencabutan tetap mengikuti `location_scope.archive` |
| 749 | 2026-11-07 | Tombol "Buka di Google Maps" (URL resmi `maps/search/?api=1`, tab baru) untuk lokasi berkoordinat: header lokasi desktop + ikon ponsel, kartu Alamat & koordinat, panel Peta, kartu Hari Ini, daftar Lokasi; koordinat kosong/0,0/mustahil = tanpa tombol |
| 748 | 2026-11-06 | Item bernama sama di sarana berbeda: nama kategori/sarana induk (`jalurNodeById`) kini ikut di PDF ringkasan harian (tabel + keterangan foto), galeri Foto Lapangan, dan label pilihan item Foto Cepat – dulu hanya layar laporan harian |
| 747 | 2026-11-06 | Tujuan grup WA satu pintu: papan Status Harian, daftar paket, Chat Grup, kartu Komunikasi, uji penerimaan Sistem kini ikut grup KABUPATEN (dulu membaca grup paket saja – lokasi ber-grup kabupaten terbaca "Tanpa grup"); pagar `waGroupId` untuk seluruh `src/`; pemilih grup bisa dicari per kata + tanda "sudah tertaut", juga di form kabupaten |
| 746 | 2026-11-06 | OPEN_ISSUES VOL-01 (dicatat di 742) keliru – pemeriksaan ulang volume saat kirim sudah ada (CALC-02); dibuang. Pesan penolakan kini menyebut tanggal + volume laporan lain yang memakai sisanya |
| 745 | 2026-11-06 | Aktivasi adendum: laporan yang melebihi volume baru dipotong dari baris berbasis draft adendum dulu (dibagi rata di antara baris draft); baris kontrak baru ikut turun bila baris draft sudah habis – mengubah pembagian rata semua baris (ketetapan 2026-09-03) untuk kasus ada baris draft |
| 744 | 2026-11-06 | Papan Status Laporan Harian diberi saringan Paket (Combobox, `?paket=`): pemilih lokasi menyempit ke paket itu, kartu angka dihitung untuk paket itu, ganti paket mengosongkan lokasi; kolom nama paket tetap tidak kembali ke tabel |
| 743 | 2026-11-06 | Baris laporan harian berbasis draft adendum diberi label, kumulatifnya dua baris (Kontrak x / volume kontrak · Draft adendum semua basis / volume draft), rupiahnya "belum resmi"; "Nilai hari ini" hanya baris kontrak, nilai draft disebut terpisah (dulu kumulatif kontrak dibagi volume draft, tanpa penanda) |
| 742 | 2026-11-05 | Laporan harian di atas sisa kontrak dicatat terhadap draft adendum (`upsertItem` mengalihkan bila masih dalam sisa draft; form, WA, rekap ikut; hari batas: seluruh volume hari itu ke draft); daftar pilihan menyebut sisa kontrak + sisa draft; pagar editor draft menghitung laporan yang belum dikirim; draft pengganti bervolume di bawah yang dilaporkan disebut di layar impor; editor draft menyebut kategori/sarpras saat mencari |
| 741 | 2026-11-05 | Unduhan RAB aktif dan CCO KKP dilengkapi Backup Volume, Resume Analisa, Analisa, Bahan & Upah, Catatan Rincian; Detail RAB dirujukkan ke rinciannya HANYA bila hasilnya sama dengan angka resmi (pilihan user "tautkan bila cocok"), selebihnya angka resmi berwarna + didaftar; setiap rumus dibuktikan dulu (rumus asli backup hanya bila hasilnya sama); pembulatan analisa dibaca dari rumus berkas; draf AI/AHSP tidak ikut; harga CCO hanya ditautkan bila sama dengan harga draft |
| 740 | 2026-11-05 | Kelas warna yang menunjuk token tidak ada (UI-04, ternyata 15 kelas di 34 berkas; stepper RAPL tak terlihat): token baru `border-muted` (garis samar, pilihan user), sisanya dipetakan ke token yang ada; uji penjaga `kelas-warna-ada` menyusun CSS Tailwind dan gagal bila ada kelas warna tanpa CSS |
| 739 | 2026-11-05 | Pekerjaan di luar RAB diberi warna sendiri: token `luar-rab` (ungu, karena biru/oranye/hijau/merah sudah punya arti); laporan harian & panel draft adendum: latar ungu muda, garis kiri tebal, label DI LUAR RAB, tombol simpan ungu "Simpan catatan di luar RAB"; isian RAB tidak berubah |
| 738 | 2026-11-04 | Pekerjaan di luar RAB: pelaksana mencatat di laporan harian (uraian, satuan, volume, foto wajib, tanpa harga; bukan angka resmi); Site Manager memadankan ke item draft adendum dengan saran otomatis berhati-hati (bisa diubah); hasilnya baris basis draft di tanggal aslinya, juga di laporan final; ditahan bila melebihi sisa draft/bentrok/satuan beda; batalkan dengan alasan (tetap tersimpan); draft dibuang/diganti tidak lagi tertahan baris dari catatan; EWS ≥ 14 hari |
| 737 | 2026-11-02 | Progress Strip (desain 2a) menggantikan kartu enam sel header lokasi: sel nilai lokasi (RAB+PPN, porsi paket), waktu, satu bar per jalur MARLIN/Kawal (isi=realisasi, arsir=tertinggal, garis=rencana, putus-putus=draft adendum); ambang deviasi kanonik; satu baris mulai 1280 px (2×2 di bawahnya); ponsel ikut menampilkannya kecuali di halaman input laporan harian |
| 736 | 2026-11-02 | Pelaksana tidak membuka dokumen unggahan: `document.view` dicabut dari Pelaksana (keluar dari VIEW_ALL, eksplisit ke SM+/Exec/Wakil PPK); tab Dokumen & Kepatuhan lokasi kini dijaga `document.view` (dulu hanya akses lokasi); menu lain tetap (pilihan user "Dokumen saja dulu"); kiriman grup WA dari web dibiarkan |
| 735 | 2026-11-01 | Pelaksana tidak melihat rupiah sama sekali: capability `money.view` (semua peran kecuali Pelaksana); pagar di server – nilai uang tidak dikirim ke peramban, bukan disembunyikan kolomnya; ±30 tempat disapu (header & ringkasan lokasi, RAB/backup-analisa/bandingkan, RAPL, progres, laporan harian, daftar lokasi, Progress, API peta, 4 halaman cetak); Excel RAB ditolak; PDF WA tanpa rupiah kecuali chat pribadi pemegang `money.view` (grup selalu tanpa); dokumen unggahan & kiriman grup dari web menunggu keputusan |
| 734 | 2026-11-01 | Cap MARLIN tidak lagi menimpa cap kamera di atas foto: susunan baru `dasar` (kepala di bawah, blok info di atasnya) – 12 susunan lama selalu menaruh sesuatu di atas; jam di form perbaikan cap dibandingkan per menit (dulu selisih detik = "diketik manual" → jam terpotong, tanggal biru tercetak ganda); migrasi mengembalikan jam manual palsu + cap ulang di latar untuk foto ber-tulisan di pita atas, kecuali yang punya ketikan sungguhan |
| 733 | 2026-11-01 | Impor laporan harian buatan pelaksana (PDF) ke draft: templat dibaca dari posisi teks (`unpdf`), format lain lewat AI (prompt `harian.baca_pelaksana`); pratinjau mencocokkan uraian ke item RAB, volume di atas sisa DITAHAN dengan peringatan (pilih ulang/ke draft adendum/lewati), tanggal/hari/lokasi/satuan yang janggal disebut; simpan lewat layanan biasa (penjaga sisa tetap), tenaga diganti bila dicentang, bahan/alat ditambah, cuaca & foto tidak diimpor |
| 732 | 2026-11-01 | Kartu Realisasi (kepala lokasi) dan Terpasang (Ringkasan, juga ponsel) menyebut "Menurut draft adendum #N: x% · belum resmi" dari `getProgresDraftAdendum` (kanonik, 210) – tanpa rumus baru; angka resmi tidak berubah |
| 731 | 2026-11-01 | Di layar sentuh (`pointer: coarse`) tombol, kotak isian, Combobox, dan pil sub-tab minimal 44 px (`pointer-coarse:min-h-11` di primitif + elemen ketuk buatan sendiri di layar harian/RAB); desktop tetap |
| 730 | 2026-11-01 | Tombol foto bisa disentuh jari: tidak ada lagi ikon aksi ±22 px di pojok thumbnail – kisi = satu sasaran "buka foto", hapus/putar/kembalikan di tampilan besar (44 px, berlabel); panel "Foto tanpa pekerjaan" pakai tata letak baris dengan tombol berlabel ≥44 px; tombol `md` 36 px di seluruh aplikasi belum diubah (perlu keputusan) |
| 729 | 2026-11-01 | CI paralel: E2E tiga job (sapuan ponsel 375 px, 414 px, uji lainnya – bertanda `@sapuan-<lebar>`), integrasi dua shard, tiap job ber-Postgres sendiri; penagih bernama lama "E2E (Playwright)" & "Integration tests (Postgres)"; job berbatas waktu, pemasangan Chromium yang macet diulang; tidak ada uji yang dikurangi |
| 728 | 2026-11-01 | Koreksi ≠ adendum: "Jadikan RAB AKTIF" (super admin utama, `KOREKSI #N`) dan tombol draft "Terapkan sebagai koreksi" MENIMPA RAB aktif di tempat – tanpa revisi baru, bukan MC-0/CCO; super admin utama tetap boleh mengaktifkan draft adendum (CCO) tanpa persetujuan (`AKTIFKAN #N`, 682); tahap diturunkan dari riwayat untuk semua lokasi: kontrak → MC-0 → CCO-01 → …, koreksi tidak dihitung; dokumen tambah/kurang ikut tahap (MC-0 berblok KONTRAK); migrasi aturan jalur: jalan pintas lewat impor → `koreksi` yang mewarisi status CCO, lewat tombol draft → tetap adendum (mengubah 680/681) |
| 727 | 2026-10-31 | Berkas MC0 Buyat Tengah terbaca: judul "… PEKERJAAN TAMBAH KURANG (CCO)" tidak lagi dianggap header tabel; header dua tingkat (KONTRAK · MC0 · SELISIH di atas, TAMBAH/KURANG di bawah) dibaca sebagai cadangan; nomor "6.1." yang disimpan Excel sebagai tanggal format hari.bulan dikembalikan ke nomornya dan disebut di pratinjau |
| 726 | 2026-10-31 | Nomor rincian varian pelaksana dikenali sebagai item yang sama dengan RAB asli: "6.8." + "a" sudah = "6.8.a"; kini juga "a." "a)" "(a)" "6.8.a." "6.8 a" "1." (dulu barisnya dibuang), huruf rincian di kolom sendiri (dulu jadi item baru bernama "a"), huruf besar tidak dilaporkan "bergeser"; "1)" tetap tidak dihitung tapi kini disebut (dulu hilang diam-diam) |
| 725 | 2026-10-31 | Penagihan per lokasi mengikuti berkas TERMIN 1 CV. Putera Fahlevi yang lolos: butir per lokasi (sub-baris per desa, semua berkas, unggah per desa, status "Sebagian lokasi"), folder duplikat BERKAS DOKUMEN TEKNIS "cukup di" butir utama, butir tambahan JP/ST/SPPBJ/RB, RAB = Excel revisi RAB aktif per desa; Drive: Kurva S per desa s.d. minggu prestasi, mingguan minggu prestasi PDF+Excel di subfolder desa, urutan surat kwitansi sebelum invoice; versi lama berkas yang sama (milik MARLIN) dibuang ke Sampah |
| 724 | 2026-10-31 | Isian progres konsultan menampilkan angka pengawas Kawal per tanggal laporan (dicocokkan lewat tanggal, minggu Kawal = 7 hari sejak mulai penyedia) plus "cocok"/"beda x poin" – membantu, tidak mengisi/menolak; tombol "Siapkan berkas Termin n" membuat surat penyedia yang belum ada (tanggal awal H/H+1/H+2 bisa diubah, nomor otomatis, berhenti di surat pertama yang kurang dengan tautan), lewat satu jalur `buatSuratPenyedia` bersama formulir "Buat surat" |
| 723 | 2026-10-31 | MARLIN hanya mengubah/membuang berkas Drive buatannya sendiri: terbitan MARLIN + dibuat saat unggahan pertamanya tercatat + pengubah terakhir akun MARLIN (`gdrive/milik.ts`); dipakai saat menimpa berkas bernama sama, membuang foto laporan, dan membuang versi MARLIN di folder termin; berkas orang bernama sama dibiarkan, MARLIN membuat berkas baru; indeks `gdrive_uploads.file_id` |
| 722 | 2026-10-31 | Kurva S berkas termin dipotong di minggu prestasi (`potongKurvaPaket`); "minggu prestasi tercapai" jadi pilihan bertanggal dengan realisasi kurva-S MARLIN per minggu dan minggu pertama capai ambang ditandai (`mingguTercapai`); semua butir bisa diunggah versi sendiri (banyak berkas), versi sendiri didahulukan, folder laporan berpasangan 5↔T9/7↔T6/8↔T8, versi MARLIN yang tergantikan dibuang ke Sampah Drive lewat antrean |
| 721 | 2026-10-31 | "Siapkan berkas Termin n": satu tekan mengantre seluruh berkas termin ke `7. BERKAS TERMIN/TERMIN n` di Drive (butir yang ada disalin; Kurva S, laporan mingguan/harian/bulanan, dokumentasi dibuat MARLIN untuk folder yang belum diisi), periode = sesudah minggu prestasi termin sebelumnya s.d. minggu prestasi termin ini; antrean `gdrive_jobs` kind `berkas_termin` (lokasi boleh kosong), putaran latar `after()` tanpa bergantung sakelar otomatis, folder termin yang ada dipakai ulang |
| 720 | 2026-10-30 | Halaman Penagihan per termin: langkah 0–8 + daftar periksa 42 berkas folder TERMIN Drive KKP (`penagihan/katalog.ts`, nama folder dari `ISI_TERMIN`), asal marlin/paket/tetap/pihak lain, status diturunkan; `documents.termin_ke` + `butir_termin` diisi dari unggahan per baris atau dari LETAK folder saat ditarik dari Drive; NIB/NPWP per perusahaan, dokumen tetap lintas termin |
| 719 | 2026-10-30 | Surat penyedia menyebut "Nomor Adendum n: … tanggal …" (urutan menurut tanggal berlaku), dan nilai kontrak di surat = kontrak + adendum yang berlaku s.d. TANGGAL SURAT, sehingga surat lama yang diunduh ulang sesudah adendum tidak berubah isi |
| 718 | 2026-10-30 | Kekurangan data surat penyedia bertautan "isi di …" langsung ke tempat pengisiannya (`kekuranganTertaut` + `tautanLengkapi`); `Drawer` prop `hash` membuka panel dari alamat (`#penanda-tangan`); Master Perusahaan `?buka=<id>`; isian progres `?termin=n`; nama menu di pesan disamakan dengan layar |
| 717 | 2026-10-30 | Surat Permohonan Pemeriksaan + BA Pembahasan Kemajuan (PDF + Word) dari progres yang diketik dari laporan konsultan (`termin_progres_konsultan`, angka MARLIN per lokasi s.d. tanggal laporan di sebelahnya; ditolak bila di bawah ambang); jadwal termin bawaan KKP 25/20, 50/25, 80/30, 100/25 dengan retensi 5% di termin 4 langsung berlaku; `retensi_pct` per termin + `rincianTagihanTermin` (bruto − retensi = dibayar) di ketiga surat uang; BA diteken penyedia + Co-TL/TL konsultan, tidak jatuh ke pengawas lapangan |
| 716 | 2026-10-30 | Surat berkop penyedia untuk pengajuan termin (tab "Termin & Surat" di paket): jadwal termin SSKK per kontrak, rekening per kontrak, pola nomor & kota per perusahaan; permohonan pembayaran, invoice, kwitansi sebagai PDF + Word; nomor otomatis berurut per perusahaan per tahun dalam transaksi berkunci (atau diketik); uang dihitung ulang tiap unduh lewat `nilaiTagihanTermin` dengan pembulatan kumulatif (Σ termin 100% = nilai kontrak persis); data kurang ditolak saat dibuat, 409 saat diunduh |
| 715 | 2026-10-30 | Drive KKP: tombol "Siapkan folder Drive" di paket membuat folder baku yang belum ada (9 akar, sub-folder 1 & 2, <Lokasi> di folder 3–6, TERMIN 1–4 berisi 12 bagian + pemeriksaan a–d + pembayaran a–i + BERKAS DOKUMEN TEKNIS, acuan TERMIN 1 CV. Putera Fahlevi); yang ada tidak disentuh, bertenggat 45 s; folder 2 jadi "2. Peninjauan Lokasi, PCM, MC-0" (alias "2. PCM") dengan unggahan ke sub-folder peninjauan lokasi/PCM/MC-0; `ensureFolder` mencocokkan nama longgar (huruf/tanda baca/spasi) sebelum membuat |
| 714 | 2026-10-27 | Persetujuan aktivasi adendum lewat WA: AM/PM/SM setuju → PD (nomor TERVERIFIKASI, memegang lokasi) dikirimi WA berkode; balasan `SETUJU <kode>` mencatat suara lewat aturan 234 dan langsung mengaktifkan bila lengkap (`lib/rab/aktivasi.ts` dipakai web & WA); kode batal bila draft berubah; tabel `wa_persetujuan`; pengecualian sempit pagar nomor pribadi 433 yang dibuktikan ke data; mengganti nomor WA di Master mengosongkan verifikasi; Tanya MARLIN WA dimatikan (`waha.tanya_aktif`, bawaan mati, sakelar di Sistem) |
| 713 | 2026-10-27 | WA lapor: tebakan pekerjaan mengabaikan kata kerja umum (pasang/buat/gali/…) bila kata lain cocok, lalu menimbang kelangkaan kata – "pasang dolken" tidak lagi 115 (semua Pemasangan + dolken); sampai 30 pekerjaan didaftar bernomor (semula 9 lalu ditolak), label memuat kategori › sub-kategori; lebih dari 30 → kelompok + jumlah + contoh kata tambahan |
| 712 | 2026-10-27 | Batas waktu transaksi Prisma: bawaan 30 s (`transactionOptions` di `lib/db.ts`, semula 5 s bawaan Prisma – 95 dari 101 transaksi tanpa batas sendiri); `gantiDraftLama` & `createAdendumDraft` 60 s. Impor draft adendum Songbanyu batal di 5.026 ms saat mengganti draft lama |
| 711 | 2026-10-27 | Lapor WA dari nomor yang TERCATAT di akun aktif diterima tanpa verifikasi dua arah 570 (pengirim dikenali dari nomor pesan masuk, nomor ganda tidak dijawab; sisa risiko salah ketik dibatasi usulan 707); audit `wa.lapor.lokasi` mencatat `nomorTerverifikasi`; nomor tak tercatat tetap ditolak; verifikasi 570 tetap untuk hal lain. Mengganti syarat di 706/710 |
| 710 | 2026-10-27 | WA: *lokasi* saja / *daftar lokasi* → daftar bernomor lokasi yang boleh diakses (urut nama, maks 30, lebih dari itu diminta nama/kabupaten); balas angka mengaktifkan lokasi lewat jalur tawaran `lokasi X`; batas tawaran lokasi 9 → 30 (pekerjaan tetap 9); tanda tanya tetap ke Tanya MARLIN |
| 709 | 2026-10-27 | WA: satuan tidak perlu diketik – angka selalu dalam satuan RAB, penolakan "satuan beda" dihapus (satuan yang diketik dipisah dari nama, tidak dipakai, disebut di balasan bila beda); kotak usulan WA: pilihan Pekerjaan (Combobox) sebelum Masukkan – angka dibawa, satuan ikut pekerjaan pilihan, usulan di luar RAB bisa dimasukkan ke pekerjaan lain; audit `lineageKeyDimasukkan`/`pekerjaanDiganti` |
| 708 | 2026-10-26 | Periode minggu dengan hari mulai bebas: `WeekMode` tujuh hari mulai (`senin_minggu` … `minggu_sabtu`) + `tujuh_hari`, dibaca dari satu tabel `HARI_MULAI` (hari mulai baru tanpa kode baru); diganti per paket (konversi kurva-S 427d); bawaan kontrak baru diatur di Sistem (AppSetting `kontrak.mode_minggu_bawaan`, `system.manage`); rencana mingguan ikut grid baru menurut nomor minggunya (`plan/rentang-rencana.ts`, juga untuk koreksi SPMK & pindah lokasi); Senin–Minggu & 7 hari dibuktikan identik dengan rumus lama |
| 707 | 2026-10-26 | Kiriman WA (volume + foto pekerjaan) jadi USULAN `wa_usulan`, bukan baris laporan (menggantikan "volume langsung jadi volume" 706); diputus siapa pun yang boleh mengisi laporan lewat kotak "Usulan dari WhatsApp" di laporan harian: Masukkan (jalur `upsertItem` + `pakaiFotoKeTujuan` yang sama, volume boleh dibetulkan) atau Buang (foto tetap di kantong); EWS `usulan_wa_menunggu` di Perlu Tindakan (tinggi bila ≥ 2 hari); foto WA bertanda "lewat WhatsApp" (`photos.wa_message_id`) |
| 706 | 2026-10-26 | Lapor lewat WhatsApp pribadi (nomor terverifikasi 570): `lokasi X` membuka sesi (ganti lokasi / `selesai` / 3 jam / 24.00 WIB); foto → kantong lokasi itu sebagai foto galeri (EXIF dulu, selain itu titik proyek bertanda + tanggal saja); nama pekerjaan → foto ditempel ke pekerjaan itu; volume yang diketik → `upsertItem` laporan DRAFT (satuan beda ditolak); `cariPekerjaanWa`: bentuk peN-, angka tidak pernah cocok ke kode item, yang mendekati selalu ditawarkan; balasan dirapel |
| 705 | 2026-10-24 | Hapus foto (Foto Cepat, laporan harian, kegiatan, hapus arsip asli) ikut menghapus salinan Lenovo berkas asli lewat satu fungsi `arsip-asli/hapus.ts`; Lenovo mati → dititipkan `berkas_pindah` `dihapus` dan diulang putaran pindah & arsip asli; hapus foto laporan harian kini juga membuang berkas aslinya di R2 (terlewat audit I-5). Sisa sebelum ini → OPEN_ISSUES FOTO-03 |
| 704 | 2026-10-24 | Foto Cepat: Putar kiri + Putar kanan di petak kantong dan tampilan besar (sebelumnya hanya kanan – putar kiri = tiga render ulang penuh di server + tiga versi tersimpan); kedua arah dalam satu form supaya satu putaran mengunci keduanya dan tidak ada dua render bersamaan yang saling menimpa `rotationDeg` |
| 703 | 2026-10-24 | `zod` 4.4.3 → 4.6.6 (advisory tinggi GHSA-mrhx-c7xc-m3w5 – memori habis saat validasi koleksi besar ber-batas) |
| 702 | 2026-10-24 | Unduh foto asli: berkas yang salinan R2-nya sudah dibuang dibaca dari arsip Lenovo (`bacaBerkasAsli`) dan dikirim langsung, bukan alamat R2 mati; arsip tak terhubung → 503 dengan sebab; dihapus permanen → 410 (dulu "diunggah sebelum arsip dinyalakan"). Salinan Lenovo yang tertinggal saat hapus foto → OPEN_ISSUES FOTO-02 |
| 701 | 2026-10-23 | `next` 16.3.8 → 16.4.1 (advisory kritis GHSA-2464-fhr4-w9xw & GHSA-673q-mjm6-r5xr – RCE tanpa login; tinggi GHSA-p3m5-59mp-jv5r – DoS Server Actions) |

### [601-700](./decisions/601-700.md)

| # | Tanggal | Keputusan |
|---|---|---|
| 700 | 2026-10-23 | Sinkron Kawal: rupiah berformat (Rp, titik/koma ribuan, `,-`) dibaca di semua field rupiah; `nilai` sarana berupa teks yang bukan angka disimpan kosong + dicatat (kolom `kawal_sync_runs.catatan`, spanduk di Pencocokan) dan TIDAK menggagalkan tarikan – satu-satunya pengecualian dari "gagal keras" 690, field lain tetap ketat; uji sambungan memberi label "teks rupiah berformat" |
| 699 | 2026-10-22 | Foto Cepat: jepret tetap langsung tersimpan (256), gambar kecil foto terakhir di samping rana membuka tampilan besar dengan "Buang foto ini" / "Kembali memotret" – membuang bekerja baik foto masih di HP, sedang terkirim, maupun sudah di kantong (`photoIds` dari aksi simpan); kantong mendapat tombol perbesar per foto → layar penuh dengan Pilih/Putar/Buang, ketukan petak tetap memilih |
| 698 | 2026-10-22 | Aktivasi adendum RAB (tombol lokasi, impor "jadikan RAB aktif", CCO paket) tidak lagi mengatur ulang kurva-S: baseline dibawa ke revisi baru apa adanya (titik, matriks mingguan, asal-usul, profil); pekerjaan baru dari adendum berbaris nol dan disebut; penyesuaian jadwal lewat Perbarui Kurva-S/Hitung ulang. Lokasi tanpa baseline tetap dibuatkan; lokasi yang masuk lewat CCO tetap mulai minggu berlakunya (527). Mengubah 027 butir 3 |
| 697 | 2026-10-22 | Pindah tanggal laporan harian (`daily_report.move_date`) dibuka untuk Program Director, Area Manager, Project Manager (semula super admin saja, DECISIONS 415); Site Manager tidak; membuka laporan final untuk mengubah isi tetap super admin saja |
| 696 | 2026-10-22 | Foto susulan: pekerjaan yang belum punya foto boleh diberi foto walau laporan sudah dikirim/disetujui/final (semua pelapor lokasi), lewat unggah langsung dan Foto Cepat; ditandai `Photo.addedAfterSubmitAt`, diberi keterangan di layar, ter-audit; pekerjaan yang sudah berfoto tetap terkunci; foto susulan boleh dihapus pengunggah/SM/SA, foto asli tidak; salinan Drive dibuang saat dihapus. Membalik sebagian aturan 28 Juli |
| 695 | 2026-10-22 | Parser Kawal: daftar `sarpras` diparse per sarana (bukan `z.union`) supaya masalah menyebut sarana ke berapa, field-nya, dan tipe yang diterima (tanpa nilai); bentuk yang isinya sama diterima: objek berkunci nomor (array PHP bolong), teks JSON berisi daftar, teks kosong. Kebijakan "satu baris rusak = tarikan ditolak" tetap |
| 694 | 2026-10-21 | Kawal tahap 4: aturan EWS `selisih_kawal` (kategori progress, arah ditulis, pagar minggu-0 dua sisi, hanya lokasi berjalan/terhenti) di `/perlu-tindakan`; ambang 5/10 pp bisa diatur `kawal.manage` lewat AppSetting (sepasang, tidak sah = bawaan); tabel per sarana di tab Kawal: sarana Kawal ↔ kategori RAB tingkat 1, usulan dari kemiripan nama (tunggal saja), keputusan orang di `kawal_sarana_maps`; progres kelompok dari `progresKelompokPerTanggal`; selisih per sarana tanpa warna karena makna angka sarana Kawal belum terbukti |
| 693 | 2026-10-19 | Kawal: makna `progres_final`/`progres_pelaksana`/`target_fisik`/`deviasi`/kurva `*_json` terbukti dari data sungguhan; Relatif belum – calonnya `realisasi_pengawas`/`realisasi_pelaksana`, uji sambungan menambah rasio terhadap rencana, tab menampilkan calon untuk `kawal.manage`; strip atas MARLIN \| Kawal dipisah garis diagonal merah + beda warna |
| 692 | 2026-10-19 | Ringkasan lokasi: samping kurva-S = laporan terakhir, rencana minggu ini, kendala terbuka; akses pengguna bersebelahan dengan penanda tangan lokasi; kotak cari Dasbor Eksekutif dihapus (mengulang cari di bilah atas) |
| 691 | 2026-10-19 | Kawal tahap 3: strip atas lokasi memuat MARLIN + Kawal di Rencana/Realisasi/Deviasi; tab "Kawal KNMP" per lokasi; halaman `/kawal` diurut selisih terbesar; selisih di `lib/kawal/compare.ts` (MARLIN − Kawal, 5/10 pp, pagar minggu-0); `kawal.view` semua peran; Relatif ditampilkan dengan keterangan karena belum terbukti |
| 690 | 2026-10-19 | Sinkron Kawal tahap 2: parser ketat dari bentuk yang terbukti (field hilang/tipe berubah = tarikan gagal, tanpa simpan setengah); snapshot append-only + hash isi (idempoten); pencocokan lokasi otomatis hanya bila bukti tunggal, sisanya antrean; `kawal.manage` (SA + PD); cron 06.13 WIB, workflow merah bila gagal; uji sambungan melaporkan hubungan antar angka untuk membuktikan jalur Relatif |
| 689 | 2026-10-18 | Sinkron Kawal KNMP: data Kawal = rujukan, bukan angka resmi; pembanding sederhana progres MARLIN vs tarikan Kawal terbaru, ambang 5/10 pp; semua peran boleh melihat (`kawal.view`); Relatif ditampilkan dengan keterangan; tahap 1 = akun tersandi di Sistem + uji sambungan yang melaporkan bentuk data tanpa nilai |
| 688 | 2026-10-17 | Satu agen (Claude) mengubah kode, commit dan push langsung ke `dev` tanpa cabang/PR/menunggu CI; sebelum commit cukup typecheck + lint + uji yang bersangkutan; PR `dev` → `main` selalu terbuka dan gerbang lengkap (unit, integrasi, build, CI termasuk E2E) dijalankan di sana, merge tetap perintah user; nomor keputusan diberikan penulis saat menulis |
| 687 | 2026-10-17 | Ponsel: tautan "‹ Paket …" di atas baris nama lokasi di semua tab, hanya bagi pemegang `package.view`; Pelaksana tidak diberi tautan paket (juga di header desktop) yang berujung layar "tidak punya izin" |
| 686 | 2026-10-17 | Mengubah 117: ganti nama lokasi hanya Super Admin + Program Director (kapabilitas `location.rename`, diperiksa pensil DAN `renameLocation`); sebelumnya AM & PM ikut lewat `location.manage`. Koordinat tetap `location.manage` (koreksi, diperbolehkan user) |
| 685 | 2026-10-17 | Kartu "Akses pengguna" di Ringkasan lokasi: paling banyak 5 orang + jumlahnya disebut, tanpa nomor WA; daftar lengkap, cari, Cabut, dan formulir tambah di `PanelGeser` |
| 684 | 2026-10-17 | Cari Cepat ⌘K / Ctrl+K di topbar: lompat ke lokasi atau paket dari halaman mana pun; isinya = yang boleh dibuka (penugasan, organisasi, capability, arsip pencabutan), dimuat saat dibuka; lokasi dibuka di tab yang sama; "Terakhir dibuka" dari kunjungan di peramban itu |
| 683 | 2026-10-16 | Tab "Foto Sarpras": foto laporan harian dipilah per sarana & prasarana (kategori RAB tingkat 1), slide urut tanggal dengan progres sarana s/d tanggal foto (`progresKelompokPerTanggal`, = Progres per Kategori mingguan), saring per pekerjaan, satu foto per minggu; PDF 0% – 50% – 100% |
| 682 | 2026-10-16 | Mengubah 234: super admin UTAMA boleh mengaktifkan revisi RAB tanpa dua persetujuan (tombol Aktifkan draft & impor "Jadikan RAB AKTIF"), hanya bila diminta + ketik `AKTIFKAN #N`; audit `rab.aktivasi_tanpa_persetujuan`, riwayat revisi menandai; peran lain tetap empat mata |
| 681 | 2026-10-16 | Berkas yang tidak sama persis dengan RAB aktif tetap bisa mengisi harga satuan yang KOSONG (volume & jumlah item itu cocok; pasangan lewat identitas, lalu nama + volume + jumlah tunggal) – tombol "Isi N harga satuan yang kosong", tanpa revisi baru; perbedaan lain tidak disentuh |
| 680 | 2026-10-15 | RAB aktif yang salah terbaca dibetulkan di tempat (item, induk, volume, jumlah sama → harga satuan/satuan/nama/nomor diterapkan ke revisi aktif, tanpa revisi baru & tanpa empat mata; `valueDone` harian dihitung ulang); berkas yang mengubah kontrak tetap adendum dan pratinjau mengatakannya |
| 679 | 2026-10-15 | CCO: TAMBAH/KURANG tersembunyi tetap dikenali (judul blok untuk susunan, angka tidak dibaca); harga satuan dari kolom harga blok hasil yang terbukti (item baru adendum); pilihan kolom tangan menjangkau seluruh kolom terlihat, bukan hanya A–X |
| 678 | 2026-10-15 | Kurva-S paket diunduh sebagai PDF & Excel: lembar Time Schedule KKP yang sama, satu baris per lokasi (bobot = porsi RAB), angka dari `gabungKurvaS`; lokasi yang tidak ikut disebut di catatan |
| 677 | 2026-10-15 | Kurva-S paket: realisasi tiap lokasi digambar tipis berwarna tetap di bawah garis paket (bisa disembunyikan); semua Kurva-S web menampilkan angka minggu yang disorot; kop Laporan Progres Mingguan menyebut Nilai Kontrak Lokasi (RAB + PPN) di samping nilai paket |
| 676 | 2026-10-14 | Dokumen diunduh dengan nama saat diunggah (bukan token arsip): `/api/documents/<id>` → `/api/documents/<id>/<nama>` yang menyerahkan isinya sendiri, tidak kedaluwarsa; `alamatBerkas` membawa nama (Lenovo di ruas alamat, R2 lewat presign); jenis tak aman diunduh, bukan dibuka di tab |
| 675 | 2026-10-14 | Impor RAB: sel "DIBUAT OLEH," di baris pekerjaan (bukan romawi kembar) menghentikan pembacaan – baris pekerjaan tak lagi dianggap tanda tangan; item bernilai tanpa satuan disebut di pratinjau |
| 674 | 2026-10-14 | Laporan Rencana & Realisasi Mingguan per Kategori (rencana vs realisasi tiap kategori × M1..Mn, % terhadap kategori) – cetak, PDF, Excel; rumus dari kurva-S |
| 673 | 2026-10-14 | Impor RAB: angka bacaan ≠ yang akan disimpan → layar menanyakan sheet & kolom (bukan jalan buntu); tetap tidak menyimpan sebelum sama |
| 672 | 2026-10-13 | Kontrak tahun tunggal selesai paling lambat 31 Desember (`akhirKontrak`), kotak centang tahun jamak; data lama + kolom minggu kurva-S ikut dibetulkan |
| 671 | 2026-10-12 | Koreksi 670: sub-kategori hanya node `sub` (tanpa baris "pekerjaan lain"), halaman tampil di layar Laporan, kop satu sumber di web/PDF/Excel + logo penyedia·konsultan·pemberi tugas; tanda tangan PDF tidak meluber |
| 670 | 2026-10-12 | Laporan mingguan: halaman baru "LAPORAN PROGRES MINGGUAN" per kategori & sub-kategori (format Lampiran Termin) di cetak, PDF, dan Excel; angka dari baris rincian yang sama |
| 669 | 2026-10-11 | Analisa AI urutan RAB hanya dari tombol pengguna di Rencana – tidak otomatis saat impor/aktivasi RAB; RAB berganti → layar menyebut analisa lama tidak dipakai |
| 668 | 2026-10-11 | Cetak dari aplikasi terpasang (PWA): Buka PDF / Bagikan (iPhone) / Buka di peramban `?cetak=1`; PDF baru rencana mingguan & Time Schedule; tautan cetak dibuka di tempat; area aman layar |
| 667 | 2026-10-11 | RAB aktif langsung dianalisa AI per bangunan (urutan, prasyarat, kritis, cuaca) → dasar saran rencana mingguan; volume tetap hitungan kode; saran: 0% sebelum SPMK, "tertinggal" hanya yang jatuh tempo, pilih per baris |
| 666 | 2026-10-11 | Dokumentasi foto per bangunan di Drive: `6. DOKUMENTASI/<Lokasi>/<Bangunan>` berisi SHORTCUT ke foto laporan harian (tanpa salinan); bangunan = kategori RAB tingkat 1 revisi aktif; foto lama diisi bertahap |
| 665 | 2026-10-11 | Baris RAB terbaca tapi tak satu pun bernilai (kolom harga/jumlah salah tebak) → user DITANYA sheet & kolomnya, bukan galat buntu "Tidak ada baris RAB yang terbaca" |
| 664 | 2026-10-10 | Impor RAB tidak lagi berhenti dengan "Sheet RAB tidak ditemukan" saat daftar sheet tak terbaca: `<sheet></sheet>` & awalan namespace dikenali, nama ber-kutip cocok; .xls/rusak/semua tersembunyi disebut sebabnya |
| 663 | 2026-10-10 | "Muat ulang cuaca" tidak lagi menghapus isian tenaga/jam kerja yang belum disimpan: kategori cuaca dikeluarkan dari kunci pemasangan ulang form Pelengkap (`kunciBadanPelengkap`) |
| 662 | 2026-10-10 | Penanda tangan laporan mengikuti susunan pengawas BANUSA (harian WSP–Pengawas Lapangan–Pelaksana; mingguan & Kurva S lokasi WSP–Koordinator TL–Manajer Proyek; bulanan PPK–Team Leader–Manajer Proyek); isian TL, Koordinator TL, Quality Surveyor, Manajer Proyek, Site Manager |
| 661 | 2026-10-08 | Berkas di arsip Lenovo dialihkan dengan alamat RELATIF (`alihkanKeBerkas`): enam route menyusunnya dari `req.url` yang di Railway berisi alamat dalam server 0.0.0.0:8080 – dokumen, foto, surat, lampiran lama tidak bisa dibuka |
| 660 | 2026-10-08 | Laporan harian: tombol hari sebelum/sesudah (dengan status harinya) di bawah judul, sekali klik; strip "Hari sekitar" berpusat pada tanggal yang dibuka (3 sebelum, 3 sesudah, tidak melewati hari ini) |
| 659 | 2026-10-08 | Cuaca dari satelit juga memperbarui laporan disetujui dan final (hanya isian manual yang tidak disentuh): bagian cuaca snapshot diganti, PDF Drive diganti tanpa foto (`laporan_harian_pdf`), laporan mingguan di Drive diantre ulang bila kode cuaca harinya berubah; putaran tiap jam memeriksa 7 hari terakhir – laporan terlambat & data satelit terlambat ikut disusul |
| 658 | 2026-10-08 | `next` 16.3.6 → 16.3.8 (advisory high GHSA-cjq9-62q9-8jv4, SSRF Image Optimization) |
| 657 | 2026-10-08 | Pola cuaca: tombol selalu Open-Meteo; pukul 04.00 WIB laporan kemarin (belum disetujui/final, bukan manual) diperbarui senyap per jam – satelit bila bisa disimpulkan, Open-Meteo selebihnya; cron 04:02 WIB + susulan per jam; snapshot final (Drive) membawa hasilnya; menggantikan pilihan sumber 655 |
| 656 | 2026-10-07 | Kode varian huruf "d.1" (adendum harga timpang: kelebihan volume pakai harga HPS) dibaca sebagai item sejajar "d" – sebelumnya dibuang diam-diam sehingga tidak terjumlah; baris bernilai berkode asing kini disebut di pratinjau; daftar pemasangan item & peringatan realisasi menyebut jalur induk |
| 655 | 2026-10-07 | Sumber cuaca otomatis bisa dipilih di Sistem: Open-Meteo (bawaan, model) atau satelit – awan Himawari-9 (NOAA S3, dibaca lewat HTTP Range) + hujan JAXA GSMaP Gauge NRT (FTP, akun diisi di Sistem, sandi tersandi di basis data); jam tanpa data cukup dan jam yang belum lewat dikosongkan; layar Bandingkan per jam |
| 654 | 2026-10-07 | Setiap pesan MARLIN di WhatsApp menyebut asalnya: tombol aplikasi → "atas permintaan Nama (Peran)", jawaban di grup mengutip pesan penanya (cadangan tanpa kutipan bila 4xx), terjadwal → "Pesan otomatis MARLIN – … Tidak ada yang memintanya"; outbox mencatat diminta_oleh_id + peminta |
| 653 | 2026-10-07 | Impor jadwal Excel apa adanya boleh memuat nilai minus (penyesuaian sesudah CCO) asal total 100%, kumulatif tetap 0–100%, dan bobot akhir tiap pekerjaan tidak negatif; kurva hasil impor boleh turun (disebut), kurva otomatis/manual tetap wajib naik; 275 tidak diubah |
| 652 | 2026-10-07 | Backup volume tiap item menyebut sumbernya di revisi mana pun (berkas tertaut / diwarisi bila volume sama / isian MARLIN jumlah×P×L×T / belum + sebab); analisa kontrak diwarisi bila harga satuan sama; Template Adendum ditelusuri; draf analisa AI untuk item tanpa analisa (mencabut "belum" 326 dgn syaratnya: draf, diterima orang, sumber "ai" terpisah di layar & Excel) |
| 651 | 2026-10-06 | Backup volume, analisa, dan bahan & upah dibaca LEWAT RUMUS dari berkas RAB (sheet tersembunyi yang dirujuk ikut, disebut) dan disimpan per revisi terpisah dari angka resmi; tampil per item; analisa kontrak jadi dasar RAPL (AHSP PUPR hanya cadangan); data lama dilengkapi dari berkas arsip lewat Periksa → Simpan di Sistem |
| 650 | 2026-10-05 | Cadangan ke Google Drive akun 2TB: database harian tersandi (pg_dump → AES-256-GCM, retensi 30 hari + 12 bulanan) dan berkas (foto asli/ber-cap, dokumen, surat, lampiran; yang tinggal satu salinan di Lenovo lebih dulu); sambungan Google kedua `drive.file`; cron tiap jam; peringatan WA; `docs/CADANGAN_SETUP.md` |
| 649 | 2026-10-04 | Halaman "Realisasi tidak terbobot" (RAB → Tidak terbobot): pekerjaan yang sudah dilaporkan tapi itemnya hilang dari RAB aktif; penanda di laporan harian dan riwayat input; fungsi kanonik `volumeTidakTerbobotByLineage` |
| 648 | 2026-10-03 | Pencarian pekerjaan harian menyebut "Menampilkan 25 dari N" + tombol "Tampilkan semua" (dulu hasil ke-26 dst. hilang diam-diam); pencarian per kata, urutan bebas; susulan: cari lokasi di Dasbor Eksekutif tidak lagi meluber keluar layar HP dan tidak memotong di 8 |
| 647 | 2026-10-03 | Kotak pilih pekerjaan di input harian menyebut sub-kategori ("7. Pekerjaan Kolom") di bawah kategori – item bernama sama (7.a/8.a/10.2.a) tidak lagi tampak kembar; pencarian ikut mencocokkan sub-kategori |
| 646 | 2026-10-01 | Teks sistem (layar, WA, PDF) ditulis ulang supaya wajar dibaca: kalimat pendek, sapaan "Anda", tanpa campur Inggris & istilah mesin; nama fitur seragam "Tanya MARLIN"/"Buat Laporan"; aturan bahasa di CLAUDE.md |
| 645 | 2026-10-01 | Berkas lama (foto ber-cap, dokumen, surat, lampiran) dipindah R2 → arsip Lenovo, tertua dulu: umur > 14 hari + jaga R2 < 90% batas 10 GB; satu pintu `penyimpanan/berkas.ts`, link tetap (`/api/berkas/<token>` untuk yang sudah pindah); sakelar di Sistem |
| 644 | 2026-10-01 | Lebar teks cap foto diukur dari metrik glyph DejaVu (bukan faktor huruf kapital, kelebihan ±24%); nama pekerjaan dibungkus dua baris – "CV. Putera…" tidak lagi terpotong bila muat |
| 643 | 2026-10-01 | Foto laporan harian membawa logo pelaksana ke cap (tiga jalur lupa meneruskan `companyLogoKey`); parameternya wajib supaya typecheck menangkap jalur yang lupa |
| 642 | 2026-10-01 | Kop/logo/stempel diperkecil di peramban sebelum dikirim (`FileInput perkecilKe`); kiriman berberkas yang ditolak server perantara diberi pesan Indonesia yang menyebut ukuran & penyebab, bukan "coba tekan lagi" |
| 641 | 2026-10-01 | `next` 16.3.4 → 16.3.6 (advisory kritis GHSA-vcvr-r3jv-pc5j, RCE next/og) |
| 640 | 2026-10-01 | Penanda server uji: kepala aplikasi kuning bergaris + lencana "SERVER UJI · DEV", pita di halaman masuk, awalan `[DEV]` di judul tab; `PENANDA_LINGKUNGAN` atau `APP_ENV` non-produksi; produksi tanpa penanda |
| 639 | 2026-10-01 | Data demo seed dev/test mengikuti hari seed: tanggal seed-data digeser dari acuan 2026-06-15, realisasi tiap lokasi = rencana + deviasi sasaran beragam (10 aman, 4 terlambat ringan, 2 kritis) lewat laporan final mingguan |
| 638 | 2026-09-30 | Kop/logo/stempel perusahaan tidak lagi gagal tersimpan diam-diam: pesan di sebelah Simpan, `FileInput` ikut kosong saat formulir di-reset (React me-reset sesudah aksi GAGAL sekalipun), pesan sukses menyebut aset yang berubah, format dibaca dari isi berkas, batas 8 MB, pesan validasi Indonesia per kolom; Bandingkan RAB memisah selisih pembulatan Rp 1 |
| 637 | 2026-09-30 | Bandingkan RAB aktif dengan RAB sebelumnya: `/lokasi/[slug]/rab/bandingkan`, bawaan aktif vs revisi tepat sebelumnya, pilihan bebas antar revisi non-draft, `diffRevisions` + `totalValue` (tanpa formula baru) |
| 636 | 2026-09-30 | Hapus revisi RAB adendum yang keliru (super admin utama, `rab.revision_purge`, ketik `HAPUS #N`): laporan dipindah ke revisi pengganti, pemangkasan dikembalikan lalu dicek ulang ke RAB aktif, kurva-S revisi ikut dihapus; tolak aktif/draft/HPS awal/CCO/kurva-S aktif/item tanpa padanan |
| 635 | 2026-09-30 | AI MARLIN Fase 0 (spesifikasi + koreksi validasi): kode galat dari status DAN isi, retry hanya galat sementara, tenggat total per jawaban, provider cadangan opsional (`AiRun.fallbackFrom`), kegagalan web tercatat lengkap, alarm dinilai saat run gagal dicatat (bukan cron yang nyatanya jalan tiap 3–6,5 jam), batas jawaban bebas WA 3.000 token/60 dtk/tenggat 90 dtk, deteksi jawaban terpotong, tes koneksi jalur JSON, job WA macet diambil ulang |
| 634 | 2026-09-30 | Logo & gambar identitas: tiap unggahan logo/kop/stempel perusahaan dan tanda tangan/stempel/logo kontrak & lokasi menulis berkas BARU (tidak menimpa laporan final, tidak basi di cache); logo tersimpan tampil di laci & daftar master perusahaan; logo cap yang gagal dimuat tidak terkunci kosong; audit penyimpanan memeriksa gambar identitas yang hilang |
| 633 | 2026-09-30 | Perbaiki cap dari galeri foto: saringan + halaman galeri ikut lewat `?dari=` dan tombol "← Galeri Foto" kembali ke sana, tepat di foto yang diedit (digulir + dibingkai) |
| 632 | 2026-09-30 | Galat WAHA "must include an id property" (bug WhatsApp Web engine WEBJS, semua kiriman berkas/gambar) diterjemahkan jadi instruksi "perbarui image WAHA"; galat lain dari dalam WhatsApp Web disebut sumbernya tanpa stack; pesan galat di baris laporan harian tidak lagi mendesak kolom keterangan |
| 631 | 2026-09-30 | Insiden produksi: 17 foto kehilangan berkas ber-cap + thumbnail – dua pekerja cap latar mengerjakan foto yang sama, yang kalah membuang kunci yang ternyata HIDUP (kunci keluaran tetap `<dasar>.webp`). Kunci keluaran kini unik per pengerjaan, yang kalah hanya membuang kunci tak dirujuk; tombol "Buat ulang foto yang hilang" merender ulang dari berkas asli di kunci yang SAMA |
| 630 | 2026-09-29 | Reset seluruh laporan harian satu lokasi (laporan, foto laporan – Foto Cepat dibiarkan –, temuan/verifikasi/kendala yang menempel; berkas R2 + arsip dingin dihapus total) – super admin UTAMA saja, konfirmasi ketik nama lokasi; riwayat append-only terhapus hanya sebagai ikutan induknya |
| 629 | 2026-09-29 | Tag lokasi bawaan kamera = KOORDINAT saja; alamat/nama wilayah + tanggal tidak lagi menyembunyikan lokasi MARLIN (mengoreksi 617); foto yang terlanjur dicap ulang otomatis lewat pembaca susulan |
| 628 | 2026-09-28 | OCR foto: antrean menunggu worker bebas sesudah batas waktu; di latar tidak ada foto yang dilewati (batas 60 dtk), yang tetap gagal ditandai `ocrPending` dan dibaca susulan dari berkas asli lalu capnya dirender ulang otomatis |
| 627 | 2026-09-28 | Impor CCO: sheet "CC 0" dikenali sebagai CCO (tak lagi kalah oleh "Detail RAB"); blok hasil boleh berada di depan tambah/kurang (Kontrak · CC 0 - 1 · TAMBAH · KURANG), peran tetap harus terbukti |
| 626 | 2026-09-28 | Laporan mingguan WA: penjadwal & tombol manual paket memakai syarat tujuan yang sama dengan pengirim (grup paket ATAU grup kabupaten lokasi) – paket ber-grup kabupaten saja kini terkirim |
| 625 | 2026-09-28 | Harga satuan TIDAK PERNAH diturunkan dari jumlah ÷ volume (mencabut bagian 623/624 – tak pernah diizinkan); CCO berharga tersembunyi → bertanya dgn menyebut kolomnya; kolom tersembunyi dilewati, tak memotong blok; Suradadi: harga dari blok CCO-01 + baris "II. PPN…" bukan item; Pasir: kolom VOL dipilih lewat pembuktian |
| 624 | 2026-09-27 | Impor RAB BERTANYA sheet & kolom (volume · satuan · harga satuan/jumlah÷volume · jumlah) bila pembacaan tak bisa dipastikan, alih-alih galat; pratinjau selalu menyebut sheet & kolomnya dan bisa diganti; kolom tersembunyi tak ditawarkan; posisi bawaan tanpa judul tak lagi ditebak diam-diam |
| 623 | 2026-09-27 | Impor CCO: kolom tersembunyi memotong blok & tidak dibaca; blok dasar melewati kolom BOBOT; harga satuan tak terlihat → jumlah ÷ volume blok hasil; sheet berbentuk CCO yang tak terbukti ditolak, tidak dibaca dari HPS/penawaran; sheet RAB yang gagal dilaporkan langsung (server tidak kehabisan memori) |
| 622 | 2026-09-26 | Perbaikan cap membaca ulang berkas asli: tag bawaan & tata letak dinilai dengan aturan terbaru; menyimpan tanpa ketikan boleh bila aturan terbaru mengubah sesuatu; nilai yang diketik tetap menang |
| 621 | 2026-09-26 | Cap: logo + panel perusahaan boleh berdampingan di satu sisi; baris tulisan di pita atas/bawah dianggap menempel ke tepi (logo tak terbaca OCR); lintasan OCR tulisan gelap hanya untuk letak; gradasi blok atas lebih tipis. Cap baku tidak berubah |
| 620 | 2026-09-26 | Periksa penyimpanan R2 selesai pada bucket sungguhan: kunci di dalam JSON dipungut SATU kueri per kolom (bukan per kandidat × kolom), termasuk URL ber-encode dan JSON-dalam-teks; pembersihan hapus borongan 1.000 per permintaan |
| 619 | 2026-09-26 | Cap MARLIN menyingkir dari cap aplikasi kamera: letak tulisan lama (OCR) disimpan per foto; dari 12 susunan dipilih yang paling sedikit menutupnya; bayangan setempat bila pitanya berisi tulisan lama; foto tanpa tulisan = tata letak lama persis |
| 618 | 2026-09-26 | Simpan foto tidak menunggu cap: berkas asli + baris dulu (`stamp_pending`), cap/thumbnail/tag dikerjakan di latar; PDF/WA/Drive/snapshot selalu menunggu cap; perbaikan cap & arsip dingin menghormati status menunggu; HEIC tetap langsung |
| 617 | 2026-09-25 | Tag bawaan foto dibaca dari TULISAN di foto (OCR lokal Tesseract, tanpa layanan AI): tag lokasi yang sudah ada → cap MARLIN tanpa lokasi/koordinat; tanggal yang sudah ada → tanpa tanggal-jam; kegiatan, pelapor, Photo ID selalu dicetak |
| 616 | 2026-09-25 | Lokasi yang dicabut dari kontrak tidak menerima input baru (laporan harian, foto, kegiatan, kendala) sejak tanggal berlakunya; ditandai "Dicabut" di pemilih lokasi, kepala lokasi, dan spanduk tiap tab |
| 615 | 2026-09-25 | Arsip dingin berkas asli: putaran dibatasi WAKTU (paralel 3, sampai antrean habis), dijalankan di latar oleh tombol/cron – bukan lagi 3 berkas per jam |
| 614 | 2026-09-24 | Dua persetujuan = BERLAKU (lokasi keluar/masuk angka paket hari itu, RAB adendum diaktifkan dari lokasi); nomor CCO administrasi yang menyusul di Kontrak & Adendum – mengoreksi 613 |
| 613 | 2026-09-24 | Adendum satu pintu: draft RAB & cabut/tambah lokasi lahir tanpa CCO, diberlakukan bersama di Kontrak & Adendum; nilai CCO diturunkan dari RAB, boleh diketik ulang (selisih tercatat) |
| 612 | 2026-09-24 | Folder laporan harian/mingguan/bulanan dilewati impor Drive – MARLIN menerbitkannya sendiri; folder lain tetap ditawarkan |
| 611 | 2026-09-24 | Satu draft adendum per lokasi: impor baru menggantikan + baris laporan ikut pindah lewat lineageKey, satu transaksi; yang tak berpadanan ditolak dengan daftarnya |
| 610 | 2026-09-24 | Akun Executive View disembunyikan dari panel Akses lokasi (disaring di server); catatannya TETAP, tidak menyebut jumlah |
| 609 | 2026-09-24 | Layar lokasi bertanya ke grupUntukLokasi, bukan ke package.waGroupId – tombol kirim WA mati padahal grup KABUPATEN sudah dipasang |
| 608 | 2026-09-23 | Pesan penolakan impor menyebut BARIS Excel-nya (excel_row dibawa parser → FlatNode); nama item saja tidak menunjuk apa pun |
| 607 | 2026-09-23 | Tab basi sesudah deploy dikenali dari UMUR server (uptimeMs vs performance.now), bukan dari kalimat galat yang cuma ada di log |
| 606 | 2026-09-23 | Volume/jumlah negatif DITOLAK MARLIN sejak pratinjau dengan menyebut barisnya – bukan dilempar sebagai constraint Postgres yang tak terbaca |
| 605 | 2026-09-23 | Item laporan harian menyebut jalur kategori & sub-kategorinya (kode + nama); ditelusur per node id, bukan lineageKey |
| 604 | 2026-09-21 | Kolom Excel yang di-hide tidak pernah dipakai (aturan baris berlaku juga untuk kolom); blok tersembunyi jadi batas + disebut di pratinjau |
| 603 | 2026-09-21 | Tombol dalam satu baris aksi seragam: variant & ukuran ikon disalin dari tetangganya; `ghost` hanya untuk aksi bawahan |
| 602 | 2026-09-21 | Riwayat input per item pekerjaan (tanggal kerja vs kapan diketik); angka realisasi di pratinjau adendum jadi tautan |
| 601 | 2026-09-21 | Kolom Jumlah unduhan RAB jadi rumus `ROUND(vol×harga,0)` (membalik 212); selisih rekalkulasi disebut + dipilah sebabnya |

### [501-600](./decisions/501-600.md)

| # | Tanggal | Keputusan |
|---|---|---|
| 600 | 2026-09-21 | Pembanding kontrak pindah ke tabel kategori pratinjau impor; sheet sumber disebut; kunci baris jadi `lineageKey` |
| 599 | 2026-09-21 | Pratinjau RAB menampilkan sub-kategori (rupiah + cacah item); impor adendum diadu kanan-kiri per item |
| 598 | 2026-09-21 | `<form>` bersarang mematikan tombol tanpa galat – borang massal jadi bersebelahan + `form="id"`; dijaga pemindai |
| 597 | 2026-09-20 | Grup WA kabupaten tuntas: kunci penjadwal pindah ke grup, jalur masuk menyempit, layar pemasangan per kabupaten |
| 596 | 2026-09-20 | Grup WA per kabupaten, terkurung DI DALAM paket (FK komposit); grup paket tetap jadi bawaan |
| 595 | 2026-09-20 | Tempel deret dari Excel di editor %-mingguan (paste handler, bukan grid – tempel-rentang AG Grid itu Enterprise) |
| 594 | 2026-09-20 | State editor klien mati bersama versi baseline-nya (key), supaya angka & kurva ikut berubah tanpa reload browser |
| 593 | 2026-09-19 | Popover dijangkar ke pemicunya (pembungkus menyusut), dan minggu yang DIBACA orang tidak di-clamp – "22/22" vs "ke-23" di satu layar |
| 592 | 2026-09-19 | Tata letak baris aksi dimiliki barisnya; judul bagian PDF tak berpisah dari isinya; teks panjang dipotong dengan diukur; "ke-23 / 22" diganti kalimat |
| 591 | 2026-09-19 | Kurva-S bawaan berprofil "awal lambat" (rasio 15 titik dibaca sebagai bentuk); impor RAB menawarkan pilihan, tidak memaksakan |
| 590 | 2026-09-19 | "Kronologi" WhatsApp jadi LAPORAN LENGKAP satu lokasi – satu snapshot kanonik untuk layar, PDF, deck, dan WA; tanpa AI |
| 589 | 2026-09-19 | Tema deck paparan: empat variasi rupa (sampul, palet, judul), susunan slide dan angkanya tak tersentuh |
| 588 | 2026-09-18 | Pindah lokasi menolak draft RAB yang terikat adendum paket asal – revisi aktif = riwayat, draft = salah atribusi |
| 587 | 2026-09-17 | Pagar "lokasi kosong" menghitung ISI, bukan perancah sistem – milestone template & antrean Drive bukan penghalang |
| 586 | 2026-09-17 | Kolom JUMLAH kosong: subtotal berkas yang memutuskan dipakai-tidaknya cadangan volume × harga, barisnya disebutkan |
| 585 | 2026-09-16 | Cabut lokasi dari paket berkontrak – pasangan koreksi DECISIONS 187; riwayat status ikut lokasinya, append-only tetap |
| 584 | 2026-09-14 | Audit batas akses, mutasi serentak, dan retensi snapshot – 19 API ikut pagar ganti-password, Prisma dipaksa UTC |
| 583 | 2026-09-16 | Jadwal tersimpan harus meliput SELURUH kategori RAB aktif – dua pembaca kanonik berhenti berselisih |
| 582 | 2026-09-16 | Kode kategori RAB tidak unik – pencocokan jadwal Excel memakai nama bila kodenya kembar (E2E kurva-S merah) |
| 581 | 2026-09-16 | Lokasi kembar: guard nama di addTargetLocation & pindahkanLokasi, pendeteksi yang terlanjur ada di /sistem |
| 580 | 2026-09-16 | Kolom progres agregat di daftar paket – satu angka, satu nama dengan KPI ringkasan paket |
| 579 | 2026-09-15 | Pindahkan lokasi ke paket lain – super admin, dua jalur (paksa & CCO); lingkupLokasi sadar-paket |
| 578 | 2026-09-15 | Akhir kontrak = SPMK + durasi; SPMK titik nol – pembaca & kolom minggu baseline disamakan |
| 577 | 2026-09-15 | Audit `dev`: 26 temuan kritis & tinggi diperbaiki; semantik tanggal akhir kontrak ditahan untuk user |
| 576 | 2026-09-14 | Kode verifikasi WA ditahan pagar nomor pribadi – dan layar mengaku sudah mengirimnya |
| 575 | 2026-09-14 | Frasa verifikasi WA tidak pernah dilempar ke AI, dan tidak diganti selagi masih berlaku |
| 574 | 2026-09-14 | Tautan verifikasi WA pakai api.whatsapp.com, dan JID tidak ditampilkan mentah |
| 573 | 2026-09-13 | Verifikasi WA dikirim SEKALI KETUK, bukan disalin manual |
| 572 | 2026-09-13 | `pnpm build` masuk gerbang sebelum merge ke main |
| 571 | 2026-09-13 | Akses pengguna terlihat DI halaman lokasinya |
| 570 | 2026-09-13 | Verifikasi nomor WhatsApp DUA ARAH, sekali seumur akun |
| 569 | 2026-09-13 | Layar arsip menyebut "berapa yang sudah di mesin arsip" |
| 568 | 2026-09-12 | Berkas KKP diuji sebagai KORPUS, bukan satu berkas |
| 567 | 2026-09-12 | Batas heap V8 dihitung dari ukuran kontainer, bukan dibiarkan ditebak |
| 566 | 2026-09-12 | Blok CCO KKP boleh memakai kolom VOLUME & SATUAN bersama |
| 565 | 2026-09-12 | Bolak-balik adendum dijaga UTUH lewat basis data, bukan per potongan |
| 564 | 2026-09-12 | Persetujuan empat mata menyebut yang berhasil, bukan hanya yang kurang |
| 563 | 2026-09-12 | Induk baris DITULIS di template adendum, tidak ditebak dari lineageKey |
| 562 | 2026-09-12 | Nilai kategori template adendum menjumlahkan item bersarang |
| 561 | 2026-09-12 | Identitas template adendum dipakai APA ADANYA, tidak ditebak ulang |
| 560 | 2026-09-11 | DECISIONS dipecah: indeks yang dibaca, arsip yang dibuka seperlunya |
| 559 | 2026-09-11 | Kerusakan arsip ditangani sendiri; peringatan hanya untuk yang butuh orang |
| 558 | 2026-09-10 | "Sudah masuk belum?" dijawab dengan bertanya ke mesinnya, bukan membaca catatan sendiri |
| 557 | 2026-09-10 | Batas jumlah lokasi memotong daftar, bukan menolak menjawab |
| 556 | 2026-09-10 | Nama lokasi yang tertulis tidak boleh lenyap jadi "seluruh katalog" |
| 555 | 2026-09-10 | Header Cloudflare Access wajib di SEMUA jalur keluar, termasuk pemeriksaan kesehatan |
| 554 | 2026-09-10 | MARLIN bicara dialek gateway yang sudah berjalan, bukan sebaliknya |
| 553 | 2026-09-10 | Uji sambungan mengenali lawan bicaranya sebelum mengirim |
| 552 | 2026-09-10 | "Sudah tersambung belum?" dijawab tombol, bukan dugaan |
| 551 | 2026-09-10 | Penerima arsip dingin ikut dikirim, bukan diserahkan sebagai spesifikasi |
| 550 | 2026-09-10 | Gerbang keamanan & lisensi merah di main, plus penelusur Next 16.3 |
| 549 | 2026-09-09 | Arsip dingin berkas asli: R2 tetap persinggahannya, tanpa Railway Volume |
| 548 | 2026-09-09 | "Yatim" harus berarti benar-benar tidak dipakai |
| 547 | 2026-09-09 | HEIC iPhone dibongkar dekoder sendiri, bukan disimpan mentah |
| 546 | 2026-09-09 | Isi penyimpanan R2 diperiksa dan dibersihkan dari LAYAR, bukan terminal |
| 545 | 2026-09-09 | Baris tersembunyi disebut satu per satu, bukan cuma dihitung |
| 544 | 2026-09-07 | Impor ditolak bila yang akan disimpan ≠ yang dibaca dari berkas |
| 543 | 2026-09-07 | Baris induk berharga: nilainya dihitung, anaknya naik jadi saudara |
| 542 | 2026-09-07 | Kategori yang DINOLKAN adendum tetap diimpor, bukan dibuang |
| 541 | 2026-09-07 | Blok hasil CCO = blok BERIKUTNYA sesudah tambah/kurang, bukan yang paling kanan |
| 540 | 2026-09-07 | Label di sampul bukan header tabel; bacaan yang mustahil ditolak |
| 539 | 2026-09-07 | Balon keterangan lokasi dipasang sekali, lalu dipindahkan |
| 538 | 2026-09-06 | Bawaan penanda peta (berkelompok / satu per satu) diatur di layar Sistem |
| 537 | 2026-09-06 | Pengelompokan penanda bisa dimatikan; hilangnya pilihan lapisan dikatakan |
| 536 | 2026-09-06 | Peta di layar HP: legenda tidak menumpang, halaman peta satu panel |
| 535 | 2026-09-06 | Bingkai awal peta = kotak lokasi, bukan seluruh Indonesia |
| 534 | 2026-09-06 | Worker MapLibre disajikan sendiri — akar peta abu-abu yang sebenarnya |
| 533 | 2026-09-06 | Koordinat janggal di impor katalog DITOLAK dan dilaporkan, bukan ditebak |
| 532 | 2026-09-06 | Peta dasar tinggal di VOLUME, sumbernya bisa diketik, dan isinya diperiksa sebelum dipakai |
| 531 | 2026-09-06 | Peta pindah ke MapLibre GL JS + peta dasar milik sendiri |
| 530 | 2026-09-06 | Katalog lokasi dirampingkan: hanya kolom yang dipakai MARLIN |
| 529 | 2026-09-06 | Arsip pencabutan lokasi (super admin), menu lingkup pindah ke tab Lokasi, pencarian penugasan melebar |
| 528 | 2026-09-06 | Katalog lokasi dari MASTER DATA KNMP: aktif saja, tanpa data perusahaan, bisa disunting di tempat + peta |
| 527 | 2026-09-05 | Adendum boleh MENAMBAH dan MENCABUT lokasi — ditandai, bukan dihapus |
| 526 | 2026-09-05 | Halaman paket: kurva-S gabungan + adendum berjalan yang terlihat |
| 525 | 2026-09-05 | Dokumen CCO memakai harga BERKAS untuk sisi CCO-01, dan KET bukan tebakan dari volume nol |
| 524 | 2026-09-05 | Sel bercampur huruf bukan angka, dan tabel RAB berakhir di blok tanda tangan |
| 523 | 2026-09-05 | Perapian bahasa hanya di form EDIT — bukan di form buat, bukan di finalisasi |
| 522 | 2026-09-05 | Lapisan layar penuh lewat satu pintu, dan keluar dari kurungan induknya |
| 521 | 2026-09-04 | Asal nilai ditandai WARNA, tidak lagi ditulis |
| 520 | 2026-09-04 | Layar galat MENJELASKAN, bukan cuma menyebut |
| 519 | 2026-09-04 | Penjaga kegagalan transport tidak lagi opsional: seluruh layar lewat `useAksi` |
| 518 | 2026-09-04 | Audit keamanan CI tidak boleh menuduh: endpoint yang diam ≠ kerentanan |
| 517 | 2026-09-03 | Pratinjau adendum menampilkan SELURUH beda, bukan delapan teratas |
| 516 | 2026-09-03 | Perapian bahasa jadi alat tulis, bukan syarat finalisasi – dan judul prompt tidak boleh ikut tersalin |
| 515 | 2026-09-03 | CI menjalankan job yang PERLU saja, dan "perlu" itu diuji |
| 514 | 2026-09-03 | Batas ukuran foto dikatakan SEBELUM diunggah, dan memilih foto selalu terlihat |
| 513 | 2026-09-03 | Kontainer menyiapkan volumenya sendiri, lalu melepas hak root |
| 512 | 2026-09-03 | Mode periode minggu punya kapabilitas sendiri; Project Manager boleh mengubahnya |
| 511 | 2026-09-03 | Label periode laporan mengikuti jenis yang DIPILIH, bukan yang sedang tampil |
| 510 | 2026-09-03 | Aktivasi adendum tidak boleh kehabisan waktu karena ukurannya |
| 509 | 2026-09-03 | Daftar paket menyebut nilai kontrak, bukan cuma pagunya |
| 508 | 2026-09-03 | Direktori lokasi menyebut perusahaan pelaksana dan realisasinya, deviasi tidak lagi menonjol |
| 507 | 2026-09-03 | Laporan harian menyesuaikan volume baru saat adendum DIAKTIFKAN |
| 506 | 2026-09-03 | Pemetaan manual TIDAK menambah volume, dan itu dikatakan sebelum dipilih |
| 505 | 2026-09-03 | Kategori pada pemetaan manual dikenali lewat NAMA, bukan nomor romawinya |
| 504 | 2026-09-03 | Panel harga menuntut DUA syarat: harganya beda, DAN bedanya memindahkan rupiah |
| 503 | 2026-09-03 | Pemetaan manual dipesan lebih dulu untuk SELURUH pohon |
| 502 | 2026-09-02 | Volume adendum negatif ditolak, dan HAPUS tidak menuntut ejaan persis |
| 501 | 2026-09-02 | Σ item yang terbaca diadu dengan total yang ditulis berkas |

### [401-500](./decisions/401-500.md)

| # | Tanggal | Keputusan |
|---|---|---|
| 500 | 2026-09-02 | Berkas CCO terbitan MARLIN bisa diimpor ulang |
| 499 | 2026-09-02 | Satu pembaca angka untuk seluruh jalur impor Excel |
| 498 | 2026-09-02 | Kolom SATUAN tidak lagi terbaca sebagai kolom HARGA SATUAN |
| 497 | 2026-09-02 | Peringatan harga diam saat tidak ada rupiah yang berpindah |
| 496 | 2026-09-01 | Dua tanda tangan tetap wajib; pengusul boleh mengisi salah satunya |
| 495 | 2026-09-01 | Batas 10% adalah plafon SATU KONTRAK yang dibagi antar lokasi |
| 494 | 2026-09-01 | Adendum yang sah menaikkan laporannya menjadi resmi |
| 493 | 2026-09-01 | Kategori baru menggugurkan tanda tangan seperti mutasi lain |
| 492 | 2026-09-01 | Pagar realisasi draft adendum membaca basis yang benar |
| 491 | 2026-09-01 | Draft adendum terikat pada lokasi pemiliknya |
| 490 | 2026-09-01 | Peringatan adendum berbunyi pada rupiah yang berpindah, bukan pada selisih desimal |
| 489 | 2026-09-01 | Identitas item RAB dikenali dari pekerjaannya, bukan dari nomor urutnya |
| 488 | 2026-09-01 | Impor RAB tidak lagi mengandaikan kolom NO ada di kolom A |
| 487 | 2026-08-31 | Di grup, hanya mention langsung yang dilayani |
| 486 | 2026-08-31 | Kronologi dirapikan AI, dan tiap lokasi punya kesimpulan 2–3 kalimat |
| 485 | 2026-08-31 | Kronologi masuk AI Intelligence sebagai jenis run, bukan sebagai layar tersendiri |
| 484 | 2026-08-31 | Kronologi lokasi: kendala dan kegiatan lapangan sebagai satu cerita |
| 483 | 2026-08-30 | Lokasi itu direktori, Progress itu papan tagihan |
| 482 | 2026-08-30 | Kolom RAPL mengikuti keputusan yang sedang diminta; ringkasannya berhenti mengulang |
| 481 | 2026-08-30 | Layout kolom tersimpan tidak boleh menyembunyikan kolom baru |
| 480 | 2026-08-30 | Layar menunggu dengan menengok status, bukan menarik ulang halaman |
| 479 | 2026-08-30 | MarlinGrid membuka satu pintu imperatif: melepas pilihan |
| 478 | 2026-08-30 | Ketukan baris membuka panel di layar, bukan di bawah lipatan |
| 477 | 2026-08-29 | RAPL punya pintunya sendiri; penahanan menu Keuangan berhenti di menu Keuangan |
| 476 | 2026-08-29 | RAPL-01…RAPL-08 dikerjakan: AI di latar, dan RAPL memecah RAB per item |
| 475 | 2026-08-29 | Audit menu RAPL: AI-nya lambat karena polanya, dan AHSP diam-diam jadi gerbang |
| 474 | 2026-08-29 | Setiap keputusan laporan eksekutif harus menyebut fokusnya |
| 473 | 2026-08-29 | Waktu verifikasi mengikuti saat diperiksa, bukan tanggal laporannya |
| 472 | 2026-08-29 | Lampiran WA: disk dulu, R2 hanya yang ditetapkan, sisanya kedaluwarsa |
| 471 | 2026-08-29 | Lampiran WA diarsipkan saat ditangkap, bukan saat ditetapkan |
| 470 | 2026-08-29 | Tenggat KKP: berkas mingguan naik pukul 23, grup ditagih pukul 18 |
| 469 | 2026-08-29 | "Buat laporan" akhirnya benar-benar membuat laporannya |
| 468 | 2026-08-29 | Tujuh temuan review 2026-08-29 ditutup |
| 467 | 2026-08-28 | Lampiran WhatsApp: tangkap ganda ditutup, dan berkasnya bisa dibuka |
| 466 | 2026-08-28 | Empat temuan review kedua ditutup |
| 465 | 2026-08-28 | Rahasia di AppSetting: satu aturan, dan yang lama ikut ditutup |
| 464 | 2026-08-28 | `BOOTSTRAP_DEMO_DATA` akhirnya punya penjaga |
| 463 | 2026-08-28 | Seed demo memakai struktur RAB lapangan, identitas diganti |
| 462 | 2026-08-28 | Perintah natural dipahami sebagai perintah, dan tafsirnya ditulis |
| 461 | 2026-08-28 | Perbaikan temuan audit kesehatan 2026-08-28 |
| 460 | 2026-08-28 | Empat cacat DECISIONS 458/459 ditutup setelah review |
| 459 | 2026-08-28 | Cakupan AI didaftar & ditegakkan; lapisan pengendalian ikut terjawab |
| 458 | 2026-08-28 | Progres harian vs mingguan dibedakan, dan pertanyaan "mau ngapain" punya jawabannya |
| 457 | 2026-08-27 | Blanko harian berhenti meluber, lampiran foto mengalir dua kolom, jejak unggah terjadwal tercatat |
| 456 | 2026-08-27 | Tiga kelemahan rombakan AI ditutup: latar tahan restart, galat tidak bocor, requestIp presisi |
| 455 | 2026-08-27 | Ask MARLIN dijawab di latar, bukan di dalam request |
| 454 | 2026-08-27 | Batas format eksekutif ditegakkan, sisanya disebut bukan dibuang |
| 453 | 2026-08-27 | Laporan AI memakai executive brief satu pandangan |
| 452 | 2026-08-27 | Asisten Pengendalian: percakapan, bukti, artefak penuh, dan WA luwes |
| 451 | 2026-08-27 | Sampul laporan harian mengikuti mode minggu kontrak, juga saat final |
| 450 | 2026-08-27 | Register kendala: satu baris per lokasi, kembar dibuang |
| 449 | 2026-08-26 | "progress 5 terbaik" akhirnya berbeda dari "progress hari ini" |
| 448 | 2026-08-26 | Jawaban WhatsApp berdaftar panjang dikirim sebagai PDF |
| 447 | 2026-08-26 | Tiga cacat produksi WhatsApp: balasan pribadi, log ganda, disk lampiran |
| 446 | 2026-08-26 | `DATABASE_URL` bentuk SQLAlchemy dirapikan, bukan ditolak |
| 445 | 2026-08-26 | Isian `@lid` DIBUANG – manusia hanya tahu nomor WA |
| 444 | 2026-08-26 | Nomor di balik `@lid` ditanyakan ke WAHA, lintas engine |
| 443 | 2026-08-26 | Alasan MARLIN DIAM di WhatsApp ditampilkan |
| 442 | 2026-08-26 | Impor Kurva-S: berkas ikut ke langkah "Terapkan" |
| 441 | 2026-08-26 | RAPL menjadi workspace estimasi biaya; AI hanya mengusulkan HSD |
| 440 | 2026-08-26 | Lampiran berkas terbaca LINTAS ENGINE WAHA |
| 439 | 2026-08-26 | Pagar nomor pribadi jadi SATU ARAH |
| 438 | 2026-08-26 | Blanko harian: logo dua pihak setara, isi kotak dipusatkan |
| 437 | 2026-08-26 | Surat bisa dibatalkan – reversibel, ber-alasan, tanpa hapus permanen |
| 436 | 2026-08-26 | Register surat: berkas benar-benar tersimpan, duplikat ditahan, paket ikut dari lokasi |
| 435 | 2026-08-26 | Jalur PDF per provider AI, diverifikasi ke SDK resmi |
| 434 | 2026-08-26 | Unggah surat + pemetaan AI SEKALI JALAN; lokasi berdiri sendiri |
| 433 | 2026-08-25 | Kalender harian tidak loncat ke atas; kiriman WA ke nomor pribadi dimatikan |
| 432 | 2026-08-25 | Penangkap lampiran grup WA + register surat masuk/keluar |
| 431 | 2026-08-25 | Jarak form auth: spasi tidak boleh menumpang komponen yang bisa hilang |
| 430 | 2026-08-25 | Blanko final lama: rentang periode dibekukan surut, penyaji tidak lagi memakai mode berjalan |
| 429 | 2026-08-25 | Default mode periode minggu = SENIN–MINGGU, kontrak lama dikonversi otomatis |
| 428 | 2026-08-25 | Rombak workspace Chat Grup + kurasi relevansi manual |
| 427d | 2026-08-24 | Ganti mode minggu = SATU KLIK: jadwal lama dikonversi, bukan dibuang |
| 427c | 2026-08-24 | Snapshot blanko final: weekNo mode-aware + rentang periode dibekukan |
| 427b | 2026-08-24 | Generator kurva-S otomatis sadar-grid minggu |
| 427 | 2026-08-24 | Wakil Sah, mode periode minggu, cap galeri "apa adanya", logo pengawas |
| 426 | 2026-08-24 | Pengendalian Terpadu: temuan, inspeksi, verifikasi eksternal; Wakil PPK jadi VERIFIKATOR |
| 425 | 2026-08-23 | Batas foto sekali unggah: 6 → 20, dan yang tidak muat DISEBUT |
| 424 | 2026-08-23 | Foto Cepat: orientasi & logo perusahaan di cap |
| 423 | 2026-08-23 | Adendum: derau pembulatan & letak item |
| 422 | 2026-08-23 | Paparan: ingatkan + minta konfirmasi bila lingkup & minggu itu sudah punya deck |
| 421 | 2026-08-23 | Project Manager & Area Manager memegang pekerjaan KONTRAK NORMAL |
| 420 | 2026-08-23 | Paparan juga bisa dibuat PER LOKASI |
| 419 | 2026-08-23 | Site Manager boleh mengisi penanda tangan LOKASI |
| 418 | 2026-08-23 | Foto paparan: PDF gagal di produksi, pratinjau pecah, keterangan tak terbaca |
| 417 | 2026-08-22 | Paparan KKP dirombak mengikuti contoh Mataram + Action Plan digenerate |
| 416 | 2026-08-22 | Paparan Mingguan Kontrak KKP (deck PDF 16:9) |
| 415 | 2026-08-22 | Pindah tanggal laporan harian (super admin) |
| 414 | 2026-08-22 | Ketukan tanggal harus TERLIHAT hasilnya: pop-up, bukan panel di luar layar |
| 413 | 2026-08-22 | Sidebar bisa diringkas |
| 412 | 2026-08-22 | Stempel menutupi teks di PDF: urutan menggambar, bukan ukuran |
| 411 | 2026-08-22 | Menu Keuangan ditahan: SEMENTARA super_admin saja |
| 410 | 2026-08-22 | Kolom stempel pelaksana dihapus, sesudah dipastikan kosong |
| 409 | 2026-08-22 | Konsultan Pengawas per LOKASI, bukan per paket |
| 408 | 2026-08-22 | Satu perusahaan, satu stempel; dan grid yang mengukur jendela padahal hidup di dalam laci |
| 407 | 2026-08-21 | Kendala hari nihil dan kendala lembar kirim: double entry, bukan satu |
| 406 | 2026-08-21 | Tab Laporan lokasi: yang ditanyakan orang adalah "sudah sampai ke Drive/WA belum" |
| 405 | 2026-08-21 | Tombol "Pasang aplikasi" di dalam MARLIN, bukan di menu ⋮ Chrome |
| 404 | 2026-08-21 | Pelaksana Lapangan bukan warga istimewa: satu formulir dengan penanda tangan lain |
| 403 | 2026-08-21 | Kurva-S di DALAM laporan mingguan adalah laporan mingguan |
| 402 | 2026-08-21 | Pelaksana Lapangan meneken laporan harian & mingguan |
| 401 | 2026-08-21 | `pending` yang tidak pernah menyala: sebab sesungguhnya di balik tiga keluhan yang sama |

### [301-400](./decisions/301-400.md)

| # | Tanggal | Keputusan |
|---|---|---|
| 400 | 2026-08-21 | Keluhan yang sama untuk KEDUA kalinya: aksi yang diklik tidak mengaku sedang bekerja |
| 399 | 2026-08-21 | Mode pesawat: Foto Cepat siap TANPA pernah dibuka lebih dulu |
| 398 | 2026-08-21 | Aplikasinya sendiri bisa dibuka tanpa sinyal: service worker, bukan aplikasi Android |
| 397 | 2026-08-21 | Lampiran foto PDF: barisnya mengalir, bukan satu baris per lembar |
| 396 | 2026-08-20 | Hari tanpa kegiatan: pernyataan, bukan pelonggaran pagar |
| 395 | 2026-08-20 | Cetak laporan harian KKP: empat cacat tata letak, semuanya struktural |
| 394 | 2026-08-20 | Menghapus kendala salah catat: sempit, wajib beralasan, atomik dengan jejaknya |
| 393 | 2026-08-20 | Menggabungkan kendala kembar, dan penjaga statis untuk pembacanya |
| 392 | 2026-08-20 | Satu pusat kendala: `/kendala`, pemilik, penjaga duplikat, penagih |
| 391 | 2026-08-20 | "Item tertinggal" dibandingkan terhadap JADWAL ITEM, bukan kurva-S global |
| 390 | 2026-08-20 | Enam cacat tanya-jawab WhatsApp yang dilaporkan user dari PRODUKSI |
| 389 | 2026-08-20 | Koreksi naskah uji: lingkup jawaban ditentukan KANAL, bukan orangnya |
| 388 | 2026-08-19 | Tab Dokumen ikut rombak |
| 387 | 2026-08-19 | Naskah uji manual WA-AI + label pilihan yang bisa dibaca |
| 386 | 2026-08-19 | Halaman Paket dirombak: ringkasan untuk KEPUTUSAN, form sesekali ke drawer |
| 385 | 2026-08-19 | Tanda pisah teks UI: en-dash (–), bukan em-dash (—) |
| 384 | 2026-08-19 | Indeks narasi jadi INDEKS EKSPRESI, bukan kolom tersimpan |
| 383 | 2026-08-19 | Pencarian narasi TERSAMBUNG ke WhatsApp |
| 382 | 2026-08-19 | Fase F1+F2: pencarian narasi lapangan + kutipan verbatim |
| 381 | 2026-08-19 | "Kendala minggu lalu" DITAWARKAN, bukan dipilihkan |
| 380 | 2026-08-19 | Nasib pengingat harian dibaca dari outbox, bukan dari catatan pra-kirim |
| 379 | 2026-08-19 | Adapter sumber: kontrak, keuangan, RAB, milestone — dipagari kapabilitas |
| 378 | 2026-08-19 | Klaim TERIKAT + keyakinan deterministik + sitasi yang bisa dibaca |
| 377 | 2026-08-19 | Pertanyaan susulan disambung dari konteks, bukan ditanya balik |
| 376 | 2026-08-19 | Klarifikasi tertunda: pilihan yang benar-benar bisa dijawab |
| 375 | 2026-08-19 | Parser niat deterministik: yang jelas dijawab tanpa AI, yang kabur ditawarkan |
| 374 | 2026-08-19 | Gateway pengiriman WhatsApp + rekonsiliasi `message.ack` |
| 373 | 2026-08-19 | Migrasi grup ganda MEMBERESKAN sendiri; pemulihan deploy diperbaiki |
| 371 | 2026-08-19 | Satu resolver kanal + identitas + scope; Super Admin & Program Director dilayani di mana pun |
| 370 | 2026-08-19 | Satu grup WhatsApp = satu paket |
| 369 | 2026-08-19 | Progress historis WhatsApp & AI Hub: `asOf` diteruskan |
| 368 | 2026-08-19 | Paket & Katalog Lokasi dirombak; katalog pindah ke Master Data |
| 367 | 2026-08-19 | Tanya-jawab WA mengenali nama DAERAH, bukan cuma nama lokasi |
| 366 | 2026-08-19 | Kartu KPI dashboard ikut dimampatkan |
| 365 | 2026-08-19 | Buku manual: screenshot DIBANGKITKAN, bukan ditempel |
| 364 | 2026-08-18 | "Perbarui Kurva-S" jadi alur resmi, bukan tombol yang berserak |
| 363 | 2026-08-18 | Progress lokasi: memantau dipisah dari mengatur |
| 362 | 2026-08-18 | Rencana & RAB dipisah SUB-TAB, bukan ditumpuk |
| 361 | 2026-08-18 | Kartu KPI diperkecil di primitifnya |
| 360 | 2026-08-18 | Menu berkas: aksi yang berjalan harus terlihat, dan tombolnya mati |
| 359 | 2026-08-18 | Master data memakai rancangan baru: ringkasan, temuan, laci |
| 358 | 2026-08-18 | "Laporan mingguan" dijawab laporan harian, dan salah label |
| 357 | 2026-08-17 | Laporan mingguan WA: minggu yang dilaporkan bisa dipilih |
| 356 | 2026-08-17 | Chat WhatsApp jadi luwes: periode bebas + niat baru |
| 355 | 2026-08-17 | Sel kalender KOSONG membuka inputan langsung |
| 354 | 2026-08-17 | Tab lokasi melekat, dan tarik-untuk-muat-ulang dimatikan |
| 353 | 2026-08-17 | Site Manager boleh mengubah kurva-S (baseline) |
| 352 | 2026-08-17 | Overflow mobile berulang: pagarnya menyapu daftar yang ditulis tangan |
| 351 | 2026-08-17 | Di grup, penanya tidak perlu terdaftar: lingkup ditentukan GRUPNYA |
| 350 | 2026-08-17 | Nomor pasangan `@lid` ada di `key.remoteJidAlt` |
| 349 | 2026-08-17 | Mention di grup tidak pernah dikenali: MARLIN tak mengenal dirinya sendiri |
| 348 | 2026-08-17 | Satu chat, satu tulisan: kanonikalisasi chat id WhatsApp |
| 347 | 2026-08-17 | Chat pribadi ber-identitas `@lid` tidak pernah terjawab |
| 346 | 2026-08-17 | Nomor WhatsApp ditampilkan apa adanya (`…@c.us`) di kolom pengguna |
| 345 | 2026-08-17 | Nomor pengirim WhatsApp tidak pernah cocok; diam pun tak berjejak |
| 344 | 2026-08-17 | Sumber foto di baris material/alat diringkas jadi sepertiga |
| 343 | 2026-08-17 | Foto material/alat ikut simpanan: tiga sumber langsung di barisnya |
| 342 | 2026-08-17 | Enter menyimpan, "Diterima" jadi Qty/Volume, dan foto tak lagi menagih simpan dulu |
| 341 | 2026-08-17 | Tata letak input harian: sumber foto, foto material, dan kendala |
| 340 | 2026-08-17 | Pelaksanaan Harian jadi kalender: seluruh riwayat, bukan 14 hari |
| 339 | 2026-08-17 | Tanya-jawab WhatsApp bebas: dari izin sampai jawaban |
| 338 | 2026-08-17 | Tanya-jawab WhatsApp bebas: izin dikerjakan lebih dulu |
| 337 | 2026-08-17 | /hari-ini dikembalikan jadi alat kerja pelaksana |
| 336 | 2026-08-16 | /hari-ini: strip 7 hari, matriks, dan dua bentuk untuk dua pengguna |
| 335 | 2026-08-16 | Berkas mingguan ikut jalur WhatsApp & Drive; tombol ganda dibersihkan |
| 334 | 2026-08-16 | Satu tombol per BERKAS, tujuannya di dalam menu |
| 333 | 2026-08-16 | Stempel dikurung di dalam blok tanda tangannya |
| 332 | 2026-08-16 | Berkas mingguan: satu sampul, tujuh laporan harian |
| 331 | 2026-08-16 | Tanda tangan tidak pernah sampai ke PDF: `Buffer` vs `ArrayBuffer` |
| 330 | 2026-08-16 | Acuan ukuran stempel salah sejak awal: lebar kolom, bukan tinggi celah |
| 329 | 2026-08-16 | Letak stempel dikoreksi: menimpa teks, bukan mengambang di ruang kosong |
| 328 | 2026-08-16 | Tabel RAPL pindah ke MarlinGrid; tanda tangan & stempel ditempel di dokumen cetak |
| 327 | 2026-08-16 | Harga Satuan Dasar, biaya RAPL, dan RAPL yang keluar dari layar |
| 326 | 2026-08-16 | RAPL disusun ulang: per URAIAN, bertahap |
| 325 | 2026-08-16 | Impor AHSP kehabisan memori di server 512 MB — dan diam-diam mengaku sukses |
| 324 | 2026-08-16 | Basis AHSP terbitan 5.0-universal: diperiksa dulu, baru dipakai |
| 323 | 2026-08-16 | Ganti terbitan AHSP menghapus 954 pemetaan secara senyap — BUG |
| 322 | 2026-08-16 | Unduh kebutuhan RAPL: berkasnya membawa cakupannya sendiri |
| 321 | 2026-08-16 | Lapisan istilah AHSP: aturan pencocokan datang dari berkasnya |
| 320 | 2026-08-16 | Persetujuan borongan + simulasi kebutuhan RAPL |
| 319 | 2026-08-16 | Pemetaan RAB → AHSP tersimpan: mesin memetakan, manusia memperbaiki |
| 318 | 2026-08-16 | Pencocokan RAB → AHSP: otomatis, tapi mengaku saat ragu |
| 317 | 2026-08-16 | Basis data AHSP SE DJBK 47/2026 sebagai sumber koefisien |
| 316 | 2026-08-15 | Rincian Time Schedule sampai level ITEM |
| 315 | 2026-08-15 | Super admin UTAMA ditetapkan dari variabel lingkungan |
| 314 | 2026-08-15 | Penolakan proteksi akun jadi PESAN, bukan layar error |
| 313 | 2026-08-13 | Unggah OTOMATIS laporan ke Drive KKP lewat antrean berlaju |
| 312 | 2026-08-13 | Pemilih lokasi ikut dipasang di baris identitas ponsel |
| 311 | 2026-08-12 | Laporan Progres Mingguan otomatis + manual ke grup WhatsApp |
| 310 | 2026-08-12 | Identitas baris dikunci di kiri pada daftar lokasi |
| 309 | 2026-08-08 | Uji yang mematok tanggal skenario wajib mematok jamnya juga (2026-08-08 → |
| 308 | 2026-08-08 | Template adendum: "boleh diketik" adalah sifat KOLOM, bukan sifat baris |
| 307 | 2026-08-08 | Uji tidak boleh menunggu keadaan yang dirancang untuk lenyap |
| 306 | 2026-08-08 | Kabar "tersimpan" tidak boleh dibunuh oleh pemasangan ulang form |
| 305 | 2026-08-08 | Rana Foto Cepat tidak lagi aktif sebelum kameranya benar-benar siap |
| 304 | 2026-08-08 | Material & alat: foto per baris, halaman cetak sendiri, dan hari tanpa item pekerjaan |
| 303 | 2026-08-07 | Foto dokumentasi bisa diklik ke gambar penuh, tanpa gambarnya disentuh |
| 302 | 2026-08-07 | Site Manager bisa masuk ke halaman adendum yang aturannya sudah menunjuk dia |
| 301 | 2026-08-07 | Cetak harian LENGKAP di kedua jalur, dan final tidak lagi kehilangan fotonya |

### [201-300](./decisions/201-300.md)

| # | Tanggal | Keputusan |
|---|---|---|
| 300 | 2026-08-07 | Kop sampul: terang, lengkap, dan berlogo di kedua pihak |
| 299 | 2026-08-07 | Laporan harian KKP: sampul + halaman dokumentasi pekerjaan |
| 298 | 2026-08-07 | Combobox tidak boleh memotong pilihan, dan Foto Cepat ada di form kegiatan |
| 297 | 2026-08-07 | Baca sheet yang diperlukan saja, dan yang tidak disembunyikan |
| 296 | 2026-08-07 | Berkas tambah/kurang KKP dibaca apa adanya |
| 295 | 2026-08-07 | Form impor RAB ikut dijaga, dan berkas salah disebut namanya |
| 294 | 2026-08-07 | "07.00" bukan jam, dan koordinat cadangan bukan bukti |
| 293 | 2026-08-07 | Judul foto = pekerjaan yang dibuktikannya |
| 292 | 2026-08-07 | Tab yang lebih tua daripada servernya |
| 291 | 2026-08-07 | Pengiriman yang gagal harus bisa diulang, bukan menghapus isian |
| 290 | 2026-08-07 | Halaman yang runtuh di sisi peramban harus menyebut nama galatnya |
| 289 | 2026-08-07 | Galat server action tidak boleh menjatuhkan halaman |
| 288 | 2026-08-07 | Foto Cepat: empat lapis supaya byte yang hilang tidak lagi berarti bukti hilang |
| 287 | 2026-08-07 | Antrean foto: berhenti menuduh jaringan tanpa bukti |
| 286 | 2026-08-07 | Antrean foto: simpan BYTE, bukan Blob — sebabnya akhirnya diketahui |
| 285 | 2026-08-07 | Antrean foto: satu koneksi IndexedDB, nama galat apa adanya, panel rincian di layar |
| 284 | 2026-08-07 | Antrean foto: hentikan menebak — simpanan yang gagal harus BERSUARA |
| 283 | 2026-08-07 | Antrean foto: tidak ada batas waktu di mana pun — antreannya bisa mati diam-diam |
| 282 | 2026-08-07 | Antrean foto: baris yang kehilangan halamannya tersangkut selamanya |
| 281 | 2026-08-07 | Foto yatim: bisa dihapus (bug trigger), dan bisa dipakai lagi |
| 280 | 2026-08-07 | Foto Cepat di laporan harian: panel menutup, kantong bisa dipilih sebelum item ada |
| 279 | 2026-08-06 | Papan status harian: saringan DIKEMBALIKAN, grid tinggal jadi tabelnya |
| 278 | 2026-08-06 | Tautan "Buka Drive" menunjuk BLANKO laporan, bukan berkas terakhir |
| 277 | 2026-08-06 | Papan status harian jadi GRID; tandanya sendiri yang jadi tombol |
| 276 | 2026-08-06 | Papan status harian: saringan lokasi/Drive/WA + perbaikan luapan mobile |
| 275 | 2026-08-06 | Dasar rencana SELALU baseline yang aktif — `asOf` tidak lagi memilih versi |
| 274 | 2026-08-06 | Batas `asOf` = AKHIR hari kerja, bukan awalnya |
| 273 | 2026-08-06 | Baris aksi foto di laporan harian: satu baris, warna dibawa TITIK |
| 272 | 2026-08-06 | Foto kantong bisa diambil DARI layar laporan harian & kegiatan lapangan |
| 271 | 2026-08-06 | Kantong Foto Cepat: SETIAP foto bisa dipilih, dan lokasi ditetapkan per-pilihan |
| 270 | 2026-08-06 | Foto Cepat: kamera jadi SATU LAYAR PENUH, tanpa gulir |
| 269 | 2026-08-06 | Kop laporan Excel berlogo: pemilik pekerjaan & kontraktor |
| 268 | 2026-08-06 | Kategori kurva-S dijodohkan lewat `lineageKey`, bukan nama |
| 267 | 2026-08-06 | Yang menandatangani rencana mingguan adalah penanda tangan KONTRAK, bukan operator aplikasi |
| 266 | 2026-08-06 | FMT-01 selesai: satu konvensi desimal untuk seluruh blanko |
| 265 | 2026-08-06 | Workbook laporan periodik mengikuti berkas KKP: COV-BQ, REKAP, harga, tanda tangan |
| 264 | 2026-08-06 | Kop laporan: milik PERUSAHAAN, MARLIN cuma alatnya |
| 263 | 2026-08-06 | Ringkasan harian dirapatkan, fotonya ditautkan, lokasi disebut lengkap |
| 262 | 2026-08-06 | Papan status laporan harian — satu tanggal, semua lokasi, beserta jejak Drive |
| 261 | 2026-08-06 | Laporan harian RINGKAS — dokumen bacaan untuk grup WA, bukan blanko KKP |
| 260 | 2026-08-06 | Pengingat harian punya SAKELAR, dan sakelarnya berhenti di batas yang benar |
| 259 | 2026-08-05 | Rencana mingguan dikirim ke WhatsApp — pesannya MEMUAT rencana, bukan cuma lampiran |
| 258 | 2026-08-05 | Rencana mingguan punya KELUARAN dan bisa DINILAI sebelum dijalankan |
| 257 | 2026-08-05 | Foto Cepat tahan sinyal jelek: simpan dulu di HP, kirim dari antrean |
| 256 | 2026-08-05 | Rana dipindah ke dalam aplikasi — jepret, masuk, jepret lagi |
| 255 | 2026-08-05 | Foto Cepat KAMERA SAJA — jalur galeri dibuang |
| 254 | 2026-08-05 | Lokasi foto dideteksi dari geotag — dan MENOLAK menebak |
| 253 | 2026-08-05 | Foto Cepat — jepret dulu, itemnya belakangan |
| 252 | 2026-08-05 | Parser RAB: subtotal terhitung sebagai pekerjaan, judul kategori hilang |
| 251 | 2026-08-05 | Kunci ketukan ulang navigasi punya UJUNG, bukan 20 detik |
| 250 | 2026-08-04 | Status foto DITURUNKAN dari laporan/kegiatan, bukan kolom sendiri |
| 249 | 2026-08-04 | Nomor paket bisa dikoreksi sesudah berkontrak |
| 248 | 2026-08-04 | Kolom "Nomor" di daftar paket jatuh ke nomor kontrak |
| 247 | 2026-08-04 | "Klik lokasi, tidak terjadi apa pun" — tiga cacat menumpuk di satu ketukan |
| 246 | 2026-08-04 | Tampilan sesudah login terpotong: penyebabnya di halaman SEBELUMNYA |
| 245 | 2026-08-04 | Umpan balik navigasi: yang rusak bukan kecepatannya, tapi diamnya |
| 244 | 2026-08-03 | Advisory keamanan transitif: override PER LINI, bukan rentang terbuka |
| 243 | 2026-08-03 | Nama penanda tangan CCO diisi dari kontrak |
| 242 | 2026-08-03 | Pengaman "sudah terprogres" dibawa ke DALAM berkas Excel |
| 241 | 2026-08-03 | Excel laporan harian mengikuti blanko yang sama dengan PDF |
| 240 | 2026-08-03 | Batas 25 lokasi dicabut; pemilih lokasi bisa dipakai pada skala nyata |
| 239 | 2026-08-03 | Dokumen CCO jadi berkas HIDUP (formula, bukan angka mati) |
| 238 | 2026-08-03 | Pemilih berkas bergaya sendiri; Activity Centre menaut ke kegiatannya |
| 237 | 2026-08-03 | CCO dirapikan; aksi jadi tombol (lagi) |
| 236 | 2026-08-03 | Ekspor dokumen CCO format KKP |
| 235 | 2026-08-03 | Warna pin peta ≠ status lapor; daftar "sudah submit" akhirnya ada |
| 234 | 2026-08-03 | Aktivasi adendum butuh DUA orang; super admin tidak termasuk (pengecualian super admin UTAMA: 682) |
| 233 | 2026-08-03 | Batas 10% Perpres mengukur kenaikan NILAI KONTRAK, bukan pekerjaan tambah kotor |
| 232 | 2026-08-03 | Aksi jadi tombol; tujuan impor mengikuti keadaan |
| 231 | 2026-08-03 | EXIF cacat menjatuhkan unggahan; fokus melompat saat "Tambah foto" |
| 230 | 2026-08-02 | `fieldset` melebarkan halaman; sapuan overflow menyapu keadaan termudah |
| 229 | 2026-08-02 | Foto: menambah bukan menimpa, batas 8→25 MB, fokus tidak berbohong |
| 228 | 2026-08-02 | "Sengaja dikosongkan" ≠ "belum diatur" pada branding |
| 227 | 2026-08-02 | Wordmark resmi + kepala cap sejajar + alur isi ponsel |
| 226 | 2026-08-02 | Alur isi cepat laporan harian + foto menyusul |
| 225 | 2026-08-02 | Saklar "foto galeri tanpa GPS →" dibuang |
| 224 | 2026-08-02 | Cap foto memakai lockup resmi apa adanya; panel perusahaan berhenti sebelum lockup |
| 223 | 2026-08-02 | Logo resmi MARLIN dipasang; cap foto berhenti memakai tiruan |
| 222 | 2026-08-02 | ID pesan WAHA bukan bukti sampai |
| 221 | 2026-08-02 | "Berhasil" yang tidak mengirim apa pun: nol pesan harus menjelaskan dirinya |
| 220 | 2026-08-02 | Unggah galeri: tanya dulu "sedang di lokasi?", baru tentukan koordinat |
| 219 | 2026-08-02 | Izin GPS diurus di depan + dicatat; wajib-GPS berlaku juga untuk galeri |
| 218 | 2026-08-02 | Jenjang peran = superset, pemisahan tugas jadi setelan, cap foto menyebut bangunan |
| 217 | 2026-08-02 | Overflow mobile dijaga uji, bukan audit manual |
| 216 | 2026-08-02 | Template kerja adendum: unduh dari RAB aktif, isi volume, impor balik |
| 215 | 2026-08-02 | Baris basis draft adendum TIDAK dicetak di blanko harian KKP |
| 214 | 2026-08-02 | Blanko harian KKP: realisasi dikelompokkan per bangunan/kategori |
| 213 | 2026-08-02 | Harga satuan item kontrak lama terkunci; bergeser = peringatan, bukan diam |
| 212 | 2026-08-02 | Ekspor Excel RAB: Jumlah item angka mati, bukan ROUND(volume×harga) |
| 211 | 2026-08-02 | Angka resmi disaring basis aktif di SEMUA jalurnya, bukan hanya progres |
| 210 | 2026-08-02 | Progres atas draft adendum: satu laporan, dua basis |
| 209 | 2026-08-02 | Impor Excel ke DRAFT adendum, dengan diff sebelum disimpan |
| 208 | 2026-08-02 | Kode RAB dari negosiasi resmi dipakai apa adanya; ekspor bisa diimpor ulang |
| 207 | 2026-08-02 | Tombol admin tidak dikunci + dialog konfirmasi yang tidak pernah mengirim |
| 206 | 2026-08-02 | "Terkirim 7" padahal nol sampai: status sesi WA wajib diperiksa |
| 205 | 2026-08-01 | Penjadwal via GitHub Actions + tombol pengingat manual admin |
| 204 | 2026-08-01 | Dua jalan buntu navigasi: kartu antrean & pindah lokasi |
| 203 | 2026-08-01 | Impor jadwal Excel: angka user DIIKUTI apa adanya |
| 202 | 2026-08-01 | Penjadwal harian: SPMK terjadwal + pengingat WA laporan harian |
| 201 | 2026-08-01 | Daftar lokasi di dalam paket ikut penugasan |

### [101-200](./decisions/101-200.md)

| # | Tanggal | Keputusan |
|---|---|---|
| 200 | 2026-08-01 | Ganti peran akun |
| 199 | 2026-08-01 | Peran Wakil PPK: baca saja, tanpa AI, sesuai penugasan |
| 198 | 2026-08-01 | Perbaikan cap foto + pengelolaan arsip berkas asli |
| 197 | 2026-08-01 | Cap foto hanya boleh menyatakan apa yang benar-benar diketahui + arsip berkas asli |
| 196 | 2026-08-01 | Output AI harus punya isi: sections/rekomendasi ikut terkirim, status jujur soal data kosong |
| 195 | 2026-08-01 | "Draft saran" tidak lagi jalan buntu: bisa diterapkan jadi Kendala nyata |
| 194 | 2026-08-01 | Eksekusi doktrin 193: Laporan → WA dilebur ke Report Studio + jembatan run & Ask |
| 193 | 2026-08-01 | Doktrin AI Intelligence: mesin analisis & produksi artefak, bukan fitur visual/chatbot |
| 192 | 2026-07-31 | Buka kunci final yang buntu, cuaca/tenaga kerja yang tersembunyi, dan tombol Kembali cetak yang nyasar |
| 191 | 2026-07-31 | Impor Drive tidak lagi menawarkan balik berkas terbitan MARLIN sendiri |
| 190 | 2026-07-31 | Executive View ikut butuh penugasan lokasi |
| 189 | 2026-07-31 | Koordinat lokasi: satu aturan, satu tempat mengeditnya, dan tidak lagi hilang diam-diam |
| 188 | 2026-07-31 | Katalog lokasi: pencocokan ke Location riil diperbaiki; aturan Combobox dijaga lint |
| 187 | 2026-07-30 | Koreksi susunan lokasi paket berkontrak: jalur super admin, BUKAN adendum |
| 186 | 2026-07-30 | WAHA: perbaikan penarikan daftar grup + verifikasi nama grup saat simpan ID |
| 185 | 2026-07-30 | Scope PAKET: yang tidak ditugaskan tidak tampil; workspace dijaga di query |
| 184 | 2026-07-30 | Impor dokumen dari folder Google Drive KKP |
| 183 | 2026-07-30 | Dokumen bisa dikoreksi & dibatalkan; namanya diturunkan dari data |
| 182 | 2026-07-30 | Larangan mengarang ditegaskan di SEMUA prompt |
| 181 | 2026-07-29 | Penjaga perapian teks MENANDAI, bukan memblokir (koreksi user) |
| 180 | 2026-07-29 | Sistem → Prompt AI: satu halaman mengatur teks perintah SEMUA aksi AI |
| 179 | 2026-07-29 | Perapian teks kegiatan dipindah ke SAAT FINALISASI (menggantikan pola tombol per-field 178) |
| 178 | 2026-07-29 | "Rapikan dengan AI" untuk teks bebas kegiatan lapangan (usulan, bukan penulisan otomatis) |
| 177 | 2026-07-29 | Pemilih cuaca MANUAL dimatikan (bisa dihidupkan lagi) + penegasan: cuaca mengikuti TANGGAL LAPORAN |
| 176 | 2026-07-29 | Cuaca laporan harian: kondisi PER JAM dari koordinat lokasi (bukan satu kategori sehari) |
| 175 | 2026-07-29 | Impor RAB: kolom NEGOSIASI gagal terdeteksi pada 2 varian header (nilai kontrak terbaca = pagu HPS) |
| 174 | 2026-07-29 | Ekspor RAB tampilan profesional + TUNTASKAN aturan Combobox (kritik user) |
| 173 | 2026-07-29 | Adendum lengkap: grid Excel-like, link CCO, review aktivasi, ekspor Excel 3 sheet |
| 172 | 2026-07-29 | Adendum RAB tahap (a): editor draft di aplikasi, bukan hanya Excel |
| 171 | 2026-07-28 | Badge nama pekerjaan pada cap foto dijamin muat |
| 170 | 2026-07-28 | Foto laporan harian bisa dihapus selama laporan masih draft |
| 169 | 2026-07-28 | Utang uji TEST-01 dibayar dengan PostgreSQL sungguhan |
| 168 | 2026-07-28 | Audit uang & status ditulis DI DALAM transaksinya |
| 167 | 2026-07-28 | Migrasi WAJIB idempoten + preDeploy memulihkan migrasi gagal |
| 166 | 2026-07-28 | Identitas pemilik pekerjaan (nama + logo) pindah ke menu Sistem |
| 165 | 2026-07-28 | Model deployment single-tenant + snapshot as-of + proteksi akun |
| 164 | 2026-07-28 | Eksekusi audit Codex: tenancy P0 ditutup di jalur aplikasi |
| 163 | 2026-07-28 | Nama hari ganda diperbaiki di sumber + mesin rencana harian |
| 162 | 2026-07-27 | Satu format dokumen: unduh layar & kiriman WhatsApp ikut blanko KKP |
| 161 | 2026-07-27 | PDF laporan mingguan/bulanan ke Drive = blanko resmi KKP |
| 160 | 2026-07-27 | Sheet Laporan: identitas tidak terpotong + angka terhitung jadi rumus |
| 159 | 2026-07-27 | Penyesuaian halus kurva-S ikut menyetel jadwal kategori |
| 158 | 2026-07-27 | Baris rencana kurva-S kembali RUMUS (membatalkan penguncian B3 di Excel) |
| 157 | 2026-07-27 | Kolom Bobot kurva-S = SUM kolom minggu; sebaran wilayah dashboard = populasi peta |
| 156 | 2026-07-27 | Laporan mingguan: Excel tertaut ke rincian + header tabel blanko KKP |
| 155 | 2026-07-27 | Eksekusi P1/P2 audit total — keuangan best-practice, konsistensi angka, guard, UI |
| 154 | 2026-07-27 | Eksekusi P0 audit total (B1, B2, B4, B6, B9, B8, UI-konfirmasi) |
| 153 | 2026-07-27 | Tindak lanjut audit independen + dokumentasi dirapikan |
| 152 | 2026-07-27 | Calculation Integrity Protocol dijalankan atas kode |
| 151 | 2026-07-27 | Satu formula prestasi untuk laporan, kurva-S, dan dashboard |
| 150 | 2026-07-27 | Manajemen Kontak terpadu + fix kebocoran kontak lintas-tenant |
| 149 | 2026-07-27 | Buka kunci laporan final untuk koreksi (super_admin saja) |
| 148 | 2026-07-27 | Tombol "Bangun ulang snapshot" (bukan skrip, bukan revert final) |
| 147 | 2026-07-27 | Fix: kumulatif snapshot laporan harian tidak dibatasi tanggal |
| 146 | 2026-07-27 | Upload Drive memperbarui file (revisi), bukan menumpuk kembar |
| 145 | 2026-07-27 | Laporan harian ke Drive memakai BLANKO KKP, bukan ringkasan |
| 144 | 2026-07-27 | Rute folder Drive lewat MILESTONE (bukan hanya jenis dokumen) |
| 143 | 2026-07-27 | Struktur 9 folder KKP di Drive + foto & kegiatan lapangan ikut |
| 142 | 2026-07-26 | Fix: redirect URI OAuth Google dipaksa https (di balik proxy) |
| 141 | 2026-07-26 | Upload laporan ke Google Drive folder KKP (per paket) |
| 140 | 2026-07-26 | Fix: urutan kategori tabel Kurva-S KKP tidak ikut urutan RAB |
| 139 | 2026-07-26 | Chat Grup jadi workspace analisis + siklus hidup ringkasan |
| 138 | 2026-07-26 | Identitas pengirim chat grup — ringkasan menyebut ORANG, bukan kode |
| 137 | 2026-07-26 | Ringkasan chat grup: kiriman MARLIN tertangkap, konteks paket, filter noise, distribusi |
| 136 | 2026-07-26 | Narasi lapangan (laporan harian + kegiatan) jadi konteks AI Hub |
| 135 | 2026-07-26 | Ringkasan harian chat grup (Layer B) + menu Master Data + kop surat |
| 134 | 2026-07-26 | Kontak WA mandiri · master data perusahaan & lokasi · peta auto-fit |
| 133 | 2026-07-26 | AI Intelligence Hub (menu global /ai) |
| 132 | 2026-07-26 | Forecast v1 — Prognosa penyelesaian (jadwal/fisik) |
| 131 | 2026-07-26 | Kegiatan: satukan Cetak+PDF jadi satu, rincian PDF 2 kolom |
| 130 | 2026-07-26 | Rombak UI/UX halaman Kegiatan & Dokumentasi Lapangan |
| 129 | 2026-07-26 | Fix render PDF: foto kosong, teks tumpang tindih, kotak tofu |
| 128 | 2026-07-26 | Fix produksi #2: pdfkit "Cannot find module" → vendor bundle di assets/ |
| 127 | 2026-07-26 | Fix produksi: pdfkit gagal muat di Railway (pakai bundle self-contained) |
| 126 | 2026-07-26 | Laporan Harian & Mingguan/Bulanan → PDF ringkas + kirim WA |
| 125 | 2026-07-26 | Foto di PDF: link publik MARLIN ke gambar penuh (tak ter-crop) |
| 124 | 2026-07-26 | Kirim Laporan Kegiatan sebagai PDF (server-side) ke WhatsApp |
| 123 | 2026-07-26 | Laporan Kegiatan Lapangan → PDF (dokumen A4 rapi: teks + foto) |
| 122 | 2026-07-26 | Laporan Eksekutif → WA (rangkuman AI dikirim ke direksi) |
| 121b | 2026-07-26 | Pilihan model AI dari sumber kredibel (kurasi + live /models) |
| 121 | 2026-07-26 | Multi-provider AI (Claude/OpenAI/Mistral/Grok) + pemilih aktif |
| 120 | 2026-07-26 | Rombak halaman /sistem → hub Pengaturan 5-tab (Slice 1) |
| 119 | 2026-07-25 | Tangkap percakapan grup WhatsApp (Layer A) — webhook WAHA → arsip per paket |
| 118 | 2026-07-25 | Revisi RAB = adendum HANYA setelah SPMK (bukan sekadar revisi ke-2) |
| 117 | 2026-07-25 | Seragamkan nama lokasi (buang prefix "KNMP") + edit nama lokasi |
| 116 | 2026-07-25 | Edit nama pengguna · batas 32 foto/kegiatan · jam dari nama file WhatsApp |
| 115 | 2026-07-25 | Jenis kegiatan lapangan jadi MASTER DATA + semua dropdown pakai Combobox |
| 114 | 2026-07-25 | Impor rekap laporan harian dari Excel (backfill saat lapangan lupa lapor) |
| 113 | 2026-07-25 | Pelaksana mendarat langsung di "Hari Ini" (bukan Beranda) |
| 112 | 2026-07-25 | Tagging waktu foto: fix timezone EXIF + metadataSource + penanda "waktu unggah" |
| 111 | 2026-07-25 | Menu "Foto Lapangan" — galeri foto lintas lokasi |
| 110 | 2026-07-25 | Photo stamp: tata letak mengikuti master layout referensi |
| 109 | 2026-07-25 | Fix upload >1MB gagal (500 digest) — proxyClientMaxBodySize |
| 108 | 2026-07-25 | Dashboard Eksekutif jadi beranda peran manajemen + gabung Command Center |
| 107 | 2026-07-25 | Rombak /aktivitas → "Dashboard Eksekutif" (layout mockup, data nyata) |
| 106 | 2026-07-25 | Upload dokumen: batas 25MB + MIME toleran + pesan R2 jelas (403 = Cloudflare WAF, di luar kode) |
| 105 | 2026-07-25 | Dashboard "Aktivitas & Denyut Lokasi" (eksekutif) — feed lintas lokasi + progress per lokasi |
| 104 | 2026-07-25 | Export TS: baris realisasi PENUH rumus (kumulatif + sumber grafik) seperti rencana |
| 103 | 2026-07-25 | Jadwal kategori = MATRIKS bobot per-minggu (mendukung minggu TERPUTUS/jeda) |
| 102 | 2026-07-25 | Export Time Schedule: sumber grafik TERTAUT rumus (edit → grafik ikut update) |
| 101 | 2026-07-25 | Tag lokasi foto sadar-sumber (Kamera vs Galeri) — perbaiki batch galeri |

### [001-100](./decisions/001-100.md)

| # | Tanggal | Keputusan |
|---|---|---|
| 100 | 2026-07-25 | Kirim laporan harian & mingguan ke grup WA (Excel, tombol manual) |
| 099 | 2026-07-25 | Integrasi WhatsApp (WAHA): grup per paket + kirim kegiatan 1 klik |
| 098 | 2026-07-25 | Kegiatan lapangan: Edit + Kendala/Solusi; input foto bisa dari galeri |
| 097 | 2026-07-25 | Import RAB: JALUR PREVIEW (flatten) juga harus benar — #REF! jadi item sendiri |
| 096 | 2026-07-25 | Import RAB: item berharga yang punya baris-tambahan tak boleh hilang nilainya |
| 095 | 2026-07-25 | Import RAB: harga = NEGOSIASI (bug ambil HPS pada header 2-baris) |
| 094 | 2026-07-25 | Semua dropdown form → Combobox SEARCHABLE (bukan AG Grid) |
| 093 | 2026-07-25 | Istilah peran "Mandor" → "Pelaksana" (label saja) |
| 092 | 2026-07-25 | Cetak Jadwal tetap tersedia sebelum SPMK (asumsi mulai hari ini) |
| 091 | 2026-07-25 | Kepatuhan: UNGGAH dokumen inline di tiap item (status ikut dokumen) |
| 090 | 2026-07-25 | KETERANGAN = batang skala 0–100% checkerboard hitam-putih |
| 089 | 2026-07-25 | Kurva-S Excel: SCATTER mulai dari origin 0% (bukan line/kategori) |
| 088 | 2026-07-25 | Kurva-S: skala 0–100% (KET) + titik marker tak kepotong |
| 087 | 2026-07-25 | Kurva-S = OVERLAY transparan DI ATAS tabel (bukan chart terpisah di bawah) |
| 086 | 2026-07-25 | Kurva-S di Excel = GRAFIK NATIVE (bukan gambar) + Unduh Excel Jadwal |
| 085 | 2026-07-25 | Import RAB: perampingan xlsx (anti-OOM) sebelum parse exceljs |
| 084 | 2026-07-25 | Import RAB: abaikan baris yang DI-HIDE di Excel |
| 083 | 2026-07-25 | Cetak Jadwal (Time Schedule) + kurva-S di export Excel |
| 082 | 2026-07-25 | Jadwal BERBASIS ITEM (cost-loaded) = sumber tunggal baseline + KKP + saran |
| 081 | 2026-07-24 | Distribusi bobot per pekerjaan = LONCENG, bukan rata per minggu |
| 080 | 2026-07-24 | Validasi kalibrasi kurva-S ke sumber kredibel + re-test |
| 079 | 2026-07-24 | Baseline = jadwal presedensi per-KATEGORI (sumber tunggal) — cocok jadwal sipil |
| 078 | 2026-07-24 | Milestone administrasi: scope induk vs lokasi + sync dari dokumen |
| 077 | 2026-07-24 | Kurva-S = cost-loaded schedule × envelope ramp (menyempurnakan 076) |
| 076 | 2026-07-24 | Kurva-S baseline = S sejati (Beta-PERT), bukan diagonal |
| 075 | 2026-07-24 | Pembulatan RAB ke rupiah via apportionment (cocok Excel) |
| 074 | 2026-07-24 | Unggah dokumen langsung dari dalam paket (hapus round-trip) |
| 073 | 2026-07-24 | Alur normal: pilih vendor & lokasi dari master impor (bukan hanya manual) |
| 072 | 2026-07-24 | Rekonsiliasi nilai kontrak (input) vs Σ RAB semua lokasi (halaman paket) |
| 071 | 2026-07-24 | Header laporan: nama resmi + nilai per-lokasi; editor kurva-S collapsible |
| 070 | 2026-07-24 | Penjadwalan konstruksi per-unit menggantikan trade-global (kurva + rekomendasi) |
| 069 | 2026-07-23 | Editor jadwal per pekerjaan (kurva-S standar sipil) + pulihkan/banding riwayat baseline |
| 068 | 2026-07-23 | Hitung ulang kurva-S: idempotent + konfirmasi (bukan spam versi) |
| 067 | 2026-07-23 | Lampiran dokumen kegiatan lapangan (ringkas, di luar Document Center) |
| 066 | 2026-07-23 | Transisi stage paket: konfirmasi wajib, guard serah terima 100%, mundur (koreksi) |
| 065 | 2026-07-23 | Hapus foto kegiatan lapangan + buka kembali (final→draft) |
| 064 | 2026-07-23 | Ganti judul kategori RAB (perbaiki kategori tanpa judul) |
| 063 | 2026-07-23 | Nama paket vs judul kontrak (workTitle) + koreksi kontrak super-admin |
| 062 | 2026-07-23 | Manajemen & gabung master perusahaan (vendor) |
| 061 | 2026-07-23 | Impor batch katalog lokasi (xlsx) — jalur produksi & lanjutan |
| 060 | 2026-07-23 | Master lokasi awal (impor xlsx) + jalur cepat admin (bypass) buat proyek |
| 059 | 2026-07-23 | Patch keamanan: next 16.2.10→16.2.11 + override sharp/fast-uri |
| 058 | 2026-07-23 | Kegiatan & Dokumentasi Lapangan (non-pekerjaan) — entitas terpisah |
| 057 | 2026-07-18 | Algoritma penjadwalan kurva-S per-lokasi (cost-based duration + presedensi CPM) |
| 056 | 2026-07-17 | Pembuatan user berjenjang + flag pembuat (createdById) |
| 055 | 2026-07-17 | Nilai RAB = HARGA NEGOSIASI (bukan HPS) via deteksi header |
| 054 | 2026-07-17 | Kontrak simpan masa pelaksanaan (hari); tanggal mulai dari SPMK; lokasi + kecamatan |
| 053 | 2026-07-16 | Penanda tangan dokumen KKP di kontrak + realisasi kurva-S per periode |
| 052 | 2026-07-15 | Kurva-S evaluasi kontinu (mulai 0, bentuk-S) + saran rencana mingguan otomatis |
| 051 | 2026-07-14 | REBUILD TOTAL — arsitektur, schema, stack (menggantikan banyak keputusan lama) |
| 050 | 2026-07-13 | Kunci anti-input-ganda per item laporan |
| 049 | 2026-07-13 | RAB pre-PPN + warning nilai kontrak ≠ RAB |
| 048 | 2026-07-13 | Tahap pengadaan OTOMATIS dari dokumen (bukan manual) |
| 047 | 2026-07-13 | Peta di-optimalkan (ala area-manager Cloudflare) |
| 046 | 2026-07-13 | Prospek jadi workspace administrasi SEJAK tender |
| 045 | 2026-07-13 | Laporan Mingguan & Bulanan (generate on-the-fly, format KKP) |
| 044 | 2026-07-13 | Catatan deviasi & pemulihan jadi LOG (riwayat), bukan 1 field |
| 043 | 2026-07-13 | Lokasi jadi workspace ber-tab (IA) + harian input-first |
| 042 | 2026-07-13 | Cetak halaman bersih (tanpa shell) + rapikan menu |
| 041 | 2026-07-13 | Halaman detail Paket + timeline adendum |
| UI | 2026-07-13 | Sidebar desktop sticky (fixed saat scroll) |
| 040 | 2026-07-13 | Pengadaan = alur proyek: entitas Prospek → Kontrak |
| 039 | 2026-07-13 | Foto: thumbnail + lightbox + EXIF; Reset penuh "mulai dari nol" |
| 038 | 2026-07-13 | Laporan Harian format KKP — "mandor simpel, SM lengkapi" |
| 037 | 2026-07-13 | Akomodasi format resmi KKP/DJPT (paket dokumen kementerian) |
| 036 | 2026-07-13 | Modul Keuangan — input manual per lokasi + derivasi |
| 035 | 2026-07-12 | Design system enterprise + shell sidebar (Command Center) |
| 034 | 2026-07-12 | Halaman Laporan: detail approval + section "Sudah disetujui" + admin lihat semua |
| 033 | 2026-07-12 | Lapor harian: satuan jelas + blokir volume > rencana + visibilitas laporan/foto |
| 032 | 2026-07-12 | Data grid open-source (TanStack Table) ganti tabel kaku |
| 031 | 2026-07-12 | Lapor Harian mobile-first (redesign untuk mandor) |
| 030 | 2026-07-12 | Pengadaan = status per lokasi + tampilan eksekutif; Area Manager = scoped |
| 029 | 2026-07-12 | Peta lokasi (Leaflet) — klik titik → progress + fase + foto |
| 028 | 2026-07-12 | Pembobotan PER ITEM + jadwal dependensi + saran mingguan |
| 027 | 2026-07-12 | Kurva-S rencana ber-versi: auto-generate + editable, regenerate saat adendum |
| 026 | 2026-07-12 | Beranda = overview (Dashboard digabung), grandTotal dari kategori aktif |
| 025 | 2026-07-11 | Foto bukti menempel ke item laporan (draft), tampil ke approver |
| 024 | 2026-07-11 | Arsip dokumen mengikuti siklus PBJ + storage R2 |
| 023 | 2026-07-11 | RAB revisioning = snapshot per revisi (Model A) |
| 022 | 2026-07-10 | RabItem parent-child onDelete Cascade |
| 021 | 2026-07-10 | Session JWT + per-role expiry (resolve OPEN_ISSUES) |
| 020 | 2026-07-10 | Drop extension postgis |
| 019 | 2026-07-10 | Auth = username/email + password (OVERRIDE 003 & PROJECT §8) |
| 018 | 2026-07-10 | Mandor jadi role login + multi-lokasi (OVERRIDE 007 & 013) |
| 017 | 2026-07-10 | Contractor tabel terpisah (OVERRIDE OPEN_ISSUES) |
| 016 | 2026-07-10 | Contract 1:N Location (OVERRIDE 011) |
| 015 | 2026-07-10 | PROJECT.md + CLAUDE.md + docs/ sebagai kontrak |
| 014 | 2026-07-10 | Grand total = SUM kategori aktif (bukan Resume sheet) |
| 013 | 2026-07-10 | Voice-note DROPPED |
| 012 | 2026-07-10 | Session duration per role |
| 011 | 2026-07-10 | Contract 1:1 dengan Location (tentatif) |
| 010 | 2026-07-10 | Rollout 83 lokasi day 1, bukan pilot |
| 009 | 2026-07-10 | Kurva-S auto-generated dari RAB |
| 008 | 2026-07-10 | Weekly Plan advisory, tidak locking |
| 007 | 2026-07-10 | Site Manager sebagai single accountability |
| 006 | 2026-07-09 | Data model append-only |
| 005 | 2026-07-09 | Progress reporting = volume, bukan slider % |
| 004 | 2026-07-09 | Photo storage |
| 003 | 2026-07-09 | Auth strategy |
| 002 | 2026-07-09 | Database + ORM |
| 001 | 2026-07-09 | Stack utama |
