import { renderDashboardHtml } from './dashboard-html.mjs';
import {
  DEFAULT_CONFIG,
  runMersenneTfSlice,
  runProthSieveSlice,
  stepBpswState,
  stepProthProverState,
} from './math-engine.mjs';

const CF_FREE_REQUESTS_DAY = 100000;
const CF_FREE_D1_WRITES_DAY = 100000;
const CF_FREE_D1_READS_DAY = 5000000;
const CF_FREE_KV_WRITES_DAY = 1000;

// Hard caps keeping this Worker + existing account Workers strictly <= 10% of Free Tier.
const MAX_DAILY_REQUESTS = 8000; // 8.0% of 100K/day (baseline cron = 1,440/day = 1.44%)
const MAX_DAILY_D1_WRITES = 4800; // 4.8% of 100K/day (leaves room for existing ~4.32% D1 writes)

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'Authorization, Content-Type',
};

function utcDay(isoString) {
  return isoString.slice(0, 10);
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

async function sha256Bytes(value) {
  const encoded = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return new Uint8Array(digest);
}

async function verifyBearerToken(request, expectedToken) {
  if (!expectedToken || typeof expectedToken !== 'string') return false;
  const auth = request.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return false;
  const provided = auth.slice(7).trim();
  if (provided.length === 0) return false;
  const [a, b] = await Promise.all([sha256Bytes(provided), sha256Bytes(expectedToken)]);
  return crypto.subtle.timingSafeEqual(a, b);
}

async function cachedGet(request, ctx, ttlSec, buildResponse) {
  const cache = caches.default;
  const cacheKey = new Request(request.url, { method: 'GET' });
  const hit = await cache.match(cacheKey);
  if (hit) {
    const etag = hit.headers.get('etag');
    if (etag && request.headers.get('if-none-match') === etag) {
      return new Response(null, { status: 304, headers: { etag, 'cache-control': `public, max-age=${ttlSec}` } });
    }
    return hit;
  }

  const built = await buildResponse();
  const bodyBytes = await built.clone().arrayBuffer();
  const digestBuf = await crypto.subtle.digest('SHA-256', bodyBytes);
  const hashHex = Array.from(new Uint8Array(digestBuf).slice(0, 12))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const etag = `"${hashHex}"`;

  const headers = new Headers(built.headers);
  headers.set('etag', etag);
  headers.set('cache-control', `public, max-age=${ttlSec}, s-maxage=${ttlSec}`);

  const response = new Response(bodyBytes, { status: built.status, headers });
  if (built.status === 200) {
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
  }
  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers: { etag, 'cache-control': headers.get('cache-control') } });
  }
  return response;
}

