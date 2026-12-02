"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronRight, CircleAlert, ImagePlus, Search, Send, Trash2, X } from "lucide-react";
import { Banner, Button, Combobox, Input, Label, Textarea } from "@/components/ui";
import { formatNumber, formatRupiah } from "@/lib/format";
import {
  addItemPhotosAction,
  removeItemAction,
  saveItemAction,
  submitReportAction,
  type DailyActionState,
} from "@/lib/daily-report/actions";
import { HariNihilPanel } from "@/components/knmp/hari-nihil-panel";
import type { NoActivityReason } from "@/generated/prisma/enums";
import type { LeafNodeOption, WorkspaceItem } from "@/lib/daily-report/queries";
import { ISSUE_SEVERITY_LABEL } from "@/lib/daily-report/constants";
import { judulKendalaDariNihil } from "@/lib/daily-report/nihil";
import { kurangPelengkap, PESAN_KURANG, type IsiPelengkap } from "@/lib/daily-report/syarat-kirim";
import { cariPekerjaan } from "@/lib/daily-report/cari-pekerjaan";
import { batasLapor, keDraftAdendum } from "@/lib/daily-report/batas-lapor";
import { pisahVolumeNol } from "@/lib/daily-report/volume-nol";
import { KumulatifItem, PenandaDraftAdendum } from "./kumulatif-item";
import { putarFotoAction } from "@/lib/photo-restamp/actions";
import { PhotoGallery } from "@/components/knmp/photo-gallery";
import type { PhotoView } from "@/lib/photos";
import { removeReportPhotoAction, returnPhotoToKantongAction } from "@/lib/daily-report/actions";
import { PhotoSourceInput } from "@/components/knmp/photo-source-input";
import { useAksi } from "@/lib/aksi-klien";
import {
  AmbilDariKantong,
  PemilihKantong,
  TombolAmbilDariKantong,
  UbinAmbilDariKantong,
} from "@/components/knmp/ambil-dari-kantong";

/**
 * Editor laporan (draft/perlu_koreksi) — MOBILE-FIRST untuk SM/pelaksana:
 * cari item RAB → volume besar (inputmode=decimal) → foto (capture) → simpan.
 * Draft lokal: volume tersimpan di localStorage per (slug,date,nodeId),
 * dihapus setelah kirim laporan sukses.
 */

/**
 * Aksi dibungkus supaya POST yang gagal jadi PESAN, bukan halaman mati
 * (DECISIONS 291). Dibungkus di tingkat modul, bukan di dalam komponen: identitas
 * fungsinya harus tetap sama antar render.
 */

const draftPrefix = (slug: string, dateKey: string) => `marlin.harian.${slug}.${dateKey}.`;
const draftKey = (slug: string, dateKey: string, nodeId: string) =>
  `${draftPrefix(slug, dateKey)}${nodeId}`;

function clearLocalDrafts(slug: string, dateKey: string) {
  try {
    const prefix = draftPrefix(slug, dateKey);
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(prefix)) toRemove.push(k);
    }
    toRemove.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    /* localStorage bisa nonaktif (private mode) — draft lokal saja yang hilang */
  }
}

