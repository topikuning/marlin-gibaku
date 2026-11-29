"use client";

import { useAksi } from "@/lib/aksi-klien";

import { useEffect, useState, useTransition } from "react";
import {
  Banner,
  Button,
  FileInput,
  HelpText,
  Input,
  Label,
  Combobox,
  Textarea,
} from "@/components/ui";
import {
  ubahModeMingguAction,
  addAmendment,
  koreksiCcoAction,
  pratinjauSelisihAdendum,
  type PratinjauSelisihAdendum,
  convertToContract,
  editContractAction,
  updateContractSignatories,
  updateContractSignatureImages,
  type PackageActionState,
} from "@/lib/package/actions";
import {
  PERSONEL_KONTRAK,
  siapaMenekenApa,
  type MedanNamaPersonel,
  type MedanTtdPersonel,
} from "@/lib/laporan/penandatangan";
import { selisihHari, tambahHari, type WeekPeriodMode } from "@/lib/progress-calc";
import { formatTanggal, parseDateKey } from "@/lib/format";
import { opsiModeMinggu } from "@/lib/periode-minggu";

type VendorOption = { id: string; name: string };

const NEW_VENDOR = "__baru__";

export type ContractEditInitial = {
  packageName: string;
  packageNumber: string;
  workTitle: string;
  contractNumber: string;
  contractValue: string;
  ppnPercent: number;
  signedDate: string; // yyyy-mm-dd
  durationDays: number;
  startDate: string; // yyyy-mm-dd or ""
  tahunJamak: boolean;
};

/**
 * Koreksi kontrak (khusus super_admin) — betulkan SEMUA field termasuk waktu.
 * Bila masa pelaksanaan / SPMK berubah, kurva-S di-hitung ulang otomatis di
 * server. Beda dari adendum (perubahan resmi).
 */
export function EditContractForm({
  packageId,
  initial,
}: {
  packageId: string;
  initial: ContractEditInitial;
}) {
  const [state, action, pending] = useAksi<PackageActionState>(
    editContractAction,
    undefined,
  );

  function confirmEdit(e: React.FormEvent) {
    const msg =
      "Simpan koreksi kontrak? Jika masa pelaksanaan / tanggal SPMK berubah, kurva-S semua lokasi akan dihitung ulang.";
    if (typeof window !== "undefined" && !window.confirm(msg)) e.preventDefault();
  }

  return (
    <form action={action} onSubmit={confirmEdit} className="space-y-4">
      {state?.error ? <Banner tone="error" title={state.error} /> : null}
      {state?.success ? <Banner tone="success" title={state.success} /> : null}
      <input type="hidden" name="packageId" value={packageId} />

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="ec-name" required>Nama paket (pendek)</Label>
          <Input id="ec-name" name="packageName" required minLength={3} maxLength={200} defaultValue={initial.packageName} />
        </div>
        <div>
          <Label htmlFor="ec-number" required>Nomor kontrak</Label>
          <Input id="ec-number" name="contractNumber" required minLength={3} maxLength={150} defaultValue={initial.contractNumber} />
        </div>
      </div>

      {/*
        Nomor PAKET — beda dari nomor kontrak di atas, dan di sinilah
        satu-satunya tempat ia bisa diisi sesudah paket berkontrak: form tender
        mengunci diri begitu kontrak ada, sedangkan paket jalur cepat (bypass)
        lahir langsung berkontrak sehingga form itu tidak pernah muncul sekali
        pun. Tanpa field ini nomornya mustahil dibetulkan lewat UI mana pun
        (DECISIONS 249).
      */}
      <div>
        <Label htmlFor="ec-pkgnumber">Nomor paket</Label>
        <Input
          id="ec-pkgnumber"
          name="packageNumber"
          maxLength={100}
          defaultValue={initial.packageNumber}
          placeholder="Kosongkan bila paket ini memang tidak bernomor"
        />
        <HelpText>
          Bukan nomor kontrak. Bila dikosongkan, kolom “Nomor” di daftar paket
          menampilkan nomor kontrak sebagai gantinya.
        </HelpText>
      </div>

      <div>
        <Label htmlFor="ec-worktitle">Nama pekerjaan resmi (untuk dokumen)</Label>
        <Input id="ec-worktitle" name="workTitle" maxLength={300} defaultValue={initial.workTitle} placeholder="Judul panjang sesuai kontrak" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="ec-value" required>Nilai kontrak (Rp, inkl. PPN)</Label>
          <Input id="ec-value" name="contractValue" required inputMode="numeric" defaultValue={initial.contractValue} />
        </div>
        <div>
          <Label htmlFor="ec-ppn">PPN (%)</Label>
          <Input id="ec-ppn" name="ppnPercent" type="number" step="0.01" min={0} max={100} defaultValue={initial.ppnPercent} />
        </div>
        <div>
          <Label htmlFor="ec-signed" required>Tanggal TTD kontrak</Label>
          <Input id="ec-signed" name="signedDate" type="date" required defaultValue={initial.signedDate} />
        </div>
        <div>
          <Label htmlFor="ec-dur" required>Masa pelaksanaan (hari)</Label>
          <Input id="ec-dur" name="durationDays" type="number" min={1} max={3650} required defaultValue={initial.durationDays} />
        </div>
        <div>
          <Label htmlFor="ec-start">Tanggal mulai (SPMK)</Label>
          <Input id="ec-start" name="startDate" type="date" defaultValue={initial.startDate} />
          <HelpText>
            Kosongkan bila SPMK belum terbit. Tanggal selesai dihitung otomatis: SPMK + masa pelaksanaan,
            paling lambat 31 Desember untuk kontrak tahun tunggal.
          </HelpText>
        </div>
        <div className="sm:col-span-2">
          <label className="flex items-start gap-2 text-[13px] text-ink">
            <input
              type="checkbox"
              name="tahunJamak"
              value="1"
              defaultChecked={initial.tahunJamak}
              className="mt-0.5 size-4 accent-primary"
            />
            <span>
              Kontrak tahun jamak (multi years)
              <span className="block text-ink-muted">
                Biarkan kosong untuk kontrak tahun tunggal. Tanggal selesainya tidak akan melewati 31 Desember.
              </span>
            </span>
          </label>
        </div>
      </div>

      <Button type="submit" loading={pending}>Simpan koreksi</Button>
    </form>
  );
}

