import type { Metadata } from "next";
import Link from "next/link";
import { Banner, ButtonLink, Card, CardBody, CardHeader } from "@/components/ui";
import { ArrowLeft, Download, FileSpreadsheet } from "lucide-react";
import { db } from "@/lib/db";
import { requireCapabilityPage } from "@/lib/auth/page-guard";
import { cumulativeVolumeByLineage } from "@/lib/progress";
import { withPpn } from "@/lib/money";
import { nilaiAdendum } from "@/lib/rab/batas-adendum";
import { diffRevisions, type RevisionDiff } from "@/lib/rab/adendum";
import { ringkasPersetujuan } from "@/lib/rab/persetujuan";
import { permintaanWaMenunggu } from "@/lib/rab/persetujuan-wa";
import { bolehMenyetujui } from "@/lib/rab/persetujuan-aturan";
import { ROLE_LABEL, can } from "@/lib/authz";
import { adalahAkar, parseAkar } from "@/lib/akar";
import { env } from "@/lib/env";
import { formatTanggal } from "@/lib/format";
import { requireLocationPage } from "../../get-location";
import { AdendumEditor, type EditorNode } from "./adendum-editor";
import { CreateDraftForm, type AmendmentOption } from "./create-draft-form";
import { DraftControls } from "./draft-controls";
import { pratinjauKoreksiDraft } from "@/lib/rab/koreksi-timpa-simpan";
import { sumberBackupRevisi } from "@/lib/rab/rincian/sumber-backup";
import { DiffCard } from "../diff-card";
import { ImportForm } from "../import/import-form";
import { PanelLuarRab } from "./panel-luar-rab";
import { PanelPadananDraft } from "./panel-padanan-draft";
import { catatanAsalDraftMenunggu, dataPadananDraft } from "@/lib/rab/padanan-draft";
import { dataPadanan, rekapLuarRab } from "@/lib/luar-rab/service";

export const metadata: Metadata = { title: "Adendum RAB" };
export const dynamic = "force-dynamic";

const rupiah = new Intl.NumberFormat("id-ID");
const volFmt = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 });

function fmtDelta(d: bigint): string {
  return `${d >= 0n ? "+" : "−"}Rp ${rupiah.format(d < 0n ? -d : d)}`;
}

