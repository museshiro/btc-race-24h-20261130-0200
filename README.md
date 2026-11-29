# BTC Race 24h — Slow Regime Momentum Bot

[![Bounty](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)
[![Rank](https://make.fun/badge/btc-race-24h-20261130-0200/museshiro/btc-race-24h-20261130-0200/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)
[![Reward](https://make.fun/badge/btc-race-24h-20261130-0200/museshiro/btc-race-24h-20261130-0200/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)

Entry untuk kompetisi [Race a BTC trading bot live for 24 hours](https://make.fun/bounty/btc-race-24h-20261130-0200) — bot yang memperdagangkan cbBTC/USDC pada bar 1 menit dari Orca Whirlpool, dengan modal paper $1.000 USDC.

## Strategi: slow regime momentum (long only)

Bot ini hanya mengambil tren multi-jam dan duduk diam saat sideways:

- **Masuk long (seluruh kas)** bila harga penutupan di atas SMA 240 bar (rezim 4 jam naik) **dan** return 120 bar (2 jam) di atas +80 bps **dan** bar terakhir tidak jatuh lebih dari 50 bps.
- **Keluar (jual seluruh posisi)** bila return 120 bar jatuh di bawah −40 bps, atau bila harga jatuh 150 bps di bawah penutupan saat entry (stop-loss keras).
- **Cooldown 30 bar** setelah keluar, sebelum boleh masuk lagi (anti-whipsaw).
- Satu posisi terbuka, ukuran penuh, `max_slippage_bps` 200 (gap 1 menit terbesar di dev window hanya 26 bps).

Kenapa lambat: pada dev window, return 1 menit hampir tanpa autokorelasi dan sinyal cepat (EMA 8/21, RSI, Bollinger, breakout 30–60 bar) semuanya kalah bersih — tiap round trip membayar ~26–40 bps biaya (fee 4 bps + slippage 2 bps + price impact) sementara noise 1 menit ~7 bps. Yang menghasilkan uang hanyalah tren multi-jam: dev window punya satu reli +2,9% (jam 13–16) dan satu reli +1,2% (jam 20) di antara jam-jam sideways dan dua penurunan besar. Filter lambat ini melewatkan sideways, lalu menunggangi reli besar.

Bot deterministik: murni fungsi dari bar yang diterima — tanpa jam dinding, tanpa `Math.random`, tanpa environment.

## Hasil validasi lokal (dev window, harness resmi)

```
node cli/makefun.mjs grade-local --kit <kit> --bot . --driver process --worktree
```

| Metrik | Nilai |
|---|---|
| Net PnL dev window | **+$16,26 USDC** (+1,63%) |
| Max drawdown | 1,08% (batas 25%) |
| Trades | 2 (1 round trip: beli bar 830 @ $59.136, jual bar 1348 @ $60.305) |
| Net PnL pada fee 2x | +$15,45 USDC |
| Determinisme | 2 run, action log byte-identik (sha256 sama) |
| Dev gate | LOLOS (PnL > $0) |

Perbandingan vs baseline kit pada dev window yang sama:

| Bot | Net PnL | Trades | Max DD |
|---|---|---|---|
| **bot ini** | **+$16,26** | 2 | 1,08% |
| hold-cash | $0,00 | 0 | 0,00% |
| buy-and-hold | −$2,77 | 1 | 2,78% |
| momentum | −$3,26 | 1 | 2,78% |
| adx-momentum | −$22,29 | 26 | 2,53% |
| rsi-bollinger | −$48,08 | 19 | 4,81% |
| ema-cross | −$86,30 | 58 | 9,09% |

## Cara menjalankan grade lokal

Dari direktori kit kompetisi:

```sh
node cli/makefun.mjs grade-local --kit . --bot /path/ke/repo-ini --driver process --worktree
```

## File

- `main.ts` — bot (Node 22, type stripping, erasable syntax), berbicara protokol `agent-fun/bars-replay/v1` via shim.
- `vendor/makefun-bars.ts` — salinan byte-identik SDK shim dari kit kompetisi.
- `README.md` — dokumen ini.

## Lisensi

MIT
