import assert from 'node:assert/strict';
import {
  DEFAULT_CONFIG,
  generateOddBigInt,
  isPrimeBPSW,
  millerRabinBase,
  modPow,
  proveProth,
  runMersenneTfSlice,
  runProthSieveSlice,
  stepBpswState,
  stepProthProverState,
} from '../src/math-engine.mjs';

function independentIsPrimeMR(n) {
  const bases = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n];
  for (const b of bases) {
    if (!millerRabinBase(n, b)) return false;
  }
  return true;
}

function runChunkedBpswToCompletion(candidate) {
  let state = null;
  let steps = 0;
  let found = [];
  let lastStage = 'idle';
  while (steps < 80) {
    const res = stepBpswState(state, state === null ? { baseCandidate: candidate, presieveAttempts: 1 } : {});
    steps++;
    lastStage = res.stageAfter;
    if (res.found.length > 0) found = res.found;
    if (!res.nextState) break;
    state = res.nextState;
  }
  return { found, steps, lastStage };
}

// 1. BPSW rejects Carmichael numbers and accepts known primes.
const carmichael = [561n, 1105n, 1729n, 2465n, 2821n, 6601n, 41041n, 341550071728321n];
for (const c of carmichael) {
  assert.equal(isPrimeBPSW(c), false, `BPSW must reject Carmichael number ${c}`);
  const chunked = runChunkedBpswToCompletion(c);
  assert.equal(chunked.found.length, 0, `Chunked BPSW must reject Carmichael number ${c}`);
}
const knownPrimes = [2n, 3n, 5n, 17n, 65537n, 2305843009213693951n, (1n << 89n) - 1n];
for (const p of knownPrimes) {
  assert.equal(isPrimeBPSW(p), true, `BPSW must accept prime ${p}`);
}
console.log('PASS: BPSW & chunked state machine Carmichael rejection + known primes');

// 2. Find a real 1024-bit prime via chunked stepBpswState and verify independently with 12-base MR.
let discovered1024 = null;
for (let attempt = 0; attempt < 2000 && !discovered1024; attempt++) {
  const cand = generateOddBigInt(1024);
  if (!isPrimeBPSW(cand)) continue;
  const chunked = runChunkedBpswToCompletion(cand);
  assert.equal(chunked.found.length, 1, 'Chunked BPSW must agree with isPrimeBPSW on real 1024-bit prime');
  discovered1024 = chunked.found[0];
}
assert.ok(discovered1024, 'Expected at least one 1024-bit prime within 2000 random odd candidates');
const discoveredBig = BigInt(discovered1024.fullDecimal);
assert.equal(discovered1024.bits, 1024, 'Discovered prime must be exactly 1024 bits');
assert.equal(independentIsPrimeMR(discoveredBig), true, 'Independent 12-base MR must accept discovered prime');
console.log(`PASS: Chunked 1024-bit BPSW matches single-shot & 12-base MR (${discovered1024.digits} digits)`);

// 3. Mersenne Trial Factoring finds exact proven factors and preserves prime Mersennes.
const expectedMersenneFactors = [
  { exp: 11, factor: '23' },
  { exp: 23, factor: '47' },
  { exp: 29, factor: '233' },
  { exp: 37, factor: '223' },
  { exp: 67, factor: '193707721' },
];
for (const tc of expectedMersenneFactors) {
  const state = { mersenneExp: tc.exp, mersenneTfK: tc.exp === 67 ? '1445570' : '1' };
  const res = runMersenneTfSlice(state, { kSteps: 32, kBound: 2000000n });
  assert.equal(res.eliminated?.factor ?? null, tc.factor, `M_${tc.exp} must find exact factor ${tc.factor}`);
  assert.equal(modPow(2n, BigInt(tc.exp), BigInt(tc.factor)), 1n, `Factor ${tc.factor} must divide M_${tc.exp}`);
}
for (const primeExp of [13, 17]) {
  const res = runMersenneTfSlice({ mersenneExp: primeExp, mersenneTfK: '1' }, { kSteps: 200, kBound: 150n });
  assert.equal(res.eliminated, null, `M_${primeExp} is prime and must never be eliminated`);
  assert.ok(res.survivor, `M_${primeExp} should graduate to survivor queue`);
}
console.log('PASS: Mersenne Trial Factoring exact factors & prime preservation');

