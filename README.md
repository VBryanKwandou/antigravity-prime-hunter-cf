# Antigravity Prime Hunter — 100% Cloud 4-Track System

Zero 24/7 local PC required. All 4 hunting tracks run continuously on free cloud tiers:

- **Cloudflare Workers Free + D1 (`<= 10%` quota):** `https://antigravity-prime-hunter.atlasquant-edge.workers.dev`
  - **Track A (`mersenne-tf`):** Trial factoring sieve for Mersenne world-record candidates ($2^p - 1$, $p > 136{,}279{,}841$, $> 41\text{M}$ digits).
  - **Track B (`proth-top5000`):** Pre-sieve for Proth candidates ($k \cdot 2^n + 1$, $n \ge 3{,}200{,}000$, $\ge 963{,}296$ digits — above the `t5k.org` Top-5000 ~957,000-digit threshold) using the first 160 odd primes.
  - **Track C (`bpsw-1024`):** Chunked resumable 1024-bit BPSW continuation of the migrated Vercel ledger.
  - **Track D (`proth-cf-proven`):** Chunked resumable deterministic Proth's Theorem prover (2048-bit / ~617 digits) running 100% autonomously on Cloudflare Free.
- **Vercel Static Frontend (`0%` compute / no crons):** `https://antigravity-prime-hunter-cf.vercel.app`
- **GitHub Actions Cloud Prover (`.github/workflows/cloud-prover.yml`):** Every 6 hours runs official `PRST v14.0` (Linux x64 GWNUM FFT) on queued Track B Proth Top-5000 survivors and submits verified proofs back to Cloudflare D1.
- **Google Colab Free Notebook (`colab/prime_hunter_colab.ipynb`):** Optional burst proving from any browser or phone.

## Free Tier Budget Guardrails (Cloudflare)

| Resource | Free Limit | Hard Cap | Baseline Cron Usage (`*/2 * * * *`) |
|---|---|---|---|
| Worker Requests | 100,000 / day | 8,000 / day (8.0%) | 720 / day (0.72%) |
| D1 Row Writes | 100,000 / day | 4,800 / day (4.8%) | ~3,600 / day (3.60%) |
| KV Writes | 1,000 / day | 0 / day | 0 / day (0%) |
| CPU / invocation | 10 ms hard limit | Deterministic chunked loops | ~2.73 ms avg CPU (4 tracks) |

Public GET endpoints (`/`, `/api/ledger`, `/api/records`, `/api/budget`) use Edge Cache (`caches.default`, 30s–60s TTL) + `ETag` / `304`. Private endpoints (`/api/hunt/trigger`, `/api/work/claim`, `/api/work/submit`) require SHA-256 + `crypto.subtle.timingSafeEqual` Bearer auth.

## Local Verification

```bash
node --check src/math-engine.mjs
node --check src/dashboard-html.mjs
node --check src/worker.mjs
node --check native-runner/run-record-hunter.mjs
node test/math-engine.test.mjs
```

## Official Submission Steps

1. **Proth Top-5000 (`t5k.org`):** Register a prover account at `https://t5k.org/bios/`, choose proof-code (`PRST` / `LLR2` / `PFGW`), and submit `k*2^n+1` with full deterministic proof output (`prime.txt` / artifact log).
2. **Archivable Top-20 (`t5k.org`):** Submit special-form primes (Cullen, Woodall, Palindromic, Repunit, GFN) with complete proof logs to the corresponding category archive.
3. **Mersenne (`mersenne.org`):** Run official GIMPS clients (`PRPLL` / `GpuOwl` / `mprime`) connected to PrimeNet so Gerbicz proof certificates upload automatically, keep the machine online, and notify administrators on the Mersenne Forum.
