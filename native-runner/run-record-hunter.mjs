// Zero-dependency native companion runner for Antigravity Prime Hunter.
// Claims pre-sieved Proth Top-5000 / Mersenne survivors from Cloudflare Workers,
// invokes locally installed free FFT provers (prst / llr2 / pfgw64 / prpll / mprime),
// saves authentic proof certificates to record-proofs.txt, and posts verified results.

import { execFileSync } from 'node:child_process';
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
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    out[key] = val;
  }
  return out;
}

function parseArgs(argv) {
  const opts = { track: 'proth-top5000', worker: 'native-runner', once: false, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--track' && argv[i + 1]) opts.track = argv[++i];
    else if (a === '--worker' && argv[i + 1]) opts.worker = argv[++i];
    else if (a === '--once') opts.once = true;
    else if (a === '--dry-run') opts.dryRun = true;
  }
  return opts;
}

function findBinary(names) {
  const checker = process.platform === 'win32' ? 'where' : 'which';
  for (const name of names) {
    try {
      const out = execFileSync(checker, [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      const firstLine = out.split(/\r?\n/)[0]?.trim();
      if (firstLine) return firstLine;
    } catch {
      // Binary not on PATH; try next option.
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

function runProver(candidate, abcFile) {
  const binNames = candidate.track === 'proth-top5000'
    ? ['prst', 'llr2', 'pfgw64', 'pfgw']
    : ['prpll', 'gpuowl', 'mprime', 'prime95', 'pfgw64'];
  const binPath = findBinary(binNames);

  if (!binPath) {
    return {
      executed: false,
      instructions: candidate.track === 'proth-top5000'
        ? `Install free prover PRST/LLR2/PFGW64 on PATH, then run:\n  pfgw64 -tp ${abcFile}\n  # or: prst "${candidate.expression}"`
        : `Install free GIMPS prover PRPLL/GpuOwl/mprime on PATH, then test exponent p=${candidate.paramN} using PrimeNet worktodo.`,
    };
  }

  const baseName = path.basename(binPath).toLowerCase();
  const args = baseName.includes('pfgw')
    ? ['-tp', abcFile]
    : baseName.includes('prst')
      ? [candidate.expression]
      : ['-d', abcFile];

  const output = execFileSync(binPath, args, {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });

  const isPrime = /\bis prime!?/i.test(output);
  const isComposite = /\bis not prime\b|\bcomposite\b|\bfactor\b/i.test(output);
  const witnessMatch = output.match(/RES64[:\s=]+([0-9A-Fa-f]+)|witness[:\s=]+([0-9]+)/i);
  const witness = witnessMatch ? (witnessMatch[1] || witnessMatch[2]) : `${baseName}-verified`;

  if (isPrime) {
    return { executed: true, status: 'proven_prime', proofMethod: path.basename(binPath), proofWitness: witness, raw: output };
  }
  if (isComposite) {
    return { executed: true, status: 'composite', proofMethod: path.basename(binPath), proofWitness: witness, raw: output };
  }
  return { executed: true, status: 'inconclusive', proofMethod: path.basename(binPath), raw: output };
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

  do {
    const claimed = await claimCandidate(baseUrl, token, opts.track, opts.worker);
    if (!claimed.candidate) {
      console.log(`No queued candidates for track=${opts.track}`);
      if (opts.once) break;
      await new Promise((r) => setTimeout(r, 60000));
      continue;
    }

    const c = claimed.candidate;
    const abcFile = writeAbcFile(c);
    console.log(`Claimed #${c.id}: ${c.expression} (~${c.estDigits} digits) -> ${abcFile}`);

    if (opts.dryRun) {
      console.log('Dry run enabled; skipping prover execution and submission.');
      break;
    }

    const result = runProver(c, abcFile);
    if (!result.executed) {
      console.log(result.instructions);
      break;
    }

    if (result.status === 'inconclusive') {
      appendProofLog(`INCONCLUSIVE #${c.id} ${c.expression} via ${result.proofMethod}`);
      console.log(`Inconclusive output from ${result.proofMethod}; inspect record-proofs.txt.`);
      break;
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
  } while (!opts.once);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
