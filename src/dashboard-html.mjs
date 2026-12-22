export function renderDashboardHtml(origin) {
  const safeOrigin = String(origin || '').replace(/[<>"'&]/g, '');
  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Antigravity Prime Hunter — Cloudflare Edge Engine</title>
<meta name="description" content="Pencari bilangan prima 3-jalur di Cloudflare Workers Free (batas keras <= 10% kuota bulanan) dengan pre-sieve Mersenne, Proth Top-5000, dan lanjutan BPSW 1024-bit." />
<style>
  :root {
    --bg: #0c1017;
    --surface: #131922;
    --surface-elevated: #18202c;
    --border: #253041;
    --border-strong: #324157;
    --text: #eef2f6;
    --text-muted: #9aa7b8;
    --text-dim: #738297;
    --primary: #10b981;
    --primary-dim: rgba(16, 185, 129, 0.14);
    --amber: #f59e0b;
    --amber-dim: rgba(245, 158, 11, 0.14);
    --sky: #38bdf8;
    --sky-dim: rgba(56, 189, 248, 0.14);
    --danger: #f43f5e;
    --danger-dim: rgba(244, 63, 94, 0.14);
    --radius-sm: 6px;
    --radius-md: 10px;
    --radius-lg: 14px;
    --font-sans: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    --font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }

  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: var(--bg);
    color: var(--text);
    font-family: var(--font-sans);
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
  }
  a { color: var(--sky); text-decoration: none; }
  a:hover { text-decoration: underline; }
  code, pre, .mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }

  .wrap {
    max-width: 1180px;
    margin: 0 auto;
    padding: 24px 20px 64px;
  }

  .topbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 20px;
    border-bottom: 1px solid var(--border);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .brand-mark {
    width: 38px;
    height: 38px;
    border-radius: var(--radius-sm);
    background: var(--primary-dim);
    border: 1px solid rgba(16, 185, 129, 0.35);
    display: grid;
    place-items: center;
    color: var(--primary);
  }
  .brand h1 {
    margin: 0;
    font-size: 20px;
    font-weight: 600;
    letter-spacing: -0.015em;
  }
  .brand p {
    margin: 2px 0 0;
    font-size: 13px;
    color: var(--text-muted);
  }
  .live-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 7px 12px;
    border-radius: 999px;
    border: 1px solid var(--border-strong);
    background: var(--surface);
    font-size: 12px;
    color: var(--text-muted);
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--primary);
  }
  .dot.warn { background: var(--amber); }

  .section { margin-top: 26px; }
  .section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 12px;
  }
  .section-title {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
  }
  .section-meta {
    font-size: 12px;
    color: var(--text-dim);
  }

  .budget-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 12px;
  }
  .metric-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 14px 16px;
  }
  .metric-label {
    font-size: 12px;
    color: var(--text-muted);
    margin-bottom: 6px;
  }
  .metric-value {
    font-size: 24px;
    font-weight: 600;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.02em;
  }
  .metric-sub {
    margin-top: 4px;
    font-size: 12px;
    color: var(--text-dim);
  }
  .bar-track {
    margin-top: 10px;
    height: 5px;
    background: var(--surface-elevated);
    border-radius: 999px;
    overflow: hidden;
  }
  .bar-fill {
    height: 100%;
    background: var(--primary);
    width: 0%;
    transition: width 250ms ease;
  }
  .bar-fill.amber { background: var(--amber); }

  .record-banner {
    background: var(--surface);
    border: 1px solid var(--border-strong);
    border-left: 3px solid var(--amber);
    border-radius: var(--radius-md);
    padding: 18px 20px;
  }
  .record-banner.has-record {
    border-left-color: var(--primary);
  }
  .record-head {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 8px;
  }
  .record-head h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
  }
  .badge {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 600;
    font-family: var(--font-mono);
  }
  .badge-emerald { background: var(--primary-dim); color: var(--primary); }
  .badge-amber { background: var(--amber-dim); color: var(--amber); }
  .badge-sky { background: var(--sky-dim); color: var(--sky); }
  .badge-muted { background: var(--surface-elevated); color: var(--text-muted); }

  .tracks-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
    gap: 14px;
  }
  .panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 18px;
  }
  .panel-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 10px;
  }
  .panel-title h3 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
  }
  .panel-desc {
    margin: 0 0 14px;
    font-size: 13px;
    color: var(--text-muted);
  }
  .kv-list {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 6px 12px;
    font-size: 13px;
  }
  .kv-list dt { color: var(--text-dim); margin: 0; }
  .kv-list dd {
    margin: 0;
    text-align: right;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    color: var(--text);
  }

  .table-wrap {
    overflow-x: auto;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  th, td {
    padding: 10px 14px;
    border-bottom: 1px solid var(--border);
    text-align: left;
    vertical-align: top;
  }
  th {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-dim);
    background: var(--surface-elevated);
    font-weight: 600;
  }
  tr:last-child td { border-bottom: none; }
  .num { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
  .break-all { word-break: break-all; }

  .btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    padding: 6px 12px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface-elevated);
    color: var(--text);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
  }
  .btn:hover { border-color: var(--sky); }
  .btn:focus-visible { outline: 2px solid var(--sky); outline-offset: 2px; }

  .tab-bar {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 12px;
  }
  .tab-btn {
    min-height: 38px;
    padding: 6px 14px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-muted);
    font-size: 13px;
    cursor: pointer;
  }
  .tab-btn.active {
    border-color: var(--primary);
    background: var(--primary-dim);
    color: var(--text);
  }

  .code-block {
    margin: 10px 0 0;
    padding: 12px 14px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: #090d13;
    color: #d6e2f0;
    font-family: var(--font-mono);
    font-size: 12px;
    overflow-x: auto;
    white-space: pre;
  }

  .steps {
    margin: 0;
    padding-left: 20px;
    font-size: 13px;
    color: var(--text-muted);
  }
  .steps li { margin-bottom: 8px; }
  .steps strong { color: var(--text); }

  details summary {
    cursor: pointer;
    color: var(--sky);
    font-size: 12px;
  }
  .empty {
    padding: 16px;
    font-size: 13px;
    color: var(--text-muted);
  }
  footer {
    margin-top: 40px;
    padding-top: 16px;
    border-top: 1px solid var(--border);
    font-size: 12px;
    color: var(--text-dim);
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 8px;
  }
  .error-note {
    margin-top: 12px;
    padding: 10px 14px;
    border-radius: var(--radius-sm);
    border: 1px solid rgba(244, 63, 94, 0.45);
    background: var(--danger-dim);
    color: #fecdd3;
    font-size: 13px;
    display: none;
  }
