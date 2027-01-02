import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { getWahaWebhookSecret, recordWahaHit } from "@/lib/waha/config";
import { ingestWaEvent } from "@/lib/waha/ingest";
import { antreJawaban, prosesAntrean } from "@/lib/waha/antrean";
import { isWaAckEvent, parseWaAck, parseWaEvent } from "@/lib/waha/ingest-parse";
import { terapkanAck } from "@/lib/waha/gateway";
import { HakAksesBelumTermuat, hakAksesTermuat, pastikanHakAkses } from "@/lib/hak-akses/muat";

export const dynamic = "force-dynamic";

/** Bandingkan rahasia secara timing-safe (tahan panjang beda). */
function secretMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Webhook inbound WAHA — WAHA mem-POST event pesan ke sini. Auth: secret via
 * query `?token=` ATAU header `X-Webhook-Secret` (dibandingkan timing-safe
 * dengan `waha.webhook_secret` di Sistem). Hanya pesan dari grup tertaut paket
 * yang disimpan (lihat ingestWaEvent). DECISIONS 119.
 */
/**
 * GET (mis. dibuka di browser) — balas ramah, BUKAN error. Endpoint ini hanya
 * memproses POST dari WAHA; tidak membocorkan apa pun & tidak mengecek token.
 */
export function GET() {
  return NextResponse.json({
    ok: true,
    service: "marlin-waha-webhook",
    message: "Endpoint webhook WAHA aktif. Hanya menerima POST dari WAHA (GET ini hanya info).",
  });
}