export default async function AdendumPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { user, location } = await requireLocationPage(slug);
  requireCapabilityPage(user.role, "rab.manage");

  const contract = location.package.contract;
  const ppnPercent = contract ? Number(contract.ppnPercent) : 11;

  const [revisions, amendments] = await Promise.all([
    db.rabRevision.findMany({
      where: { locationId: location.id, status: { in: ["aktif", "draft"] } },
      select: {
        id: true,
        revisionNo: true,
        status: true,
        totalValue: true,
        note: true,
        amendment: { select: { id: true, ccoNumber: true, valueDelta: true } },
        sourceDocument: { select: { id: true, fileName: true, status: true } },
      },
    }),
    contract
      ? db.contractAmendment.findMany({
          where: { contractId: contract.id },
          orderBy: { effectiveDate: "asc" },
          select: { id: true, ccoNumber: true, effectiveDate: true, valueDelta: true },
        })
      : Promise.resolve([]),
  ]);
  const active = revisions.find((r) => r.status === "aktif") ?? null;
  const draft = revisions.find((r) => r.status === "draft") ?? null;
  // Berkas Excel draft: hanya untuk peran yang boleh membuka dokumen (736).
  const berkasDraft =
    draft?.sourceDocument && draft.sourceDocument.status !== "dibatalkan" && can(user.role, "document.view")
      ? draft.sourceDocument
      : null;

  // Pekerjaan di luar RAB (DECISIONS 738): saran padanan dihitung dari draft
  // yang ada SAAT INI, jadi ikut berubah tiap kali draftnya berubah.
  const padanan = await dataPadanan(location.id);
  const rekap = await rekapLuarRab(location.id, padanan.catatan);
  const panelLuarRab = (
    <PanelLuarRab
      slug={slug}
      adaDraft={!!padanan.draft}
      catatan={padanan.catatan}
      kandidat={padanan.kandidat}
      usulan={padanan.usulan}
      barisAda={padanan.barisAda}
      dipadankan={rekap.dipadankan}
      dibatalkan={rekap.dibatalkan}
      kelompok={rekap.kelompok}
    />
  );

  if (!active && !draft) {
    return (
      <Card>
        <CardHeader title="Adendum RAB" />
        <CardBody>
          <p className="text-sm text-ink-muted">
            Belum ada revisi RAB aktif. Adendum disusun dari salinan RAB aktif, jadi impor HPS dulu lewat{" "}
            <Link href={`/lokasi/${slug}/rab/import`} className="font-medium text-primary hover:underline">
              Impor HPS
            </Link>
            .
          </p>
        </CardBody>
      </Card>
    );
  }

  if (!draft) {
    const amendmentOptions: AmendmentOption[] = amendments.map((a) => ({
      id: a.id,
      ccoNumber: a.ccoNumber,
      effectiveDate: a.effectiveDate.toISOString(),
      valueDelta: a.valueDelta.toString(),
    }));
    return (
      <div className="space-y-4">
        <Card>
          <CardHeader
            title="Adendum RAB"
            subtitle={`Revisi aktif #${active!.revisionNo} · Rp ${rupiah.format(active!.totalValue)}. Draft adendum menyalin seluruh isinya. Angka yang berlaku tidak berubah sampai draft diaktifkan.`}
          />
          <CardBody>
            <CreateDraftForm slug={slug} amendments={amendmentOptions} />
          </CardBody>
        </Card>
        {panelLuarRab}
      </div>
    );
  }

  // ── Draft ada: susun node terurut pohon + tanda BARU/UBAH vs revisi aktif ──
  const [draftNodes, activeItems, realizedMap, revisiAwal, rabAktifPaket] = await Promise.all([
    db.rabNode.findMany({
      where: { revisionId: draft.id },
      orderBy: { sortOrder: "asc" },
      select: {
        id: true,
        parentId: true,
        kind: true,
        code: true,
        name: true,
        unit: true,
        volume: true,
        unitPrice: true,
        amount: true,
        lineageKey: true,
      },
    }),
    active
      ? db.rabNode.findMany({
          where: { revisionId: active.id },
          select: { lineageKey: true, volume: true, amount: true },
        })
      : Promise.resolve([]),
    cumulativeVolumeByLineage(location.id),
    db.rabRevision.findFirst({
      where: { locationId: location.id },
      orderBy: { revisionNo: "asc" },
      select: { totalValue: true, revisionNo: true },
    }),
    /*
     * RAB AKTIF seluruh lokasi paket. Plafon 10% milik KONTRAK, dan kontrak
     * memayungi banyak lokasi: kenaikan yang sudah dipakai lokasi lain
     * mengurangi sisa untuk lokasi ini (penegasan user 2026-09-01).
     *
     * Dibaca dari RAB aktif, BUKAN dari `ContractAmendment.valueDelta`:
     * `RabRevision.amendmentId` boleh kosong dan tidak satu pun jalur aktivasi
     * menuntutnya, jadi adendum tanpa CCO terdaftar tidak akan terhitung.
     */
    db.location.findMany({
      where: { packageId: location.package.id },
      select: {
        id: true,
        rabRevisions: { where: { status: "aktif" }, select: { totalValue: true }, take: 1 },
      },
    }),
  ]);
  const activeByLineage = new Map(activeItems.map((n) => [n.lineageKey, n]));

  // Urut pohon (anak di bawah induknya) + depth untuk indentasi.
  const byParent = new Map<string | null, typeof draftNodes>();
  for (const n of draftNodes) {
    const arr = byParent.get(n.parentId) ?? [];
    arr.push(n);
    byParent.set(n.parentId, arr);
  }
  // Realisasi per subtree: node dengan realisasi (atau turunannya) tidak bisa dihapus.
  const subtreeRealized = new Map<string, number>();
  const sumRealized = (id: string, lineageKey: string, kind: string): number => {
    let sum = kind === "item" ? (realizedMap.get(lineageKey) ?? 0) : 0;
    for (const c of byParent.get(id) ?? []) sum += sumRealized(c.id, c.lineageKey, c.kind);
    subtreeRealized.set(id, sum);
    return sum;
  };
  for (const r of byParent.get(null) ?? []) sumRealized(r.id, r.lineageKey, r.kind);

  const nodes: EditorNode[] = [];
  const walk = (parentId: string | null, depth: number, jalurInduk: string) => {
    for (const n of byParent.get(parentId) ?? []) {
      const lama = activeByLineage.get(n.lineageKey);
      const volume = n.volume == null ? null : Number(n.volume);
      const volumeLama = lama?.volume == null ? null : Number(lama.volume);
      const amountLama = lama?.amount ?? 0n;
      nodes.push({
        id: n.id,
        parentId: n.parentId,
        kind: n.kind as EditorNode["kind"],
        code: n.code,
        name: n.name,
        unit: n.unit,
        volume,
        volumeLama,
        unitPrice: n.unitPrice == null ? null : Number(n.unitPrice),
        amount: n.amount.toString(),
        amountLama: amountLama.toString(),
        delta: (n.amount - amountLama).toString(),
        lineageKey: n.lineageKey,
        realized: realizedMap.get(n.lineageKey) ?? 0,
        jalur: jalurInduk,
        isNew: !lama,
        isChanged:
          n.kind === "item" && lama != null && Math.abs((volume ?? 0) - (volumeLama ?? 0)) > 1e-6,
        canDelete: (subtreeRealized.get(n.id) ?? 0) <= 1e-6,
        depth,
      });
      const namaSaya = [n.code, n.name].filter(Boolean).join(". ");
      walk(n.id, depth + 1, jalurInduk ? `${jalurInduk} › ${namaSaya}` : namaSaya);
    }
  };
  walk(null, 0, "");

  const diff = active ? await diffRevisions(active.id, draft.id) : null;

  /*
   * ITEM TERLAPOR YANG TIDAK ADA DI DRAFT (DECISIONS 754) – dipasangkan di
   * sini kapan saja sampai aktivasi, bukan hanya di layar pratinjau impor.
   */
  const padananDraft = active ? await dataPadananDraft(location.id) : { draftId: null, belum: [], sudah: [] };
  const tglPendek = (d: Date | null) => (d ? formatTanggal(d, "d MMM yyyy") : null);
  const belumDipetakan = padananDraft.belum.map((b) => ({
    lineageKey: b.lineageKey,
    sebab: b.sebab,
    jalur: b.jalur,
    name: b.name,
    unit: b.unit,
    realisasi: b.realisasi,
    jumlahLaporan: b.jumlahLaporan,
    pertama: tglPendek(b.pertama),
    terakhir: tglPendek(b.terakhir),
    calon: b.calon.map((c) => ({
      nodeId: c.nodeId,
      label: `${c.jalur} ${c.name}${c.volume == null ? "" : ` – ${volFmt.format(c.volume)}${c.unit ? ` ${c.unit}` : ""}`}`,
    })),
  }));
  /*
   * Konfirmasi aktivasi menyebut juga laporan atas item draft lama yang kini
   * menunggu sebagai catatan di luar RAB (DECISIONS 755). Dipadankan di panel
   * catatan, jadi tidak masuk panel pemetaan.
   */
  const bolehTanpaPersetujuan = can(user.role, "rab.manage") && adalahAkar(user, parseAkar(env.SUPER_ADMIN_UTAMA));
  // Apa yang dilakukan "Terapkan sebagai koreksi" – hanya untuk yang boleh menekannya (DECISIONS 790).
  const koreksiDraft = draft && active && bolehTanpaPersetujuan ? await pratinjauKoreksiDraft(draft.id) : null;
  const konfirmasiAktivasi = [
    ...belumDipetakan,
    ...(active ? await catatanAsalDraftMenunggu(location.id) : []).map((c) => ({
      lineageKey: c.lineageKey,
      jalur: c.jalur,
      name: c.name,
      unit: c.unit,
      realisasi: c.realisasi,
      catatan: true,
      sebab: c.sebab,
    })),
  ];
  const dipasangkan = new Set(padananDraft.sudah.map((x) => x.lineageLama));

  /*
   * EMPAT MATA (DECISIONS 234). `null` bila belum ada RAB aktif — itu HPS awal,
   * bukan adendum: tidak ada kontrak berjalan yang digantikan, jadi tidak ada
   * yang perlu ditandatangani berdua.
   */
  const persetujuan = active
    ? await (async () => {
        const r = await ringkasPersetujuan(draft.id);
        return {
          lengkap: r.lengkap,
          kurang: r.kurang,
          berlaku: r.berlaku.map((v) => ({
            nama: v.nama,
            peran: ROLE_LABEL[v.role],
            waktu: formatTanggal(v.approvedAt, "d MMM yyyy HH.mm"),
          })),
          gugur: r.gugur.map((v) => ({ nama: v.nama, peran: ROLE_LABEL[v.role] })),
          // Permintaan WA ke Program Director yang belum dibalas (DECISIONS 714).
          menungguWa: (await permintaanWaMenunggu(draft.id)).map((w) => ({
            nama: w.nama,
            waktu: formatTanggal(w.dikirimAt, "d MMM yyyy HH.mm"),
          })),
          bolehTtd: bolehMenyetujui(user.role),
          sudahTtd: r.berlaku.some((v) => v.userId === user.id),
        };
      })()
    : null;
  const delta = active ? draft.totalValue - active.totalValue : draft.totalValue;

  // ── Peringatan nilai (informasi, bukan penghalang — MARLIN mencatat kenyataan) ──
  const peringatan: string[] = [];
  /*
   * Batas 10% Perpres 16/2018 Pasal 54 mengukur KENAIKAN NILAI KONTRAK (nilai
   * akhir vs nilai awal) — BUKAN jumlah kotor pekerjaan tambah (DECISIONS 233),
   * dan dasarnya NILAI KONTRAK, bukan RAB revisi pertama yang bisa berupa HPS
   * (penegasan user 2026-09-01: "10% ini terhadap apa? kontrak kan?").
   *
   * Aturannya tinggal di `lib/rab/batas-adendum.ts` — halaman ini tidak boleh
   * memuat rumus angka (aturan #7 CLAUDE.md), dan versi lama yang menaruhnya di
   * sini membuat ujinya menguji salinan rumus, bukan rumusnya.
   */
  if (diff) {
    const batasAdendum = nilaiAdendum({
      nilaiKontrak: contract?.contractValue ?? null,
      rabAktifPaket: rabAktifPaket.map((l) => ({
        locationId: l.id,
        totalPraPpn: l.rabRevisions[0]?.totalValue ?? null,
      })),
      locationIdDraft: location.id,
      totalDraftPraPpn: draft.totalValue,
      totalTambahPraPpn: diff.totalTambah,
      nilaiRabAwalPraPpn: revisiAwal?.totalValue ?? null,
      ppnPercent,
    });
    if (batasAdendum) {
      const dasarKata =
        batasAdendum.dasar === "kontrak"
          ? "nilai kontrak"
          : `RAB revisi #${revisiAwal?.revisionNo ?? 1} lokasi ini (kontrak belum tercatat, jadi ini BUKAN nilai kontrak)`;
      // Lokasi paket yang belum punya RAB aktif membuat nilai akhir lebih
      // rendah dari kenyataan. Disebut, bukan disembunyikan di balik "aman".
      const catatanLokasi =
        batasAdendum.lokasiTanpaRabAktif > 0
          ? ` Catatan: ${batasAdendum.lokasiTanpaRabAktif} lokasi lain di paket ini belum punya RAB aktif, jadi angka di atas belum lengkap.`
          : "";
      if (batasAdendum.sinyal === "lewat-batas") {
        peringatan.push(
          `Nilai kontrak naik ${fmtDelta(batasAdendum.kenaikanKumulatif)} bila draft ini diaktifkan ` +
            `(lokasi ini ${fmtDelta(batasAdendum.kenaikanDraft)}, lokasi lain di paket yang sama ${fmtDelta(batasAdendum.kenaikanLokasiLain)}) – ` +
            `melebihi 10% ${dasarKata} (Rp ${rupiah.format(batasAdendum.nilaiAwal)}; batas Rp ${rupiah.format(batasAdendum.batas)}). ` +
            `Plafon 10% berlaku untuk SELURUH kontrak, bukan per lokasi. ` +
            `Perpres 16/2018 Pasal 54 membatasi kenaikan nilai kontrak 10%. Pastikan dasar hukumnya kuat sebelum aktivasi.${catatanLokasi}`,
        );
      } else if (batasAdendum.sinyal === "geser-lingkup") {
        /*
         * Nilai total aman, tapi isinya berpindah banyak. Ini BUKAN pelanggaran
         * batas 10% — tetapi tukar-menukar sebesar ini mengubah lingkup yang
         * disepakati, jadi tetap disebut, dengan nama yang benar. Peringatan
         * yang menyala pada keadaan yang sah adalah cara tercepat membuat semua
         * peringatan diabaikan, termasuk yang benar (DECISIONS 233).
         */
        peringatan.push(
          `Nilai kontrak hampir tidak berubah (${fmtDelta(delta)}), tetapi lingkupnya banyak bergeser: ` +
            `pekerjaan tambah ${fmtDelta(diff.totalTambah)} dan pekerjaan kurang ${fmtDelta(diff.totalKurang)}. ` +
            `Ini bukan pelanggaran batas 10% Perpres 16/2018 (yang dibatasi kenaikan NILAI kontrak), ` +
            `tetapi perubahan lingkup sebesar ini perlu dasar tertulis di dokumen adendum.${catatanLokasi}`,
        );
      } else if (batasAdendum.dasar === "kontrak" && batasAdendum.kenaikanLokasiLain !== 0n) {
        /*
         * Bukan peringatan bahaya, tapi angka yang tidak terlihat di layar mana
         * pun: berapa plafon kontrak yang sudah dipakai lokasi LAIN. Tanpa ini
         * orang menghitung 10% dari RAB lokasinya sendiri dan mengira masih
         * lapang, padahal jatah kontraknya sudah hampir habis.
         */
        peringatan.push(
          `Lokasi lain di paket ini sudah memakai ${fmtDelta(batasAdendum.kenaikanLokasiLain)} dari plafon adendum. ` +
            `Setelah draft ini, kenaikan kontrak menjadi ${fmtDelta(batasAdendum.kenaikanKumulatif)} dari batas ` +
            `Rp ${rupiah.format(batasAdendum.batas)} – sisa Rp ${rupiah.format(batasAdendum.sisaPlafon)}.${catatanLokasi}`,
        );
      }
    }
  }
  // Harga satuan item KONTRAK LAMA yang bergeser (DECISIONS 213). Adendum
  // mengubah VOLUME; harga yang sudah disepakati tidak boleh ikut bergerak,
  // karena nilai kontrak berubah tanpa ada pekerjaan yang bertambah. Editor
  // draft memang mengunci harga item lama — peringatan ini menangkap jalur
  // lain, terutama draft yang diisi lewat impor Excel.
  // Pasangan dari pemetaan di halaman ini (DECISIONS 754) memang pekerjaan
  // lain yang mewarisi kunci item lama – harganya berbeda bukan pergeseran.
  const hargaBergeser = diff?.diubah.filter((r) => r.hargaBergeser && !dipasangkan.has(r.lineageKey)) ?? [];
  if (hargaBergeser.length > 0) {
    const contoh = hargaBergeser
      .slice(0, 5)
      .map(
        (r) =>
          `${r.code} ${r.name} (${r.hargaSatuanLama != null ? rupiah.format(r.hargaSatuanLama) : "–"} → ${
            r.hargaSatuan != null ? rupiah.format(r.hargaSatuan) : "–"
          })`,
      );
    peringatan.push(
      `Harga satuan ${hargaBergeser.length} item KONTRAK LAMA bergeser di draft ini: ` +
        `${contoh.join("; ")}${hargaBergeser.length > contoh.length ? `; +${hargaBergeser.length - contoh.length} lainnya` : ""}. ` +
        `Adendum seharusnya hanya mengubah volume. Harga item yang sudah ada di kontrak tetap. ` +
        `Pastikan pergeseran ini memang ada dasarnya sebelum aktivasi.`,
    );
  }
  if (diff && draft.amendment) {
    const deltaInclPpn = withPpn(diff.delta, ppnPercent);
    if (deltaInclPpn !== draft.amendment.valueDelta) {
      peringatan.push(
        `Δ RAB draft termasuk PPN ${ppnPercent}% = ${fmtDelta(deltaInclPpn)}, sedangkan CCO ` +
          `${draft.amendment.ccoNumber} tercatat ${fmtDelta(draft.amendment.valueDelta)}. ` +
          `Samakan dulu (edit draft atau betulkan CCO di halaman Kontrak) supaya nilai kontrak berjalan cocok.`,
      );
    }
  }

  /*
   * BACKUP VOLUME DRAFT (DECISIONS baru 2026-10-07). Item yang volumenya
   * berubah atau baru tidak bisa memakai backup revisi lama. Disebut di sini,
   * sebelum aktivasi, supaya backup-nya diisi selagi draft – tidak menghalangi.
   */
  const backupDraft = (await sumberBackupRevisi(draft.id)).ringkas;

  const ringkasan = diff
    ? `${diff.ditambah.length} item baru · ${diff.dihapus.length} dihapus · ${diff.diubah.length} diubah · Δ ${fmtDelta(diff.delta)} (pra-PPN)`
    : `Total Rp ${rupiah.format(draft.totalValue)}`;

  return (
    <div className="space-y-4">
      {/* Impor Excel LANGSUNG ke draft ini. Sebelumnya satu-satunya jalur impor
          selalu mengaktifkan revisi, jadi adendum yang masih diajukan terpaksa
          diperlakukan seolah sudah sah (DECISIONS 209). */}
      <Card>
        <CardHeader
          title="Isi draft dari file Excel"
          subtitle="Ganti seluruh isi draft dengan file adendum. RAB aktif, progres, kurva-S, dan keuangan tidak ikut berubah."
          action={
            <ButtonLink
              href={`/lokasi/${slug}/rab/adendum/template`}
              variant="secondary"
              size="sm"
              unduhan
              labelSibuk="Menyiapkan template…"
            >
              <Download aria-hidden className="size-3.5" />
              Unduh template adendum
            </ButtonLink>
          }
        />
        <CardBody>
          {/* Template kerja: RAB aktif + kolom VOLUME ADENDUM siap isi
              (DECISIONS 216). Diunggah balik lewat form yang sama — sistem
              mengenalinya dari penanda di berkasnya. */}
          <p className="mb-3 rounded-md border border-border bg-surface-muted px-3 py-2 text-[13px] text-ink-muted">
            Belum punya file adendum? <strong className="text-ink">Unduh template</strong> di atas.
            Isinya RAB aktif dengan kolom <strong className="text-ink">VOLUME ADENDUM</strong> yang
            tinggal diisi, lalu unggah kembali di sini. Harga satuan item kontrak lama tetap, dan item
            baru disisipkan di dalam kategorinya. Volume 0 berarti volumenya nol,{" "}
            <strong className="text-ink">bukan</strong> item dihapus. Untuk menghapus item, tulis{" "}
            <code className="rounded bg-surface-inset px-1">HAPUS</code> di kolom Keterangan.
          </p>
          {/* adaAktif WAJIB diisi. Halaman ini hanya dirender ketika lokasi punya
              RAB aktif (draft adendum disalin darinya), tapi ImportForm tidak
              bisa menebak itu: bawaannya false, dan itu MENGUNCI pilihan "Isi
              DRAFT adendum" sambil memasang alasan "Belum ada RAB aktif" yang
              justru terbalik di halaman ini. */}
          {/* Panel pilihan profil kurva-S tidak pernah muncul di sini: ia hanya
              lahir dari impor HPS AWAL, dan halaman ini selalu punya RAB aktif.
              `totalWeeks` karena itu tidak perlu dibawa. */}
          <ImportForm locationId={location.id} slug={location.slug} adaAktif modeAwal="draft" />
        </CardBody>
      </Card>

      {/* Tepat di bawah impor: begitu berkas adendum masuk, catatan lapangan
          yang menunggu langsung diberi saran item dari draft barunya. */}
      {panelLuarRab}

      <PanelPadananDraft
        slug={slug}
        revisionId={draft.id}
        belum={belumDipetakan}
        sudah={padananDraft.sudah.map((x) => ({
          nodeId: x.nodeId,
          jalur: x.jalur,
          name: x.name,
          namaLama: x.namaLama,
          unit: x.unit,
          volume: x.volume,
          realisasi: x.realisasi,
        }))}
      />

      <Card>
        <CardHeader
          title={`Draft adendum – revisi #${draft.revisionNo}`}
          subtitle={
            (draft.amendment ? `Terkait CCO ${draft.amendment.ccoNumber} · ` : "") +
            (draft.note ??
              "Harga satuan item lama terkunci. Volume tidak boleh di bawah realisasi. Item yang sudah ada realisasinya tidak bisa dihapus.")
          }
          action={
            <div className="flex flex-wrap items-center gap-2">
              {/* Dokumen pengajuan CCO format KKP (DECISIONS 236). Butuh RAB
                  aktif DAN draft sekaligus — MC-0 vs CCO-01 — jadi tombolnya
                  hanya masuk akal di kartu draft ini. */}
              <ButtonLink
                href={`/lokasi/${slug}/rab/adendum/cco`}
                variant="secondary"
                size="sm"
                unduhan
                labelSibuk="Menyiapkan CCO…"
              >
                <FileSpreadsheet aria-hidden className="size-3.5" />
                Unduh CCO (format KKP)
              </ButtonLink>
              {/* Berkas Excel yang mengisi draft ini (DECISIONS 816). Route
                  dokumen memeriksa hak lalu mengalirkan berkasnya dengan nama
                  aslinya; gagal (mis. penyimpanan belum diatur) disebut di tombol. */}
              {berkasDraft ? (
                <ButtonLink
                  href={`/api/documents/${berkasDraft.id}`}
                  variant="secondary"
                  size="sm"
                  unduhan
                  labelSibuk="Menyiapkan berkas…"
                  title={berkasDraft.fileName}
                >
                  <Download aria-hidden className="size-3.5" />
                  Unduh berkas impor
                </ButtonLink>
              ) : null}
              <ButtonLink href={`/lokasi/${slug}/rab`} variant="ghost" size="sm">
                <ArrowLeft aria-hidden className="size-3.5" />
                Kembali ke RAB
              </ButtonLink>
            </div>
          }
        />
        <CardBody className="space-y-4">
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-lg bg-surface-inset/60 px-4 py-3 text-sm">
            {active ? (
              <span className="text-ink-muted">
                Nilai lama{" "}
                <span className="font-semibold text-ink tabular-nums">Rp {rupiah.format(active.totalValue)}</span>
              </span>
            ) : null}
            <span className="text-ink-muted">
              Nilai baru{" "}
              <span className="font-semibold text-ink tabular-nums">Rp {rupiah.format(draft.totalValue)}</span>
            </span>
            <span className={delta >= 0n ? "font-semibold text-success" : "font-semibold text-danger"}>
              {fmtDelta(delta)}
            </span>
            {diff ? (
              <span className="text-[12px] text-ink-muted">
                tambah {fmtDelta(diff.totalTambah)} · kurang {fmtDelta(diff.totalKurang)}
              </span>
            ) : null}
          </div>
          {peringatan.map((p) => (
            <Banner key={p} tone="warning" title={p} />
          ))}
          {backupDraft.belum > 0 ? (
            <Banner
              tone="warning"
              title={`${backupDraft.belum} item di draft ini belum punya backup volume`}
              description={
                <span className="flex flex-wrap items-center gap-2">
                  <span>
                    {backupDraft.volumeBerubah > 0 ? `${backupDraft.volumeBerubah} volumenya berubah, ` : ""}
                    {backupDraft.baru > 0 ? `${backupDraft.baru} item baru, ` : ""}
                    sisanya memang belum punya backup sejak revisi sebelumnya. Backup lama tidak berlaku untuk volume
                    yang berubah. Isi backup-nya di sini, atau impor berkas adendum yang volumenya berumus ke sheet
                    backup.
                  </span>
                  <ButtonLink href={`/lokasi/${slug}/rab/backup-analisa?rev=${draft.id}`} variant="secondary" size="sm">
                    Lihat dan isi backup
                  </ButtonLink>
                </span>
              }
            />
          ) : null}
          <AdendumEditor slug={slug} revisionId={draft.id} nodes={nodes} />
          <DraftControls
            revisionId={draft.id}
            revisionNo={draft.revisionNo}
            ringkasan={ringkasan}
            adaPeringatan={peringatan.length > 0}
            persetujuan={persetujuan}
            bolehTanpaPersetujuan={bolehTanpaPersetujuan}
            belumDipetakan={konfirmasiAktivasi}
            pratinjauKoreksi={
              koreksiDraft
                ? { pindah: koreksiDraft.pindah, kunciPindah: koreksiDraft.kunciPindah, terhalang: koreksiDraft.terhalang }
                : null
            }
          />
        </CardBody>
      </Card>

      {diff ? <DiffCard diff={diff} judul={`Perubahan revisi #${active!.revisionNo} → draft #${draft.revisionNo}`} /> : null}
    </div>
  );
}

/** Ringkasan perubahan vs revisi aktif — item terhapus TETAP terlihat di sini. */
