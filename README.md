# Antigravity Prime Hunter (Cloudflare Workers Free + D1)

Migrated 3-track prime hunting engine running on Cloudflare Workers Free with a hard daily budget cap keeping usage strictly below 10% of Free Tier quotas.

## Architecture

- **Track A (`mersenne-tf`)**: Trial factoring sieve for Mersenne world-record candidates ($2^p - 1$, $p \ge 136{,}279{,}843$). Checks $q = 2kp + 1$ with $q \equiv \pm 1 \pmod 8$ and small-prime filtering before computing $2^p \equiv 1 \pmod q$. Eliminates composite candidates with exact factors and queues survivors for free native GPU PRP (`PRPLL` / `GpuOwl`).
- **Track B (`proth-top5000`)**: Pre-sieve for Proth candidates ($k \cdot 2^n + 1$, $n \ge 3{,}200{,}000$, $\ge 963{,}296$ digits — above the `t5k.org` Top-5000 ~957,000-digit threshold) using the first 160 odd primes. Survivors are queued for deterministic Proth proving via free native `PRST` / `LLR2` / `PFGW64`.
- **Track C (`bpsw-1024`)**: Continues the migrated Vercel 1024-bit BPSW ledger using a 128-prime pre-sieve prior to Miller-Rabin base 2 and Strong Lucas (Selfridge Method A).

## Free Tier Budget Guardrails

| Resource | Free Limit | Hard Cap | Baseline Cron Usage (`*/2 * * * *`) |
|---|---|---|---|
| Worker Requests | 100,000 / day | 8,000 / day (8.0%) | 720 / day (0.72%) |
| D1 Row Writes | 100,000 / day | 4,800 / day (4.8%) | ~2,880–3,600 / day (<= 3.6%) |
| KV Writes | 1,000 / day | 0 / day | 0 / day (0%) |
| CPU / invocation | 10 ms hard limit | Deterministic bounded loops | ~1.96 ms avg CPU (benchmarked) |

Public GET endpoints (`/`, `/api/ledger`, `/api/records`, `/api/budget`) use Edge Cache (`caches.default`, 30s–60s TTL) + `ETag` / `304`.

## API Endpoints

- `GET /` — Live dashboard UI
- `GET /api/ledger` — Combined Vercel baseline + Cloudflare continuation ledger
- `GET /api/records` — Mersenne TF state, Proth Top-5000 state, proven records, eliminated factors, queued survivors
- `GET /api/budget` — Daily and projected monthly Cloudflare Free quota usage
- `POST /api/hunt/trigger` — Authenticated manual slice execution
- `GET /api/work/claim?track=proth-top5000|mersenne-tf&worker=<name>` — Authenticated survivor claim
- `POST /api/work/submit` — Authenticated proof submission (`proven_prime` / `composite`)

## Verification

```bash
node --check src/math-engine.mjs
node --check src/dashboard-html.mjs
node --check src/worker.mjs
node --check native-runner/run-record-hunter.mjs
node test/math-engine.test.mjs
```

## Native Runner (Free Provers)

Set `WORKER_SUBMIT_TOKEN` and `CF_WORKER_URL` in `.dev.vars` (gitignored), then run:

```bash
node native-runner/run-record-hunter.mjs --track proth-top5000 --worker pc-utama --once
```

If `prst`, `llr2`, `pfgw64`, `prpll`, or `mprime` is on `PATH`, the runner executes it directly, logs authentic proofs to `record-proofs.txt`, and posts verified discoveries back to `/api/work/submit`. Otherwise it generates the exact `.abc` input file and command instructions.

## Official Submission Steps

1. **Proth Top-5000 (`t5k.org`)**: Create a prover account at `https://t5k.org/bios/`, select the matching proof-code (`PRST` / `LLR2` / `PFGW`), submit the algebraic expression `k*2^n+1` and full deterministic proof output.
2. **Archivable Top-20 (`t5k.org`)**: Submit special-form primes (Cullen, Woodall, Palindromic, Repunit, GFN) with complete proof logs to the category archive.
3. **Mersenne (`mersenne.org`)**: Run official GIMPS software (`PRPLL` / `GpuOwl` / `mprime`) connected to PrimeNet so Gerbicz proof certificates upload automatically, keep the machine online, and notify administrators on the Mersenne Forum.