function formatBudget(row, dayUtc) {
  const workerRequestsToday = Number(row?.worker_requests ?? 0);
  const cronRunsToday = Number(row?.cron_runs ?? 0);
  const d1WritesToday = Number(row?.d1_writes ?? 0);
  const sieveOpsToday = Number(row?.sieve_ops ?? 0);
  const bpswOpsToday = Number(row?.bpsw_ops ?? 0);
  const capped = Boolean(row?.budget_capped) || workerRequestsToday >= MAX_DAILY_REQUESTS || d1WritesToday >= MAX_DAILY_D1_WRITES;

  const workerRequestsPct = (workerRequestsToday / CF_FREE_REQUESTS_DAY) * 100;
  const d1WritesPct = (d1WritesToday / CF_FREE_D1_WRITES_DAY) * 100;
  const projectedDailyCron = Math.max(cronRunsToday, 720);
  const projectedMonthlyReqPct = (projectedDailyCron / CF_FREE_REQUESTS_DAY) * 100;

  return {
    dayUtc,
    workerRequestsToday,
    cronRunsToday,
    d1WritesToday,
    sieveOpsToday,
    bpswOpsToday,
    kvWritesToday: 0,
    capped,
    workerRequestsPct: Number(workerRequestsPct.toFixed(4)),
    d1WritesPct: Number(d1WritesPct.toFixed(4)),
    kvWritesPct: 0,
    projectedMonthlyReqPct: Number(projectedMonthlyReqPct.toFixed(4)),
    limits: {
      requestsPerDay: CF_FREE_REQUESTS_DAY,
      d1WritesPerDay: CF_FREE_D1_WRITES_DAY,
      d1ReadsPerDay: CF_FREE_D1_READS_DAY,
      kvWritesPerDay: CF_FREE_KV_WRITES_DAY,
      cpuMsPerInvocation: 10,
    },
    caps: {
      maxDailyRequests: MAX_DAILY_REQUESTS,
      maxDailyD1Writes: MAX_DAILY_D1_WRITES,
      maxMonthlyPercent: 10,
      targetSliceCpuMs: 5,
    },
    sliceConfig: {
      bpswPresieveAttempts: DEFAULT_CONFIG.bpswPresieveAttempts,
      bpswMrBitsPerSlice: DEFAULT_CONFIG.bpswMrBitsPerSlice,
      bpswLucasBitsPerSlice: DEFAULT_CONFIG.bpswLucasBitsPerSlice,
      mersenneKSteps: DEFAULT_CONFIG.mersenneKSteps,
      prothKSteps: DEFAULT_CONFIG.prothKSteps,
      prothProverSquaringsPerSlice: DEFAULT_CONFIG.prothProverSquaringsPerSlice,
    },
  };
}

async function readBudgetAndState(env, dayUtc) {
  const results = await env.PRIME_DB.batch([
    env.PRIME_DB.prepare('SELECT * FROM daily_budget WHERE day_utc = ?').bind(dayUtc),
    env.PRIME_DB.prepare('SELECT * FROM hunt_state WHERE id = 1'),
  ]);
  const budgetRow = results[0].results?.[0] ?? null;
  const stateRow = results[1].results?.[0] ?? null;
  return { budgetRow, stateRow };
}

