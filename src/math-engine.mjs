// Mathematical core for Antigravity Prime Hunter on Cloudflare Workers Free.
// Uses strictly deterministic bounded iteration counts (never Date.now() loops)
// because Cloudflare Workers freeze wall-clock timers during synchronous execution.

const LOG10_2 = Math.log10(2);

function generateOddPrimes(count) {
  const primes = [];
  let candidate = 3;
  while (primes.length < count) {
    let isPrime = true;
    for (let i = 0; i < primes.length; i++) {
      const p = primes[i];
      if (p * p > candidate) break;
      if (candidate % p === 0) {
        isPrime = false;
        break;
      }
    }
    if (isPrime) primes.push(candidate);
    candidate += 2;
  }
  return primes;
}

export const SMALL_PRIMES = generateOddPrimes(256);
export const SMALL_PRIMES_BIG = SMALL_PRIMES.map((p) => BigInt(p));
export const TF_FILTER_PRIMES = [3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n];

// Default deterministic per-invocation bounds calibrated for <= 4 ms median / <= 6 ms p95 on Workers Free (10 ms hard limit).
export const DEFAULT_CONFIG = {
  bpswBitLength: 1024,
  bpswPresieveAttempts: 32,
  bpswPresievePrimeCount: 128,
  bpswMrBitsPerSlice: 256,
  bpswLucasBitsPerSlice: 64,
  mersenneKSteps: 192,
  mersenneKBound: 2000n,
  prothKSteps: 256,
  prothSievePrimeCount: 160,
  prothKMin: 3,
  prothKMax: 9999,
  prothProverNStart: 2048,
  prothProverKMin: 3,
  prothProverKMax: 9999,
  prothProverPresieveAttempts: 32,
  prothProverSievePrimeCount: 160,
  prothProverSquaringsPerSlice: 96,
};

function modPowNum(base, exp, mod) {
  let result = 1;
  let b = base % mod;
  let e = exp;
  while (e > 0) {
    if (e & 1) result = (result * b) % mod;
    e >>>= 1;
    if (e > 0) b = (b * b) % mod;
  }
  return result;
}

function modNorm(x, m) {
  const r = x % m;
  return r < 0n ? r + m : r;
}

export function modPow(base, exp, mod) {
  if (mod === 1n) return 0n;
  let result = 1n;
  let b = modNorm(base, mod);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % mod;
    e >>= 1n;
    if (e > 0n) b = (b * b) % mod;
  }
  return result;
}

export function gcd(a, b) {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

export function jacobi(aInput, nInput) {
  if (nInput <= 0n || (nInput & 1n) === 0n) {
    throw new RangeError('Jacobi modulus must be a positive odd integer');
  }
  let a = modNorm(aInput, nInput);
  let n = nInput;
  let result = 1;
  while (a !== 0n) {
    while ((a & 1n) === 0n) {
      a >>= 1n;
      const r = n & 7n;
      if (r === 3n || r === 5n) result = -result;
    }
    const tmp = a;
    a = n;
    n = tmp;
    if ((a & 3n) === 3n && (n & 3n) === 3n) result = -result;
    a %= n;
  }
  return n === 1n ? result : 0;
}

function isPerfectSquare(n) {
  if (n < 0n) return false;
  if (n < 2n) return true;
  let bitLength = n.toString(2).length;
  let x = 1n << BigInt((bitLength + 1) >> 1);
  while (true) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x * x === n;
    x = y;
  }
}

export function millerRabinBase(n, base) {
  if (n < 2n) return false;
  if (n === 2n || n === 3n) return true;
  if ((n & 1n) === 0n) return false;
  if (n === base) return true;
  if (base <= 1n || base >= n) {
    base = modNorm(base, n - 2n) + 2n;
  }

  let d = n - 1n;
  let s = 0;
  while ((d & 1n) === 0n) {
    d >>= 1n;
    s++;
  }

  let x = modPow(base, d, n);
  if (x === 1n || x === n - 1n) return true;
  for (let r = 1; r < s; r++) {
    x = (x * x) % n;
    if (x === n - 1n) return true;
    if (x === 1n) return false;
  }
  return false;
}