</style>
</head>
<body>
<div class="wrap">
  <header class="topbar">
    <div class="brand">
      <div class="brand-mark" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
        </svg>
      </div>
      <div>
        <h1>Antigravity Prime Hunter</h1>
        <p>Cloudflare Workers Free + D1 — 3-Jalur Siever &amp; Lanjutan Ledger BPSW</p>
      </div>
    </div>
    <div class="live-pill">
      <span class="dot" id="status-dot"></span>
      <span id="status-text">Memuat telemetri edge...</span>
    </div>
  </header>

  <div class="error-note" id="error-banner"></div>

  <section class="section">
    <div class="section-head">
      <h2 class="section-title">Anggaran Kuota Cloudflare Free (Batas Keras &le; 10%)</h2>
      <span class="section-meta" id="budget-day">UTC —</span>
    </div>
    <div class="budget-grid">
      <div class="metric-card">
        <div class="metric-label">Request Worker / Hari</div>
        <div class="metric-value" id="b-req-val">—</div>
        <div class="metric-sub" id="b-req-sub">Limit 100.000/hari · cap keras 8.000 (8,0%)</div>
        <div class="bar-track"><div class="bar-fill" id="b-req-bar"></div></div>
      </div>
      <div class="metric-card">
        <div class="metric-label">D1 Row Writes / Hari</div>
        <div class="metric-value" id="b-d1-val">—</div>
        <div class="metric-sub" id="b-d1-sub">Limit 100.000/hari · cap keras 4.800 (4,8%)</div>
        <div class="bar-track"><div class="bar-fill amber" id="b-d1-bar"></div></div>
      </div>
      <div class="metric-card">
        <div class="metric-label">KV Writes</div>
        <div class="metric-value">0</div>
        <div class="metric-sub">0,00% dari limit 1.000/hari (tidak dipakai)</div>
        <div class="bar-track"><div class="bar-fill" style="width:0%"></div></div>
      </div>
      <div class="metric-card">
        <div class="metric-label">Proyeksi Bulanan Cron</div>
        <div class="metric-value" id="b-mo-val">1,44%</div>
        <div class="metric-sub" id="b-mo-sub">1.440 cron/hari · target CPU &le; 5 ms / run</div>
        <div class="bar-track"><div class="bar-fill" id="b-mo-bar" style="width:14.4%"></div></div>
      </div>
    </div>
  </section>

  <section class="section">
    <div class="section-head">
      <h2 class="section-title">Angka Rekor Dunia &amp; Prima Terbukti</h2>
      <span class="section-meta">Setiap bukti dari <code>POST /api/work/submit</code> tampil otomatis di sini</span>
    </div>
    <div class="record-banner" id="record-panel">
      <div class="record-head">
        <h2>Status Pencarian Rekor</h2>
        <span class="badge badge-amber" id="record-badge">MENUNGGU PEMBUKTIAN NATIVE</span>
      </div>
      <div id="record-body" class="empty" style="padding:0">
        Belum ada prima ukuran Top-5000 (&ge; 957.000 digit) yang terbukti penuh. Edge Worker terus menyaring kandidat murah 24/7 dan menyimpannya ke antrean <code>record_candidates</code> untuk dibuktikan dengan PRST/LLR2/PFGW/GpuOwl.
      </div>
    </div>
  </section>

  <section class="section">
    <div class="section-head">
      <h2 class="section-title">Status 3 Jalur Pencarian</h2>
      <span class="section-meta" id="last-run-meta">Run terakhir: —</span>
    </div>
    <div class="tracks-grid">
      <article class="panel">
        <div class="panel-title">
          <h3>Track A — Mersenne TF Sieve</h3>
          <span class="badge badge-amber">2^p - 1</span>
        </div>
        <p class="panel-desc">Trial factoring faktor q = 2kp + 1 (q &equiv; &plusmn;1 mod 8) di atas rekor dunia M136279841 (&gt; 41 juta digit).</p>
        <dl class="kv-list">
          <dt>Eksponen saat ini (p)</dt><dd id="m-exp">—</dd>
          <dt>Posisi k</dt><dd id="m-k">—</dd>
          <dt>Faktor k diuji</dt><dd id="m-tested">0</dd>
          <dt>Komposit tereliminasi</dt><dd id="m-elim">0</dd>
          <dt>Survivor masuk antrean</dt><dd id="m-surv">0</dd>
        </dl>
      </article>

      <article class="panel">
        <div class="panel-title">
          <h3>Track B — Proth Top-5000 Sieve</h3>
          <span class="badge badge-emerald">k&middot;2^n + 1</span>
        </div>
        <p class="panel-desc">Menyaring kandidat &ge; 963.296 digit (di atas ambang t5k.org ~957.000 digit) dengan 160 prima ganjil pertama.</p>
        <dl class="kv-list">
          <dt>Eksponen saat ini (n)</dt><dd id="p-n">—</dd>
          <dt>Posisi k</dt><dd id="p-k">—</dd>
          <dt>Kandidat disaring</dt><dd id="p-tested">0</dd>
          <dt>Komposit tereliminasi</dt><dd id="p-elim">0</dd>
          <dt>Survivor siap prove</dt><dd id="p-surv">0</dd>
          <dt>Terbukti prima</dt><dd id="p-proven">0</dd>
        </dl>
      </article>

      <article class="panel">
        <div class="panel-title">
          <h3>Track C — Lanjutan BPSW 1024-bit</h3>
          <span class="badge badge-sky">MR-2 + Lucas</span>
        </div>
        <p class="panel-desc">Melanjutkan ledger Vercel dengan pre-sieve 128 prima ganjil sebelum Miller-Rabin basis 2 dan Strong Lucas.</p>
        <dl class="kv-list">
          <dt>Total prima (Vercel + CF)</dt><dd id="l-total">—</dd>
          <dt>Baseline Vercel</dt><dd id="l-base">—</dd>
          <dt>Prima baru Cloudflare</dt><dd id="l-cf">0</dd>
          <dt>Total kandidat diuji</dt><dd id="l-tested">—</dd>
          <dt>Run Cloudflare selesai</dt><dd id="l-runs">0</dd>
        </dl>
      </article>
    </div>
  </section>

  <section class="section">
    <div class="section-head">
      <h2 class="section-title">Antrean Survivor &amp; Faktor Eliminasi</h2>
      <span class="section-meta">Kandidat lolos sieve siap ditarik native runner</span>
    </div>
    <div class="tab-bar" role="tablist">
      <button class="tab-btn active" type="button" data-tab="survivors">Survivor Siap Prove</button>
      <button class="tab-btn" type="button" data-tab="eliminated">Faktor Tereliminasi</button>
      <button class="tab-btn" type="button" data-tab="bpsw">Ledger Prima 1024-bit</button>
    </div>
    <div class="table-wrap" id="tab-survivors">
      <table>
        <thead>
          <tr><th>Track</th><th>Ekspresi</th><th>Est. Digit</th><th>Kedalaman Sieve</th><th>Status</th><th>Update</th></tr>
        </thead>
        <tbody id="survivors-tbody"><tr><td colspan="6" class="empty">Memuat data...</td></tr></tbody>
      </table>
    </div>
    <div class="table-wrap" id="tab-eliminated" style="display:none">
      <table>
        <thead>
          <tr><th>Track</th><th>Ekspresi</th><th>Est. Digit</th><th>Faktor Pembukti (q)</th><th>Update</th></tr>
        </thead>
        <tbody id="eliminated-tbody"><tr><td colspan="5" class="empty">Belum ada faktor eliminasi tercatat.</td></tr></tbody>
      </table>
    </div>
    <div class="table-wrap" id="tab-bpsw" style="display:none">
      <table>
        <thead>
          <tr><th>Bit / Digit</th><th>Nilai Prima</th><th>Metode</th><th>Runner</th><th>Waktu (UTC)</th></tr>
        </thead>
        <tbody id="bpsw-tbody"><tr><td colspan="5" class="empty">Memuat ledger...</td></tr></tbody>
      </table>
    </div>
  </section>

  <section class="section">
    <div class="section-head">
      <h2 class="section-title">Native Runner Gratis &amp; Pengakuan Resmi</h2>
      <span class="section-meta">Gunakan endpoint ini: <code>${safeOrigin}</code></span>
    </div>
    <div class="tracks-grid">
      <article class="panel">
        <div class="panel-title"><h3>Jalankan Prover Native (Gratis)</h3></div>
        <p class="panel-desc">Cloudflare Free menyaring kandidat murah (cap 10 ms CPU). Pembuktian FFT penuh dijalankan gratis di komputer sendiri dengan PRST / LLR2 / PFGW / GpuOwl.</p>
        <pre class="code-block">node native-runner/run-record-hunter.mjs --track proth-top5000 --worker pc-utama --once