// 4. Pure-Number Proth Sieve rejects composites accurately and preserves true Proth primes.
const trueProth = runProthSieveSlice({ prothN: 30, prothK: 3 }, { kSteps: 1, kMin: 3, kMax: 5 });
assert.equal(trueProth.eliminatedCount, 0, 'True Proth prime 3*2^30+1 must not be eliminated');
assert.equal(trueProth.survivors.length, 1, 'True Proth prime 3*2^30+1 must survive');
const compCheck = runProthSieveSlice({ prothN: 4, prothK: 5 }, { kSteps: 1, kMin: 3, kMax: 15 });
assert.equal(compCheck.eliminatedCount, 1, 'Proth sieve must eliminate 5*2^4+1 = 81');
assert.equal(compCheck.sampleEliminated[0].factor, '3', 'Expected smallest factor 3 for 81');
console.log('PASS: Pure-Number Proth sieve accuracy');

// 5. Deterministic Proth prover verifies 3*2^30+1 and rejects 5*2^4+1.
const proved = proveProth(3, 30);
assert.equal(proved.proven, true, '3*2^30+1 must be proven prime by Proth theorem');
assert.equal(modPow(BigInt(proved.witness), ((3n * (1n << 30n) + 1n) - 1n) >> 1n, 3n * (1n << 30n) + 1n), 3n * (1n << 30n));
const rejected = proveProth(5, 4);
assert.equal(rejected.proven, false, '5*2^4+1 = 81 must be rejected as composite');
console.log(`PASS: Proth theorem prover (3*2^30+1 witness=${proved.witness}, 5*2^4+1 rejected)`);

// 6. Warm benchmark across ALL stages of a real 1024-bit prime (worst-case combined slices).
// Warm-up V8 JIT first.
for (let i = 0; i < 4; i++) {
  runMersenneTfSlice({ mersenneExp: 136279843, mersenneTfK: '1' });
  runProthSieveSlice({ prothN: 3200000, prothK: 3 });
  stepBpswState(null, { baseCandidate: discoveredBig, presieveAttempts: 1 });
}

// 5b. Chunked autonomous Proth prover equivalence tests (prime 3*2^30+1, composite 5*2^30+1).
function runChunkedProthToCompletion(k, n, squaringsPerSlice = 8) {
  let st = null;
  let steps = 0;
  let provenPrime = null;
  let lastStage = 'idle';
  while (steps < 30) {
    const res = stepProthProverState(st, st === null ? { fixedCandidate: { k, n }, squaringsPerSlice } : { squaringsPerSlice });
    steps++;
    lastStage = res.stageAfter;
    if (res.provenPrime) {
      provenPrime = res.provenPrime;
      break;
    }
    if (res.nextState.stage === 'idle') break;
    st = res.nextState;
  }
  return { provenPrime, steps, lastStage };
}
const ppPrime = runChunkedProthToCompletion(3, 30, 8);
assert.ok(ppPrime.provenPrime, 'Chunked Proth prover must prove 3*2^30+1 prime');
assert.equal(ppPrime.provenPrime.expression, '3*2^30+1');
assert.equal(ppPrime.provenPrime.category, 'proth-cf-proven');
const ppComp = runChunkedProthToCompletion(5, 30, 8);
assert.equal(ppComp.provenPrime, null, 'Chunked Proth prover must reject composite 5*2^30+1');
assert.equal(ppComp.lastStage, 'composite_proth');
console.log(`PASS: Chunked Proth prover (3*2^30+1 proven in ${ppPrime.steps} slices, 5*2^30+1 rejected)`);

// 6. Accurate 4-track CPU benchmark avoiding Windows 15.625ms cpuUsage tick quantization.
// Measures 10 full 24-slice cycles (240 combined slices across ALL 4 tracks).
const REPS = 10;
const CYCLES = 24;
let mState = { mersenneExp: 136279843, mersenneTfK: '1' };
let pState = { prothN: 3200000, prothK: 3 };
let ppState = null;
let verifiedPrimesFound = 0;