async function executeHuntSlice(env, source) {
  const nowIso = new Date().toISOString();
  const dayUtc = utcDay(nowIso);
  const { budgetRow, stateRow } = await readBudgetAndState(env, dayUtc);

  if (!stateRow) {
    throw new Error('hunt_state row (id=1) is missing; run schema seed first');
  }

  const reqToday = Number(budgetRow?.worker_requests ?? 0);
  const writesToday = Number(budgetRow?.d1_writes ?? 0);
  if (reqToday >= MAX_DAILY_REQUESTS || writesToday >= MAX_DAILY_D1_WRITES) {
    const budget = formatBudget({ ...budgetRow, budget_capped: 1 }, dayUtc);
    console.log(JSON.stringify({ event: 'budget_cap_reached', source, dayUtc, reqToday, writesToday }));
    return { skipped: true, reason: 'daily_budget_cap_reached', budget };
  }

  // Safely deserialize resumable chunked 1024-bit BPSW and 2048-bit Proth prover states.
  let bpswState = null;
  if (stateRow.bpsw_state_json) {
    try {
      bpswState = JSON.parse(stateRow.bpsw_state_json);
    } catch {
      bpswState = null;
    }
  }
  let prothProverState = null;
  if (stateRow.proth_prover_state_json) {
    try {
      prothProverState = JSON.parse(stateRow.proth_prover_state_json);
    } catch {
      prothProverState = null;
    }
  }

  // Deterministic bounded slices: safe against Cloudflare's frozen Date.now() during sync execution.
  const mersenneRes = runMersenneTfSlice({
    mersenneExp: stateRow.mersenne_exp,
    mersenneTfK: stateRow.mersenne_tf_k,
  });
  const prothRes = runProthSieveSlice({
    prothN: stateRow.proth_n,
    prothK: stateRow.proth_k,
  });
  const bpswRes = stepBpswState(bpswState);
  const prothProverRes = stepProthProverState(prothProverState);
  const nextBpswJson = bpswRes.nextState ? JSON.stringify(bpswRes.nextState) : null;
  const nextProthProverJson = prothProverRes.nextState ? JSON.stringify(prothProverRes.nextState) : null;

  const newBpswCount = bpswRes.found.length;
  const newProthProven = prothProverRes.provenPrime;
  const extraStatements = [];

  // Cap extra row write to at most 1 per invocation so daily D1 writes stay <= 4.8% of Free Tier.
  if (newProthProven) {
    extraStatements.push(
      env.PRIME_DB.prepare(
        `INSERT INTO primes_ledger
          (category, expression, bits, digits, full_decimal, full_hex, proof_method, proof_witness, runner, found_at, t5k_eligible, submitted_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'proven-cf-deterministic')`
      ).bind(
        newProthProven.category,
        newProthProven.expression,
        newProthProven.bits,
        newProthProven.digits,
        newProthProven.fullDecimal,
        newProthProven.fullHex,
        newProthProven.proofMethod,
        newProthProven.proofWitness,
        source === 'cron' ? 'cloudflare-cron' : 'cloudflare-api',
        nowIso
      )
    );
  } else if (newBpswCount > 0) {
    const p = bpswRes.found[0];
    extraStatements.push(
      env.PRIME_DB.prepare(
        `INSERT INTO primes_ledger
          (category, expression, bits, digits, full_decimal, full_hex, proof_method, proof_witness, runner, found_at, t5k_eligible, submitted_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'not-record-size')`
      ).bind(
        p.category,
        p.expression,
        p.bits,
        p.digits,
        p.fullDecimal,
        p.fullHex,
        p.proofMethod,
        p.proofWitness,
        source === 'cron' ? 'cloudflare-cron' : 'cloudflare-api',
        nowIso
      )
    );
  } else if (mersenneRes.eliminated) {
    const e = mersenneRes.eliminated;
    extraStatements.push(
      env.PRIME_DB.prepare(
        `INSERT INTO record_candidates
          (track, expression, param_k, param_n, est_digits, sieve_depth, status, eliminating_factor, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'eliminated', ?, ?)
         ON CONFLICT(expression) DO UPDATE SET
           status = 'eliminated',
           eliminating_factor = excluded.eliminating_factor,
           sieve_depth = excluded.sieve_depth,
           updated_at = excluded.updated_at`
      ).bind(e.track, e.expression, e.paramK, e.paramN, e.estDigits, e.sieveDepth, e.factor, nowIso)
    );
  } else if (mersenneRes.survivor) {
    const s = mersenneRes.survivor;
    extraStatements.push(
      env.PRIME_DB.prepare(
        `INSERT INTO record_candidates
          (track, expression, param_k, param_n, est_digits, sieve_depth, status, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'queued', ?)
         ON CONFLICT(expression) DO NOTHING`
      ).bind(s.track, s.expression, s.paramK, s.paramN, s.estDigits, s.sieveDepth, nowIso)
    );
  } else if (prothRes.survivors.length > 0) {
    const s = prothRes.survivors[0];
    extraStatements.push(
      env.PRIME_DB.prepare(
        `INSERT INTO record_candidates
          (track, expression, param_k, param_n, est_digits, sieve_depth, status, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'queued', ?)
         ON CONFLICT(expression) DO NOTHING`
      ).bind(s.track, s.expression, s.paramK, s.paramN, s.estDigits, s.sieveDepth, nowIso)
    );
  }

  const persistedProthProven = newProthProven ? 1 : 0;
  const persistedBpswFound = (!newProthProven && newBpswCount > 0) ? 1 : 0;
  const persistedFound = persistedProthProven + persistedBpswFound;
  const persistedMersenneElim = (persistedFound === 0 && mersenneRes.eliminated) ? 1 : 0;
  const persistedMersenneSurv = (persistedFound === 0 && !mersenneRes.eliminated && mersenneRes.survivor) ? 1 : 0;
  const persistedProthSurv = (persistedFound === 0 && !mersenneRes.eliminated && !mersenneRes.survivor && prothRes.survivors.length > 0) ? 1 : 0;
  const writeCount = 2 + extraStatements.length;
  const willCap = (reqToday + 1 >= MAX_DAILY_REQUESTS || writesToday + writeCount >= MAX_DAILY_D1_WRITES) ? 1 : 0;

  const statements = [
    env.PRIME_DB.prepare(
      `UPDATE hunt_state SET
        cf_found = cf_found + ?,
        cf_tested = cf_tested + ?,
        cf_runs = cf_runs + 1,
        last_run = ?,
        last_run_found = ?,
        last_run_tested = ?,
        mersenne_exp = ?,
        mersenne_tf_k = ?,
        mersenne_tf_tested = mersenne_tf_tested + ?,
        mersenne_tf_eliminated = mersenne_tf_eliminated + ?,
        mersenne_survivors = mersenne_survivors + ?,
        proth_n = ?,
        proth_k = ?,
        proth_sieve_tested = proth_sieve_tested + ?,
        proth_sieve_eliminated = proth_sieve_eliminated + ?,
        proth_survivors = proth_survivors + ?,
        proth_proven_count = proth_proven_count + ?,
        bpsw_state_json = ?,
        proth_prover_state_json = ?
       WHERE id = 1`
    ).bind(
      persistedFound,
      bpswRes.tested,
      nowIso,
      persistedFound,
      bpswRes.tested,
      mersenneRes.nextExp,
      mersenneRes.nextK,
      mersenneRes.tested,
      persistedMersenneElim,
      persistedMersenneSurv,
      prothRes.nextN,
      prothRes.nextK,
      prothRes.tested,
      prothRes.eliminatedCount,
      persistedProthSurv,
      persistedProthProven,
      nextBpswJson,
      nextProthProverJson
    ),
    env.PRIME_DB.prepare(
      `INSERT INTO daily_budget (day_utc, worker_requests, cron_runs, d1_writes, sieve_ops, bpsw_ops, budget_capped)
       VALUES (?, 1, ?, ?, ?, ?, ?)
       ON CONFLICT(day_utc) DO UPDATE SET
         worker_requests = worker_requests + 1,
         cron_runs = cron_runs + excluded.cron_runs,
         d1_writes = d1_writes + excluded.d1_writes,
         sieve_ops = sieve_ops + excluded.sieve_ops,
         bpsw_ops = bpsw_ops + excluded.bpsw_ops,
         budget_capped = CASE WHEN excluded.budget_capped = 1 THEN 1 ELSE budget_capped END`
    ).bind(
      dayUtc,
      source === 'cron' ? 1 : 0,
      writeCount,
      mersenneRes.tested + prothRes.tested,
      bpswRes.tested,
      willCap
    ),
    ...extraStatements,
  ];

  const batchResults = await env.PRIME_DB.batch(statements);
  const actualRowsWritten = batchResults.reduce((acc, r) => acc + Number(r?.meta?.rows_written ?? 0), 0);

  const summary = {
    skipped: false,
    source,
    ranAt: nowIso,
    d1Statements: statements.length,
    actualRowsWritten,
    bpsw: {
      tested: bpswRes.tested,
      presievedOut: bpswRes.presievedOut,
      stageBefore: bpswRes.stageBefore,
      stageAfter: bpswRes.stageAfter,
      foundPersisted: persistedBpswFound,
    },
    prothProver: {
      stageBefore: prothProverRes.stageBefore,
      stageAfter: prothProverRes.stageAfter,
      tested: prothProverRes.tested,
      presievedOut: prothProverRes.presievedOut,
      next: prothProverRes.nextState && prothProverRes.nextState.stage === 'sq'
        ? { k: prothProverRes.nextState.k, n: prothProverRes.nextState.n, step: prothProverRes.nextState.step, target: prothProverRes.nextState.target }
        : { nextN: prothProverRes.nextState?.nextN ?? DEFAULT_CONFIG.prothProverNStart, nextK: prothProverRes.nextState?.nextK ?? 3 },
      provenPersisted: persistedProthProven,
    },
    mersenne: {
      nextExp: mersenneRes.nextExp,
      nextK: mersenneRes.nextK,
      tested: mersenneRes.tested,
      eliminatedFactor: mersenneRes.eliminated?.factor ?? null,
      survivorQueued: Boolean(persistedMersenneSurv),
    },
    proth: {
      nextN: prothRes.nextN,
      nextK: prothRes.nextK,
      tested: prothRes.tested,
      eliminatedCount: prothRes.eliminatedCount,
      survivorQueued: Boolean(persistedProthSurv),
    },
    budget: formatBudget(
      {
        worker_requests: reqToday + 1,
        cron_runs: Number(budgetRow?.cron_runs ?? 0) + (source === 'cron' ? 1 : 0),
        d1_writes: writesToday + writeCount,
        sieve_ops: Number(budgetRow?.sieve_ops ?? 0) + mersenneRes.tested + prothRes.tested,
        bpsw_ops: Number(budgetRow?.bpsw_ops ?? 0) + bpswRes.tested,
        budget_capped: willCap,
      },
      dayUtc
    ),
  };

  console.log(JSON.stringify({ event: 'hunt_slice_completed', ...summary }));
  return summary;
}

