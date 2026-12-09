"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, FileUp, Upload } from "lucide-react";
import { Badge, Banner, Button, Card, CardBody, CardHeader, Combobox, ConfirmSubmit, KpiCard, useAksiKlik } from "@/components/ui";
import { formatNumber, formatPct, formatTanggal } from "@/lib/format";
import { masukanRencana, type BahanPratinjau } from "@/lib/daily-report/rekap-matriks/masukan";
import { pratinjauProgres, type PratinjauProgres } from "@/lib/daily-report/rekap-matriks/progres";
import type { ProgresItemSebelumSesudah } from "@/lib/progress-calc";
import { susunRencana, type PerubahanSel, type RencanaItem } from "@/lib/daily-report/rekap-matriks/rencana";
import type { ModeImpor, PilihanBentrok } from "@/lib/daily-report/rekap-matriks/jenis";
import { pratinjauRekapMatriksAction, simpanRekapMatriksAction, type RekapMatriksState } from "./actions";

/**
 * IMPOR REKAP HARIAN – sheet "REKAP HARIAN" (matriks pekerjaan × tanggal),
 * DECISIONS 782.
 *
 * Rencana disusun DI LAYAR dari bahan pratinjau tiap kali orang mengubah mode,
 * item tujuan, atau pilihan per item – berkasnya tidak diunggah ulang. Saat
 * menyimpan, server menyusunnya ulang dan menolak bila hasilnya berbeda dari
 * yang dilihat di sini.
 */

