// btc-race-24h-20261130-0200 — bot trading cbBTC/USDC, 1-minute bars.
//
// Strategi: "slow regime momentum" (long only, satu posisi).
//
//   * Masuk long dengan seluruh kas ketika TIGA syarat terpenuhi:
//       (1) harga penutupan di atas SMA 240 bar (rezim 4 jam naik), dan
//       (2) return 120 bar (2 jam) di atas +80 bps — tren multi-jam yang nyata, dan
//       (3) bar terakhir tidak jatuh lebih dari 50 bps — jangan kejar reli yang
//           bar terakhirnya sudah berbalik tajam.
//   * Keluar (jual seluruh posisi) ketika return 120 bar jatuh di bawah -40 bps,
//     atau ketika harga jatuh 150 bps di bawah penutupan saat entry (stop-loss keras).
//   * Setelah keluar, jeda 30 bar sebelum boleh masuk lagi (anti-whipsaw).
//
// Kenapa lambat: pada data dev window, return 1 menit hampir tanpa autokorelasi
// dan sinyal cepat (EMA 8/21, RSI, Bollinger, breakout 30-60 bar) semuanya kalah
// bersih karena tiap round trip membayar ~26-40 bps biaya (fee 4 bps + slippage
// 2 bps + price impact) sementara noise 1 menit ~7 bps. Yang menghasilkan uang
// hanyalah tren multi-jam: dev window punya satu reli +2,9% (jam 13-16) dan satu
// reli +1,2% (jam 20) di antara jam-jam sideways dan dua penurunan besar.
// Filter lambat ini duduk diam saat sideways, lalu menunggangi reli besar.
//
// Deterministik: murni fungsi dari bar yang diterima — tanpa jam dinding,
// tanpa Math.random, tanpa environment. Semua hitung indikator memakai float
// dengan urutan operasi yang sama di setiap run.
//
// Protokol: agent-fun/bars-replay/v1 via shim vendor/makefun-bars.ts.
// Harga dalam USDC (close mentah / 1e5 karena price_scale = 5).

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const PRICE_SCALE = 1e5; // price_scale CBBTC = 5

// --- parameter strategi (dipilih di tengah plateau hasil backtest dev) ---
const SLOW_BARS = 240; // jendela SMA rezim (4 jam)
const RET_BARS = 120; // jendela return momentum (2 jam)
const ENTER_BPS = 80; // return 120 bar harus di atas ini untuk masuk
const EXIT_BPS = -40; // return 120 bar di bawah ini untuk keluar
const STOP_BPS = 150; // stop-loss keras dari penutupan saat entry
const COOLDOWN_BARS = 30; // jeda bar setelah keluar sebelum boleh masuk lagi
const LAST_BAR_MIN_BPS = -50; // entry batal bila bar terakhir jatuh lebih dari ini:
// reli 2 jam yang bar terakhirnya sudah berbalik tajam bukan titik masuk yang baik.
const MAX_SLIPPAGE_BPS = 200; // batas dari penutupan terakhir (gap 1 menit max 26 bps di dev)

// --- state ---
const closes: number[] = [];
let slowSum = 0; // jumlah rolling dari SLOW_BARS penutupan terakhir
let awaitingBuy = false; // buy terkirim di batch lalu, fill belum terkonfirmasi
let awaitingSell = false; // sell terkirim di batch lalu, fill belum terkonfirmasi
let entryClose = 0; // penutupan pada bar saat buy diputuskan
let coolUntilSeq = -1; // seq paling awal untuk buy berikutnya

function slowSma(): number | null {
  if (closes.length < SLOW_BARS) return null;
  return slowSum / SLOW_BARS;
}

function retOver(n: number): number | null {
  const len = closes.length;
  if (len <= n) return null;
  return closes[len - 1] / closes[len - 1 - n] - 1;
}

function lastBarRet(): number | null {
  const len = closes.length;
  if (len < 2) return null;
  return closes[len - 1] / closes[len - 2] - 1;
}

await runBars({
  onBatch(state: BarsState, batch: Batch) {
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];
    const close = Number(bar.c) / PRICE_SCALE;
    closes.push(close);
    slowSum += close;
    if (closes.length > SLOW_BARS) slowSum -= closes[closes.length - 1 - SLOW_BARS];

    const heldQty = state.positions.get(SYMBOL)?.qty ?? 0n;
    const holding = heldQty > 0n;

    // Rekonsiliasi order yang diputuskan di batch sebelumnya: fill-nya
    // sudah dilaporkan di batch ini (latency 1 bar).
    if (awaitingBuy) {
      awaitingBuy = false;
      if (!holding) entryClose = 0; // buy ditolak -> batalkan rencana entry
    }
    if (awaitingSell) {
      awaitingSell = false;
      if (!holding) coolUntilSeq = state.seq + COOLDOWN_BARS;
    }

    if (state.warmingUp) return [];

    // --- keluar: sedang pegang posisi ---
    if (holding && !awaitingBuy) {
      const r = retOver(RET_BARS);
      const stopHit = entryClose > 0 && close < entryClose * (1 - STOP_BPS / 10000);
      const momentumGone = r !== null && r < EXIT_BPS / 10000;
      if (stopHit || momentumGone) {
        awaitingSell = true;
        return [{ side: 'sell', symbol: SYMBOL, qty: heldQty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }

    // --- masuk: flat, tidak ada order tertunda ---
    if (!holding && !awaitingBuy && !awaitingSell) {
      if (state.seq < coolUntilSeq) return [];
      const sma = slowSma();
      const r = retOver(RET_BARS);
      const last = lastBarRet();
      if (sma === null || r === null || last === null) return [];
      if (close > sma && r > ENTER_BPS / 10000 && last > LAST_BAR_MIN_BPS / 10000) {
        if (state.cash < 1000000n) return []; // di bawah min notional 1 USDC
        awaitingBuy = true;
        entryClose = close;
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: state.cash, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
    }
    return [];
  },
});
