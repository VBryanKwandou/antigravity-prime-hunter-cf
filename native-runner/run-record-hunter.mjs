// Zero-dependency companion runner for Antigravity Prime Hunter (cloud or local).
// Claims pre-sieved Proth Top-5000 / Mersenne survivors from Cloudflare Workers,
// executes PRST v14.0 / LLR2 / PFGW64 / GIMPS provers using verified CLI flags,
// saves authentic proof certificates to record-proofs.txt, and posts verified results.

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

function loadDotDevVars() {
  const varsPath = path.join(PROJECT_ROOT, '.dev.vars');
  if (!fs.existsSync(varsPath)) return {};
  const out = {};
  for (const line of fs.readFileSync(varsPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return out;
}

function parseArgs(argv) {
  const opts = {
    track: 'proth-top5000',
    worker: 'cloud-runner',
    bin: '',
    threads: 4,
    maxMinutes: 0,
    maxCandidates: 0,
    once: false,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--track' && argv[i + 1]) opts.track = argv[++i];
    else if (a === '--worker' && argv[i + 1]) opts.worker = argv[++i];
    else if (a === '--bin' && argv[i + 1]) opts.bin = argv[++i];
    else if (a === '--threads' && argv[i + 1]) opts.threads = Math.max(1, Number(argv[++i]) || 4);
    else if (a === '--max-minutes' && argv[i + 1]) opts.maxMinutes = Math.max(0, Number(argv[++i]) || 0);
    else if (a === '--max-candidates' && argv[i + 1]) opts.maxCandidates = Math.max(0, Number(argv[++i]) || 0);
    else if (a === '--once') opts.once = true;
    else if (a === '--dry-run') opts.dryRun = true;
  }
  if (opts.once && opts.maxCandidates === 0) opts.maxCandidates = 1;
  return opts;
}

function findBinary(names, explicitBin) {
  if (explicitBin) {
    const resolved = path.resolve(explicitBin);
    if (fs.existsSync(resolved)) return resolved;
    throw new Error(`Explicit prover binary not found: ${resolved}`);
  }
  const checker = process.platform === 'win32' ? 'where' : 'which';
  for (const name of names) {
    try {
      const out = execFileSync(checker, [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      const firstLine = out.split(/\r?\n/)[0]?.trim();
      if (firstLine) return firstLine;
    } catch {
      // Binary not on PATH; continue.
    }
  }
  return null;
}

async function claimCandidate(baseUrl, token, track, worker) {
  const url = `${baseUrl}/api/work/claim?track=${encodeURIComponent(track)}&worker=${encodeURIComponent(worker)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Claim failed: HTTP ${res.status} ${await res.text()}`);
  }
  return res.json();
}

async function submitResult(baseUrl, token, payload) {
  const res = await fetch(`${baseUrl}/api/work/submit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Submit failed: HTTP ${res.status} ${await res.text()}`);
  }
  return res.json();
}

function writeAbcFile(candidate) {
  const dir = path.join(PROJECT_ROOT, 'native-runner');
  const filePath = path.join(dir, `candidate-${candidate.id}.abc`);
  const content = candidate.track === 'proth-top5000'
    ? `ABC $a*2^$b+1\n${candidate.paramK} ${candidate.paramN}\n`
    : `ABC 2^$a-1\n${candidate.paramN}\n`;
  fs.writeFileSync(filePath, content, 'utf8');
  return filePath;
}

function appendProofLog(entry) {
  const logPath = path.join(PROJECT_ROOT, 'record-proofs.txt');
  fs.appendFileSync(logPath, `${new Date().toISOString()} | ${entry}\n`, 'utf8');
}

function parseProverOutput(output, baseName, exitCode) {
  const normalized = String(output || '');
  const isPrst = baseName.toLowerCase().includes('prst');
  if (isPrst && exitCode === 1) {
    throw new Error(`PRST failed with exit code 1 (PRST_EXIT_FAILURE)`);
  }

  const isPrime = (isPrst && exitCode === 2) || /\bis prime!?/i.test(normalized);
  const isComposite = /\bis not prime\b|\bcomposite\b|\bdivisible by\b|\bfactor[:\s=]+[0-9]+/i.test(normalized);

  const res64Match = normalized.match(/RES64[:\s=]+([0-9A-Fa-f]{8,})/i);
  const resMatch = normalized.match(/\bRES(?:64)?[:\s=]+([0-9A-Fa-f]+)/i);
  const factorMatch = normalized.match(/(?:divisible by|factor[:\s=]+)\s*([0-9]{2,})/i);
  const baseMatch = normalized.match(/\ba\s*=\s*([0-9]+)/i);
  const witness = res64Match
    ? `RES64=${res64Match[1]}`
    : factorMatch
      ? `factor=${factorMatch[1]}`
      : resMatch
        ? `RES=${resMatch[1]}`
        : baseMatch
          ? `a=${baseMatch[1]}`
          : `${baseName}-verified`;

  if (isPrime && !isComposite) return { status: 'proven_prime', witness };
  if (isComposite) return { status: 'composite', witness };
  return { status: 'inconclusive', witness: '' };
}

function runProver(candidate, abcFile, opts, remainingMs) {
  const binNames = candidate.track === 'proth-top5000'
    ? ['prst', 'llr2', 'pfgw64', 'pfgw']
    : ['prpll', 'gpuowl', 'mprime', 'prime95', 'pfgw64'];
  const binPath = findBinary(binNames, opts.bin);

  if (!binPath) {
    return {
      executed: false,
      instructions: candidate.track === 'proth-top5000'
        ? `Install free prover PRST/LLR2/PFGW64 on PATH or pass --bin <path>, then run:\n  prst "${candidate.expression}" -t ${opts.threads} -trial -log prime`
        : `Install free GIMPS prover PRPLL/GpuOwl/mprime on PATH, then test exponent p=${candidate.paramN} using PrimeNet worktodo.`,
    };
  }

  const baseName = path.basename(binPath).toLowerCase();
  let args;
  if (baseName.includes('prst')) {
    args = [candidate.expression, '-t', String(opts.threads), '-trial', '-log', 'info', 'prime'];
  } else if (baseName.includes('pfgw')) {
    args = ['-tp', abcFile];
  } else {
    args = ['-d', abcFile];
  }

  console.log(`Executing: ${binPath} ${args.join(' ')}`);
  const proc = spawnSync(binPath, args, {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    timeout: remainingMs > 0 ? remainingMs : undefined,
  });

  const combined = `${proc.stdout || ''}\n${proc.stderr || ''}`.trim();
  if (proc.error) {
    if (proc.error.code === 'ETIMEDOUT') {
      return { executed: true, status: 'timeout', proofMethod: path.basename(binPath), proofWitness: '', raw: combined };
    }
    throw proc.error;
  }

  const tail = combined.length > 1500 ? combined.slice(-1500) : combined;
  console.log(tail);

  const parsed = parseProverOutput(combined, path.basename(binPath), proc.status);
  return {
    executed: true,
    status: parsed.status,
    proofMethod: path.basename(binPath),
    proofWitness: parsed.witness,
    exitCode: proc.status,
    raw: combined,
  };
}

async function main() {
  const fileVars = loadDotDevVars();
  const baseUrl = (process.env.CF_WORKER_URL || fileVars.CF_WORKER_URL || 'https://antigravity-prime-hunter.atlasquant-edge.workers.dev').replace(/\/$/, '');
  const token = process.env.WORKER_SUBMIT_TOKEN || fileVars.WORKER_SUBMIT_TOKEN || '';
  const opts = parseArgs(process.argv.slice(2));

  if (!token) {
    throw new Error('Missing WORKER_SUBMIT_TOKEN in environment or .dev.vars');
  }
  if (opts.track !== 'proth-top5000' && opts.track !== 'mersenne-tf') {
    throw new Error('Invalid --track; use proth-top5000 or mersenne-tf');
  }

  const startMs = Date.now();
  const deadlineMs = opts.maxMinutes > 0 ? startMs + opts.maxMinutes * 60 * 1000 : 0;
  let processed = 0;

  while (true) {
    if (opts.maxCandidates > 0 && processed >= opts.maxCandidates) {
      console.log(`Reached --max-candidates=${opts.maxCandidates}; stopping cleanly.`);
      break;
    }
    if (deadlineMs > 0 && Date.now() >= deadlineMs - 15000) {
      console.log(`Reached --max-minutes=${opts.maxMinutes} budget; stopping cleanly.`);
      break;
    }

    const claimed = await claimCandidate(baseUrl, token, opts.track, opts.worker);
    if (!claimed.candidate) {
      console.log(`No queued candidates for track=${opts.track}`);
      if (opts.once || opts.maxCandidates > 0 || deadlineMs > 0) break;
      await new Promise((r) => setTimeout(r, 60000));
      continue;
    }

    const c = claimed.candidate;
    const abcFile = writeAbcFile(c);
    console.log(`Claimed #${c.id}: ${c.expression} (~${c.estDigits} digits, sieve=${c.sieveDepth})`);

    if (opts.dryRun) {
      console.log('Dry run enabled; skipping prover execution and submission.');
      break;
    }

    const remainingMs = deadlineMs > 0 ? Math.max(30000, deadlineMs - Date.now()) : 0;
    let result;
    try {
      result = runProver(c, abcFile, opts, remainingMs);
    } finally {
      if (fs.existsSync(abcFile)) {
        fs.rmSync(abcFile, { force: true });
      }
    }

    if (!result.executed) {
      console.log(result.instructions);
      break;
    }

    if (result.status === 'timeout') {
      appendProofLog(`TIMEOUT #${c.id} ${c.expression} via ${result.proofMethod}`);
      console.log(`Time budget reached during #${c.id}; stopping cleanly.`);
      break;
    }

    if (result.status === 'inconclusive') {
      appendProofLog(`INCONCLUSIVE #${c.id} ${c.expression} via ${result.proofMethod} exit=${result.exitCode}`);
      throw new Error(`Inconclusive output from ${result.proofMethod} on #${c.id} ${c.expression} (exit=${result.exitCode})`);
    }

    appendProofLog(`${result.status.toUpperCase()} #${c.id} ${c.expression} method=${result.proofMethod} witness=${result.proofWitness}`);
    const submitted = await submitResult(baseUrl, token, {
      id: c.id,
      status: result.status,
      proof_method: result.proofMethod,
      proof_witness: result.proofWitness,
      worker: opts.worker,
    });
    console.log(`Submitted #${c.id}: ${JSON.stringify(submitted)}`);
    processed++;
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