export type Signatories = {
  ppkName: string | null;
  ppkNip: string | null;
  /** Wakil Sah PPK — slot KKP laporan harian, mingguan, dan Kurva S lokasi (DECISIONS 662). */
  wakilSahName: string | null;
  wakilSahNip: string | null;
  supervisorName: string | null;
  supervisorFirm: string | null;
  contractorSignerName: string | null;
  contractorSignerTitle: string | null;
  /**
   * Pelaksana Lapangan — penanda tangan laporan harian (DECISIONS 402/404/662).
   *
   * Ikut di formulir ini, bukan di kartunya sendiri. Keberatan user
   * 2026-08-21: *"kamu terlalu mengistimewakan pelaksana di paket, jadikan
   * saja satu form dengan penginputan ppk pengawas dsb."* Benar — ia satu
   * pihak lagi yang namanya tercetak di blok tanda tangan, sama seperti PPK
   * dan pengawas. Kartu sendiri membuatnya tampak sebagai urusan terpisah,
   * padahal yang mengisi memikirkan satu hal: siapa saja yang meneken.
   *
   * Disimpan di PAKET (bukan kontrak) — lihat DECISIONS 402. Yang disatukan
   * formulirnya, bukan tempat simpannya.
   */
  pelaksanaName: string | null;
  pelaksanaTitle: string | null;
} & Record<MedanNamaPersonel, string | null>;

const PLACEHOLDER_PERSONEL: Record<MedanNamaPersonel, string> = {
  coTeamLeaderName: "mis. Rudi Hartanto",
  teamLeaderName: "mis. Ir. Sutrisno",
  qualitySurveyorName: "mis. Dewi Lestari",
  projectManagerName: "mis. Bambang Wijaya",
  siteManagerName: "mis. Fajar Nugroho",
};

/**
 * Nama menurut Kawal yang BERBEDA dari MARLIN (DECISIONS 808) – hanya tanda.
 * Isiannya tidak pernah diisi otomatis; menerimanya lewat halaman usulan.
 */
export type BedaKawal = { ppk?: string | null; teamLeader?: string | null };

function TandaKawal({ nama }: { nama?: string | null }) {
  return nama ? <p className="mt-1 text-xs text-warning">Menurut Kawal: {nama}</p> : null;
}

function IsianPersonel({ pihak, v, kawal }: { pihak: "konsultan" | "penyedia"; v?: Signatories; kawal?: BedaKawal }) {
  return PERSONEL_KONTRAK.filter((p) => p.pihak === pihak).map((p) => (
    <div key={p.nama}>
      <Label htmlFor={`sg-${p.nama}`}>{p.jabatan}</Label>
      <Input id={`sg-${p.nama}`} name={p.nama} defaultValue={v?.[p.nama] ?? ""} placeholder={PLACEHOLDER_PERSONEL[p.nama]} />
      {p.nama === "teamLeaderName" ? <TandaKawal nama={kawal?.teamLeader} /> : null}
    </div>
  ));
}

/**
 * Field penanda tangan (dipakai form konversi & form edit). Semua opsional.
 *
 * Dikelompokkan per PIHAK, bukan per dokumen: yang mengisi berpikir "siapa
 * orang KKP-nya, siapa orang pengawasnya", lalu tabel di bawahnya menjawab
 * siapa meneken apa (BANUSA, DECISIONS 662).
 */
function SignatoryFields({ v, kawal }: { v?: Signatories; kawal?: BedaKawal }) {
  return (
    <div className="space-y-5">
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold text-ink">KKP</legend>
        <div>
          <Label htmlFor="sg-ppk">Nama PPK</Label>
          <Input id="sg-ppk" name="ppkName" defaultValue={v?.ppkName ?? ""} placeholder="mis. Ir. Budi Santoso" />
          <TandaKawal nama={kawal?.ppk} />
        </div>
        <div>
          <Label htmlFor="sg-ppk-nip">NIP PPK</Label>
          <Input id="sg-ppk-nip" name="ppkNip" defaultValue={v?.ppkNip ?? ""} placeholder="mis. 19700101 ..." />
        </div>
        <div>
          <Label htmlFor="sg-ws">Wakil Sah PPK</Label>
          <Input id="sg-ws" name="wakilSahName" defaultValue={v?.wakilSahName ?? ""} placeholder="mis. Drs. Hartono" />
        </div>
        <div>
          <Label htmlFor="sg-ws-nip">NIP Wakil Sah PPK</Label>
          <Input id="sg-ws-nip" name="wakilSahNip" defaultValue={v?.wakilSahNip ?? ""} placeholder="mis. 19750101 ..." />
        </div>
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold text-ink">Konsultan Pengawas</legend>
        <div className="sm:col-span-2">
          <Label htmlFor="sg-sup-firm">Nama firma pengawas</Label>
          <Input id="sg-sup-firm" name="supervisorFirm" defaultValue={v?.supervisorFirm ?? ""} placeholder="mis. PT Banusa" />
        </div>
        <div>
          <Label htmlFor="sg-sup">Pengawas Lapangan</Label>
          <Input id="sg-sup" name="supervisorName" defaultValue={v?.supervisorName ?? ""} placeholder="mis. Agus Prasetyo" />
        </div>
        <IsianPersonel pihak="konsultan" v={v} kawal={kawal} />
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold text-ink">Penyedia Jasa</legend>
        <div>
          <Label htmlFor="sg-ctr">Nama Direktur</Label>
          <Input id="sg-ctr" name="contractorSignerName" defaultValue={v?.contractorSignerName ?? ""} placeholder="mis. Andi Wijaya" />
        </div>
        <div>
          <Label htmlFor="sg-ctr-title">Jabatan Direktur</Label>
          <Input id="sg-ctr-title" name="contractorSignerTitle" defaultValue={v?.contractorSignerTitle ?? ""} placeholder="mis. Direktur" />
        </div>
        <IsianPersonel pihak="penyedia" v={v} />
        <div>
          <Label htmlFor="sg-pl">Pelaksana Lapangan</Label>
          <Input id="sg-pl" name="pelaksanaName" defaultValue={v?.pelaksanaName ?? ""} placeholder="mis. Joko Susilo" />
        </div>
        <div>
          <Label htmlFor="sg-pl-title">Jabatan Pelaksana</Label>
          <Input id="sg-pl-title" name="pelaksanaTitle" defaultValue={v?.pelaksanaTitle ?? ""} placeholder="Pelaksana Lapangan" />
        </div>
      </fieldset>

      <SiapaMenekenApa />
      <p className="text-xs text-ink-muted">
        Pengawas Lapangan, Koordinator Team Leader, Pelaksana, dan Wakil Sah PPK boleh berbeda di tiap
        lokasi. Aturnya di halaman lokasi itu. Quality Surveyor dan Site Manager belum tercetak di
        dokumen mana pun – keduanya untuk BUD/Calculation Sheet yang menyusul.
      </p>
    </div>
  );
}