export async function POST(req: Request) {
  // Pesan WA memeriksa hak pengirimnya dengan `can()` tanpa sesi (DECISIONS 793).
  await pastikanHakAkses();
  // Belum pernah termuat: jangan periksa hak pengirim dengan hak bawaan.
  // 503 supaya WAHA boleh mengirim ulang (DECISIONS 831).
  if (!hakAksesTermuat()) {
    return NextResponse.json({ ok: false, error: new HakAksesBelumTermuat().message }, { status: 503 });
  }
  const expected = await getWahaWebhookSecret();
  const url = new URL(req.url);
  const provided = url.searchParams.get("token") ?? req.headers.get("x-webhook-secret");
  const tokenOk = !!expected && secretMatches(provided, expected);

  let body: unknown = null;
  try {
    body = await req.json();
  } catch {
    /* body bukan JSON — tetap dicatat di log hit */
  }
  const event =
    body && typeof (body as { event?: unknown }).event === "string"
      ? (body as { event: string }).event
      : "(tanpa event)";

  let status = 200;
  let outcome = "";
  let chatId: string | null = null;

  if (!expected) {
    status = 503;
    outcome = "secret webhook belum diatur di Sistem";
  } else if (!tokenOk) {
    status = 401;
    outcome = "token tidak valid (URL webhook di WAHA tidak cocok dengan secret)";
  } else if (body === null) {
    status = 400;
    outcome = "body bukan JSON";
  } else if (isWaAckEvent(body)) {
    /*
     * TANDA TERIMA — jalur tersendiri, dan sengaja SEBELUM ingest
     * (DECISIONS 374).
     *
     * `message.ack` mengabarkan sesuatu yang sudah KELUAR, bukan sesuatu yang
     * masuk. Kalau ia dilewatkan ke jalur pesan, ia akan diarsipkan sebagai
     * pesan lalu diantrekan sebagai pertanyaan — MARLIN mencoba menjawab tanda
     * terimanya sendiri.
     */
    try {
      const a = parseWaAck(body);
      chatId = a?.chatId ?? null;
      if (!a) {
        outcome = "ack: payload tidak terbaca";
      } else {
        const r = await terapkanAck(a.waMessageId, a.ack);
        outcome = r.cocok
          ? r.berubah
            ? `ack: ${r.dari} → ${r.ke}`
            : `ack: tidak mengubah apa pun (status ${r.dari})`
          : `ack: ${r.alasan}`;
      }
    } catch (err) {
      console.error("[waha/webhook] gagal memproses ack:", err);
      outcome = "ack: gagal diproses (lihat log)";
    }
  } else {
    /*
     * VERIFIKASI NOMOR — sebelum ingest, dan yang tertangani BERHENTI di sini.
     *
     * Dulu pemeriksaan ini berada SESUDAH ingest dan hanya menahan jalur
     * tanya-jawab. Akibatnya frasa verifikasi tetap diarsipkan sebagai pesan
     * lapangan lebih dulu — dan ketika barisnya tak ketemu, ia diteruskan ke AI
     * yang menjawabnya sebagai "catatan lapangan" (dilihat user 2026-09-14).
     *
     * Frasa berawalan MARLIN- bukan laporan dan bukan pertanyaan. Ia tidak
     * perlu diarsipkan, tidak perlu ditebak, dan tidak boleh menyentuh satu pun
     * jalur di bawah. DECISIONS 570.
     */
    let sudahDiverifikasi = false;
    try {
      const p = parseWaEvent(body);
      if (p) {
        const { tanganiPesanVerifikasi } = await import("@/lib/waha/verifikasi");
        const v = await tanganiPesanVerifikasi(p);
        if (v.ditangani) {
          sudahDiverifikasi = true;
          chatId = p.chatId;
          outcome = `verifikasi WA: ${v.hasil}`;
        }
      }
    } catch (err) {
      console.error("[waha/webhook] verifikasi nomor gagal:", err);
      outcome = "verifikasi WA: gagal (lihat log)";
    }

    try {
      if (!sudahDiverifikasi) {
        const result = await ingestWaEvent(body);
        chatId = result.chatId ?? null;
        outcome += result.stored ? "tersimpan ✓" : `diabaikan – ${result.reason}`;
      }

      /**
       * Tanya-jawab bebas (DECISIONS 339) — DIANTREKAN, tidak dijalankan di
       * sini (DECISIONS 372).
       *
       * Sebelumnya webhook menunggu identitas, guard, provider AI, query data,
       * DAN pengiriman WAHA sebelum mengembalikan 200. Dua panggilan jaringan
       * ke pihak lain ada di dalam rantai itu, dan keduanya bisa lambat tanpa
       * batas — webhook timeout, WAHA me-retry, lalu event yang sama memicu AI
       * dan balasan untuk KEDUA kalinya.
       *
       * Ingest tetap terpisah dari antrean, dan tetap sengaja: ingest hanya
       * menyimpan pesan grup tertaut paket, sedangkan tanya-jawab juga melayani
       * chat pribadi yang memang tidak pernah diarsipkan.
       *
       * Kegagalan di sini TIDAK boleh menggagalkan ingest yang sudah berhasil.
       */
      try {
        const antre = sudahDiverifikasi
          ? ({ antre: false, baru: false, alasan: "pesan verifikasi nomor" } as const)
          : await antreJawaban(body);
        /*
         * SELALU dicatat, termasuk saat TIDAK diantrekan (DECISIONS 345).
         *
         * Jalur yang diam — payload tak terbaca, pesan dari kita sendiri, event
         * yang sudah pernah masuk — adalah jalur yang paling sering perlu
         * didiagnosis, dan dulu tidak meninggalkan jejak apa pun.
         */
        outcome += antre.antre
          ? ` · tanya: ${antre.baru ? "diantrekan" : "sudah pernah diantrekan (idempoten)"}`
          : ` · tanya: tidak diantrekan – ${antre.alasan}`;

        /*
         * Diproses TANPA ditunggu — 200 tidak boleh menunggu provider AI.
         *
         * Ini jalur cepat, bukan jaminan. Jaminannya ada di cron
         * `/api/cron/waha`: kalau proses ini mati di tengah jalan, pekerjaannya
         * tetap `antre` di basis data dan diambil putaran berikutnya. Karena
         * itu kegagalannya cukup dicatat ke log, bukan diteruskan ke WAHA —
         * memberi tahu WAHA berarti mengundang retry untuk pekerjaan yang
         * sudah tersimpan dengan aman.
         */
        if (antre.antre && antre.baru) {
          void prosesAntrean(3).catch((err) =>
            console.error("[waha/webhook] pemrosesan latar gagal:", err),
          );
        }
      } catch (err) {
        console.error("[waha/webhook] gagal mengantrekan pertanyaan:", err);
        outcome += " · tanya: gagal mengantrekan (lihat log)";
      }
    } catch (err) {
      console.error("[waha/webhook] gagal ingest:", err);
      status = 500;
      outcome = "error saat memproses";
    }
  }

  // Catat SETIAP hit (untuk diagnosa di Sistem). Kegagalan pencatatan tak
  // boleh menggagalkan respons ke WAHA.
  try {
    await recordWahaHit({ tokenOk, event, chatId, outcome });
  } catch (err) {
    console.error("[waha/webhook] gagal catat hit:", err);
  }

  // 200 untuk hit terautentikasi (walau diabaikan) supaya WAHA tak retry; selain
  // itu kembalikan status error yang sesuai.
  return NextResponse.json({ ok: status === 200, outcome }, { status });
}