export function ReportEditor({
  locationId,
  slug,
  dateKey,
  reportId,
  nodes,
  items,
  correctionReason,
  photoEnabled,
  photosTanpaItem,
  bolehHapusFoto,
  nihil,
  tanpaUang = false,
  jumlahLuarRab = 0,
  luarRab = null,
  pelengkap,
}: {
  /** Tenaga & material yang TERSIMPAN – syarat kirim (DECISIONS 814). */
  pelengkap: Omit<IsiPelengkap, "nihil">;
  /** Pelaksana (DECISIONS 735): nilai rupiah per item tidak dirender; server mengirim "0". */
  tanpaUang?: boolean;
  /** Catatan pekerjaan di luar RAB hari ini (DECISIONS 738) – juga isi laporan. */
  jumlahLuarRab?: number;
  /** Panel catatan di luar RAB, dirender tepat sebelum panel kirim. */
  luarRab?: React.ReactNode;
  locationId: string;
  slug: string;
  dateKey: string;
  reportId: string | null;
  nodes: LeafNodeOption[];
  items: WorkspaceItem[];
  correctionReason: string | null;
  photoEnabled: boolean;
  /** Foto yang item-nya sudah dihapus — ditampilkan supaya bisa dibersihkan. */
  photosTanpaItem: PhotoView[];
  /** Laporan masih bisa diedit (draft / perlu koreksi). */
  bolehHapusFoto: boolean;
  /** Pernyataan "tidak ada kegiatan" hari itu (DECISIONS 396). */
  nihil: { aktif: boolean; alasan: NoActivityReason | null; catatan: string | null };
}) {
  return (
    <div className="space-y-4">
      {correctionReason ? (
        <Banner
          tone="warning"
          title="Laporan dikembalikan – perlu koreksi"
          description={correctionReason}
        />
      ) : null}
      {/*
        Panel hari-nihil hanya muncul saat laporan MASIH KOSONG, atau saat
        pernyataannya sudah terpasang (supaya bisa dibatalkan). Menawarkannya di
        samping pekerjaan yang sudah tercatat cuma mengundang orang mencentang
        dua pernyataan yang saling menyangkal. DECISIONS 396.
      */}
      {nihil.aktif || (items.length === 0 && jumlahLuarRab === 0) ? (
        <HariNihilPanel
          locationId={locationId}
          dateKey={dateKey}
          nihil={nihil.aktif}
          alasan={nihil.alasan}
          catatan={nihil.catatan}
        />
      ) : null}
      {nihil.aktif ? null : (
        <ItemForm locationId={locationId} slug={slug} dateKey={dateKey} nodes={nodes} photoEnabled={photoEnabled} />
      )}
      <ItemList
        reportId={reportId}
        locationId={locationId}
        slug={slug}
        dateKey={dateKey}
        items={items}
        bolehHapusFoto={bolehHapusFoto}
        photoEnabled={photoEnabled}
        tanpaUang={tanpaUang}
      />
      {photosTanpaItem.length > 0 ? (
        <section className="rounded-lg border border-border bg-surface p-3">
          <h3 className="text-sm font-semibold">Foto tanpa pekerjaan</h3>
          {/* Dulu di sini cuma tertulis "Hapus bila tidak dipakai" — dan hapus
              memang satu-satunya yang bisa dilakukan. Padahal fotonya bukti yang
              waktu & koordinatnya benar; yang salah cuma pekerjaan yang
              ditempelinya. Pertanyaan user 2026-08-07: *"kalau mau dipakai lagi
              bagaimana"*. Sekarang ada jawabannya, dan disebut lebih dulu. */}
          <p className="mt-0.5 text-xs text-ink-muted">
            Foto ini terlepas karena pekerjaannya dihapus. Kembalikan ke Foto Cepat supaya bisa
            dipakai untuk pekerjaan mana pun. Hapus hanya kalau memang tidak dipakai.
          </p>
          <div className="mt-3">
            {/* Tombol berlabel 44 px di samping foto, bukan ikon di pojok
                thumbnail 56 px (keluhan user 2026-11-01, DECISIONS 730). */}
            <PhotoGallery
              photos={photosTanpaItem}
              tataLetak="baris"
              canDelete={bolehHapusFoto}
              deleteAction={removeReportPhotoAction}
              rotateAction={bolehHapusFoto ? putarFotoAction : undefined}
              reuse={
                bolehHapusFoto
                  ? {
                      label: "Kembalikan ke Foto Cepat",
                      run: returnPhotoToKantongAction,
                    }
                  : undefined
              }
            />
          </div>
        </section>
      ) : null}
      {/*
        Hari yang DINYATAKAN nihil juga harus bisa dikirim — kalau tidak, seluruh
        fitur hari-nihil berhenti di draft dan tidak pernah sampai ke pemeriksa.
        Ketahuan 2026-08-20 saat menjajal alurnya di aplikasi yang berjalan:
        tombol Kirim digantung pada `items.length > 0`, dan hari nihil memang
        tidak punya item. DECISIONS 396.
      */}
      {luarRab}
      {reportId && (items.length > 0 || nihil.aktif || jumlahLuarRab > 0) ? (
        <SubmitPanel
          reportId={reportId}
          slug={slug}
          dateKey={dateKey}
          jumlahItem={items.length}
          jumlahLuarRab={jumlahLuarRab}
          jumlahFoto={items.reduce((n, it) => n + it.photos.length, 0)}
          nihil={nihil.aktif}
          nihilAlasan={nihil.alasan}
          nihilCatatan={nihil.catatan}
          pelengkap={pelengkap}
        />
      ) : null}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────

function ItemForm({
  locationId,
  slug,
  dateKey,
  nodes,
  photoEnabled,
}: {
  locationId: string;
  slug: string;
  dateKey: string;
  nodes: LeafNodeOption[];
  photoEnabled: boolean;
}) {
  const [state, formAction, pending] = useAksi<DailyActionState>(saveItemAction, undefined);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<LeafNodeOption | null>(null);
  const [volume, setVolume] = useState("");
  const volumeAngka = volume.trim() !== "" && Number.isFinite(Number(volume)) && Number(volume) > 0 ? Number(volume) : null;
  const [photoKey, setPhotoKey] = useState(0);
  const [kantong, setKantong] = useState<ReadonlySet<string>>(new Set());
  const [bukaKantong, setBukaKantong] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const cariRef = useRef<HTMLInputElement>(null);
  const volumeRef = useRef<HTMLInputElement>(null);

  /**
   * Alur fokus (permintaan user 2026-08-02): buka → kolom pekerjaan · pilih
   * pekerjaan → kolom volume · simpan → kembali ke kolom pekerjaan.
   *
   * Ini bukan kosmetik. Pelapor lapangan mengisi belasan item berturut-turut
   * dengan satu tangan; tiap kali harus mencari dan menyentuh kolom berikutnya,
   * itu satu ketukan ekstra dikali belasan, dan alasan orang berhenti mengisi
   * di tengah jalan.
   *
   * `requestAnimationFrame` dipakai karena kolom tujuan baru muncul SESUDAH
   * render: kolom cari di-unmount saat pekerjaan terpilih dan di-mount lagi saat
   * dikosongkan — memanggil focus() sebelum itu mengenai elemen yang sudah tidak
   * ada.
   */
  const fokus = (ref: React.RefObject<HTMLInputElement | null>) =>
    window.requestAnimationFrame(() => ref.current?.focus());

  useEffect(() => {
    const id = fokus(cariRef);
    return () => window.cancelAnimationFrame(id);
  }, []);

  // Reset form + hapus draft lokal node ini setelah sukses simpan.
  // setState via callback timeout (bukan sinkron di effect) — patuh react-hooks/set-state-in-effect.
  useEffect(() => {
    if (!state?.success) return;
    let raf = 0;
    const timer = window.setTimeout(() => {
      setPicked((prev) => {
        if (prev) {
          try {
            window.localStorage.removeItem(draftKey(slug, dateKey, prev.id));
          } catch {
            /* abaikan */
          }
        }
        return null;
      });
      setQuery("");
      setVolume("");
      // Pilihan kantong DIBUANG dan panelnya ditutup: fotonya sudah terpakai di
      // item barusan, jadi membiarkannya terpilih akan membuat item BERIKUTNYA
      // mengirim id foto yang tidak lagi ada di kantong. `photoKey` naik →
      // `PemilihKantong` menarik ulang daftarnya, tidak memakai salinan basi.
      setKantong(new Set());
      setBukaKantong(false);
      setPhotoKey((k) => k + 1);
      formRef.current?.reset();
      raf = fokus(cariRef);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      window.cancelAnimationFrame(raf);
    };
  }, [state, slug, dateKey]);

  // Daftar dibatasi 25 supaya ringan di HP, TAPI tidak memotong diam-diam:
  // jumlah totalnya disebut dan pelapor bisa membuka semuanya (DECISIONS 648).
  // "Tampilkan semua" melekat pada kata yang sedang dicari – begitu ketikannya
  // berubah, batasnya kembali tanpa perlu effect.
  const [semuaUntuk, setSemuaUntuk] = useState<string | null>(null);
  const { tampil: matches, total: totalCocok } = useMemo(
    () => cariPekerjaan(nodes, query, semuaUntuk === query ? null : 25),
    [query, nodes, semuaUntuk],
  );

  function pick(node: LeafNodeOption) {
    setPicked(node);
    setQuery("");
    // Draft lokal: pulihkan volume yang pernah diketik untuk node ini.
    try {
      const saved = window.localStorage.getItem(draftKey(slug, dateKey, node.id));
      setVolume(saved ?? "");
    } catch {
      setVolume("");
    }
    fokus(volumeRef);
  }

  function onVolumeChange(v: string) {
    setVolume(v);
    if (!picked) return;
    try {
      if (v) window.localStorage.setItem(draftKey(slug, dateKey, picked.id), v);
      else window.localStorage.removeItem(draftKey(slug, dateKey, picked.id));
    } catch {
      /* abaikan */
    }
  }

  return (
    <form
      ref={formRef}
      action={formAction}
      className="space-y-4 rounded-lg border border-border bg-surface p-4 shadow-xs"
    >
      <h2 className="text-sm font-semibold text-ink">Tambah / ubah progres pekerjaan</h2>
      {state?.error ? <Banner tone="error" title={state.error} /> : null}
      {state?.success ? <Banner tone="success" title={state.success} /> : null}
      {state?.warning ? <Banner tone="warning" title="Foto tidak tersimpan" description={state.warning} /> : null}

      <input type="hidden" name="locationId" value={locationId} />
      <input type="hidden" name="dateKey" value={dateKey} />
      <input type="hidden" name="rabNodeId" value={picked?.id ?? ""} />

      {/* 1 · Pekerjaan */}
      <div>
        <Label htmlFor="dr-search" required>
          1 · Pekerjaan
        </Label>
        {/* Kolom cari SELALU TERPASANG DAN TERLIHAT, bahkan saat pekerjaan
            sudah dipilih. Bukan soal tata letak: papan ketik ponsel hanya mau
            terbuka dari gestur pengguna. Dulu kolom ini di-unmount saat ada
            pilihan, jadi ketika "Simpan Progres" ditekan tidak ada elemen yang
            bisa difokuskan di dalam gestur itu — fokus baru dipasang setelah
            aksi server selesai, dan papan ketik tetap tertutup sampai pelapor
            mengetuk sendiri. Sekarang fokus dipindah SINKRON di dalam ketukan
            tombol simpan, sehingga papan ketik tidak pernah sempat menutup. */}
        {/* SELAMA MENYIMPAN, kolom ini TIDAK boleh terlihat siap dipakai.
            Laporan user 2026-08-02: fokus sudah kembali padahal simpan + unggah
            foto belum selesai — pelapor mengira item berikutnya sudah bisa
            diketik, padahal yang sebelumnya masih berjalan.

            `readOnly` (bukan `disabled`) dipilih dengan sengaja: elemen yang
            di-`disabled` KEHILANGAN FOKUS, dan begitu fokus lepas papan ketik
            ponsel menutup — persis masalah yang baru saja diperbaiki. readOnly
            menahan fokus, menolak ketikan, dan mengganti placeholder jadi
            keterangan proses. Begitu aksi selesai, kolomnya hidup lagi. */}
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
          <Input
            id="dr-search"
            ref={cariRef}
            value={pending ? "" : query}
            onChange={(e) => setQuery(e.target.value)}
            readOnly={pending}
            aria-busy={pending}
            inputMode="search"
            placeholder={
              pending
                ? "Menyimpan progres & mengunggah foto…"
                : picked
                  ? "Ketik untuk ganti pekerjaan…"
                  : "Ketik nama / kode pekerjaan…"
            }
            className={`h-11 pl-9 text-base ${pending ? "bg-surface-muted text-ink-faint" : ""}`}
          />
        </div>
        {/* Hasil pencarian menang atas kartu pilihan: begitu pelapor mulai
            mengetik, yang ingin dilihatnya adalah daftar, bukan pilihan lama.
            Selama menyimpan, kartu pekerjaan yang sedang disimpan TETAP
            tampil — itu yang memberi tahu "yang ini sedang diproses". */}
        {query && !pending ? null : picked ? (
          <div className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-primary bg-primary-50 px-4 py-3">
            <div className="min-w-0">
              {picked.category ? (
                <div className="truncate text-[11px] font-medium text-primary">{picked.category}</div>
              ) : null}
              {picked.subPath ? (
                <div className="text-xs font-medium text-ink-muted">{picked.subPath}</div>
              ) : null}
              <div className="truncate text-sm font-semibold text-ink">{picked.name}</div>
              <div className="mt-0.5 text-xs text-ink-muted">
                {picked.code}
                {picked.remaining != null ? (
                  <>
                    {picked.sisaDraft != null ? " · sisa kontrak " : " · sisa "}
                    <span className="font-semibold">
                      {formatNumber(picked.remaining)} {picked.unit}
                    </span>
                  </>
                ) : null}
              </div>
              <SisaDraft n={picked} />
              {picked.basis === "draft_adendum" ? (
                <p className="mt-1 text-[13px] font-medium text-warning">
                  Item ini dari draft adendum yang belum resmi. Volumenya tercatat dan terlihat di
                  laporan pengajuan adendum, tetapi TIDAK masuk progres resmi, kurva-S, maupun
                  termin sampai adendumnya disahkan.
                </p>
              ) : null}
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setPicked(null);
                fokus(cariRef);
              }}
            >
              Ganti
            </Button>
          </div>
        ) : null}
        {query && !pending ? (
          <div className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-border bg-surface">
                {matches.length === 0 ? (
                  <div className="px-4 py-3 text-sm text-ink-muted">Tidak ada yang cocok.</div>
                ) : (
                  matches.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => pick(n)}
                      className="block w-full border-b border-surface-inset px-4 py-3 text-left last:border-0 active:bg-primary-50"
                    >
                      {n.category ? (
                        <div className="truncate text-[11px] font-medium text-primary">{n.category}</div>
                      ) : null}
                      {/* Sub-kategori – pembeda item bernama sama (7.a / 8.a /
                          10.2.a "Bekesting Kolom"), keluhan user 2026-10-03. */}
                      {n.subPath ? (
                        <div className="text-xs font-medium text-ink-muted">{n.subPath}</div>
                      ) : null}
                      <div className="text-sm font-medium text-ink">{n.name}</div>
                      {/* Item dari draft adendum ditandai — pelapor harus tahu
                          ia mencatat pekerjaan yang belum punya dasar kontrak
                          (DECISIONS 210). */}
                      {n.basis === "draft_adendum" ? (
                        <div className="mt-0.5 inline-block rounded bg-warning-soft px-1.5 py-0.5 text-[11px] font-medium text-warning">
                          Pengajuan adendum – belum resmi
                        </div>
                      ) : null}
                      <div className="text-xs text-ink-muted">
                        {n.code}
                        {n.unit ? ` · ${n.unit}` : ""}
                        {n.remaining != null
                          ? ` · ${n.sisaDraft != null ? "sisa kontrak" : "sisa"} ${formatNumber(n.remaining)} ${n.unit ?? ""}`
                          : ""}
                      </div>
                      <SisaDraft n={n} />
                    </button>
                  ))
                )}
                {totalCocok > matches.length ? (
                  <div className="space-y-2 border-t border-border bg-surface-muted px-4 py-3">
                    <p className="text-xs text-ink-muted">
                      Menampilkan {matches.length} dari {totalCocok} pekerjaan yang cocok. Tambahkan kata
                      lain supaya lebih sempit, misalnya nama sub-kategori atau kodenya.
                    </p>
                    <Button type="button" variant="secondary" size="sm" onClick={() => setSemuaUntuk(query)}>
                      Tampilkan semua ({totalCocok})
                    </Button>
                  </div>
                ) : null}
          </div>
        ) : null}
      </div>

      {/* 2 · Volume */}
      <div>
        <Label htmlFor="dr-volume" required>
          2 · Volume selesai hari ini
        </Label>
        <div className="relative">
          <Input
            id="dr-volume"
            ref={volumeRef}
            name="volumeDone"
            type="number"
            inputMode="decimal"
            step="0.001"
            min="0.001"
            required
            value={volume}
            onChange={(e) => onVolumeChange(e.target.value)}
            placeholder="mis. 3,2"
            className="h-13 pr-20 text-2xl font-semibold tabular-nums"
          />
          <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded-md bg-primary-50 px-2.5 py-1 text-sm font-bold text-primary">
            {picked?.unit ?? "satuan"}
          </span>
        </div>
        {picked?.remaining != null && picked.sisaDraft != null ? (
          <p className="mt-1 text-xs text-ink-muted">
            Sisa kontrak: {formatNumber(picked.remaining)} {picked.unit} (dari{" "}
            {picked.volume != null ? formatNumber(picked.volume) : "–"}). Menurut draft adendum:{" "}
            {formatNumber(picked.sisaDraft)} {picked.unit} (dari {formatNumber(picked.volumeDraft ?? 0)}).
          </p>
        ) : picked?.remaining != null ? (
          <p className="mt-1 text-xs text-ink-muted">
            Sisa yang bisa dilaporkan: {formatNumber(picked.remaining)} {picked.unit} (dari volume RAB{" "}
            {picked.volume != null ? formatNumber(picked.volume) : "–"}).
          </p>
        ) : null}
        {picked && volumeAngka != null && keDraftAdendum(picked, volumeAngka) ? (
          <p className="mt-2 rounded-lg border border-warning bg-warning-soft px-3 py-2 text-[13px] text-ink">
            <span className="font-semibold">Melebihi sisa kontrak ({formatNumber(picked.remaining ?? 0)} {picked.unit}).</span>{" "}
            Seluruh {formatNumber(volumeAngka)} {picked.unit} hari ini dicatat terhadap draft adendum
            {(picked.remaining ?? 0) > 0
              ? `, termasuk ${formatNumber(picked.remaining ?? 0)} ${picked.unit ?? ""} yang sebenarnya masih muat di kontrak`
              : ""}
            . Belum masuk progres resmi, kurva-S, maupun termin sampai adendumnya diaktifkan.
          </p>
        ) : picked && volumeAngka != null && batasLapor(picked) != null && volumeAngka > batasLapor(picked)! + 1e-6 ? (
          <p className="mt-2 text-[13px] font-medium text-danger">
            Melebihi sisa yang bisa dilaporkan ({formatNumber(batasLapor(picked)!)} {picked.unit}).
          </p>
        ) : null}
      </div>

      {/* 3 · Foto */}
      <div>
        <Label>3 · Foto bukti (opsional)</Label>
        {!photoEnabled ? (
          <p className="rounded-lg border border-warning bg-warning-soft px-3 py-2 text-sm text-ink">
            Foto belum bisa diunggah karena penyimpanan foto (Cloudflare R2) belum diaktifkan.
            Volume tetap bisa disimpan. Minta admin mengaktifkannya (menu Sistem → tes R2).
          </p>
        ) : (
          <div className="space-y-2">
            {/*
              TIGA SUMBER DALAM SATU BARIS UBIN — permintaan user 2026-08-07:
              *"selain kamera, galeri, kantong harusnya langsung bisa dipilih
              sebelum simpan item… ini default paling nyaman"*, dan koreksi
              tata letak 2026-08-17 (DECISIONS 341).

              Sebelumnya Foto Cepat berdiri di BARIS TERSENDIRI di bawah dua
              tombol kecil, sehingga terbaca sebagai aksi kelas dua — padahal
              foto kantong justru yang koordinat dan jamnya paling benar
              (DECISIONS 253). Sekarang ketiganya ubin sejajar: pilihannya
              terbaca sekali lihat.

              Fotonya tidak bisa DITAUTKAN sekarang (penautan butuh id item yang
              belum ada), tapi bisa DIPILIH sekarang dan ditautkan tepat sesudah
              itemnya tersimpan — lihat `kantongPhotoIds` di saveItemAction.
            */}
            <PhotoSourceInput
              key={photoKey}
              latName="photoLat"
              lngName="photoLng"
              slotKetiga={
                <UbinAmbilDariKantong
                  onClick={() => setBukaKantong((v) => !v)}
                  aktif={bukaKantong}
                  jumlahTerpilih={kantong.size}
                />
              }
            />
            {[...kantong].map((id) => (
              <input key={id} type="hidden" name="kantongPhotoIds" value={id} />
            ))}
            {kantong.size > 0 && !bukaKantong ? (
              <p className="text-[11px] text-ink-muted">
                {kantong.size} foto kantong ikut tersimpan bersama pekerjaan ini.
              </p>
            ) : null}
            {bukaKantong ? (
              <div className="rounded-md border border-border bg-surface-muted p-3">
                <PemilihKantong
                  locationId={locationId}
                  terpilih={kantong}
                  onUbah={setKantong}
                  muatUlangKunci={photoKey}
                />
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/*
        Catatan sengaja BERNADA RENDAH — permintaan user 2026-08-07:
        *"inputan catatan (optional) pada inputan harian sebaiknya tidak terlalu
        menonjol"*. Ia memang bukan langkah: tiga langkah bernomor di atas yang
        menentukan angka progres, sedangkan catatan hanya keterangan. Diberi
        `Label` bernomor seperti tadi, ia terbaca sebagai langkah keempat yang
        wajib diisi. Tetap terlihat (bukan disembunyikan di balik tombol) supaya
        tidak perlu dicari, hanya tidak lagi menuntut perhatian.
      */}
      <div>
        <label htmlFor="dr-notes" className="text-[12px] text-ink-muted">
          Catatan (opsional)
        </label>
        <Input
          id="dr-notes"
          name="notes"
          maxLength={500}
          placeholder="mis. cor kolom L2 utara"
          className="mt-1 h-10 text-base sm:text-sm"
        />
      </div>

      <Button
        type="submit"
        loading={pending}
        disabled={!picked}
        className="h-12 w-full text-base"
        // Fokus dipindah SINKRON di dalam ketukan — lihat catatan di kolom cari.
        // Ini yang membuat papan ketik tetap terbuka dan siap diketik begitu
        // simpan selesai, bukan sekadar kolomnya bergaris biru.
        onClick={() => cariRef.current?.focus()}
      >
        Simpan Progres
      </Button>
      <p className="text-center text-[11px] text-ink-muted">
        Kalau pekerjaan yang sama disimpan lagi, volumenya diperbarui, bukan dobel.
      </p>
    </form>
  );
}

// ─────────────────────────────────────────────────────────────

/**
 * Tambah foto MENYUSUL untuk item yang sudah tersimpan (DECISIONS 226).
 *
 * Ditutup secara bawaan: yang sudah punya foto tidak perlu melihat form unggah
 * di tiap baris. Yang BELUM punya foto disebut terang-terangan ("Belum ada
 * foto") — kalau hanya ada tombol, ketiadaan foto tidak kelihatan sampai
 * laporan sudah telanjur dikirim.
 */
/**
 * Penanda keadaan foto satu pekerjaan.
 *
 * Warnanya dibawa TITIK, bukan teksnya. Teks berwarna di atas latar berwarna
 * gampang jatuh di bawah ambang kontras AA pada ukuran 11px (hijau `#16a34a`
 * di atas `#f0fdf4` hanya 3,2:1) — sedangkan titik penuh justru terbaca tegas
 * dari jarak pandang ponsel di bawah matahari. Latar & garisnya yang memberi
 * nada; tulisannya tetap `text-ink`.
 *
 * Ditampilkan di KEDUA keadaan, bukan hanya saat foto belum ada: baris yang
 * kosong saat sudah ada foto membuat jumlahnya harus dihitung sendiri dari
 * galeri di atasnya.
 *
 * "Tanpa foto", bukan "Perlu foto": foto memang OPSIONAL saat menyimpan
 * progres, jadi kata "perlu" akan mengarang kewajiban yang tidak ada. Nada
 * amber sudah cukup mengatakan ini yang belum beres.
 */
/**
 * Item kontrak yang volumenya dinaikkan draft adendum (DECISIONS 742): sisa
 * menurut draft disebut di samping sisa kontrak. Keluhan user 2026-11-05 –
 * tanpa ini pilihan berhenti di "sisa 0" walau draftnya jauh lebih besar.
 */
function SisaDraft({ n }: { n: LeafNodeOption }) {
  if (n.sisaDraft == null) return null;
  return (
    <div className="mt-0.5 inline-block rounded bg-warning-soft px-1.5 py-0.5 text-[11px] font-medium text-warning">
      Draft adendum (belum resmi): sisa {formatNumber(n.sisaDraft)} {n.unit ?? ""}
    </div>
  );
}

function PenandaFoto({ jumlah }: { jumlah: number }) {
  const ada = jumlah > 0;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium text-ink ${
        ada ? "border-success-border bg-success-soft" : "border-warning-border bg-warning-soft"
      }`}
    >
      <span
        aria-hidden
        className={`size-1.5 shrink-0 rounded-full ${ada ? "bg-success" : "bg-warning"}`}
      />
      {ada ? `${jumlah} foto` : "Tanpa foto"}
    </span>
  );
}

function TambahFoto({
  reportId,
  itemId,
  locationId,
  jumlahFoto,
  kantongTerbuka,
  onToggleKantong,
  onTutupKantong,
}: {
  reportId: string;
  itemId: string;
  locationId: string;
  jumlahFoto: number;
  kantongTerbuka: boolean;
  onToggleKantong: () => void;
  onTutupKantong: () => void;
}) {
  const [state, formAction, pending] = useAksi<DailyActionState>(addItemPhotosAction, undefined);
  const [buka, setBuka] = useState(false);
  const [photoKey, setPhotoKey] = useState(0);
  const panelRef = useRef<HTMLFormElement>(null);

  /**
   * Buka panel LALU pindahkan fokus ke dalamnya.
   *
   * Tanpa ini fokus tetap tertinggal di kolom pekerjaan jauh di atas — kolom itu
   * difokuskan saat halaman dibuka dan tidak pernah dilepas — sedangkan tombol
   * yang baru diketuk lenyap dari DOM (diganti panel). Peramban lalu menarik
   * pandangan kembali ke elemen berfokus di atas: pelapor menekan "Tambah foto"
   * di bawah, layarnya melompat ke atas. Laporan user 2026-08-03.
   *
   * `preventScroll` supaya perpindahan fokus tidak ikut menggeser pandangan;
   * panelnya memang sudah berada di tempat jari mengetuk.
   */
  const bukaPanel = () => {
    setBuka(true);
    window.requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }));
  };

  // Sukses → tutup form & buang pratinjau lama, supaya berkas yang sama tidak
  // ikut terkirim lagi pada unggahan berikutnya.
  useEffect(() => {
    if (!state?.success) return;
    const timer = window.setTimeout(() => {
      setBuka(false);
      setPhotoKey((k) => k + 1);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [state]);

  if (!buka) {
    return (
      <div className="space-y-2">
        {/*
          SATU BARIS: penanda keadaan + dua jalur foto yang setara (potret baru /
          ambil dari kantong Foto Cepat). Sebelumnya tersebar dua baris dan
          jalur Foto Cepat terbaca seperti aksi kelas dua — padahal foto kantong
          justru yang koordinatnya paling benar. `flex-wrap` dipertahankan
          sebagai jaring pengaman: di layar sangat sempit ia melipat, bukan
          menembus tepi kartu.
        */}
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5">
          <PenandaFoto jumlah={jumlahFoto} />
          {/* `px-2`: tiga elemen harus muat di 324px — lebar isi kartu item pada
              layar 390px, ukuran ponsel lapangan yang dipakai audit repo ini. */}
          <Button type="button" variant="ghost" size="sm" className="px-2" onClick={bukaPanel}>
            <ImagePlus aria-hidden className="size-4" />
            Tambah foto
          </Button>
          <TombolAmbilDariKantong onClick={onToggleKantong} aktif={kantongTerbuka} />
          {state?.success ? (
            <span className="text-[11px] text-success">{state.success}</span>
          ) : null}
        </div>
        {kantongTerbuka ? (
          <AmbilDariKantong
            locationId={locationId}
            target={{ tujuan: "laporan", reportItemId: itemId }}
            onTutup={onTutupKantong}
          />
        ) : null}
      </div>
    );
  }

  return (
    <form
      ref={panelRef}
      action={formAction}
      // tabIndex -1: bisa menerima fokus lewat kode, tapi tidak masuk urutan Tab.
      tabIndex={-1}
      aria-label="Tambah foto untuk pekerjaan ini"
      className="space-y-2 rounded-md border border-border bg-surface-muted p-3 outline-none"
    >
      <input type="hidden" name="reportId" value={reportId} />
      <input type="hidden" name="itemId" value={itemId} />
      {state?.error ? <Banner tone="error" title={state.error} /> : null}
      {state?.warning ? <Banner tone="warning" title="Sebagian foto gagal" description={state.warning} /> : null}
      <p className="text-xs text-ink-muted">
        Foto ditambahkan ke pekerjaan ini. Volume dan catatan yang sudah tersimpan tidak berubah.
      </p>
      <PhotoSourceInput key={photoKey} latName="photoLat" lngName="photoLng" />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" loading={pending}>
          Simpan foto
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={() => setBuka(false)}>
          Batal
        </Button>
      </div>
    </form>
  );
}

/**
 * FOTO SUSULAN untuk pekerjaan yang belum berfoto di laporan yang SUDAH
 * dikirim (DECISIONS 696). Panelnya sama dengan draft – potret/galeri atau
 * ambil dari kantong Foto Cepat – dan aturannya ditegakkan di server.
 */
export function TambahFotoSusulan({
  reportId,
  itemId,
  locationId,
}: {
  reportId: string;
  itemId: string;
  locationId: string;
}) {
  const [kantongTerbuka, setKantongTerbuka] = useState(false);
  return (
    <div className="mt-1.5">
      <TambahFoto
        reportId={reportId}
        itemId={itemId}
        locationId={locationId}
        jumlahFoto={0}
        kantongTerbuka={kantongTerbuka}
        onToggleKantong={() => setKantongTerbuka((b) => !b)}
        onTutupKantong={() => setKantongTerbuka(false)}
      />
    </div>
  );
}

function ItemRow({
  reportId,
  locationId,
  slug,
  dateKey,
  item,
  bolehHapusFoto,
  photoEnabled,
  tanpaUang,
  kantongTerbuka,
  onToggleKantong,
  onTutupKantong,
}: {
  reportId: string | null;
  locationId: string;
  slug: string;
  dateKey: string;
  item: WorkspaceItem;
  bolehHapusFoto: boolean;
  photoEnabled: boolean;
  tanpaUang: boolean;
  /** Keadaan panel kantong DIANGKAT ke ItemList — lihat catatan di sana. */
  kantongTerbuka: boolean;
  onToggleKantong: () => void;
  onTutupKantong: () => void;
}) {
  const [state, formAction, pending] = useAksi<DailyActionState>(removeItemAction, undefined);

  // Setelah item dihapus: buang draft lokal volume untuk node ini supaya saat
  // pekerjaan yang sama dipilih ulang di form, kolom volume TIDAK terisi angka
  // lama (mencegah kesan volume terakumulasi setelah hapus + input ulang).
  useEffect(() => {
    if (!state?.success) return;
    try {
      window.localStorage.removeItem(draftKey(slug, dateKey, item.rabNodeId));
    } catch {
      /* localStorage bisa nonaktif — abaikan */
    }
  }, [state, slug, dateKey, item.rabNodeId]);

  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-medium text-ink">{item.name}</div>
          <div className="mt-0.5 text-xs text-ink-muted">
            {item.code} · {formatNumber(item.volumeDone)} {item.unit ?? ""}
            {tanpaUang ? null : (
              <>
                {" · "}
                {formatRupiah(BigInt(item.valueDone))}
                {item.basis === "draft_adendum" ? <span className="text-warning"> (belum resmi)</span> : null}
              </>
            )}
          </div>
          <PenandaDraftAdendum item={item} />
          <div className="text-xs text-ink-muted">
            {item.basis === "draft_adendum" ? (
              <>
                <div>Kumulatif:</div>
                <KumulatifItem item={item} satuan rataKiri />
              </>
            ) : (
              <>
                Kumulatif: <KumulatifItem item={item} satuan />
              </>
            )}
          </div>
          {item.notes ? <div className="mt-0.5 text-xs text-ink-faint">“{item.notes}”</div> : null}
          {item.diLuarRabAktif ? (
            <div className="mt-0.5 inline-block rounded bg-warning-soft px-1.5 py-0.5 text-[11px] font-medium text-warning">
              Tidak ada di RAB aktif – tidak dihitung di progres
            </div>
          ) : null}
        </div>
        {reportId ? (
          <form action={formAction}>
            <input type="hidden" name="reportId" value={reportId} />
            <input type="hidden" name="itemId" value={item.id} />
            <Button type="submit" variant="ghost" size="sm" loading={pending} aria-label={`Hapus ${item.name}`}>
              <Trash2 aria-hidden className="size-4 text-danger" />
            </Button>
          </form>
        ) : null}
      </div>
      {state?.error ? <Banner tone="error" title={state.error} /> : null}
      {item.photos.length > 0 ? (
        <PhotoGallery
          photos={item.photos}
          thumbClass="h-14 w-14"
          canDelete={bolehHapusFoto}
          deleteAction={removeReportPhotoAction}
          rotateAction={bolehHapusFoto ? putarFotoAction : undefined}
          // Pekerjaan bervolume 0: fotonya tidak menopang angka apa pun, jadi bisa
          // dipakai lagi di pekerjaan lain (DECISIONS 791).
          reuse={
            bolehHapusFoto && item.volumeDone <= 0.0005
              ? { label: "Kembalikan ke Foto Cepat", run: returnPhotoToKantongAction }
              : undefined
          }
        />
      ) : null}
      {/* Foto ketinggalan itu keadaan yang wajar — jalan memperbaikinya harus
          ada DI SINI, bukan lewat menyimpan ulang item dan mengetik ulang
          volume yang sudah benar (DECISIONS 226). */}
      {reportId && bolehHapusFoto && photoEnabled ? (
        <TambahFoto
          reportId={reportId}
          itemId={item.id}
          locationId={locationId}
          jumlahFoto={item.photos.length}
          kantongTerbuka={kantongTerbuka}
          onToggleKantong={onToggleKantong}
          onTutupKantong={onTutupKantong}
        />
      ) : null}
    </li>
  );
}

function ItemList({
  reportId,
  locationId,
  slug,
  dateKey,
  items,
  bolehHapusFoto,
  photoEnabled,
  tanpaUang,
}: {
  reportId: string | null;
  locationId: string;
  slug: string;
  dateKey: string;
  items: WorkspaceItem[];
  bolehHapusFoto: boolean;
  photoEnabled: boolean;
  tanpaUang: boolean;
}) {
  /**
   * HANYA SATU panel kantong yang boleh terbuka, dan ia menutup sendiri saat
   * daftar pekerjaan berubah.
   *
   * Keluhan user 2026-08-07: *"saat kemudian user input item pekerjaan baru,
   * lalu berhasil, tampilan pilihan dari kantong harusnya menutup... dialog
   * foto di item lain tidak menutup, dan masih ada tampilan foto yang belum
   * dipilih, padahal sudah dipilih di item lain."*
   *
   * Dua cacat sekaligus, dan yang kedua diam:
   *
   * 1. Beberapa panel bisa terbuka bersamaan, masing-masing memegang SALINAN
   *    kantong dari saat ia dibuka. Foto yang sudah terpakai di panel A tetap
   *    terlihat tersedia di panel B.
   * 2. Panel yang tertinggal terbuka terikat pada item LAMA. Pelapor yang baru
   *    menyimpan pekerjaan baru akan memakai panel terdekat yang kebetulan
   *    masih terbuka — dan fotonya mendarat di pekerjaan yang salah, tanpa satu
   *    pun pesan galat, karena penautannya memang sah menurut aturan.
   *
   * Keadaannya diangkat ke sini: satu id, jadi mustahil ada dua panel terbuka.
   * `dipilihnya` disamakan dengan id item; saat `items` berganti (item baru
   * tersimpan, atau ada yang dihapus), id itu dilepas.
   */
  const [kantongUntuk, setKantongUntuk] = useState<string | null>(null);
  const tandaItem = items.map((i) => i.id).join(",");
  useEffect(() => {
    // Lewat timeout, bukan sinkron di badan effect — patuh
    // react-hooks/set-state-in-effect.
    const t = window.setTimeout(() => setKantongUntuk(null), 0);
    return () => window.clearTimeout(t);
  }, [tandaItem]);

  if (items.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-border bg-surface px-4 py-6 text-center text-sm text-ink-muted">
        Belum ada item pekerjaan hari ini. Mulai isi dari formulir di atas.
      </p>
    );
  }
  const { ada, nol } = pisahVolumeNol(items);
  const baris = (it: WorkspaceItem) => (
    <ItemRow
      key={it.id}
      reportId={reportId}
      locationId={locationId}
      slug={slug}
      dateKey={dateKey}
      item={it}
      bolehHapusFoto={bolehHapusFoto}
      photoEnabled={photoEnabled}
      tanpaUang={tanpaUang}
      kantongTerbuka={kantongUntuk === it.id}
      onToggleKantong={() => setKantongUntuk((k) => (k === it.id ? null : it.id))}
      onTutupKantong={() => setKantongUntuk(null)}
    />
  );
  return (
    <div className="rounded-lg border border-border bg-surface shadow-xs">
      <div className="border-b border-border px-4 py-2.5 text-sm font-semibold text-ink">Item hari ini ({ada.length})</div>
      {ada.length > 0 ? (
        <ul className="divide-y divide-border">{ada.map(baris)}</ul>
      ) : (
        <p className="px-4 py-3 text-sm text-ink-muted">Belum ada pekerjaan bervolume hari ini.</p>
      )}
      {/* Baris 0 dilipat, tidak dibuang: bisa membawa foto atau catatan.
          Blanko cetak tidak memuatnya. DECISIONS 787. */}
      {nol.length > 0 ? (
        <details className="group border-t border-border">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-sm text-ink-muted hover:bg-surface-muted [&::-webkit-details-marker]:hidden">
            <ChevronRight aria-hidden className="size-4 shrink-0 transition-transform group-open:rotate-90" />
            <span>
              {nol.length} pekerjaan bervolume 0
              {nol.some((it) => it.photos.length > 0) ? ` (${nol.filter((it) => it.photos.length > 0).length} berfoto)` : ""} – tidak ikut
              dicetak
            </span>
          </summary>
          <ul className="divide-y divide-border border-t border-border">{nol.map(baris)}</ul>
        </details>
      ) : null}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────

/**
 * LEMBAR KIRIM — ringkasan + pertanyaan kendala (DECISIONS 341).
 *
 * Keluhan user 2026-08-17: *"form kendala itu sebaiknya muncul saat laporan
 * dikirim/direview, jadi bisa dipilih tidak ada kendala, tapi bukan form sangat
 * di bawah begitu."*
 *
 * Kendala sekarang ditanyakan tepat di ambang pintu — pada satu-satunya saat
 * orangnya PASTI berhenti dan memikirkan harinya. "Tidak ada kendala" jadi
 * jawaban yang DIKATAKAN, bukan disimpulkan dari kolom yang dibiarkan kosong:
 * dari sisi pemeriksa, laporan tanpa kendala dan laporan yang orangnya lupa
 * mengisi kendala dulu terlihat persis sama.
 *
 * Tombol kirim TIDAK aktif sebelum salah satunya dipilih. Itu bukan penghalang
 * — pertanyaannya satu ketukan — melainkan cara membuat jawabannya berarti.
 *
 * Lembarnya di-portal ke `document.body`: di ponsel menempel di dasar layar
 * (tempat ibu jari), di laptop jadi dialog tengah.
 */
function SubmitPanel({
  reportId,
  slug,
  dateKey,
  jumlahItem,
  jumlahLuarRab,
  nihil,
  nihilAlasan,
  nihilCatatan,
  jumlahFoto,
  pelengkap,
}: {
  pelengkap: Omit<IsiPelengkap, "nihil">;
  reportId: string;
  slug: string;
  dateKey: string;
  jumlahItem: number;
  jumlahLuarRab: number;
  /** Hari dinyatakan tanpa kegiatan — ringkasannya berbeda. */
  nihil?: boolean;
  nihilAlasan?: NoActivityReason | null;
  nihilCatatan?: string | null;
  jumlahFoto: number;
}) {
  const [state, formAction, pending] = useAksi<DailyActionState>(submitReportAction, undefined);
  const [buka, setBuka] = useState(false);
  /*
   * Hari nihil karena MENUNGGU sudah menyatakan hambatannya (DECISIONS 407).
   * Jawabannya dibawa ke sini sebagai isian yang sudah terisi, bukan ditanyakan
   * ulang lewat formulir kedua di panel hari-nihil – dua pertanyaan untuk satu
   * hambatan itulah yang melahirkan kendala kembar.
   *
   * "Ada kendala" hanya DIPILIHKAN, bukan dikunci: yang menyatakan hari nihil
   * tetap boleh menjawab "Tidak ada" – mis. menunggu yang sudah ada kendalanya
   * di papan sejak kemarin.
   */
  const usulKendala = nihil ? judulKendalaDariNihil(nihilAlasan, nihilCatatan) : null;
  const [pilihan, setPilihan] = useState<"" | "tidak_ada" | "ada">(usulKendala ? "ada" : "");
  const [siap, setSiap] = useState(false);
  // Tenaga & material wajib sebelum kirim (DECISIONS 814); server menegakkan
  // aturan yang sama, layar hanya memberi tahu lebih dulu.
  const kurang = kurangPelengkap({ ...pelengkap, nihil: !!nihil });
  const kePelengkap = () => {
    setBuka(false);
    document.getElementById("pelengkap")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  useEffect(() => {
    const t = window.setTimeout(() => setSiap(true), 0);
    return () => window.clearTimeout(t);
  }, []);

  // Kirim sukses → draft lokal (slug,date) tidak relevan lagi, dan lembarnya
  // ditutup supaya kabar suksesnya terbaca di halaman, bukan di balik tirai.
  useEffect(() => {
    if (!state?.success) return;
    clearLocalDrafts(slug, dateKey);
    const t = window.setTimeout(() => setBuka(false), 0);
    return () => window.clearTimeout(t);
  }, [state, slug, dateKey]);

  useEffect(() => {
    if (!buka) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setBuka(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [buka]);

  const lembar =
    buka && siap
      ? createPortal(
          <div
            className="fixed inset-0 z-[1200] flex items-end justify-center sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="kirim-judul"
          >
            <button
              type="button"
              aria-label="Batal"
              className="absolute inset-0 bg-ink/50"
              onClick={() => setBuka(false)}
              tabIndex={-1}
            />
            <form
              action={formAction}
              className="relative max-h-[88vh] w-full space-y-3 overflow-y-auto rounded-t-xl border border-border bg-surface p-4 shadow-lg sm:max-w-md sm:rounded-xl"
            >
              <input type="hidden" name="reportId" value={reportId} />
              <input type="hidden" name="kendalaPilihan" value={pilihan} />

              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="kirim-judul" className="text-[15px] font-semibold text-ink">
                    Kirim laporan
                  </h2>
                  {/* Ringkasan sebelum berpisah dari laporan: angka yang paling
                      sering baru disadari salah SESUDAH terkirim. */}
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {nihil
                      ? "Hari ini dinyatakan TIDAK ADA KEGIATAN"
                      : `${jumlahItem} item pekerjaan · ${jumlahFoto} foto` +
                        (jumlahLuarRab > 0 ? ` · ${jumlahLuarRab} pekerjaan di luar RAB` : "")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setBuka(false)}
                  aria-label="Tutup"
                  className="grid size-8 shrink-0 place-items-center rounded-md border border-border text-ink-muted hover:bg-surface-muted"
                >
                  <X aria-hidden className="size-4" />
                </button>
              </div>

              {state?.error ? <Banner tone="error" title={state.error} /> : null}

              {nihil ? null : (
                <ul className="space-y-1 rounded-md border border-border p-3 text-[13px]">
                  <BarisSyarat
                    ok={!kurang.includes("tenaga")}
                    teks={
                      kurang.includes("tenaga")
                        ? "Tenaga kerja belum diisi"
                        : `Tenaga kerja: ${formatNumber(pelengkap.jumlahTenaga)} orang`
                    }
                  />
                  <BarisSyarat
                    ok={!kurang.includes("material")}
                    teks={
                      kurang.includes("material")
                        ? "Material belum diisi"
                        : pelengkap.jumlahMaterial > 0
                          ? `Material masuk: ${formatNumber(pelengkap.jumlahMaterial)} jenis`
                          : "Tidak ada material masuk hari ini"
                    }
                  />
                </ul>
              )}
              {kurang.length ? (
                <div className="space-y-2 rounded-md border border-warning-border bg-warning-soft p-3">
                  <p className="text-[13px] text-ink">{kurang.map((k) => PESAN_KURANG[k]).join(" ")}</p>
                  <Button type="button" variant="secondary" size="sm" onClick={kePelengkap}>
                    Isi di Pelengkap
                  </Button>
                </div>
              ) : null}

              <fieldset>
                <legend className="mb-1.5 text-[13px] font-semibold text-ink">
                  Ada kendala hari ini?
                </legend>
                <div className="grid grid-cols-2 gap-2">
                  <PilihanKendalaBtn
                    aktif={pilihan === "tidak_ada"}
                    onClick={() => setPilihan("tidak_ada")}
                    utama="Tidak ada"
                    ket="Pekerjaan lancar"
                  />
                  <PilihanKendalaBtn
                    aktif={pilihan === "ada"}
                    onClick={() => setPilihan("ada")}
                    utama="Ada kendala"
                    ket="Catat sekarang"
                  />
                </div>
              </fieldset>

              {pilihan === "ada" ? (
                <div className="space-y-2 rounded-md border border-border bg-surface-muted p-3">
                  {usulKendala ? (
                    <p className="text-[12px] text-ink-muted">
                      Sudah diisi dari alasan tidak ada kegiatan. Boleh diubah; yang disimpan adalah
                      yang tertulis di sini. Kalau kendala serupa masih terbuka, tidak akan dicatat dua kali.
                    </p>
                  ) : null}
                  <div>
                    <Label htmlFor="kk-title" required>
                      Kendala
                    </Label>
                    <Input
                      id="kk-title"
                      name="kendalaTitle"
                      required
                      minLength={3}
                      maxLength={200}
                      defaultValue={usulKendala ?? ""}
                      placeholder="mis. hujan deras sejak siang, cor ditunda"
                    />
                  </div>
                  <div>
                    <Label htmlFor="kk-sev">Tingkat</Label>
                    <Combobox id="kk-sev" name="kendalaSeverity" defaultValue="sedang">
                      {(Object.keys(ISSUE_SEVERITY_LABEL) as (keyof typeof ISSUE_SEVERITY_LABEL)[]).map(
                        (s) => (
                          <option key={s} value={s}>
                            {ISSUE_SEVERITY_LABEL[s]}
                          </option>
                        ),
                      )}
                    </Combobox>
                  </div>
                  <div>
                    <Label htmlFor="kk-desc">Uraian (opsional)</Label>
                    <Textarea id="kk-desc" name="kendalaDescription" rows={2} maxLength={2000} />
                  </div>
                </div>
              ) : null}

              <Button
                type="submit"
                loading={pending}
                disabled={pilihan === "" || kurang.length > 0}
                className="h-12 w-full text-base"
              >
                <Send aria-hidden className="size-4" />
                {kurang.length ? "Lengkapi tenaga & material dulu" : pilihan === "" ? "Pilih dulu di atas" : "Kirim sekarang"}
              </Button>
              <p className="text-center text-[11px] text-ink-muted">
                Setelah dikirim, laporan diverifikasi. Item tidak bisa diubah kecuali dikembalikan
                untuk koreksi.
              </p>
            </form>
          </div>,
          document.body,
        )
      : null;

  return (
    <div className="space-y-2">
      {state?.error && !buka ? <Banner tone="error" title={state.error} /> : null}
      {state?.success ? <Banner tone="success" title={state.success} /> : null}
      <Button type="button" onClick={() => setBuka(true)} className="h-13 w-full text-base">
        <Send aria-hidden className="size-4" />
        Periksa &amp; Kirim
      </Button>
      <p className="text-center text-[11px] text-ink-muted">
        {kurang.length
          ? "Tenaga kerja dan material wajib diisi di Pelengkap sebelum laporan dikirim."
          : "Sebelum laporan terkirim, Anda akan ditanya soal kendala hari ini."}
      </p>
      {lembar}
    </div>
  );
}

function BarisSyarat({ ok, teks }: { ok: boolean; teks: string }) {
  return (
    <li className={`flex items-center gap-2 ${ok ? "text-ink" : "font-medium text-danger"}`}>
      {ok ? (
        <Check aria-hidden className="size-4 shrink-0 text-success" />
      ) : (
        <CircleAlert aria-hidden className="size-4 shrink-0" />
      )}
      {teks}
    </li>
  );
}

function PilihanKendalaBtn({
  aktif,
  onClick,
  utama,
  ket,
}: {
  aktif: boolean;
  onClick: () => void;
  utama: string;
  ket: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={aktif}
      className={`flex min-h-16 flex-col items-center justify-center rounded-lg border px-2 py-2 text-center ${
        aktif
          ? "border-primary bg-primary-50 font-semibold text-ink"
          : "border-border bg-surface text-ink hover:border-primary hover:bg-primary-50"
      }`}
    >
      {/* Terpilih ditandai KATA "dipilih", bukan cuma warna latar. */}
      <span className="text-[14px]">{utama}</span>
      <span className="text-[10px] leading-tight text-ink-muted">{aktif ? "dipilih" : ket}</span>
    </button>
  );
}