node native-runner/run-record-hunter.mjs --track mersenne-tf --worker gpu-utama --once</pre>
        <p class="panel-desc" style="margin-top:10px;margin-bottom:0">API privat (<code>/api/hunt/trigger</code>, <code>/api/work/claim</code>, <code>/api/work/submit</code>) dilindungi Bearer token timing-safe. Token disimpan lokal di <code>.dev.vars</code> (tidak di-commit).</p>
      </article>

      <article class="panel">
        <div class="panel-title"><h3>Langkah Submit Agar Diakui Dunia</h3></div>
        <ol class="steps">
          <li><strong>Proth Top-5000 (&ge; 957.000 digit):</strong> Daftar akun prover di <a href="https://t5k.org/bios/" target="_blank" rel="noopener">t5k.org</a>, pilih proof-code (mis. PRST / LLR2 / PFGW), submit bentuk ekspresi <code>k*2^n+1</code> + log bukti deterministik.</li>
          <li><strong>Kategori Archivable Top-20:</strong> Jika di bawah ambang 957.000 digit namun masuk Top-20 kategori khusus (Cullen, Woodall, Palindrome, GFN, Repunit), submit dengan bukti penuh ke halaman kategori terkait di t5k.org.</li>
          <li><strong>Mersenne (&gt; 41 juta digit):</strong> Untuk penemuan M_p baru, jalankan klien resmi GIMPS (PRPLL/GpuOwl/mprime) agar sertifikat Gerbicz terunggah otomatis ke PrimeNet, jangan matikan mesin, lalu konfirmasi di forum <a href="https://www.mersenne.org" target="_blank" rel="noopener">mersenne.org</a>.</li>
        </ol>
      </article>
    </div>
  </section>

  <footer>
    <span>API Publik: <a href="/api/ledger">/api/ledger</a> · <a href="/api/records">/api/records</a> · <a href="/api/budget">/api/budget</a></span>
    <span id="poll-meta">Refresh otomatis setiap 30 detik (edge cache)</span>
  </footer>