const tgl = (k: string) => formatTanggal(new Date(`${k}T00:00:00.000Z`), "d MMM yyyy");
const sat = (u: string | null) => (u ? ` ${u}` : "");
const pct = (v: number) => formatPct(v, 2);
/** Bobot satu item sering di bawah 0,1% – tiga desimal supaya perubahannya terlihat. */
const bobot = (v: number) => formatPct(v, 3);
/** Selisih poin persen bertanda: "+3,33" / "−1,20" / "0,00". */
const poin = (v: number) => {
  const r = Math.round(v * 100) / 100;
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/**
 * Progres lokasi sebelum → sesudah impor (DECISIONS 815). Angkanya dari
 * `pratinjauProgres` (lapisan hitung) – layar ini hanya menampilkan.
 */
function RingkasProgres({ p, laporanBaru }: { p: PratinjauProgres; laporanBaru: number }) {
  const naik = p.selisihPct > 0.005;
  const turun = p.selisihPct < -0.005;
  return (
    <section className="space-y-2">
      <h3 className="text-[13px] font-semibold text-ink">Progres lokasi kalau disimpan</h3>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <KpiCard label="Sekarang" value={pct(p.sebelumPct)} sub="progres realisasi saat ini" />
        <KpiCard
          label="Sesudah impor"
          value={pct(p.sesudahPct)}
          tone={turun ? "warning" : "default"}
          sub={naik || turun ? `${poin(p.selisihPct)} poin` : "tidak berubah"}
        />
        {p.rencanaPct != null && p.deviasiSebelum != null && p.deviasiSesudah != null ? (
          <KpiCard
            label="Deviasi"
            value={`${poin(p.deviasiSebelum)}% → ${poin(p.deviasiSesudah)}%`}
            tone={p.deviasiSesudah < 0 ? "warning" : "default"}
            sub={`terhadap rencana minggu ini ${pct(p.rencanaPct)}`}
            className="col-span-2 sm:col-span-1"
          />
        ) : null}
      </div>
      <p className="text-xs text-ink-muted">
        Dihitung sama seperti progres di dashboard: hanya laporan yang sudah dikirim, disetujui, atau final.
        {laporanBaru > 0 ? " Laporan baru dianggap langsung terkirim." : ""}
      </p>
      {p.belumTerhitung.length > 0 ? (
        <p className="text-xs text-warning">
          Perubahan di laporan draft tanggal {p.belumTerhitung.map(tgl).join(", ")} belum masuk progres sampai laporannya
          dikirim.
        </p>
      ) : null}
      {p.tanpaBobot.length > 0 ? (
        <p className="text-xs text-ink-muted">
          {p.tanpaBobot.length} pekerjaan tidak punya bobot di RAB aktif – volumenya tercatat, tapi progres lokasi tidak
          bergerak karenanya.
        </p>
      ) : null}
    </section>
  );
}

/** Progres satu item: prestasi dan bobot tercapai, sebelum → sesudah. */
function ProgresItem({ g, tanpaBobot }: { g: ProgresItemSebelumSesudah | undefined; tanpaBobot: boolean }) {
  if (tanpaBobot) return <p className="text-xs text-ink-muted">Tidak punya bobot di RAB aktif – progres lokasi tidak bergerak.</p>;
  if (!g) return null;
  const sama = Math.abs(g.bobotSesudah - g.bobotSebelum) < 0.00005;
  return (
    <p className="text-xs text-ink">
      {sama ? (
        <>
          Progres item tetap <span className="tabular-nums">{pct(g.prestasiSebelum)}</span> · bobot tercapai{" "}
          <span className="tabular-nums">{bobot(g.bobotSebelum)}</span> dari {bobot(g.bobot)}
        </>
      ) : (
        <>
          Progres item <span className="tabular-nums">{pct(g.prestasiSebelum)} → {pct(g.prestasiSesudah)}</span> · bobot
          tercapai <span className="tabular-nums">{bobot(g.bobotSebelum)} → {bobot(g.bobotSesudah)}</span> dari {bobot(g.bobot)}
        </>
      )}
    </p>
  );
}

/** Label pilihan berikut HASILNYA – orang memilih angka akhir, bukan istilah. */
function labelPilihan(v: PilihanBentrok, it: RencanaItem): string {
  const hasil = it.hasilPilihan[v];
  const total = hasil == null ? "" : `${formatNumber(hasil)}${sat(it.unit)}`;
  switch (v) {
    case "lewati":
      return `Lewati – tidak ada yang berubah, tetap ${total} seperti di MARLIN`;
    case "excel":
      return `Ikuti Excel – tanggal yang hanya ada di MARLIN dibuang, total jadi ${total}`;
    case "jumlahkan":
      return `Pakai keduanya – angka Excel ditambahkan ke yang di MARLIN, total jadi ${total}`;
    case "potong":
      return `Potong rata sampai volume kontrak – total jadi ${total}`;
  }
}

const LABEL_AKSI: Record<PerubahanSel["aksi"], string> = {
  tambah: "Ditambah",
  ubah: "Disesuaikan",
  nolkan: "Dinolkan",
  hapus: "Dibuang",
};

function Sel({ p, unit, fotoPindah }: { p: PerubahanSel; unit: string | null; fotoPindah: number }) {
  const fotoTinggal = p.foto - fotoPindah;
  return (
    <li className={p.ditahan ? "text-ink-faint" : "text-ink"}>
      <span className="tabular-nums">{tgl(p.tanggal)}</span> · {LABEL_AKSI[p.aksi]}{" "}
      <span className="tabular-nums">
        {p.aksi === "hapus" ? (
          `${formatNumber(p.dari ?? 0)}${sat(unit)}`
        ) : (
          <>
            {p.dari == null ? "" : `${formatNumber(p.dari)} → `}
            {formatNumber(p.ke)}
            {sat(unit)}
          </>
        )}
      </span>
      {p.aksi === "nolkan" ? (
        <span className="text-ink-muted">
          {" "}
          (barisnya tetap karena masih ada {p.tetapKarena ?? `${fotoTinggal} foto`})
        </span>
      ) : null}
      {p.aksi === "hapus" ? <span className="text-ink-muted"> (baris tanpa foto, dihapus dari laporan)</span> : null}
      {p.catatan && !p.ditahan ? <span className="text-ink-muted"> – {p.catatan}</span> : null}
      {p.ditahan ? <span className="text-warning"> – ditahan: {p.ditahan}</span> : null}
    </li>
  );
}

/** Dari mana total Excel datang dan kenapa tidak bisa masuk apa adanya. */
function PenjelasanLebih({ it }: { it: RencanaItem }) {
  const kontrak = it.volumeKontrak ?? 0;
  const tampil = it.excelPerTanggal.slice(0, 6);
  const sisa = it.excelPerTanggal.length - tampil.length;
  const dariMarlin = Math.round((it.totalBawaan - it.totalExcel) * 1000) / 1000;
  return (
    <p className="text-xs text-warning">
      Excel mencatat {tampil.map((x) => `${tgl(x.tanggal)}: ${formatNumber(x.volume)}${sat(it.unit)}`).join(" · ")}
      {sisa > 0 ? ` dan ${sisa} tanggal lain` : ""}
      {dariMarlin > 0.0005
        ? `, ditambah ${formatNumber(dariMarlin)}${sat(it.unit)} yang sudah ada di MARLIN pada tanggal lain`
        : ""}
      . Jumlahnya {formatNumber(it.totalBawaan)}
      {sat(it.unit)}, padahal volume kontrak {formatNumber(kontrak)}
      {sat(it.unit)}. Volume kontrak adalah batasnya, jadi angka Excel tidak bisa masuk apa adanya.
      {it.pilihanTersedia.includes("potong")
        ? ""
        : " Angka di MARLIN pada tanggal lain sudah memenuhi volume kontrak, jadi tidak ada ruang untuk angka Excel – item ini dilewati."}
    </p>
  );
}

function KartuItem({
  it,
  nilai,
  pilih,
  progres,
}: {
  it: RencanaItem;
  /** Pilihan yang sedang dipakai untuk item bentrok. */
  nilai: PilihanBentrok | null;
  pilih: (v: PilihanBentrok) => void;
  progres: PratinjauProgres | null;
}) {
  return (
    <li className="space-y-1.5 px-3 py-3 text-[13px]">
      <div className="space-y-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {it.jalur ? <span className="text-xs text-ink-muted">{it.jalur}</span> : null}
          {it.bentrok.includes("beda_tanggal") ? <Badge tone="warning">Tanggal berbeda</Badge> : null}
          {it.bentrok.includes("melebihi_kontrak") ? <Badge tone="warning">Melebihi kontrak</Badge> : null}
          {it.ditahanSemua ? <Badge tone="neutral">Ditahan</Badge> : null}
        </div>
        <p className="font-medium text-ink">{it.nama}</p>
        <p className="text-xs text-ink-muted">
          {it.volumeKontrak != null ? `Kontrak ${formatNumber(it.volumeKontrak)}${sat(it.unit)} · ` : ""}
          di MARLIN sekarang {formatNumber(it.totalSekarang)}
          {sat(it.unit)} · di Excel {formatNumber(it.totalExcel)}
          {sat(it.unit)} (baris {it.excelRows.join(", ")}) · sesudah impor {formatNumber(it.totalSesudah)}
          {sat(it.unit)}
        </p>
        {progres && it.perubahan.some((p) => !p.ditahan) ? (
          <ProgresItem g={progres.item[it.lineageKey]} tanpaBobot={progres.tanpaBobot.includes(it.lineageKey)} />
        ) : null}
      </div>
      {it.bentrok.includes("beda_tanggal") ? (
        <p className="text-xs text-warning">
          Excel mencatat pekerjaan ini pada {it.hanyaExcel.map(tgl).join(", ")}, MARLIN pada{" "}
          {it.hanyaMarlin.map(tgl).join(", ")}. Bisa jadi pekerjaan yang sama dicatat di hari yang berbeda – kalau
          dua-duanya dipakai, volumenya terhitung dua kali. Pilih salah satu.
        </p>
      ) : null}
      {it.bentrok.includes("melebihi_kontrak") ? <PenjelasanLebih it={it} /> : null}
      {it.bentrok.length > 0 ? (
        <fieldset className="space-y-1">
          <legend className="sr-only">Pilihan untuk {it.nama}</legend>
          {it.pilihanTersedia.map((v) => (
            <label key={v} className="flex items-start gap-2 text-xs text-ink">
              <input
                type="radio"
                name={`pilihan-${it.lineageKey}`}
                value={v}
                checked={nilai === v}
                onChange={() => pilih(v)}
                className="mt-0.5"
              />
              <span>{labelPilihan(v, it)}</span>
            </label>
          ))}
        </fieldset>
      ) : null}
      {it.ditahanSemua ? <p className="text-xs text-warning">{it.ditahanSemua}</p> : null}
      {it.perubahan.length > 0 ? (
        <ul className="space-y-0.5 text-xs">
          {it.perubahan.map((p) => (
            <Sel
              key={p.tanggal}
              p={p}
              unit={it.unit}
              fotoPindah={it.pindahFoto.filter((f) => f.dari === p.tanggal).reduce((t, f) => t + f.jumlah, 0)}
            />
          ))}
        </ul>
      ) : it.bentrok.length === 0 ? (
        <p className="text-xs text-ink-muted">Sudah sama dengan Excel – tidak ada yang berubah.</p>
      ) : null}
      {it.pindahFoto.map((f) => (
        <p key={`${f.dari}-${f.ke}`} className="text-xs text-ink">
          {f.jumlah} foto pindah dari {tgl(f.dari)} ke {tgl(f.ke)}.
        </p>
      ))}
      {it.fotoTetap.map((f) => (
        <p key={`${f.dari}-${f.sebab}`} className="text-xs text-ink-muted">
          {f.jumlah} foto tetap di {tgl(f.dari)}: {f.sebab}.
        </p>
      ))}
      {it.catatan.map((c) => (
        <p key={c} className="text-xs text-ink-muted">
          {c}
        </p>
      ))}
    </li>
  );
}

export function RekapMatriksClient({ locationId, slug, hasRab }: { locationId: string; slug: string; hasRab: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  // Berkas yang terakhir dibaca. Pratinjau hanya berlaku untuk berkas itu:
  // memilih berkas lain menyembunyikannya sampai berkas baru dibaca.
  const [fileDibaca, setFileDibaca] = useState<File | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<ModeImpor>("tambah");
  const [pindahFoto, setPindahFoto] = useState(false);
  const [tujuan, setTujuan] = useState<Record<number, string>>({});
  const [pilihan, setPilihan] = useState<Record<string, PilihanBentrok>>({});
  const gagal = (pesan: string): RekapMatriksState => ({ ok: false, error: pesan });
  const [baca, aksiBaca, membaca] = useAksiKlik<RekapMatriksState>(pratinjauRekapMatriksAction, undefined, gagal);
  const [simpan, aksiSimpan, menyimpan] = useAksiKlik<RekapMatriksState>(simpanRekapMatriksAction, undefined, gagal);

  const selesai = simpan?.ok && simpan.fase === "selesai" ? simpan.hasil : null;
  const berkasSama = file != null && file === fileDibaca;
  const bahan: BahanPratinjau | null = berkasSama && baca?.ok && baca.fase === "pratinjau" && !selesai ? baca.bahan : null;
  const rencana = useMemo(
    () => (bahan ? susunRencana(masukanRencana(bahan, { mode, tujuan, pilihan, pindahFoto })) : null),
    [bahan, mode, tujuan, pilihan, pindahFoto],
  );
  const progres = useMemo(() => (bahan && rencana ? pratinjauProgres(rencana, bahan) : null), [bahan, rencana]);
  const opsiItem = useMemo(
    () => [
      { value: "lewati", label: "Lewati baris ini" },
      ...(bahan?.daun ?? []).map((d) => ({ value: d.lineageKey, label: `${d.jalur} ${d.name}${d.unit ? ` – ${d.unit}` : ""}` })),
    ],
    [bahan],
  );

  const formDasar = () => {
    const fd = new FormData();
    if (file) fd.set("file", file);
    fd.set("locationId", locationId);
    fd.set("slug", slug);
    return fd;
  };

  if (!hasRab) return <Banner tone="warning" title="Lokasi ini belum punya RAB aktif, jadi rekap belum bisa dicocokkan." />;

  if (selesai) {
    return (
      <Card>
        <CardHeader title="Rekap harian tersimpan" />
        <CardBody className="space-y-3 text-sm">
          <p className="flex items-center gap-2 font-medium text-success">
            <CheckCircle2 aria-hidden className="size-5" />
            {selesai.tambah} ditambah, {selesai.ubah} disesuaikan
            {selesai.hapus > 0 ? `, ${selesai.hapus} baris dibuang` : ""}
            {selesai.nolkan > 0 ? `, ${selesai.nolkan} dinolkan (masih berfoto/bercatatan)` : ""}
            {selesai.laporanBaru > 0 ? `, ${selesai.laporanBaru} laporan baru dikirim untuk verifikasi` : ""}
            {selesai.fotoDipindah > 0 ? `, ${selesai.fotoDipindah} foto dipindah ke tanggal Excel` : ""}
            {selesai.nihilDibatalkan > 0 ? `, ${selesai.nihilDibatalkan} pernyataan "tidak ada kegiatan" dibatalkan` : ""}.
          </p>
          <p className="text-ink">
            Progres lokasi sekarang{" "}
            <strong className="tabular-nums">{pct(selesai.progres.sesudahPct)}</strong>
            <span className="text-ink-muted"> (sebelum impor {pct(selesai.progres.sebelumPct)})</span>
          </p>
          {selesai.blankoDibangunUlang > 0 ? (
            <p className="text-ink-muted">{selesai.blankoDibangunUlang} blanko harian final ikut diperbarui.</p>
          ) : null}
          {selesai.laporanBaruTetapDraft.length > 0 ? (
            <Banner
              tone="warning"
              title={`${selesai.laporanBaruTetapDraft.length} laporan baru tetap draft`}
              description={selesai.laporanBaruTetapDraft.map((x) => `${tgl(x.tanggal)}: ${x.sebab}`).join(" · ")}
            />
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Link href={`/lokasi/${slug}/harian`} className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-800">
              Ke Pelaksanaan Harian
            </Link>
          </div>
        </CardBody>
      </Card>
    );
  }

  const perluDipilih = bahan
    ? bahan.baris.filter((b) => {
        const t = tujuan[b.excelRow];
        if (t === "lewati") return false;
        return !(t ?? bahan.cocok[b.excelRow]?.lineageKey);
      })
    : [];
  const bedaTanggal = rencana?.item.filter((i) => i.bentrok.includes("beda_tanggal")) ?? [];
  const lebihKontrak = rencana?.item.filter((i) => i.bentrok.includes("melebihi_kontrak") && !i.bentrok.includes("beda_tanggal")) ?? [];
  const berubah = rencana?.item.filter((i) => i.bentrok.length === 0 && i.perubahan.length > 0) ?? [];
  const sama = rencana?.item.filter((i) => i.bentrok.length === 0 && i.perubahan.length === 0).length ?? 0;
  const jumlahTulis = rencana
    ? rencana.ringkas.tambah + rencana.ringkas.ubah + rencana.ringkas.nolkan + rencana.ringkas.hapus
    : 0;

  return (
    <Card>
      <CardHeader
        title="Rekap harian dari Excel (sheet REKAP HARIAN)"
        subtitle="Satu baris per pekerjaan, satu kolom per tanggal. Hanya kolom dan baris yang terlihat yang dibaca."
      />
      <CardBody className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx"
            className="hidden"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setTujuan({});
              setPilihan({});
            }}
          />
          <Button type="button" size="sm" variant="secondary" onClick={() => inputRef.current?.click()}>
            <FileUp aria-hidden className="size-3.5" /> Pilih berkas Excel…
          </Button>
          {file ? (
            <span className="min-w-0 max-w-64 truncate text-xs text-ink-muted">{file.name}</span>
          ) : (
            <span className="text-xs text-ink-muted">Belum ada berkas</span>
          )}
        </div>

        <fieldset className="space-y-1.5">
          <legend className="text-[13px] font-medium text-ink">Cara memasukkan</legend>
          <label className="flex items-start gap-2 text-[13px]">
            <input type="radio" name="mode-rekap" checked={mode === "tambah"} onChange={() => setMode("tambah")} className="mt-1" />
            <span>
              <strong className="text-ink">Tambah</strong>
              <span className="text-ink-muted">
                {" "}
                – angka di MARLIN tetap. Tanggal yang belum ada ditambahkan, tanggal yang sama disesuaikan ke Excel.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-[13px]">
            <input type="radio" name="mode-rekap" checked={mode === "timpa"} onChange={() => setMode("timpa")} className="mt-1" />
            <span>
              <strong className="text-ink">Timpa</strong>
              <span className="text-ink-muted">
                {" "}
                – Excel jadi patokan untuk pekerjaan yang ada angkanya di Excel. Tanggal yang hanya ada di MARLIN (sampai
                tanggal terakhir di Excel) dibuang dari laporan. Baris yang masih membawa foto atau catatan tidak dibuang,
                hanya volumenya dijadikan 0.
              </span>
            </span>
          </label>
        </fieldset>

        <label className="flex items-start gap-2 text-[13px]">
          <input type="checkbox" checked={pindahFoto} onChange={(e) => setPindahFoto(e.target.checked)} className="mt-1" />
          <span>
            <strong className="text-ink">Pindahkan foto ke tanggal Excel</strong>
            <span className="text-ink-muted">
              {" "}
              – foto di baris yang dinolkan ikut ke tanggal Excel pekerjaan yang sama yang paling dekat dengan waktu
              jepretnya. Cap tanggal di foto tidak berubah. Tanpa centang, foto tetap di tanggal lamanya.
            </span>
          </span>
        </label>

        <div className="space-y-1.5 border-t border-border pt-3">
          <Button
            type="button"
            size="sm"
            variant={bahan ? "secondary" : "primary"}
            loading={membaca}
            disabled={!file}
            onClick={() => {
              setFileDibaca(file);
              aksiBaca(formDasar());
            }}
          >
            <Upload aria-hidden className="size-3.5" /> Baca berkas
          </Button>
          <p className="text-xs text-ink-muted">
            {bahan
              ? "Cara memasukkan dan pilihan foto bisa diganti kapan saja – pratinjau di bawah langsung ikut berubah, berkas tidak perlu dibaca lagi."
              : file
                ? "Belum ada yang disimpan. Pratinjau muncul di bawah, lalu Anda yang memutuskan."
                : "Pilih berkas Excel dulu."}
          </p>
        </div>

        {berkasSama && baca && !baca.ok ? <Banner tone="error" title={baca.error} /> : null}
        {berkasSama && simpan && !simpan.ok ? <Banner tone="error" title={simpan.error} /> : null}

        {bahan && rencana ? (
          <div className="space-y-4">
            <p className="text-ink-muted">
              Sheet &quot;{bahan.sheet}&quot;: {bahan.kolomTanggal} kolom tanggal terlihat mulai {tgl(bahan.awalPeriode)}
              {bahan.akhirPeriode ? `, angka terisi sampai ${tgl(bahan.akhirPeriode)}` : ""}. {bahan.baris.length} pekerjaan berisi
              angka.
            </p>
            {bahan.tersembunyi.length > 0 ? (
              <Banner
                tone="warning"
                title="Ada angka di kolom tanggal yang disembunyikan – tidak dibaca"
                description={bahan.tersembunyi.map((t) => `${tgl(t.tanggal)} (${t.sel} sel)`).join(", ")}
              />
            ) : null}
            {bahan.barisTersembunyi.length > 0 ? (
              <Banner
                tone="warning"
                title="Ada baris tersembunyi yang berisi angka – tidak dibaca"
                description={`Baris ${bahan.barisTersembunyi.join(", ")}`}
              />
            ) : null}
            {bahan.teksDiSelTanggal.length > 0 ? (
              <Banner
                tone="warning"
                title="Ada tulisan (bukan angka) di kolom tanggal – tidak dibaca"
                description={bahan.teksDiSelTanggal.map((t) => `${t.kolom}${t.excelRow}: "${t.isi}"`).join(", ")}
              />
            ) : null}

            {progres ? <RingkasProgres p={progres} laporanBaru={rencana.ringkas.laporanBaru.length} /> : null}

            {perluDipilih.length > 0 ? (
              <section className="space-y-2">
                <h3 className="text-[13px] font-semibold text-ink">Perlu dipilih ({perluDipilih.length})</h3>
                <p className="text-xs text-ink-muted">Baris ini tidak ditebak supaya volumenya tidak masuk ke pekerjaan yang salah.</p>
                <ul className="divide-y divide-border rounded-md border border-border">
                  {perluDipilih.map((b) => {
                    const c = bahan.cocok[b.excelRow];
                    return (
                      <li key={b.excelRow} className="space-y-1.5 px-3 py-3 text-[13px]">
                        <p className="font-medium text-ink">
                          Baris {b.excelRow}: {b.nama}
                          {b.satuan ? ` (${b.satuan})` : ""}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {b.sel.map((s) => `${tgl(s.tanggal)} ${formatNumber(s.volume)}`).join(" · ")}
                        </p>
                        {c && c.lineageKey === null ? <p className="text-xs text-warning">{c.sebab}</p> : null}
                        <Combobox
                          id={`tujuan-rekap-${b.excelRow}`}
                          value={tujuan[b.excelRow] ?? ""}
                          onChange={(v) => setTujuan((t) => ({ ...t, [b.excelRow]: v }))}
                          options={opsiItem}
                          placeholder="Pilih item RAB aktif…"
                        />
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}

            {bedaTanggal.length > 0 ? (
              <section className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[13px] font-semibold text-ink">Tanggal berbeda dengan MARLIN – perlu Anda pilih ({bedaTanggal.length})</h3>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        setPilihan((p) => ({
                          ...p,
                          ...Object.fromEntries(bedaTanggal.filter((i) => i.pilihanTersedia.includes("excel")).map((i) => [i.lineageKey, "excel"])),
                        }))
                      }
                    >
                      Semua: ikuti Excel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => setPilihan((p) => ({ ...p, ...Object.fromEntries(bedaTanggal.map((i) => [i.lineageKey, "lewati"])) }))}
                    >
                      Semua: lewati
                    </Button>
                  </div>
                </div>
                <p className="text-xs text-ink-muted">
                  Excel dan MARLIN mencatat pekerjaan yang sama di tanggal yang berbeda. MARLIN tidak menebak mana yang benar:
                  sebelum Anda memilih, item ini dilewati.
                </p>
                <ul className="divide-y divide-border rounded-md border border-border">
                  {bedaTanggal.map((it) => (
                    <KartuItem
                      key={it.lineageKey}
                      it={it}
                      nilai={it.pilihan}
                      pilih={(v) => setPilihan((p) => ({ ...p, [it.lineageKey]: v }))}
                      progres={progres}
                    />
                  ))}
                </ul>
              </section>
            ) : null}

            {lebihKontrak.length > 0 ? (
              <section className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[13px] font-semibold text-ink">Melebihi volume kontrak ({lebihKontrak.length})</h3>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        setPilihan((p) => ({
                          ...p,
                          ...Object.fromEntries(lebihKontrak.filter((i) => i.pilihanTersedia.includes("potong")).map((i) => [i.lineageKey, "potong"])),
                        }))
                      }
                    >
                      Semua: potong ke kontrak
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => setPilihan((p) => ({ ...p, ...Object.fromEntries(lebihKontrak.map((i) => [i.lineageKey, "lewati"])) }))}
                    >
                      Semua: lewati
                    </Button>
                  </div>
                </div>
                <p className="text-xs text-ink-muted">
                  Jumlah angka di Excel lebih besar dari volume kontrak. Volume kontrak adalah batasnya, jadi angka Excel dipotong
                  rata sampai pas volume kontrak. Kalau angka Excel-nya keliru, pilih Lewati lalu betulkan berkasnya.
                </p>
                <ul className="divide-y divide-border rounded-md border border-border">
                  {lebihKontrak.map((it) => (
                    <KartuItem
                      key={it.lineageKey}
                      it={it}
                      nilai={it.pilihan}
                      pilih={(v) => setPilihan((p) => ({ ...p, [it.lineageKey]: v }))}
                      progres={progres}
                    />
                  ))}
                </ul>
              </section>
            ) : null}

            {berubah.length > 0 ? (
              <section className="space-y-2">
                <h3 className="text-[13px] font-semibold text-ink">Akan berubah ({berubah.length} pekerjaan)</h3>
                <ul className="divide-y divide-border rounded-md border border-border">
                  {berubah.map((it) => (
                    <KartuItem key={it.lineageKey} it={it} nilai={null} pilih={() => {}} progres={progres} />
                  ))}
                </ul>
              </section>
            ) : null}
            {sama > 0 ? <p className="text-xs text-ink-muted">{sama} pekerjaan sudah sama dengan Excel.</p> : null}

            <div className="space-y-2 rounded-md border border-border bg-surface-muted px-3 py-2.5 text-[13px]">
              <p className="text-ink">
                {rencana.ringkas.tambah} ditambah · {rencana.ringkas.ubah} disesuaikan
                {rencana.ringkas.hapus > 0 ? ` · ${rencana.ringkas.hapus} baris dibuang` : ""}
                {rencana.ringkas.nolkan > 0 ? ` · ${rencana.ringkas.nolkan} dinolkan (masih berfoto/bercatatan)` : ""}
                {rencana.ringkas.ditahan > 0 ? ` · ${rencana.ringkas.ditahan} ditahan` : ""}
                {rencana.ringkas.itemDilewati > 0 ? ` · ${rencana.ringkas.itemDilewati} baris Excel dilewati` : ""}
              </p>
              {progres ? (
                <p className="text-ink">
                  Progres lokasi{" "}
                  <span className="tabular-nums">
                    {pct(progres.sebelumPct)} → <strong>{pct(progres.sesudahPct)}</strong>
                  </span>
                  {Math.abs(progres.selisihPct) > 0.005 ? ` (${poin(progres.selisihPct)} poin)` : " (tidak berubah)"}
                </p>
              ) : null}
              {rencana.ringkas.laporanBaru.length > 0 ? (
                <p className="text-xs text-ink-muted">
                  Laporan baru dibuat dan dikirim untuk verifikasi: {rencana.ringkas.laporanBaru.map(tgl).join(", ")}.
                </p>
              ) : null}
              <p className="text-xs text-ink-muted">
                {rencana.ringkas.fotoDipindah > 0
                  ? `${rencana.ringkas.fotoDipindah} foto dipindah ke tanggal Excel, cap tanggalnya tetap. Foto lain tidak disentuh.`
                  : "Foto yang sudah ada tidak disentuh."}{" "}
                {rencana.ringkas.hapus > 0
                  ? "Yang dibuang hanya baris yang volumenya jadi 0 dan tidak membawa foto atau catatan."
                  : ""}
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const fd = formDasar();
                  fd.set("mode", mode);
                  fd.set("tujuan", JSON.stringify(tujuan));
                  fd.set("pilihan", JSON.stringify(pilihan));
                  fd.set("sidik", rencana.sidik);
                  if (pindahFoto) fd.set("pindahFoto", "1");
                  aksiSimpan(fd);
                }}
              >
                {jumlahTulis > 0 ? (
                  <ConfirmSubmit
                    label={`Simpan ${jumlahTulis} perubahan`}
                    title={`Simpan ${jumlahTulis} perubahan ke laporan harian?`}
                    description={
                      `${rencana.ringkas.tambah} ditambah, ${rencana.ringkas.ubah} disesuaikan` +
                      (rencana.ringkas.hapus > 0 ? `, ${rencana.ringkas.hapus} baris kosong dibuang` : "") +
                      (rencana.ringkas.nolkan > 0 ? `, ${rencana.ringkas.nolkan} dinolkan` : "") +
                      (rencana.ringkas.laporanBaru.length > 0 ? `, ${rencana.ringkas.laporanBaru.length} laporan baru` : "") +
                      (progres
                        ? `. Progres lokasi ${pct(progres.sebelumPct)} → ${pct(progres.sesudahPct)}. `
                        : ". Progres ikut berubah. ") +
                      (rencana.ringkas.fotoDipindah > 0
                        ? `${rencana.ringkas.fotoDipindah} foto dipindah ke tanggal Excel.`
                        : "Foto tidak disentuh.")
                    }
                    variant="primary"
                    loading={menyimpan}
                  />
                ) : (
                  <p className="text-xs text-ink-muted">Tidak ada yang akan disimpan.</p>
                )}
              </form>
            </div>
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}
