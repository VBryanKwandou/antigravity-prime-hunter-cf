CREATE TABLE IF NOT EXISTS migration_baseline (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  source_url TEXT NOT NULL,
  baseline_found INTEGER NOT NULL,
  baseline_tested INTEGER NOT NULL,
  baseline_runs INTEGER NOT NULL,
  first_run TEXT NOT NULL,
  last_vercel_run TEXT NOT NULL,
  migrated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS hunt_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  cf_found INTEGER NOT NULL DEFAULT 0,
  cf_tested INTEGER NOT NULL DEFAULT 0,
  cf_runs INTEGER NOT NULL DEFAULT 0,
  last_run TEXT,
  last_run_found INTEGER NOT NULL DEFAULT 0,
  last_run_tested INTEGER NOT NULL DEFAULT 0,
  mersenne_exp INTEGER NOT NULL DEFAULT 136279843,
  mersenne_tf_k TEXT NOT NULL DEFAULT '1',
  mersenne_tf_tested INTEGER NOT NULL DEFAULT 0,
  mersenne_tf_eliminated INTEGER NOT NULL DEFAULT 0,
  mersenne_survivors INTEGER NOT NULL DEFAULT 0,
  proth_n INTEGER NOT NULL DEFAULT 3200000,
  proth_k INTEGER NOT NULL DEFAULT 3,
  proth_sieve_tested INTEGER NOT NULL DEFAULT 0,
  proth_sieve_eliminated INTEGER NOT NULL DEFAULT 0,
  proth_survivors INTEGER NOT NULL DEFAULT 0,
  proth_proven_count INTEGER NOT NULL DEFAULT 0,
  bpsw_state_json TEXT,
  proth_prover_state_json TEXT
);

CREATE TABLE IF NOT EXISTS primes_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL DEFAULT 'bpsw-1024',
  expression TEXT,
  bits INTEGER NOT NULL,
  digits INTEGER NOT NULL,
  full_decimal TEXT NOT NULL,
  full_hex TEXT NOT NULL,
  proof_method TEXT NOT NULL,
  proof_witness TEXT,
  runner TEXT NOT NULL,
  found_at TEXT NOT NULL,
  t5k_eligible INTEGER NOT NULL DEFAULT 0,
  submitted_status TEXT NOT NULL DEFAULT 'not-record-size'
);

CREATE INDEX IF NOT EXISTS idx_primes_found_at ON primes_ledger(found_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_primes_t5k ON primes_ledger(t5k_eligible DESC, digits DESC);

CREATE TABLE IF NOT EXISTS record_candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  track TEXT NOT NULL CHECK (track IN ('mersenne-tf', 'proth-top5000')),
  expression TEXT NOT NULL UNIQUE,
  param_k TEXT NOT NULL,
  param_n INTEGER NOT NULL,
  est_digits INTEGER NOT NULL,
  sieve_depth TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'eliminated', 'claimed', 'proven_prime', 'composite')),
  eliminating_factor TEXT,
  proof_witness TEXT,
  claimed_by TEXT,
  claimed_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_budget (
  day_utc TEXT PRIMARY KEY,
  worker_requests INTEGER NOT NULL DEFAULT 0,
  cron_runs INTEGER NOT NULL DEFAULT 0,
  d1_writes INTEGER NOT NULL DEFAULT 0,
  sieve_ops INTEGER NOT NULL DEFAULT 0,
  bpsw_ops INTEGER NOT NULL DEFAULT 0,
  budget_capped INTEGER NOT NULL DEFAULT 0
);