/** Tabel "siapa meneken apa" – diturunkan dari aturan cetaknya, bukan ditulis ulang. */
function SiapaMenekenApa() {
  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full text-xs">
        <thead className="bg-surface-muted text-left text-ink-muted">
          <tr>
            <th className="px-2 py-1.5 font-medium">Dokumen</th>
            <th className="px-2 py-1.5 font-medium">KKP</th>
            <th className="px-2 py-1.5 font-medium">Konsultan</th>
            <th className="px-2 py-1.5 font-medium">Penyedia</th>
          </tr>
        </thead>
        <tbody>
          {siapaMenekenApa().map((r) => (
            <tr key={r.label} className="border-t border-border">
              <td className="px-2 py-1.5 font-medium text-ink">{r.label}</td>
              <td className="px-2 py-1.5">{r.kkp}</td>
              <td className="px-2 py-1.5">{r.konsultan}</td>
              <td className="px-2 py-1.5">{r.penyedia}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Form konversi paket → kontrak. Vendor: pilih existing atau nama baru. */
export function ConvertContractForm({
  packageId,
  vendors,
  defaultVendorName,
}: {
  packageId: string;
  vendors: VendorOption[];
  defaultVendorName: string;
}) {
  const [state, action, pending] = useAksi<PackageActionState>(
    convertToContract,
    undefined,
  );
  const [vendorChoice, setVendorChoice] = useState<string>(
    vendors.length > 0 ? vendors[0].id : NEW_VENDOR,
  );
  const newVendor = vendorChoice === NEW_VENDOR;

  return (
    <form action={action} className="space-y-4">
      {state?.error ? <Banner tone="error" title={state.error} /> : null}
      {state?.success ? <Banner tone="success" title={state.success} /> : null}
      <input type="hidden" name="packageId" value={packageId} />
      {!newVendor ? <input type="hidden" name="vendorId" value={vendorChoice} /> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="cv-vendor" required>
            Vendor
          </Label>
          <Combobox
            id="cv-vendor"
            value={vendorChoice}
            onChange={(value) => setVendorChoice(value)}
          >
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
            <option value={NEW_VENDOR}>+ Vendor baru…</option>
          </Combobox>
        </div>
        {newVendor ? (
          <div>
            <Label htmlFor="cv-vendor-name" required>
              Nama vendor baru
            </Label>
            <Input
              id="cv-vendor-name"
              name="vendorName"
              required
              minLength={3}
              defaultValue={defaultVendorName}
              placeholder="PT ..."
            />
          </div>
        ) : null}
      </div>

      <div>
        <Label htmlFor="cv-worktitle">Nama pekerjaan resmi (untuk dokumen, opsional)</Label>
        <Input id="cv-worktitle" name="workTitle" maxLength={300} placeholder="mis. Pekerjaan Konstruksi Pembangunan Kampung Nelayan Merah Putih di …" />
        <HelpText>Judul panjang sesuai kontrak; nama paket tetap dipakai di daftar.</HelpText>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="cv-number" required>
            Nomor kontrak
          </Label>
          <Input id="cv-number" name="contractNumber" required minLength={3} />
        </div>
        <div>
          <Label htmlFor="cv-value" required>
            Nilai kontrak (Rp, inkl. PPN)
          </Label>
          <Input id="cv-value" name="contractValue" required inputMode="numeric" />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <Label htmlFor="cv-ppn" required>
            PPN (%)
          </Label>
          <Input
            id="cv-ppn"
            name="ppnPercent"
            type="number"
            step="0.01"
            min={0}
            max={100}
            defaultValue={11}
            required
          />
        </div>
        <div>
          <Label htmlFor="cv-advance">Uang muka (%)</Label>
          <Input id="cv-advance" name="advancePercent" type="number" step="0.01" min={0} max={100} />
        </div>
        <div>
          <Label htmlFor="cv-retention">Retensi (%)</Label>
          <Input
            id="cv-retention"
            name="retentionPercent"
            type="number"
            step="0.01"
            min={0}
            max={100}
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="cv-signed" required>
            Tanggal tanda tangan kontrak
          </Label>
          <Input id="cv-signed" name="signedDate" type="date" required />
        </div>
        <div>
          <Label htmlFor="cv-days" required>
            Masa pelaksanaan (hari kalender)
          </Label>
          <Input
            id="cv-days"
            name="durationDays"
            type="number"
            min={1}
            max={3650}
            inputMode="numeric"
            placeholder="mis. 150"
            required
          />
        </div>
      </div>
      <HelpText>
        Tanggal mulai belum diisi di sini, karena pekerjaan baru berjalan saat <b>SPMK</b> terbit.
        Tanggal mulai &amp; selesai diisi nanti di langkah <b>Mulai Pelaksanaan</b> (selesai = SPMK +
        masa pelaksanaan).
      </HelpText>

      <fieldset className="rounded-lg border border-border p-4">
        <legend className="px-1 text-sm font-medium text-ink">Penanda tangan dokumen KKP (opsional)</legend>
        <p className="mb-3 text-xs text-ink-muted">
          Nama yang tercetak di bagian tanda tangan laporan (kurva-S, mingguan, bulanan, harian). Bisa
          diubah kapan saja bila ada pergantian personel.
        </p>
        <SignatoryFields />
      </fieldset>

      <HelpText>
        Konversi memindahkan paket dari tahap Penetapan ke Kontrak dan mengaktifkan semua lokasi
        target. Aman ditekan lebih dari sekali, kontraknya tidak akan dobel.
      </HelpText>

      <Button type="submit" loading={pending}>
        Konversi ke Kontrak
      </Button>
    </form>
  );
}

/** Form edit penanda tangan kontrak (pergantian personel setelah kontrak berjalan). */
/**
 * MODE PERIODE MINGGU — formnya sendiri, di luar koreksi kontrak.
 *
 * Permintaan user 2026-09-03: *"project manager diijinkan untuk ubah periode
 * minggu laporan."* Medan ini dulu tinggal di dalam form Koreksi Kontrak, yang
 * dijaga `contract.edit` (super_admin). Memberi PM akses ke form itu berarti
 * memberi nomor, NILAI KONTRAK, PPN, dan seluruh tanggal sekalian.
 *
 * Dipindah, bukan digandakan: satu nilai yang bisa diubah dari dua tempat
 * adalah kebingungan yang pernah dikeluhkan user sendiri 2026-08-16 (*"jelas-
 * jelas memberikan data dan hal yang sama, kenapa kamu double, rapikan"*).
 * Super Admin melihat form ini juga — ia memegang kedua kapabilitasnya.
 */
export function WeekModeForm({
  packageId,
  weekMode,
  bawaan,
}: {
  packageId: string;
  weekMode: WeekPeriodMode;
  /** Periode bawaan kontrak baru (Sistem) – ditandai "(bawaan)" di daftar. */
  bawaan: WeekPeriodMode;
}) {
  const [state, action, pending] = useAksi<PackageActionState>(
    ubahModeMingguAction,
    undefined,
  );

  return (
    <form action={action} className="space-y-3">
      {state?.error ? <Banner tone="error" title={state.error} /> : null}
      {state?.success ? <Banner tone="success" title={state.success} /> : null}
      <input type="hidden" name="packageId" value={packageId} />
      <div>
        <Label htmlFor="wm-mode">Periode minggu laporan</Label>
        <Combobox
          id="wm-mode"
          name="weekMode"
          defaultValue={weekMode}
          options={opsiModeMinggu(bawaan)}
        />
        <HelpText>
          Pilih hari mulai minggu, atau 7 hari sejak SPMK. Bila SPMK tidak jatuh di hari mulai, M1 lebih pendek
          dari 7 hari. Menentukan batas tanggal M1–MN di laporan mingguan, kurva-S, dan blanko harian.
          Jadwal &amp; kurva-S semua lokasi otomatis disesuaikan ke pembagian minggu yang baru.
          Bentuk rencananya tetap, tidak perlu impor ulang.
        </HelpText>
      </div>
      <Button
        type="submit"
        loading={pending}
        onClick={(e) => {
          const msg =
            "Ganti periode minggu? Jadwal & kurva-S SEMUA lokasi paket ini akan disesuaikan ke pembagian minggu yang baru.";
          if (typeof window !== "undefined" && !window.confirm(msg)) e.preventDefault();
        }}
      >
        Simpan periode minggu
      </Button>
    </form>
  );
}

export function SignatoriesForm({
  contractId,
  value,
  kawal,
}: {
  contractId: string;
  value: Signatories;
  kawal?: BedaKawal;
}) {
  const [state, action, pending] = useAksi<PackageActionState>(
    updateContractSignatories,
    undefined,
  );

  return (
    <form action={action} className="space-y-4">
      {state?.error ? <Banner tone="error" title={state.error} /> : null}
      {state?.success ? <Banner tone="success" title={state.success} /> : null}
      <input type="hidden" name="contractId" value={contractId} />
      <SignatoryFields v={value} kawal={kawal} />
      <p className="text-xs text-ink-muted">
        Kosongkan isian untuk menghapus nama dari bagian tanda tangan.
      </p>
      <Button type="submit" loading={pending}>
        Simpan penanda tangan
      </Button>
    </form>
  );
}

/** Satu draft yang bisa ikut diberlakukan dalam CCO (DECISIONS 613). */
export type ItemAdendumForm = {
  jenis: "revisi" | "lingkup";
  id: string;
  lokasi: string;
  /** Tempat draft itu disetujui/diperiksa. */
  href: string;
  judul: string;
  /** Teks nilai yang sudah diformat server (sebelum → sesudah). */
  nilai: string;
  lengkap: boolean;
  kurang: string[];
  /**
   * Item terlapor yang belum dipasangkan ke item draft ini (DECISIONS 754):
   * realisasinya lepas dari progres begitu draftnya berlaku lewat CCO.
   */
  belumDipetakan?: string[];
};

/**
 * Catat CCO — SATU pintu (DECISIONS 613/614). Perubahan yang sudah berlaku, dan draft
 * cabut/tambah lokasi yang persetujuannya lengkap dicentang, nomor CCO diisi
 * di sini. Nilai CCO diturunkan dari RAB di server, tetap bisa diketik ulang
 * untuk selisih pembulatan dokumen resmi.
 */
export function AktivasiAdendumForm({
  packageId,
  items,
  hariIni,
  akhirBerjalan,
}: {
  packageId: string;
  items: ItemAdendumForm[];
  hariIni: string;
  /** Jadwal selesai sekarang (YYYY-MM-DD), null bila SPMK belum terbit. */
  akhirBerjalan: string | null;
}) {
  const [state, action, pending] = useAksi<PackageActionState>(addAmendment, undefined);
  const [pilih, setPilih] = useState<Set<string>>(
    () => new Set(items.filter((i) => i.lengkap).map((i) => `${i.jenis}:${i.id}`)),
  );
  const [nilaiKetik, setNilaiKetik] = useState("");
  const [pratinjau, setPratinjau] = useState<PratinjauSelisihAdendum | null>(null);
  const [menghitung, startHitung] = useTransition();

  const ids = (jenis: ItemAdendumForm["jenis"]) =>
    items.filter((i) => i.jenis === jenis && pilih.has(`${jenis}:${i.id}`)).map((i) => i.id);
  const kunciPilihan = [...pilih].sort().join(",");

  useEffect(() => {
    const t = setTimeout(() => {
      startHitung(async () => {
        setPratinjau(
          await pratinjauSelisihAdendum({
            packageId,
            revisionIds: ids("revisi"),
            changeIds: ids("lingkup"),
            valueDelta: nilaiKetik,
          }),
        );
      });
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kunciPilihan, nilaiKetik, packageId]);

  const turunan = pratinjau && "turunan" in pratinjau ? pratinjau : null;
  // Draft terpilih yang masih punya item terlapor tanpa pasangan (DECISIONS 754).
  const tanpaPasangan = items.filter((i) => pilih.has(`${i.jenis}:${i.id}`) && (i.belumDipetakan?.length ?? 0) > 0);
  const [paham, setPaham] = useState(false);

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="packageId" value={packageId} />
      {items
        .filter((i) => pilih.has(`${i.jenis}:${i.id}`))
        .map((i) => (
          <input key={`${i.jenis}:${i.id}`} type="hidden" name={i.jenis === "revisi" ? "revisionIds" : "changeIds"} value={i.id} />
        ))}

      <div className="space-y-1.5">
        <p className="text-[13px] font-medium text-ink">Perubahan yang ikut CCO ini</p>
        {items.length === 0 ? (
          <p className="text-[13px] text-ink-muted">
            Tidak ada perubahan yang menunggu nomor CCO. CCO tanpa perubahan RAB/lokasi (mis. perpanjangan waktu saja) tetap bisa dicatat.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {items.map((i) => {
              const k = `${i.jenis}:${i.id}`;
              return (
                <li key={k} className="flex items-start gap-2.5 px-3 py-2 text-[13px]">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-primary"
                    aria-label={`${i.judul} ${i.lokasi}`}
                    disabled={!i.lengkap}
                    checked={pilih.has(k)}
                    onChange={(e) =>
                      setPilih((lama) => {
                        const baru = new Set(lama);
                        if (e.target.checked) baru.add(k);
                        else baru.delete(k);
                        return baru;
                      })
                    }
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-ink">
                      <span className="font-medium">{i.lokasi}</span> · {i.judul}
                    </p>
                    <p className="tabular text-ink-muted">{i.nilai}</p>
                    {!i.lengkap ? (
                      <p className="text-warning">
                        Belum bisa ikut – masih menunggu {i.kurang.join(" + ")}.{" "}
                        <a href={i.href} className="font-medium text-primary hover:underline">
                          Buka draft
                        </a>
                      </p>
                    ) : null}
                    {i.belumDipetakan && i.belumDipetakan.length > 0 ? (
                      <p className="text-warning">
                        {i.belumDipetakan.length} item yang sudah dilaporkan belum dipasangkan ke item draft:{" "}
                        {i.belumDipetakan.slice(0, 3).join("; ")}
                        {i.belumDipetakan.length > 3 ? "; …" : ""}.{" "}
                        <a href={`${i.href}#pemetaan`} className="font-medium text-primary hover:underline">
                          Pasangkan
                        </a>
                      </p>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="am-cco" required>
            Nomor CCO/adendum
          </Label>
          <Input id="am-cco" name="ccoNumber" required placeholder="mis. CCO-01" />
        </div>
        <TanggalBerlakuCco id="am-effective" defaultValue={hariIni} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="am-value">Perubahan nilai (Rp, inkl. PPN)</Label>
          <Input
            id="am-value"
            name="valueDelta"
            value={nilaiKetik}
            onChange={(e) => setNilaiKetik(e.target.value)}
            placeholder={turunan ? turunan.turunanTeks : "menghitung…"}
          />
          <HelpText>
            {turunan ? (
              <>
                Dari RAB: <span className="tabular font-medium text-ink">{turunan.turunanTeks}</span>
                {menghitung ? " (menghitung…)" : ""}. Biarkan kosong untuk memakai angka ini, atau ketik angka di
                dokumen CCO bila berbeda.
                {turunan.selisih !== null && turunan.selisih !== "0" ? (
                  <span className="block text-warning">
                    Selisih dengan RAB: {turunan.selisihTeks}. Selisih ini ikut dicatat.
                  </span>
                ) : null}
              </>
            ) : pratinjau && "error" in pratinjau ? (
              <span className="text-danger">{pratinjau.error}</span>
            ) : (
              "Menghitung dari RAB…"
            )}
          </HelpText>
        </div>
        <IsianPerubahanWaktu idAwal="am" akhirSebelum={akhirBerjalan} hariAwal={0} />
      </div>

      <div>
        <Label htmlFor="am-reason" required>
          Alasan
        </Label>
        <Textarea id="am-reason" name="reason" required minLength={5} />
      </div>

      {tanpaPasangan.length > 0 ? (
        <label className="flex items-start gap-2 rounded-md border border-warning-border bg-warning-soft px-3 py-2 text-[13px] text-ink">
          <input
            type="checkbox"
            name="konfirmasiBelumDipetakan"
            value="1"
            className="mt-0.5 size-4 accent-primary"
            checked={paham}
            onChange={(e) => setPaham(e.target.checked)}
          />
          <span>
            Saya mengerti: realisasi item yang belum dipasangkan di {tanpaPasangan.map((i) => i.lokasi).join(", ")} tidak
            dihitung di progres sesudah CCO ini berlaku. Laporan dan fotonya tetap ada.
          </span>
        </label>
      ) : null}

      {/* Kabar di dekat tombol: di panel yang panjang, banner di puncak form
          tidak terlihat saat orang menekan tombol di bawah. */}
      {state?.error ? <Banner tone="error" title={state.error} /> : null}
      {state?.success ? <Banner tone="success" title={state.success} /> : null}
      <Button type="submit" loading={pending} disabled={tanpaPasangan.length > 0 && !paham}>
        Catat CCO
      </Button>
    </form>
  );
}

/** Tanggal CCO berlaku – sering tertukar dengan tanggal selesai pekerjaan (keluhan user 2026-11-23). */
function TanggalBerlakuCco({ id, defaultValue, disabled }: { id: string; defaultValue: string; disabled?: string }) {
  return (
    <div>
      <Label htmlFor={id} required>
        Tanggal CCO berlaku
      </Label>
      <Input id={id} name="effectiveDate" type="date" required defaultValue={defaultValue} readOnly={!!disabled} />
      <HelpText>{disabled ?? "Tanggal di dokumen CCO, bukan tanggal selesai pekerjaan."}</HelpText>
    </div>
  );
}

/**
 * PERUBAHAN WAKTU: JUMLAH HARI ATAU TANGGAL SELESAI (DECISIONS 771). Permintaan
 * user 2026-11-23: *"bisa jadi aku hanya tahu … tanggal akhir dari
 * perpanjangannya … jadi antara isi perubahan jumlah hari atau input tanggal
 * akhir selesainya"*. Yang disimpan tetap hari; server menghitungnya ulang dari
 * jadwal selesai di basis data, layar hanya menampilkan padanannya.
 */
function IsianPerubahanWaktu({
  idAwal,
  akhirSebelum,
  hariAwal,
}: {
  idAwal: string;
  /** Jadwal selesai tepat sebelum CCO ini (YYYY-MM-DD); null = SPMK belum terbit. */
  akhirSebelum: string | null;
  hariAwal: number;
}) {
  const sebelum = akhirSebelum ? parseDateKey(akhirSebelum) : null;
  const [mode, setMode] = useState<"hari" | "tanggal">("hari");
  const [hari, setHari] = useState(String(hariAwal));
  const [tanggal, setTanggal] = useState(() =>
    sebelum ? tambahHari(sebelum, hariAwal).toISOString().slice(0, 10) : "",
  );
  const n = Number(hari);
  const akhirDariHari = sebelum && hari.trim() !== "" && Number.isInteger(n) ? tambahHari(sebelum, n) : null;
  const akhirKetik = tanggal ? parseDateKey(tanggal) : null;
  const hariDariTanggal = sebelum && akhirKetik ? selisihHari(sebelum, akhirKetik) : null;
  const tanda = (x: number) => `${x > 0 ? "+" : ""}${x} hari`;

  return (
    <div>
      <Label htmlFor={`${idAwal}-waktu`} required>
        Perubahan waktu
      </Label>
      <input type="hidden" name="waktuMode" value={mode} />
      <div className="mb-1.5 flex w-fit overflow-hidden rounded-md border border-border" role="group" aria-label="Cara mengisi perubahan waktu">
        {(
          [
            ["hari", "Jumlah hari"],
            ["tanggal", "Tanggal selesai"],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            disabled={m === "tanggal" && !sebelum}
            onClick={() => setMode(m)}
            className={`px-3 py-1 text-[13px] font-medium transition-colors disabled:opacity-50 ${
              mode === m ? "bg-primary/10 text-primary" : "bg-surface text-ink-muted hover:bg-surface-muted"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === "hari" ? (
        <Input
          id={`${idAwal}-waktu`}
          name="endDateDelta"
          type="number"
          step={1}
          required
          value={hari}
          onChange={(e) => setHari(e.target.value)}
        />
      ) : (
        <Input
          id={`${idAwal}-waktu`}
          name="akhirBaru"
          type="date"
          required
          value={tanggal}
          onChange={(e) => setTanggal(e.target.value)}
        />
      )}
      <HelpText>
        {!sebelum
          ? "SPMK belum terbit, jadi tanggal selesai belum bisa dipakai. Isi jumlah harinya."
          : mode === "hari"
            ? akhirDariHari
              ? `Selesai pekerjaan menjadi ${formatTanggal(akhirDariHari)}.`
              : `Jadwal selesai sekarang ${formatTanggal(sebelum)}.`
            : hariDariTanggal !== null
              ? `${tanda(hariDariTanggal)} dari jadwal selesai ${formatTanggal(sebelum)}.`
              : `Jadwal selesai sekarang ${formatTanggal(sebelum)}.`}
      </HelpText>
    </div>
  );
}

/** Isian CCO yang tercatat + riwayat koreksinya, untuk panel Koreksi (DECISIONS 771). */
export type CcoKoreksiData = {
  id: string;
  ccoNumber: string;
  effectiveDate: string;
  /** Nilai resmi bertanda, siap ketik ulang (mis. "-1.500.000"). */
  valueDelta: string;
  endDateDelta: number;
  reason: string;
  /** Ada lokasi masuk/dicabut lewat CCO ini → tanggal berlaku dikunci. */
  adaLingkup: boolean;
  /** Jadwal selesai tepat sebelum CCO ini (YYYY-MM-DD). */
  akhirSebelum: string | null;
  riwayat: { replacedAt: string; teks: string }[];
};

/**
 * KOREKSI CCO yang salah dicatat (DECISIONS 771). Hanya isian dokumen; draft
 * RAB/lokasi yang ikut diberlakukan tidak dilepas dari sini.
 */
export function KoreksiCcoForm({ cco }: { cco: CcoKoreksiData }) {
  const [state, action, pending] = useAksi<PackageActionState>(koreksiCcoAction, undefined);
  const p = `kc-${cco.id.slice(0, 8)}`;
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="amendmentId" value={cco.id} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor={`${p}-no`} required>
            Nomor CCO/adendum
          </Label>
          <Input id={`${p}-no`} name="ccoNumber" required defaultValue={cco.ccoNumber} />
        </div>
        <TanggalBerlakuCco
          id={`${p}-tgl`}
          defaultValue={cco.effectiveDate}
          disabled={
            cco.adaLingkup
              ? "Tidak bisa diubah: ada lokasi yang masuk atau dicabut lewat CCO ini, dan tanggalnya sudah dipakai lokasi itu."
              : undefined
          }
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor={`${p}-nilai`} required>
            Perubahan nilai (Rp, inkl. PPN)
          </Label>
          <Input id={`${p}-nilai`} name="valueDelta" required defaultValue={cco.valueDelta} inputMode="numeric" />
          <HelpText>Minus untuk pengurangan, mis. -1.500.000.</HelpText>
        </div>
        <IsianPerubahanWaktu idAwal={p} akhirSebelum={cco.akhirSebelum} hariAwal={cco.endDateDelta} />
      </div>
      <div>
        <Label htmlFor={`${p}-alasan`} required>
          Alasan adendum
        </Label>
        <Textarea id={`${p}-alasan`} name="reason" required minLength={5} defaultValue={cco.reason} />
      </div>
      <div>
        <Label htmlFor={`${p}-koreksi`} required>
          Kenapa dikoreksi
        </Label>
        <Textarea id={`${p}-koreksi`} name="alasanKoreksi" required minLength={5} placeholder="mis. salah ketik jumlah hari" />
      </div>
      {cco.riwayat.length > 0 ? (
        <div className="space-y-1 text-[13px]">
          <p className="font-medium text-ink">Isian sebelum dikoreksi</p>
          <ul className="space-y-0.5 text-ink-muted">
            {cco.riwayat.map((r, i) => (
              <li key={i}>
                <span className="tabular">{r.replacedAt}</span> – {r.teks}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {state?.error ? <Banner tone="error" title={state.error} /> : null}
      {state?.success ? <Banner tone="success" title={state.success} /> : null}
      <Button type="submit" variant="primary" loading={pending}>
        Simpan koreksi
      </Button>
    </form>
  );
}

export type GambarTtdKontrak = {
  ppkTtdUrl: string | null;
  wakilSahTtdUrl: string | null;
  ppkStempelUrl: string | null;
  supervisorTtdUrl: string | null;
  supervisorStempelUrl: string | null;
  /** Logo firma pengawas — kop blanko harian (2026-08-24). */
  supervisorLogoUrl: string | null;
  contractorTtdUrl: string | null;
  contractorStempelUrl: string | null;
  /** Pelaksana Lapangan — tersimpan di paket, ditampilkan di form yang sama. */
  pelaksanaTtdUrl: string | null;
  /** Stempel dari master perusahaan — cadangan bila kontrak tidak punya sendiri. */
  vendorStempelUrl: string | null;
  vendorName: string;
  /** Koordinator TL, TL, QS, Manajer Proyek, Site Manager (DECISIONS 662). */
  personelTtdUrl: Partial<Record<MedanTtdPersonel, string | null>>;
  supervisorFirm: string | null;
};

/**
 * Unggah gambar tanda tangan & stempel untuk laporan CETAK (DECISIONS 328).
 *
 * Bentuknya sengaja per-pihak, bukan satu daftar enam berkas: yang mengunggah
 * berpikir "punya pak PPK yang mana", bukan "medan keenam". Tiap pihak
 * menampilkan gambar yang sedang berlaku supaya ketahuan kalau salah tempel —
 * kesalahan tempel baru terlihat setelah dokumennya beredar.
 */
export function TtdStempelForm({
  contractId,
  gambar,
}: {
  contractId: string;
  gambar: GambarTtdKontrak;
}) {
  const [state, action, pending] = useAksi<PackageActionState>(
    updateContractSignatureImages,
    undefined,
  );

  return (
    <form action={action} className="space-y-4">
      {state?.error ? <Banner tone="error" title={state.error} /> : null}
      {state?.success ? <Banner tone="success" title={state.success} /> : null}
      <input type="hidden" name="contractId" value={contractId} />

      {/*
        Kolomnya mengikuti lebar WADAH, bukan lebar jendela (DECISIONS 408).

        Keluhan user 2026-08-22: *"layoutmu berantakan"*. Sebabnya `xl:grid-cols-4`
        — media query itu mengukur JENDELA, sementara formulir ini hidup di dalam
        Drawer selebar `max-w-lg` (512px). Di layar 1440px syaratnya terpenuhi,
        lalu empat kolom dijejalkan ke ruang 480px: tiap kolom ±110px, tombol
        "Pilih berkas" melimpah ke kolom sebelah, dan tiap kata turun satu baris.
        `@container` menanyakan lebar yang benar-benar tersedia.
      */}
      <div className="@container">
        <div className="grid gap-4 @md:grid-cols-2">
        <PihakTtdFields
          judul="Pejabat Pembuat Komitmen"
          medanTtd="ppkTtdKey"
          medanStempel="ppkStempelKey"
          ttdUrl={gambar.ppkTtdUrl}
          stempelUrl={gambar.ppkStempelUrl}
        />
        <PihakTtdFields
          judul="Wakil Sah PPK"
          medanTtd="wakilSahTtdKey"
          ttdUrl={gambar.wakilSahTtdUrl}
          catatanStempel="Memakai stempel instansi di kolom PPK."
        />
        <PihakTtdFields
          judul="Konsultan Pengawas – Pengawas Lapangan"
          medanTtd="supervisorTtdKey"
          medanStempel="supervisorStempelKey"
          ttdUrl={gambar.supervisorTtdUrl}
          stempelUrl={gambar.supervisorStempelUrl}
          medanLogo="supervisorLogoKey"
          logoUrl={gambar.supervisorLogoUrl}
        />
        <PihakTtdFields
          judul={`Penyedia Jasa – ${gambar.vendorName}`}
          medanTtd="contractorTtdKey"
          medanStempel="contractorStempelKey"
          ttdUrl={gambar.contractorTtdUrl}
          stempelUrl={gambar.contractorStempelUrl}
          stempelCadanganUrl={gambar.vendorStempelUrl}
        />
        {/*
          Pelaksana Lapangan = pihak keempat, di gelanggang yang SAMA
          (DECISIONS 404). Tersimpan di paket, bukan kontrak – tapi yang
          mengunggah tidak perlu tahu itu; ia cuma memikirkan siapa yang meneken.
        */}
        <PihakTtdFields
          judul="Pelaksana Lapangan"
          medanTtd="pelaksanaTtdKey"
          ttdUrl={gambar.pelaksanaTtdUrl}
          catatanStempel={`Memakai stempel ${gambar.vendorName} di kolom sebelah – satu perusahaan, satu stempel.`}
        />
        {/* Personel BANUSA (DECISIONS 662): tanda tangan saja – stempel milik firma. */}
        {PERSONEL_KONTRAK.map((p) => (
          <PihakTtdFields
            key={p.ttd}
            judul={p.jabatan}
            medanTtd={p.ttd}
            ttdUrl={gambar.personelTtdUrl[p.ttd] ?? null}
            catatanStempel={
              p.pihak === "konsultan"
                ? `Memakai stempel ${gambar.supervisorFirm || "konsultan pengawas"} di kolom pengawas.`
                : `Memakai stempel ${gambar.vendorName} di kolom penyedia.`
            }
          />
        ))}
        </div>
      </div>

      <HelpText>
        Pindai di kertas PUTIH POLOS, tanpa garis. Bagian putihnya tidak akan menutupi apa pun saat
        ditempel, tapi garis atau bayangan kertas akan ikut tercetak. PNG/JPG/WebP maks 2 MB.
        Gambar otomatis dikecilkan ke 800px.
      </HelpText>
      <Button type="submit" loading={pending}>
        Simpan tanda tangan &amp; stempel
      </Button>
    </form>
  );
}

function PihakTtdFields({
  judul,
  medanTtd,
  medanStempel,
  ttdUrl,
  stempelUrl,
  stempelCadanganUrl,
  catatanStempel,
  medanLogo,
  logoUrl,
}: {
  judul: string;
  medanTtd: string;
  /** Kosongkan untuk pihak yang TIDAK punya stempel sendiri (Pelaksana). */
  medanStempel?: string;
  ttdUrl: string | null;
  stempelUrl?: string | null;
  stempelCadanganUrl?: string | null;
  /** Kalimat pengganti kotak stempel bila pihak ini menumpang stempel lain. */
  catatanStempel?: string;
  /** Logo firma (pengawas) — tampil di kop blanko harian (2026-08-24). */
  medanLogo?: string;
  logoUrl?: string | null;
}) {
  return (
    <div className="space-y-3 rounded-md border border-border p-3">
      <p className="text-sm font-medium text-ink">{judul}</p>

      <BerkasTtd
        id={`f-${medanTtd}`}
        medan={medanTtd}
        label="Tanda tangan"
        url={ttdUrl}
        // Coretan tanda tangan lebih lebar daripada tinggi — kotak pratinjaunya
        // mengikuti bentuk itu, bukan bujur sangkar.
        kelasPratinjau="h-12 w-full"
      />
      {medanStempel ? (
        <BerkasTtd
          id={`f-${medanStempel}`}
          medan={medanStempel}
          label="Stempel"
          url={stempelUrl ?? null}
          kelasPratinjau="size-16"
          catatan={
            !stempelUrl && stempelCadanganUrl
              ? "Kosong – memakai stempel dari master perusahaan."
              : null
          }
          urlCadangan={!stempelUrl ? stempelCadanganUrl : null}
        />
      ) : (
        catatanStempel ? <p className="text-xs text-ink-muted">{catatanStempel}</p> : null
      )}
      {medanLogo ? (
        <BerkasTtd
          id={`f-${medanLogo}`}
          medan={medanLogo}
          label="Logo firma (kop laporan harian)"
          url={logoUrl ?? null}
          kelasPratinjau="size-16"
        />
      ) : null}
    </div>
  );
}

/**
 * Satu medan berkas tanda tangan/stempel + pratinjau yang sedang berlaku.
 *
 * DIEKSPOR karena formulir Pelaksana Lapangan (DECISIONS 402) memakai bentuk
 * yang sama persis. Menyalinnya berarti dua kotak unggah yang lambat laun
 * berbeda aturan ukuran dan kata-katanya, untuk pekerjaan yang identik.
 */
export function BerkasTtd({
  id,
  medan,
  label,
  url,
  kelasPratinjau,
  catatan,
  urlCadangan,
}: {
  id: string;
  medan: string;
  label: string;
  url: string | null;
  kelasPratinjau: string;
  catatan?: string | null;
  urlCadangan?: string | null;
}) {
  const tampil = url ?? urlCadangan ?? null;
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      {tampil ? (
        // eslint-disable-next-line @next/next/no-img-element -- URL presigned R2 sementara
        <img
          src={tampil}
          alt={`${label} saat ini`}
          className={`mb-1.5 rounded border border-border bg-white object-contain ${kelasPratinjau} ${url ? "" : "opacity-60"}`}
        />
      ) : null}
      <FileInput id={id} name={medan} accept="image/png,image/jpeg,image/webp" maxBytes={2 * 1024 * 1024} />
      {catatan ? <p className="mt-0.5 text-xs text-ink-faint">{catatan}</p> : null}
      {url ? (
        <label className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
          <input type="checkbox" name={`hapus_${medan}`} value="1" /> Lepas {label.toLowerCase()}
        </label>
      ) : null}
    </div>
  );
}