function div2Mod(x, n) {
  let v = modNorm(x, n);
  if (v & 1n) v += n;
  return (v >> 1n) % n;
}

export function strongLucasPRP(n) {
  if (n < 2n) return false;
  if (n === 2n) return true;
  if ((n & 1n) === 0n) return false;
  if (isPerfectSquare(n)) return false;

  // Selfridge's Method A parameter selection.
  let dAbs = 5n;
  let sign = 1n;
  let d = 5n;
  let foundD = false;
  for (let i = 0; i < 64; i++) {
    d = sign * dAbs;
    const j = jacobi(d, n);
    if (j === 0) {
      const g = gcd(d, n);
      if (g > 1n && g < n) return false;
    } else if (j === -1) {
      foundD = true;
      break;
    }
    dAbs += 2n;
    sign = -sign;
  }
  if (!foundD) return false;

  const p = 1n;
  const q = (1n - d) / 4n;
  const gq = gcd(q, n);
  if (gq > 1n && gq < n) return false;

  let m = n + 1n;
  let s = 0;
  while ((m & 1n) === 0n) {
    m >>= 1n;
    s++;
  }

  const bits = m.toString(2);
  let u = 1n;
  let v = p;
  let qk = modNorm(q, n);

  for (let i = 1; i < bits.length; i++) {
    // Doubling step: (U_{2k}, V_{2k}, Q^{2k})
    const u2 = (u * v) % n;
    const v2 = modNorm(v * v - 2n * qk, n);
    qk = (qk * qk) % n;
    u = u2;
    v = v2;

    if (bits[i] === '1') {
      // Addition step: (U_{2k+1}, V_{2k+1}, Q^{2k+1})
      const un = div2Mod(p * u + v, n);
      const vn = div2Mod(d * u + p * v, n);
      u = un;
      v = vn;
      qk = modNorm(qk * q, n);
    }
  }

  if (u === 0n || v === 0n) return true;
  for (let r = 1; r < s; r++) {
    v = modNorm(v * v - 2n * qk, n);
    qk = (qk * qk) % n;
    if (v === 0n) return true;
  }
  return false;
}

export function isPrimeBPSW(n) {
  if (n < 2n) return false;
  if (n === 2n) return true;
  if ((n & 1n) === 0n) return false;

  for (let i = 0; i < SMALL_PRIMES_BIG.length; i++) {
    const p = SMALL_PRIMES_BIG[i];
    if (n === p) return true;
    if (n % p === 0n) return false;
  }

  if (!millerRabinBase(n, 2n)) return false;
  return strongLucasPRP(n);
}

export function isSmallPrimeInt(n) {
  if (n < 2) return false;
  if (n === 2 || n === 3) return true;
  if (n % 2 === 0 || n % 3 === 0) return false;
  const limit = Math.floor(Math.sqrt(n));
  for (let i = 5; i <= limit; i += 6) {
    if (n % i === 0 || n % (i + 2) === 0) return false;
  }
  return true;
}

export function nextPrimeInt(start) {
  let n = Math.max(2, Math.floor(start));
  if (n === 2) return 2;
  if (n % 2 === 0) n++;
  while (!isSmallPrimeInt(n)) {
    n += 2;
  }
  return n;
}