async function handleLedger(env) {
  const dayUtc = utcDay(new Date().toISOString());
  const results = await env.PRIME_DB.batch([
    env.PRIME_DB.prepare('SELECT * FROM migration_baseline WHERE id = 1'),
    env.PRIME_DB.prepare('SELECT * FROM hunt_state WHERE id = 1'),
    env.PRIME_DB.prepare('SELECT * FROM daily_budget WHERE day_utc = ?').bind(dayUtc),
    env.PRIME_DB.prepare(
      `SELECT id, category, expression, bits, digits, full_decimal, full_hex, proof_method, proof_witness, runner, found_at, t5k_eligible, submitted_status
       FROM primes_ledger
       ORDER BY found_at DESC, id DESC
       LIMIT 25`
    ),
  ]);

  const base = results[0].results?.[0] ?? {
    source_url: 'https://antigravity-prime-hunter.vercel.app/api/ledger',
    baseline_found: 0,
    baseline_tested: 0,
    baseline_runs: 0,
    first_run: null,
    last_vercel_run: null,
    migrated_at: null,
  };
  const state = results[1].results?.[0] ?? {
    cf_found: 0,
    cf_tested: 0,
    cf_runs: 0,
    last_run: null,
    last_run_found: 0,
    last_run_tested: 0,
  };
  const budgetRow = results[2].results?.[0] ?? null;
  const primesRaw = results[3].results ?? [];

  const primes = primesRaw.map((p) => {
    const dec = String(p.full_decimal || '');
    return {
      id: p.id,
      category: p.category,
      expression: p.expression,
      bits: p.bits,
      digits: p.digits,
      decimal: dec.length > 30 ? `${dec.slice(0, 30)}...` : dec,
      fullDecimal: dec,
      fullHex: p.full_hex,
      proofMethod: p.proof_method,
      proofWitness: p.proof_witness,
      runner: p.runner,
      foundAt: p.found_at,
      t5kEligible: Boolean(p.t5k_eligible),
      submittedStatus: p.submitted_status,
    };
  });

  return jsonResponse({
    totalFound: Number(base.baseline_found) + Number(state.cf_found),
    totalTested: Number(base.baseline_tested) + Number(state.cf_tested),
    runCount: Number(base.baseline_runs) + Number(state.cf_runs),
    firstRun: base.first_run,
    lastRun: state.last_run || base.last_vercel_run,
    lastRunFound: Number(state.last_run_found),
    lastRunTested: Number(state.last_run_tested),
    primes,
    migrationBaseline: {
      sourceUrl: base.source_url,
      baselineFound: Number(base.baseline_found),
      baselineTested: Number(base.baseline_tested),
      baselineRuns: Number(base.baseline_runs),
      lastVercelRun: base.last_vercel_run,
      migratedAt: base.migrated_at,
    },
    cfStats: {
      cfFound: Number(state.cf_found),
      cfTested: Number(state.cf_tested),
      cfRuns: Number(state.cf_runs),
    },
    budget: formatBudget(budgetRow, dayUtc),
  });
}