const cpuStart = process.cpuUsage();
const wallStart = performance.now();
for (let rep = 0; rep < REPS; rep++) {
  let bState = null;
  let foundThisRep = false;
  for (let i = 0; i < CYCLES; i++) {
    const mr = runMersenneTfSlice(mState);
    const pr = runProthSieveSlice(pState);
    const br = stepBpswState(bState, bState === null && !foundThisRep ? { baseCandidate: discoveredBig, presieveAttempts: 1 } : {});
    const ppr = stepProthProverState(ppState);
    mState = { mersenneExp: mr.nextExp, mersenneTfK: mr.nextK };
    pState = { prothN: pr.nextN, prothK: pr.nextK };
    bState = br.nextState;
    ppState = ppr.nextState;
    if (br.found.length > 0) {
      foundThisRep = true;
      verifiedPrimesFound++;
    }
  }
}
const cpuDelta = process.cpuUsage(cpuStart);
const totalWallMs = performance.now() - wallStart;
const totalCpuMs = (cpuDelta.user + cpuDelta.system) / 1000;
const totalSlices = REPS * CYCLES;
const avgCpuMs = totalCpuMs / totalSlices;
const avgWallMs = totalWallMs / totalSlices;

// Per-stage worst-case CPU check (50 reps of lucas_loop on a real 1024-bit prime).
const initRes = stepBpswState({ stage: 'lucas_init', nHex: discoveredBig.toString(16) });
const lucasStart = process.cpuUsage();
for (let i = 0; i < 50; i++) {
  stepBpswState(initRes.nextState);
}
const lucasCpu = process.cpuUsage(lucasStart);
const avgLucasSliceCpuMs = (lucasCpu.user + lucasCpu.system) / 1000 / 50;

// Per-stage worst-case CPU check (50 reps of Track D 2048-bit Proth squarings).
const ppInit = stepProthProverState(null, { nStart: 2048, kMin: 3 });
const ppStart = process.cpuUsage();
for (let i = 0; i < 50; i++) {
  stepProthProverState(ppInit.nextState);
}
const ppCpu = process.cpuUsage(ppStart);
const avgProthSliceCpuMs = (ppCpu.user + ppCpu.system) / 1000 / 50;

console.log(
  `BENCHMARK (4-track CPU): ${totalSlices} slices | avgCpu=${avgCpuMs.toFixed(3)}ms | avgWall=${avgWallMs.toFixed(3)}ms | lucasCpu=${avgLucasSliceCpuMs.toFixed(3)}ms | proth2048Cpu=${avgProthSliceCpuMs.toFixed(3)}ms | primesFound=${verifiedPrimesFound}/${REPS} | config=${JSON.stringify({
    mersenneKSteps: DEFAULT_CONFIG.mersenneKSteps,
    prothKSteps: DEFAULT_CONFIG.prothKSteps,
    bpswMrBitsPerSlice: DEFAULT_CONFIG.bpswMrBitsPerSlice,
    bpswLucasBitsPerSlice: DEFAULT_CONFIG.bpswLucasBitsPerSlice,
    prothProverSquaringsPerSlice: DEFAULT_CONFIG.prothProverSquaringsPerSlice,
  })}`
);
assert.equal(verifiedPrimesFound, REPS, 'Benchmark loop must complete full 1024-bit prime discovery on every cycle');
assert.ok(avgCpuMs <= 4.0, `Average 4-track CPU slice time ${avgCpuMs.toFixed(3)}ms exceeds 4.0ms target`);
assert.ok(avgLucasSliceCpuMs <= 4.0, `Lucas slice CPU time ${avgLucasSliceCpuMs.toFixed(3)}ms exceeds 4.0ms target`);
assert.ok(avgProthSliceCpuMs <= 3.0, `Proth 2048-bit slice CPU time ${avgProthSliceCpuMs.toFixed(3)}ms exceeds 3.0ms target`);
console.log('ALL TESTS PASSED');