export function generateOddBigInt(bits) {
  if (bits < 8 || bits % 8 !== 0) {
    throw new RangeError('Bit length must be a multiple of 8 and >= 8');
  }
  const byteLen = bits / 8;
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  bytes[0] |= 0x80; // Force exact bit length
  bytes[byteLen - 1] |= 0x01; // Force odd candidate
  let hex = '';
  for (let i = 0; i < byteLen; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return BigInt('0x' + hex);
}

// Track C: Resumable chunked 1024-bit BPSW state machine for Workers Free (<= 4 ms CPU/slice).
export function stepBpswState(state, options = {}) {
  const bits = options.bits ?? DEFAULT_CONFIG.bpswBitLength;
  const presieveAttempts = options.presieveAttempts ?? DEFAULT_CONFIG.bpswPresieveAttempts;
  const sieveCount = Math.min(
    options.sievePrimeCount ?? DEFAULT_CONFIG.bpswPresievePrimeCount,
    SMALL_PRIMES_BIG.length
  );
  const mrBitsPerSlice = options.mrBitsPerSlice ?? DEFAULT_CONFIG.bpswMrBitsPerSlice;
  const lucasBitsPerSlice = options.lucasBitsPerSlice ?? DEFAULT_CONFIG.bpswLucasBitsPerSlice;

  let st = state && typeof state === 'object' ? { ...state } : null;
  const stageBefore = st ? st.stage : 'idle';
  let tested = 0;
  let presievedOut = 0;
  const found = [];

  if (!st) {
    const base = options.baseCandidate ?? generateOddBigInt(bits);
    const remainders = new Int32Array(sieveCount);
    for (let i = 0; i < sieveCount; i++) {
      remainders[i] = Number(base % SMALL_PRIMES_BIG[i]);
    }

    let survivor = null;
    for (let step = 0; step < presieveAttempts; step++) {
      tested++;
      const offset = step * 2;
      const cand = base + BigInt(offset);
      let composite = false;
      for (let i = 0; i < sieveCount; i++) {
        const p = SMALL_PRIMES[i];
        if ((remainders[i] + offset) % p === 0 && cand !== SMALL_PRIMES_BIG[i]) {
          composite = true;
          break;
        }
      }
      if (composite) {
        presievedOut++;
        continue;
      }
      survivor = cand;
      break;
    }

    if (!survivor) {
      return {
        nextState: null,
        tested,
        presievedOut,
        stageBefore,
        stageAfter: 'idle',
        found,
      };
    }

    let d = survivor - 1n;
    let s = 0;
    while ((d & 1n) === 0n) {
      d >>= 1n;
      s++;
    }
    st = {
      stage: 'mr_pow',
      nHex: survivor.toString(16),
      s,
      bitIdx: 0,
      resHex: '1',
    };
  }

  if (st.stage === 'mr_pow') {
    const n = BigInt('0x' + st.nHex);
    const s = Number(st.s);
    const dBits = ((n - 1n) >> BigInt(s)).toString(2);
    let res = BigInt('0x' + st.resHex);
    const startIdx = Number(st.bitIdx);
    const endIdx = Math.min(dBits.length, startIdx + mrBitsPerSlice);

    for (let i = startIdx; i < endIdx; i++) {
      res = (res * res) % n;
      if (dBits[i] === '1') {
        res = (res << 1n) % n;
      }
    }

    if (endIdx < dBits.length) {
      return {
        nextState: {
          stage: 'mr_pow',
          nHex: st.nHex,
          s,
          bitIdx: endIdx,
          resHex: res.toString(16),
        },
        tested,
        presievedOut,
        stageBefore,
        stageAfter: 'mr_pow',
        found,
      };
    }

    let mrPass = res === 1n || res === n - 1n;
    if (!mrPass) {
      for (let r = 1; r < s; r++) {
        res = (res * res) % n;
        if (res === n - 1n) {
          mrPass = true;
          break;
        }
        if (res === 1n) break;
      }
    }

    if (!mrPass) {
      return {
        nextState: null,
        tested,
        presievedOut,
        stageBefore,
        stageAfter: 'composite_mr',
        found,
      };
    }

    return {
      nextState: {
        stage: 'lucas_init',
        nHex: st.nHex,
      },
      tested,
      presievedOut,
      stageBefore,
      stageAfter: 'lucas_init',
      found,
    };
  }

  if (st.stage === 'lucas_init') {
    const n = BigInt('0x' + st.nHex);
    if (isPerfectSquare(n)) {
      return { nextState: null, tested, presievedOut, stageBefore, stageAfter: 'composite_square', found };
    }

    let dAbs = 5n;
    let sign = 1n;
    let d = 5n;
    let foundD = false;
    for (let i = 0; i < 64; i++) {
      d = sign * dAbs;
      const j = jacobi(d, n);
      if (j === 0) {
        const g = gcd(d, n);
        if (g > 1n && g < n) {
          return { nextState: null, tested, presievedOut, stageBefore, stageAfter: 'composite_jacobi', found };
        }
      } else if (j === -1) {
        foundD = true;
        break;
      }
      dAbs += 2n;
      sign = -sign;
    }
    if (!foundD) {
      return { nextState: null, tested, presievedOut, stageBefore, stageAfter: 'composite_no_d', found };
    }

    const q = (1n - d) / 4n;
    const gq = gcd(q, n);
    if (gq > 1n && gq < n) {
      return { nextState: null, tested, presievedOut, stageBefore, stageAfter: 'composite_gcd_q', found };
    }

    let m = n + 1n;
    let sm = 0;
    while ((m & 1n) === 0n) {
      m >>= 1n;
      sm++;
    }

    return {
      nextState: {
        stage: 'lucas_loop',
        nHex: st.nHex,
        dStr: d.toString(10),
        qStr: q.toString(10),
        sm,
        bitIdx: 1,
        uHex: '1',
        vHex: '1',
        qkHex: modNorm(q, n).toString(16),
      },
      tested,
      presievedOut,
      stageBefore,
      stageAfter: 'lucas_loop',
      found,
    };
  }

  if (st.stage === 'lucas_loop') {
    const n = BigInt('0x' + st.nHex);
    const d = BigInt(st.dStr);
    const q = BigInt(st.qStr);
    const sm = Number(st.sm);
    const mBits = ((n + 1n) >> BigInt(sm)).toString(2);

    let u = BigInt('0x' + st.uHex);
    let v = BigInt('0x' + st.vHex);
    let qk = BigInt('0x' + st.qkHex);
    const startIdx = Number(st.bitIdx);
    const endIdx = Math.min(mBits.length, startIdx + lucasBitsPerSlice);

    for (let i = startIdx; i < endIdx; i++) {
      const u2 = (u * v) % n;
      const v2 = modNorm(v * v - 2n * qk, n);
      qk = (qk * qk) % n;
      u = u2;
      v = v2;

      if (mBits[i] === '1') {
        const un = div2Mod(u + v, n);
        const vn = div2Mod(d * u + v, n);
        u = un;
        v = vn;
        qk = modNorm(qk * q, n);
      }
    }

    if (endIdx < mBits.length) {
      return {
        nextState: {
          stage: 'lucas_loop',
          nHex: st.nHex,
          dStr: st.dStr,
          qStr: st.qStr,
          sm,
          bitIdx: endIdx,
          uHex: u.toString(16),
          vHex: v.toString(16),
          qkHex: qk.toString(16),
        },
        tested,
        presievedOut,
        stageBefore,
        stageAfter: 'lucas_loop',
        found,
      };
    }

    let lucasPass = u === 0n || v === 0n;
    if (!lucasPass) {
      for (let r = 1; r < sm; r++) {
        v = modNorm(v * v - 2n * qk, n);
        qk = (qk * qk) % n;
        if (v === 0n) {
          lucasPass = true;
          break;
        }
      }
    }

    if (lucasPass) {
      const fullDecimal = n.toString(10);
      const fullHex = n.toString(16);
      found.push({
        category: 'bpsw-1024',
        expression: `${n.toString(2).length}-bit BPSW`,
        bits: n.toString(2).length,
        digits: fullDecimal.length,
        fullDecimal,
        fullHex,
        proofMethod: 'BPSW (MR-2 + Strong Lucas)',
        proofWitness: `base=2, Selfridge D=${st.dStr}`,
      });
      return {
        nextState: null,
        tested,
        presievedOut,
        stageBefore,
        stageAfter: 'found_prime',
        found,
      };
    }

    return {
      nextState: null,
      tested,
      presievedOut,
      stageBefore,
      stageAfter: 'composite_lucas',
      found,
    };
  }

  return { nextState: null, tested, presievedOut, stageBefore, stageAfter: 'idle', found };
}

// Track A: Mersenne world-record Trial Factoring sieve (M_p = 2^p - 1).
export function runMersenneTfSlice(state, options = {}) {
  const kSteps = options.kSteps ?? DEFAULT_CONFIG.mersenneKSteps;
  const kBound = options.kBound !== undefined ? BigInt(options.kBound) : DEFAULT_CONFIG.mersenneKBound;

  let p = isSmallPrimeInt(Number(state.mersenneExp))
    ? Number(state.mersenneExp)
    : nextPrimeInt(Number(state.mersenneExp));
  let k = BigInt(state.mersenneTfK || '1');
  if (k < 1n) k = 1n;

  const pBig = BigInt(p);
  const twoP = 2n * pBig;
  let tested = 0;
  let eliminated = null;
  let survivor = null;

  for (let i = 0; i < kSteps; i++) {
    const q = twoP * k + 1n;
    const mod8 = q & 7n;
    tested++;

    if (mod8 === 1n || mod8 === 7n) {
      let divisibleBySmall = false;
      for (let j = 0; j < TF_FILTER_PRIMES.length; j++) {
        const sp = TF_FILTER_PRIMES[j];
        if (q !== sp && q % sp === 0n) {
          divisibleBySmall = true;
          break;
        }
      }

      if (!divisibleBySmall && modPow(2n, pBig, q) === 1n) {
        const estDigits = Math.floor(p * LOG10_2) + 1;
        eliminated = {
          track: 'mersenne-tf',
          expression: `2^${p}-1`,
          paramK: k.toString(10),
          paramN: p,
          estDigits,
          sieveDepth: `k=${k.toString(10)}`,
          factor: q.toString(10),
        };
        p = nextPrimeInt(p + 1);
        k = 1n;
        break;
      }
    }

    k += 1n;
    if (k > kBound) {
      const estDigits = Math.floor(p * LOG10_2) + 1;
      survivor = {
        track: 'mersenne-tf',
        expression: `2^${p}-1`,
        paramK: kBound.toString(10),
        paramN: p,
        estDigits,
        sieveDepth: `TF k<=${kBound.toString(10)}`,
      };
      p = nextPrimeInt(p + 1);
      k = 1n;
      break;
    }
  }

  return {
    nextExp: p,
    nextK: k.toString(10),
    tested,
    eliminated,
    survivor,
  };
}

// Track B: Top-5000 Proth Sieve (N = k * 2^n + 1).
export function runProthSieveSlice(state, options = {}) {
  const kSteps = options.kSteps ?? DEFAULT_CONFIG.prothKSteps;
  const sieveCount = Math.min(
    options.sievePrimeCount ?? DEFAULT_CONFIG.prothSievePrimeCount,
    SMALL_PRIMES.length
  );
  const kMin = options.kMin ?? DEFAULT_CONFIG.prothKMin;
  const kMax = options.kMax ?? DEFAULT_CONFIG.prothKMax;

  let n = Number(state.prothN || 3200000);
  let k = Number(state.prothK || kMin);
  if (k % 2 === 0) k += 1;
  if (k < kMin) k = kMin;

  const twoPowMod = new Int32Array(sieveCount);
  for (let i = 0; i < sieveCount; i++) {
    // Pure Number modular exponentiation is exact here since max sieve prime q <= 1621 (q*q << 2^53).
    twoPowMod[i] = modPowNum(2, n, SMALL_PRIMES[i]);
  }

  let tested = 0;
  let eliminatedCount = 0;
  const survivors = [];
  const sampleEliminated = [];

  for (let step = 0; step < kSteps; step++) {
    if (k > kMax) {
      n += 1;
      k = kMin;
      break;
    }

    tested++;
    let factor = 0;
    for (let i = 0; i < sieveCount; i++) {
      const q = SMALL_PRIMES[i];
      if ((k * twoPowMod[i] + 1) % q === 0) {
        factor = q;
        break;
      }
    }

    if (factor > 0) {
      eliminatedCount++;
      if (sampleEliminated.length < 1) {
        sampleEliminated.push({
          expression: `${k}*2^${n}+1`,
          k,
          n,
          factor: String(factor),
        });
      }
    } else {
      const estDigits = Math.floor(n * LOG10_2 + Math.log10(k)) + 1;
      survivors.push({
        track: 'proth-top5000',
        expression: `${k}*2^${n}+1`,
        paramK: String(k),
        paramN: n,
        estDigits,
        sieveDepth: `primes<=${SMALL_PRIMES[sieveCount - 1]}`,
      });
    }

    k += 2;
  }

  return {
    nextN: n,
    nextK: k,
    tested,
    eliminatedCount,
    survivors,
    sampleEliminated,
  };
}

// Deterministic Proth's Theorem prover:
// If k is odd, k < 2^n, N = k * 2^n + 1, and a^((N-1)/2) === -1 (mod N),
// then N is PROVEN prime with no probability of error.
export function proveProth(kInput, nInput, maxBase = 200) {
  const k = BigInt(kInput);
  const n = BigInt(nInput);
  if (k <= 0n || (k & 1n) === 0n) {
    throw new RangeError('k must be a positive odd integer');
  }
  if (n < 1n) {
    throw new RangeError('n must be >= 1');
  }
  if (k >= (1n << n)) {
    throw new RangeError('Proth condition violated: require k < 2^n');
  }

  const N = k * (1n << n) + 1n;
  const half = (N - 1n) >> 1n;
  const expression = `${k.toString(10)}*2^${n.toString(10)}+1`;
  const digits = N.toString(10).length;

  for (let aNum = 2; aNum <= maxBase; aNum++) {
    const a = BigInt(aNum);
    if (jacobi(a, N) !== -1) continue;
    const r = modPow(a, half, N);
    if (r === N - 1n) {
      return {
        proven: true,
        expression,
        witness: aNum,
        digits,
        fullDecimal: N.toString(10),
        fullHex: N.toString(16),
      };
    }
    // Since (a/N) = -1, if N were prime then Euler's criterion guarantees r === -1 (mod N).
    return {
      proven: false,
      expression,
      witness: aNum,
      digits,
      reason: 'Failed Proth criterion (proven composite)',
    };
  }

  return {
    proven: false,
    expression,
    witness: null,
    digits,
    reason: `No quadratic non-residue found up to ${maxBase}`,
  };
}

// Track D: Autonomous chunked deterministic Proth's Theorem prover (default 2048-bit / ~617 digits).
// Executes bounded modular squarings per Cloudflare Worker invocation (zero local PC required).
export function stepProthProverState(state, options = {}) {
  const nStart = Number(options.nStart ?? DEFAULT_CONFIG.prothProverNStart);
  const kMin = Number(options.kMin ?? DEFAULT_CONFIG.prothProverKMin);
  const kMax = Number(options.kMax ?? DEFAULT_CONFIG.prothProverKMax);
  const presieveAttempts = Number(options.presieveAttempts ?? DEFAULT_CONFIG.prothProverPresieveAttempts);
  const sieveCount = Math.min(
    Number(options.sievePrimeCount ?? DEFAULT_CONFIG.prothProverSievePrimeCount),
    SMALL_PRIMES.length
  );
  const squaringsPerSlice = Number(options.squaringsPerSlice ?? DEFAULT_CONFIG.prothProverSquaringsPerSlice);
  const maxBase = Number(options.maxBase ?? 200);

  const st = state && typeof state === 'object' ? { ...state } : null;
  const stageBefore = st ? st.stage : 'idle';
  let tested = 0;
  let presievedOut = 0;

  if (!st || st.stage === 'idle') {
    let n = Number(st?.nextN ?? nStart);
    let k = Number(st?.nextK ?? kMin);
    if (k % 2 === 0) k += 1;
    if (k < kMin) k = kMin;
    if (k > kMax) {
      n += 1;
      k = kMin;
    }

    let chosenK = 0;
    let chosenN = n;
    if (options.fixedCandidate) {
      chosenK = Number(options.fixedCandidate.k);
      chosenN = Number(options.fixedCandidate.n);
      tested = 1;
    } else {
      const twoPowMod = new Int32Array(sieveCount);
      for (let i = 0; i < sieveCount; i++) {
        twoPowMod[i] = modPowNum(2, n, SMALL_PRIMES[i]);
      }

      for (let step = 0; step < presieveAttempts; step++) {
        if (k > kMax) {
          n += 1;
          k = kMin;
          break;
        }
        tested++;
        let composite = false;
        for (let i = 0; i < sieveCount; i++) {
          const q = SMALL_PRIMES[i];
          if ((k * twoPowMod[i] + 1) % q === 0) {
            composite = true;
            break;
          }
        }
        if (composite) {
          presievedOut++;
          k += 2;
          continue;
        }
        chosenK = k;
        chosenN = n;
        break;
      }
    }

    if (!chosenK) {
      return {
        nextState: { stage: 'idle', nextN: n, nextK: k },
        tested,
        presievedOut,
        stageBefore,
        stageAfter: 'idle',
        provenPrime: null,
      };
    }

    const kBig = BigInt(chosenK);
    const nBig = BigInt(chosenN);
    if (kBig <= 0n || (kBig & 1n) === 0n || nBig < 1n || kBig >= (1n << nBig)) {
      const nextK = chosenK + 2 > kMax ? kMin : chosenK + 2;
      const nextN = chosenK + 2 > kMax ? chosenN + 1 : chosenN;
      return {
        nextState: { stage: 'idle', nextN, nextK },
        tested,
        presievedOut,
        stageBefore,
        stageAfter: 'invalid_proth_bounds',
        provenPrime: null,
      };
    }

    const N = kBig * (1n << nBig) + 1n;
    let witness = 0;
    for (let aNum = 2; aNum <= maxBase; aNum++) {
      if (jacobi(BigInt(aNum), N) === -1) {
        witness = aNum;
        break;
      }
    }

    if (!witness) {
      const nextK = chosenK + 2 > kMax ? kMin : chosenK + 2;
      const nextN = chosenK + 2 > kMax ? chosenN + 1 : chosenN;
      return {
        nextState: { stage: 'idle', nextN, nextK },
        tested,
        presievedOut,
        stageBefore,
        stageAfter: 'no_witness',
        provenPrime: null,
      };
    }

    // Initialize x_0 = a^k mod N (fast because k <= 9999, <= 14 bits).
    const x0 = modPow(BigInt(witness), kBig, N);
    return {
      nextState: {
        stage: 'sq',
        k: chosenK,
        n: chosenN,
        a: witness,
        step: 0,
        target: chosenN - 1,
        xHex: x0.toString(16),
      },
      tested,
      presievedOut,
      stageBefore,
      stageAfter: 'sq',
      provenPrime: null,
    };
  }

  if (st.stage === 'sq') {
    const k = Number(st.k);
    const n = Number(st.n);
    const a = Number(st.a);
    const target = Number(st.target);
    const startStep = Number(st.step);
    const endStep = Math.min(target, startStep + squaringsPerSlice);

    const N = BigInt(k) * (1n << BigInt(n)) + 1n;
    let x = BigInt('0x' + st.xHex);
    for (let i = startStep; i < endStep; i++) {
      x = (x * x) % N;
    }

    if (endStep < target) {
      return {
        nextState: {
          stage: 'sq',
          k,
          n,
          a,
          step: endStep,
          target,
          xHex: x.toString(16),
        },
        tested,
        presievedOut,
        stageBefore,
        stageAfter: 'sq',
        provenPrime: null,
      };
    }

    const nextK = k + 2 > kMax ? kMin : k + 2;
    const nextN = k + 2 > kMax ? n + 1 : n;

    if (x === N - 1n) {
      const fullDecimal = N.toString(10);
      const fullHex = N.toString(16);
      const provenPrime = {
        category: 'proth-cf-proven',
        expression: `${k}*2^${n}+1`,
        bits: N.toString(2).length,
        digits: fullDecimal.length,
        fullDecimal,
        fullHex,
        proofMethod: 'Proth Theorem (Cloudflare Autonomous)',
        proofWitness: `a=${a}, a^((N-1)/2) === -1 (mod N)`,
      };
      return {
        nextState: { stage: 'idle', nextN, nextK },
        tested,
        presievedOut,
        stageBefore,
        stageAfter: 'proven_prime',
        provenPrime,
      };
    }

    return {
      nextState: { stage: 'idle', nextN, nextK },
      tested,
      presievedOut,
      stageBefore,
      stageAfter: 'composite_proth',
      provenPrime: null,
    };
  }

  return {
    nextState: { stage: 'idle', nextN: nStart, nextK: kMin },
    tested,
    presievedOut,
    stageBefore,
    stageAfter: 'idle',
    provenPrime: null,
  };
}