async function handleRecords(env) {
  const results = await env.PRIME_DB.batch([
    env.PRIME_DB.prepare('SELECT * FROM hunt_state WHERE id = 1'),
    env.PRIME_DB.prepare(
      `SELECT id, category, expression, bits, digits, full_decimal, proof_method, proof_witness, runner, found_at, submitted_status
       FROM primes_ledger
       WHERE t5k_eligible = 1
       ORDER BY digits DESC, found_at DESC
       LIMIT 20`
    ),
    env.PRIME_DB.prepare(
      `SELECT id, track, expression, param_k, param_n, est_digits, sieve_depth, status, eliminating_factor, updated_at
       FROM record_candidates
       WHERE status = 'eliminated'
       ORDER BY updated_at DESC, id DESC
       LIMIT 20`
    ),
    env.PRIME_DB.prepare(
      `SELECT id, track, expression, param_k, param_n, est_digits, sieve_depth, status, claimed_by, updated_at
       FROM record_candidates
       WHERE status IN ('queued', 'claimed')
       ORDER BY updated_at DESC, id DESC
       LIMIT 25`
    ),
    env.PRIME_DB.prepare(
      `SELECT id, category, expression, bits, digits, full_decimal, proof_method, proof_witness, runner, found_at, submitted_status
       FROM primes_ledger
       WHERE category = 'proth-cf-proven'
       ORDER BY found_at DESC, id DESC
       LIMIT 10`
    ),
  ]);

  const state = results[0].results?.[0] ?? {};
  let ppState = null;
  if (state.proth_prover_state_json) {
    try { ppState = JSON.parse(state.proth_prover_state_json); } catch { ppState = null; }
  }
  const mapPrimeRow = (p) => {
    const dec = String(p.full_decimal || '');
    return {
      id: p.id,
      category: p.category,
      expression: p.expression,
      bits: p.bits,
      digits: p.digits,
      decimal: dec.length > 48 ? `${dec.slice(0, 28)}...${dec.slice(-16)}` : dec,
      proofMethod: p.proof_method,
      proofWitness: p.proof_witness,
      runner: p.runner,
      foundAt: p.found_at,
      submittedStatus: p.submitted_status,
    };
  };
  const provenRecords = (results[1].results ?? []).map(mapPrimeRow);
  const cfProvenProth = (results[4].results ?? []).map(mapPrimeRow);
  const mapCand = (c) => ({
    id: c.id,
    track: c.track,
    expression: c.expression,
    paramK: c.param_k,
    paramN: c.param_n,
    estDigits: c.est_digits,
    sieveDepth: c.sieve_depth,
    status: c.status,
    eliminatingFactor: c.eliminating_factor ?? null,
    claimedBy: c.claimed_by ?? null,
    updatedAt: c.updated_at,
  });

  return jsonResponse({
    mersenne: {
      exp: Number(state.mersenne_exp ?? 136279843),
      tfK: String(state.mersenne_tf_k ?? '1'),
      tested: Number(state.mersenne_tf_tested ?? 0),
      eliminated: Number(state.mersenne_tf_eliminated ?? 0),
      survivors: Number(state.mersenne_survivors ?? 0),
      worldRecordRef: '2^136279841-1 (41,024,320 digits, M52)',
    },
    proth: {
      n: Number(state.proth_n ?? 3200000),
      k: Number(state.proth_k ?? 3),
      tested: Number(state.proth_sieve_tested ?? 0),
      eliminated: Number(state.proth_sieve_eliminated ?? 0),
      survivors: Number(state.proth_survivors ?? 0),
      proven: Number(state.proth_proven_count ?? 0),
      top5000ThresholdDigits: 957000,
    },
    cfProthProver: {
      stage: ppState?.stage || 'idle',
      expression: ppState?.stage === 'sq' ? `${ppState.k}*2^${ppState.n}+1` : null,
      k: Number(ppState?.k ?? ppState?.nextK ?? DEFAULT_CONFIG.prothProverKMin),
      n: Number(ppState?.n ?? ppState?.nextN ?? DEFAULT_CONFIG.prothProverNStart),
      witness: ppState?.stage === 'sq' ? Number(ppState.a) : null,
      step: Number(ppState?.step ?? 0),
      target: Number(ppState?.target ?? 0),
      progressPct: ppState?.stage === 'sq' && Number(ppState.target) > 0
        ? Number(((Number(ppState.step) / Number(ppState.target)) * 100).toFixed(1))
        : 0,
      provenCount: cfProvenProth.length,
    },
    provenRecords,
    cfProvenProth,
    eliminatedFactors: (results[2].results ?? []).map(mapCand),
    queuedSurvivors: (results[3].results ?? []).map(mapCand),
  });
}