</div>

<script>
(function () {
  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function fmt(n) {
    var x = Number(n);
    return Number.isFinite(x) ? x.toLocaleString('id-ID') : '0';
  }
  function shortVal(s) {
    var str = String(s || '');
    return str.length > 34 ? str.slice(0, 18) + '...' + str.slice(-12) : str;
  }
  function setText(id, val) {
    var el = document.getElementById(id);
    if (el) el.textContent = val;
  }
  function showError(msg) {
    var el = document.getElementById('error-banner');
    if (!el) return;
    if (!msg) { el.style.display = 'none'; el.textContent = ''; return; }
    el.style.display = 'block';
    el.textContent = msg;
  }

  document.querySelectorAll('.tab-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var target = btn.getAttribute('data-tab');
      document.querySelectorAll('.tab-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      ['survivors', 'eliminated', 'bpsw'].forEach(function (name) {
        var pane = document.getElementById('tab-' + name);
        if (pane) pane.style.display = (name === target) ? '' : 'none';
      });
    });
  });

  document.addEventListener('click', function (ev) {
    var copyBtn = ev.target && ev.target.closest('[data-copy]');
    if (!copyBtn) return;
    var val = copyBtn.getAttribute('data-copy') || '';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(val).then(function () {
        var prev = copyBtn.textContent;
        copyBtn.textContent = 'Tersalin';
        setTimeout(function () { copyBtn.textContent = prev; }, 1200);
      }).catch(function () {});
    }
  });

  async function refreshAll() {
    try {
      var results = await Promise.all([
        fetch('/api/ledger').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status + ' ledger'); return r.json(); }),
        fetch('/api/records').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status + ' records'); return r.json(); }),
        fetch('/api/budget').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status + ' budget'); return r.json(); })
      ]);
      var ledger = results[0];
      var records = results[1];
      var budget = results[2];

      showError('');
      setText('status-text', budget.capped ? 'Hard cap aktif (<=10%)' : 'Aktif · Cron 1m · Cap <=10%');
      var dot = document.getElementById('status-dot');
      if (dot) dot.className = budget.capped ? 'dot warn' : 'dot';

      setText('budget-day', 'UTC ' + (budget.dayUtc || '—'));
      setText('b-req-val', fmt(budget.workerRequestsToday) + ' (' + budget.workerRequestsPct.toFixed(2) + '%)');
      setText('b-req-sub', 'Limit 100.000/hari · cap keras ' + fmt(budget.caps.maxDailyRequests));
      var reqBar = document.getElementById('b-req-bar');
      if (reqBar) reqBar.style.width = Math.min(100, (budget.workerRequestsToday / budget.caps.maxDailyRequests) * 100).toFixed(1) + '%';

      setText('b-d1-val', fmt(budget.d1WritesToday) + ' (' + budget.d1WritesPct.toFixed(2) + '%)');
      setText('b-d1-sub', 'Limit 100.000/hari · cap keras ' + fmt(budget.caps.maxDailyD1Writes));
      var d1Bar = document.getElementById('b-d1-bar');
      if (d1Bar) d1Bar.style.width = Math.min(100, (budget.d1WritesToday / budget.caps.maxDailyD1Writes) * 100).toFixed(1) + '%';

      setText('b-mo-val', budget.projectedMonthlyReqPct.toFixed(2) + '%');
      setText('b-mo-sub', fmt(budget.cronRunsToday) + ' cron hari ini · proyeksi 1.440/hari');
      var moBar = document.getElementById('b-mo-bar');
      if (moBar) moBar.style.width = Math.min(100, budget.projectedMonthlyReqPct * 10).toFixed(1) + '%';

      setText('last-run-meta', 'Run terakhir: ' + (ledger.lastRun || '—'));
      setText('l-total', fmt(ledger.totalFound));
      setText('l-base', fmt(ledger.migrationBaseline ? ledger.migrationBaseline.baselineFound : 0));
      setText('l-cf', fmt(ledger.cfStats ? ledger.cfStats.cfFound : 0));
      setText('l-tested', fmt(ledger.totalTested));
      setText('l-runs', fmt(ledger.cfStats ? ledger.cfStats.cfRuns : 0));

      var ms = records.mersenne || {};
      setText('m-exp', fmt(ms.exp));
      setText('m-k', String(ms.tfK || '1'));
      setText('m-tested', fmt(ms.tested));
      setText('m-elim', fmt(ms.eliminated));
      setText('m-surv', fmt(ms.survivors));

      var ps = records.proth || {};
      setText('p-n', fmt(ps.n));
      setText('p-k', fmt(ps.k));
      setText('p-tested', fmt(ps.tested));
      setText('p-elim', fmt(ps.eliminated));
      setText('p-surv', fmt(ps.survivors));
      setText('p-proven', fmt(ps.proven));

      var proven = records.provenRecords || [];
      var recPanel = document.getElementById('record-panel');
      var recBadge = document.getElementById('record-badge');
      var recBody = document.getElementById('record-body');
      if (proven.length > 0 && recPanel && recBadge && recBody) {
        recPanel.className = 'record-banner has-record';
        recBadge.className = 'badge badge-emerald';
        recBadge.textContent = proven.length + ' TERBUKTI';
        recBody.innerHTML = proven.map(function (p) {
          return '<div style="padding:10px 0;border-top:1px solid var(--border)">' +
            '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;align-items:center">' +
            '<strong class="mono">' + esc(p.expression || p.decimal) + '</strong>' +
            '<button class="btn" type="button" data-copy="' + esc((p.expression || '') + ' | ' + (p.proofWitness || '')) + '">Salin Bukti t5k.org</button>' +
            '</div>' +
            '<div style="font-size:12px;color:var(--text-muted);margin-top:4px">' +
            fmt(p.digits) + ' digit · ' + esc(p.proofMethod) + ' · witness: ' + esc(p.proofWitness || '-') +
            ' · status: ' + esc(p.submittedStatus || 'ready-to-submit') + ' · ' + esc(p.foundAt) +
            '</div></div>';
        }).join('');
      }

      var surv = records.queuedSurvivors || [];
      var survBody = document.getElementById('survivors-tbody');
      if (survBody) {
        survBody.innerHTML = surv.length === 0
          ? '<tr><td colspan="6" class="empty">Menunggu cron menyaring kandidat berikutnya...</td></tr>'
          : surv.map(function (c) {
            return '<tr>' +
              '<td><span class="badge ' + (c.track === 'mersenne-tf' ? 'badge-amber' : 'badge-emerald') + '">' + esc(c.track) + '</span></td>' +
              '<td class="mono">' + esc(c.expression) + '</td>' +
              '<td class="num">' + fmt(c.estDigits) + '</td>' +
              '<td class="mono">' + esc(c.sieveDepth) + '</td>' +
              '<td><span class="badge badge-muted">' + esc(c.status) + '</span></td>' +
              '<td class="mono" style="color:var(--text-dim)">' + esc(c.updatedAt) + '</td>' +
              '</tr>';
          }).join('');
      }

      var elim = records.eliminatedFactors || [];
      var elimBody = document.getElementById('eliminated-tbody');
      if (elimBody) {
        elimBody.innerHTML = elim.length === 0
          ? '<tr><td colspan="5" class="empty">Belum ada faktor eliminasi Mersenne tercatat.</td></tr>'
          : elim.map(function (c) {
            return '<tr>' +
              '<td><span class="badge badge-amber">' + esc(c.track) + '</span></td>' +
              '<td class="mono">' + esc(c.expression) + '</td>' +
              '<td class="num">' + fmt(c.estDigits) + '</td>' +
              '<td class="mono break-all">' + esc(c.eliminatingFactor || '-') + '</td>' +
              '<td class="mono" style="color:var(--text-dim)">' + esc(c.updatedAt) + '</td>' +
              '</tr>';
          }).join('');
      }

      var primes = ledger.primes || [];
      var bpswBody = document.getElementById('bpsw-tbody');
      if (bpswBody) {
        bpswBody.innerHTML = primes.length === 0
          ? '<tr><td colspan="5" class="empty">Belum ada prima di ledger.</td></tr>'
          : primes.map(function (p) {
            return '<tr>' +
              '<td class="num">' + fmt(p.bits) + 'b / ' + fmt(p.digits) + 'd</td>' +
              '<td><details><summary class="mono">' + esc(shortVal(p.fullDecimal || p.decimal)) + '</summary>' +
              '<div class="mono break-all" style="margin-top:6px;font-size:11px;color:var(--text-muted)">' + esc(p.fullDecimal || p.decimal) + '</div>' +
              '<div style="margin-top:6px"><button class="btn" type="button" data-copy="' + esc(p.fullDecimal || '') + '">Salin Desimal</button></div>' +
              '</details></td>' +
              '<td>' + esc(p.proofMethod || 'BPSW') + '</td>' +
              '<td><span class="badge ' + (p.runner === 'cloudflare-cron' ? 'badge-emerald' : 'badge-sky') + '">' + esc(p.runner) + '</span></td>' +
              '<td class="mono" style="color:var(--text-dim)">' + esc(p.foundAt) + '</td>' +
              '</tr>';
          }).join('');
      }
    } catch (err) {
      showError('Gagal memuat telemetri: ' + (err && err.message ? err.message : String(err)));
    }
  }

  refreshAll();
  setInterval(refreshAll, 30000);
})();
</script>
</body>
</html>`;
}