async function handleBudget(env) {
  const dayUtc = utcDay(new Date().toISOString());
  const row = await env.PRIME_DB.prepare('SELECT * FROM daily_budget WHERE day_utc = ?').bind(dayUtc).first();
  return jsonResponse(formatBudget(row, dayUtc));
}

async function handleClaimWork(request, env) {
  const url = new URL(request.url);
  const track = url.searchParams.get('track') || 'proth-top5000';
  if (track !== 'proth-top5000' && track !== 'mersenne-tf') {
    return jsonResponse({ error: 'Invalid track; use proth-top5000 or mersenne-tf' }, 400);
  }
  const workerRaw = (url.searchParams.get('worker') || 'native-runner').trim();
  const worker = workerRaw.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64) || 'native-runner';
  const nowIso = new Date().toISOString();

  const candidate = await env.PRIME_DB.prepare(
    `SELECT id, track, expression, param_k, param_n, est_digits, sieve_depth
     FROM record_candidates
     WHERE track = ? AND status = 'queued'
     ORDER BY id ASC
     LIMIT 1`
  ).bind(track).first();

  if (!candidate) {
    return jsonResponse({ candidate: null, message: 'No queued survivors for track' });
  }

  const upd = await env.PRIME_DB.prepare(
    `UPDATE record_candidates
     SET status = 'claimed', claimed_by = ?, claimed_at = ?, updated_at = ?
     WHERE id = ? AND status = 'queued'`
  ).bind(worker, nowIso, nowIso, candidate.id).run();

  if (!upd.meta || upd.meta.changes === 0) {
    return jsonResponse({ candidate: null, message: 'Candidate claimed concurrently; retry' }, 409);
  }

  return jsonResponse({
    candidate: {
      id: candidate.id,
      track: candidate.track,
      expression: candidate.expression,
      paramK: candidate.param_k,
      paramN: candidate.param_n,
      estDigits: candidate.est_digits,
      sieveDepth: candidate.sieve_depth,
      claimedBy: worker,
      claimedAt: nowIso,
    },
  });
}

async function handleSubmitWork(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const id = Number(body?.id);
  const status = String(body?.status || '');
  const proofMethod = String(body?.proof_method || '').trim().slice(0, 120);
  const proofWitness = String(body?.proof_witness || '').trim().slice(0, 256);
  const fullDecimalRaw = body?.full_decimal != null ? String(body.full_decimal).trim() : '';
  const submittedBy = String(body?.worker || 'native-runner').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64) || 'native-runner';

  if (!Number.isInteger(id) || id <= 0) {
    return jsonResponse({ error: 'id must be a positive integer' }, 400);
  }
  if (status !== 'proven_prime' && status !== 'composite') {
    return jsonResponse({ error: 'status must be proven_prime or composite' }, 400);
  }
  if (proofMethod.length === 0) {
    return jsonResponse({ error: 'proof_method is required' }, 400);
  }
  if (fullDecimalRaw && !/^[0-9]+$/.test(fullDecimalRaw)) {
    return jsonResponse({ error: 'full_decimal must contain digits only' }, 400);
  }

  const row = await env.PRIME_DB.prepare(
    'SELECT id, track, expression, param_k, param_n, est_digits FROM record_candidates WHERE id = ?'
  ).bind(id).first();
  if (!row) {
    return jsonResponse({ error: 'Candidate not found' }, 404);
  }

  const nowIso = new Date().toISOString();
  const statements = [
    env.PRIME_DB.prepare(
      `UPDATE record_candidates
       SET status = ?, proof_witness = ?, eliminating_factor = ?, updated_at = ?
       WHERE id = ?`
    ).bind(
      status,
      proofWitness || null,
      status === 'composite' ? (proofWitness || 'composite') : null,
      nowIso,
      id
    ),
  ];

  if (status === 'proven_prime') {
    const decimalValue = fullDecimalRaw || row.expression;
    const estBits = Math.floor(Number(row.est_digits) * Math.log2(10));
    const t5kEligible = Number(row.est_digits) >= 957000 ? 1 : 0;
    statements.push(
      env.PRIME_DB.prepare(
        `INSERT INTO primes_ledger
          (category, expression, bits, digits, full_decimal, full_hex, proof_method, proof_witness, runner, found_at, t5k_eligible, submitted_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        row.track,
        row.expression,
        estBits,
        Number(row.est_digits),
        decimalValue,
        row.expression,
        proofMethod,
        proofWitness || null,
        submittedBy,
        nowIso,
        t5kEligible,
        t5kEligible ? 'ready-to-submit' : 'archivable-check'
      ),
      env.PRIME_DB.prepare('UPDATE hunt_state SET proth_proven_count = proth_proven_count + 1 WHERE id = 1')
    );
  }

  await env.PRIME_DB.batch(statements);
  console.log(JSON.stringify({ event: 'work_submitted', id, track: row.track, expression: row.expression, status, submittedBy }));
  return jsonResponse({ ok: true, id, expression: row.expression, status, recordedAt: nowIso });
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(
      executeHuntSlice(env, 'cron').catch((err) => {
        console.error(JSON.stringify({
          event: 'cron_failed',
          cron: controller.cron,
          error: err instanceof Error ? err.message : String(err),
        }));
      })
    );
  },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: JSON_HEADERS });
    }

    try {
      if (request.method === 'GET' && pathname === '/') {
        return cachedGet(request, ctx, 60, async () =>
          new Response(renderDashboardHtml(url.origin), {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          })
        );
      }

      if (request.method === 'GET' && pathname === '/api/ledger') {
        return cachedGet(request, ctx, 30, () => handleLedger(env));
      }

      if (request.method === 'GET' && pathname === '/api/records') {
        return cachedGet(request, ctx, 30, () => handleRecords(env));
      }

      if (request.method === 'GET' && pathname === '/api/budget') {
        return cachedGet(request, ctx, 30, () => handleBudget(env));
      }

      if (request.method === 'POST' && pathname === '/api/hunt/trigger') {
        if (!(await verifyBearerToken(request, env.WORKER_SUBMIT_TOKEN))) {
          return jsonResponse({ error: 'Unauthorized' }, 401);
        }
        const result = await executeHuntSlice(env, 'api');
        return jsonResponse(result, result.skipped ? 429 : 200);
      }

      if (request.method === 'GET' && pathname === '/api/work/claim') {
        if (!(await verifyBearerToken(request, env.WORKER_SUBMIT_TOKEN))) {
          return jsonResponse({ error: 'Unauthorized' }, 401);
        }
        return handleClaimWork(request, env);
      }

      if (request.method === 'POST' && pathname === '/api/work/submit') {
        if (!(await verifyBearerToken(request, env.WORKER_SUBMIT_TOKEN))) {
          return jsonResponse({ error: 'Unauthorized' }, 401);
        }
        return handleSubmitWork(request, env);
      }

      return jsonResponse({ error: 'Not found' }, 404);
    } catch (err) {
      console.error(JSON.stringify({
        event: 'request_failed',
        method: request.method,
        path: pathname,
        error: err instanceof Error ? err.message : String(err),
      }));
      return jsonResponse({ error: 'Internal server error' }, 500);
    }
  },
};
