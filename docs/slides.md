---
theme: seriph
colorSchema: light
title: "C5: Redis lock on cache refill vs. cache stampede"
fonts:
  sans: Plus Jakarta Sans
  serif: Alfa Slab One
  mono: JetBrains Mono
transition: slide-left
mdc: true
---

<div class="grid grid-cols-[1.28fr_0.92fr] items-center gap-6 h-full pb-6">
  <div>
    <div class="kicker">AWAD seminar · C5 · multi-layer caching</div>
    <h1 class="!text-[3.05rem] !leading-[1.12] !mt-2 !mb-0">When a hot key expires,<br/><span class="accent-underline">everyone</span> hits the database</h1>
    <p class="text-[1.12rem] muted !mt-6 !leading-relaxed">Does a Redis lock on cache refill stop the stampede, and what does it cost?</p>
    <div class="flex items-center gap-3 mt-7">
      <div class="title-rule"></div>
      <span class="orange text-xl leading-none">✦</span>
      <span class="teal-badge">C5</span>
    </div>
  </div>
  <div class="flex items-center justify-center">
    <img src="/img/hero-stampede.png" alt="Cache stampede and Redis lock illustration" class="hero-art w-[22rem] h-[22rem]" />
  </div>
</div>

<div class="src">23127228 Phạm Văn Minh · 23127395 Trần Anh Khoa · github.com/TimTmi/cache-stampede</div>
<div class="page-num">01 / 11</div>

<!--
(~15 s) Introduce us and the topic: a cache stampede, where a popular key expires and every request goes to the database at once.
-->

---

<div class="kicker">The question</div>

<div class="mint-banner mt-5">
  <div class="mint-banner-icon">?</div>
  <div class="mint-banner-divider"></div>
  <div class="text-[1.58rem] leading-snug font-semibold">
    In a two-tier cache (in-process L1 + Redis L2) shared by 4 Node instances,
    how many <span class="hot font-bold">PostgreSQL queries</span> does a <span class="lock font-bold">Redis lock on cache refill</span> save
    when a hot key expires under 200 concurrent requests,
    and how many <span class="gold font-bold">milliseconds</span> does it add to the <span class="gold font-bold">p95 latency</span> of those requests?
  </div>
</div>

<div class="grid grid-cols-3 gap-5 mt-9">
  <div class="card-thick is-mint">
    <div class="flex items-center justify-between">
      <div class="text-xs teal font-bold uppercase tracking-widest">Change</div>
      <carbon:locked class="text-2xl teal" />
    </div>
    <div class="text-[1.15rem] font-bold mt-2">Redis lock on refill</div>
  </div>
  <div class="card-thick">
    <div class="flex items-center justify-between">
      <div class="text-xs hot font-bold uppercase tracking-widest">Number</div>
      <carbon:data-base class="text-2xl hot" />
    </div>
    <div class="text-[1.15rem] font-bold mt-2">Postgres queries per expiry</div>
  </div>
  <div class="card-thick is-white">
    <div class="flex items-center justify-between">
      <div class="text-xs gold font-bold uppercase tracking-widest">Cost</div>
      <carbon:time class="text-2xl gold" />
    </div>
    <div class="text-[1.15rem] font-bold mt-2">Added p95 latency, ms</div>
  </div>
</div>

<div class="page-num">02 / 11</div>

<!--
(~40 s) Read the question. Then point at the three boxes: the change is the lock, the number we count is Postgres queries per expiry, the cost is added p95 in milliseconds.
Do not give away the result here.
-->

---

<div class="kicker">Setup</div>

# Four app instances, one Redis, one Postgres

<div class="grid grid-cols-[13.5rem_2.1rem_16.5rem_2.1rem_1fr] items-center gap-1.5 mt-4">
  <div class="card gold-edge text-center !py-3">
    <carbon:flash class="text-3xl orange mx-auto" />
    <div class="font-bold mt-1">Load generator</div>
    <div class="text-[0.8rem] muted mt-0.5">200 × <code>GET /item/42</code><br/>at once, 50 per instance</div>
  </div>
  <div class="chevron-sep">»</div>
  <div class="flex flex-col gap-1.5">
    <div v-for="i in 4" :key="i" class="card !py-1.5 !px-3.5 text-[0.82rem] flex justify-between whitespace-nowrap !shadow-none !border-[1.8px]">
      <span class="font-bold teal">app{{ i }}</span><span class="muted">L1 · pg pool 10</span>
    </div>
  </div>
  <div class="chevron-sep">»</div>
  <div class="flex flex-col gap-2.5">
    <div class="card lock-edge text-center !py-2">
      <div class="font-bold teal">Redis 7.4.12</div>
      <div class="text-[0.82rem] muted">L2 + lock</div>
    </div>
    <div class="card hot-edge text-center !py-2">
      <div class="font-bold hot">Postgres 17.12</div>
      <div class="text-[0.8rem] muted">query costs 50 ms · counted by <code>pg_stat_statements</code></div>
    </div>
  </div>
</div>

<div class="grid grid-cols-4 gap-3.5 mt-7 text-[0.84rem]">
  <div class="card-dashed">
    <span class="dashed-tag">Data</span>
    10,000 rows × ~1 KB<br/>hot key <b class="gold">42</b>
  </div>
  <div class="card-dashed">
    <span class="dashed-tag">Pool</span>
    <b class="gold">10</b> per instance<br/>40 in total
  </div>
  <div class="card-dashed">
    <span class="dashed-tag">Cache TTL</span>
    L1 and L2: 60 s
  </div>
  <div class="card-dashed">
    <span class="dashed-tag">CPU limits</span>
    Postgres 1 · Redis 0.5<br/>each app 0.5
  </div>
</div>

<div class="src">Node 22.20.0 · pg 8.23.1 · redis 6.4.0 — docker-compose.yml · db/init.sql · results/20261202-100146/meta.json</div>
<div class="page-num">03 / 11</div>

<!--
(~50 s) Left to right: the load generator fires 200 requests at once, 50 to each of 4 instances.
Each instance has its own in-process L1 and a pool of 10 Postgres connections. They share one Redis (L2 and the lock) and one Postgres.
Why 4 instances: a Redis lock only matters across processes; in one process a JS lock would do the same job.
Why 50 ms per query and a pool of 10: it makes the stampede visible, 50 requests per instance through 10 connections. Remember the pool, Minh's results depend on it.
-->

---

<div class="kicker">Baseline vs change</div>

# One setting differs: <code class="!text-2xl">REFILL_LOCK</code>

<p class="muted !mt-1 !mb-0 text-[0.98rem]">Same read path in both: L1 → L2 → on a miss, refill from Postgres, then fill L2 and L1.</p>

<div class="grid grid-cols-2 gap-6 mt-6">

<div class="card hot-edge card-with-tab">
  <div class="card-tab is-hot"><carbon:unlocked /> Baseline · REFILL_LOCK=0</div>
  <ul class="star-list mt-2 text-[0.98rem]">
    <li>Every request that misses L2 queries Postgres itself</li>
    <li>200 misses → <b class="hot">up to 200 queries</b></li>
  </ul>
</div>

<div class="card lock-edge card-with-tab">
  <div class="card-tab"><carbon:locked /> Change · REFILL_LOCK=1</div>
  <ol class="mt-2 text-[0.94rem] space-y-1.5 pl-4">
    <li><code>SET lock:item:42 &lt;token&gt; NX PX 2000</code></li>
    <li><b class="lock">Winner:</b> query Postgres → write L2 → release (compare-and-delete Lua)</li>
    <li><b class="lock">Everyone else:</b> poll L2 every 10 ms, at most 2000 ms, then query Postgres themselves</li>
  </ol>
</div>

</div>

<div class="terminal-box mt-5 text-[0.84rem] flex items-center gap-3 !font-sans">
  <carbon:checkmark-outline class="text-xl teal shrink-0" />
  <span>Before every run the harness reads <code>/admin/config</code> on all 4 instances and stops if anything other than <code>REFILL_LOCK</code> differs.</span>
</div>

<div class="src">docs/contract.md · docker-compose.yml (LOCK_TTL_MS, POLL_MS, WAIT_MAX_MS)</div>
<div class="page-num">04 / 11</div>

<!--
(~45 s) Left: no lock, every miss goes to Postgres. Right: one request wins the lock and refills; the rest wait for L2 to fill, with a 2-second timeout as a safety net.
Same image and same containers in both modes, recreated for every run.
We did not add in-process request coalescing (singleflight): that would be a second change.
-->

---

<div class="kicker">Method</div>

# One burst = one hot-key expiry

<div class="grid grid-cols-[1fr_1.4rem_1fr_1.4rem_1fr_1.4rem_1fr] items-center gap-1 mt-7">
  <div class="step-card h-full">
    <div class="step-pill"><span class="step-num">1</span> Expire</div>
    <div class="text-[0.83rem] muted leading-snug">Delete key 42 from all 4 L1s and from Redis</div>
  </div>
  <div class="chevron-sep">»</div>
  <div class="step-card is-mint h-full">
    <div class="step-pill"><span class="step-num">2</span> Cold check</div>
    <div class="text-[0.83rem] muted leading-snug">No L1 has it, Redis <code>EXISTS</code> = 0. Else retry; 3 failures → stop</div>
  </div>
  <div class="chevron-sep">»</div>
  <div class="step-card h-full">
    <div class="step-pill"><span class="step-num">3</span> Reset</div>
    <div class="text-[0.83rem] muted leading-snug">Zero the app counters, read <code>pg_stat_statements</code></div>
  </div>
  <div class="chevron-sep">»</div>
  <div class="step-card is-hot h-full">
    <div class="step-pill"><span class="step-num">4</span> Fire</div>
    <div class="text-[0.83rem] muted leading-snug">Release 200 requests at once (promise barrier)</div>
  </div>
</div>

<div class="grid grid-cols-2 gap-4 mt-5 text-[0.94rem]">
  <div class="card !py-2.5"><b class="hot">Queries</b> = <code>pg_stat_statements</code> delta, cross-checked with the app's own counters</div>
  <div class="card !py-2.5"><b class="gold">p95</b> = nearest-rank over exactly those 200 latencies</div>
</div>

<div class="pill-bar mt-4">
  <span class="chip">2 warm-up + 10 measured bursts per run</span>
  <span class="chip">run value = median of its bursts</span>
  <span class="chip">10 runs per mode, ABAB order</span>
  <span class="chip">reported as median [min, max]</span>
</div>

<div class="src">harness/burst.js · harness/backend.js · code at tag measure-v2 (285c371)</div>
<div class="page-num">05 / 11</div>

<!--
(~50 s) Walk the four steps. The cold check answers the "warm cache" objection: no burst is measured with the key still cached anywhere.
Queries come from Postgres itself, not only from our code. p95 is over the 200 requests of the burst, not steady traffic.
Warm-up bursts are left out because the first burst on a fresh process is not a clean stampede (new connections are accepted slowly).
ABAB so that drift on the machine hits both modes equally.
-->

---

<div class="kicker">Did it run clean?</div>

# Every burst was cold and fully concurrent

<div class="grid grid-cols-4 gap-4 mt-7 text-center">
  <div class="card-thick is-mint !py-5">
    <div class="text-[2.8rem] leading-none font-bold lock" style="font-family: var(--slidev-font-serif)">0</div>
    <div class="text-[0.84rem] muted mt-3 leading-snug">cold-check failures</div>
  </div>
  <div class="card-thick is-mint !py-5">
    <div class="text-[2.8rem] leading-none font-bold lock" style="font-family: var(--slidev-font-serif)">0 <span class="text-xl muted font-sans font-semibold">of 200</span></div>
    <div class="text-[0.84rem] muted mt-3 leading-snug">bursts where <code>pg_stat_statements</code> ≠ app counter</div>
  </div>
  <div class="card-thick is-mint !py-5">
    <div class="text-[2.8rem] leading-none font-bold lock" style="font-family: var(--slidev-font-serif)">200</div>
    <div class="text-[0.84rem] muted mt-3 leading-snug">lowest peak of requests in flight (target 200)</div>
  </div>
  <div class="card-thick is-mint !py-5">
    <div class="text-[2.8rem] leading-none font-bold lock" style="font-family: var(--slidev-font-serif)">yes</div>
    <div class="text-[0.84rem] muted mt-3 leading-snug">all instances differ only in <code>REFILL_LOCK</code></div>
  </div>
</div>

<div class="terminal-box mt-7 text-[0.88rem]">
  <span class="orange font-bold">$</span> npm run measure <span class="muted">→ results/20261202-100146/ · 10 runs per mode × 10 measured bursts</span>
</div>

<div class="src">results/20261202-100146/summary.md → Checks</div>
<div class="page-num">06 / 11</div>

<!--
(~30 s) The harness checks itself and writes the result into summary.md. Hand over to Minh: "so the numbers you are about to see come from clean bursts".
-->

---

<div class="kicker">Headline results</div>

# 199 fewer DB queries — p95 <span class="accent-underline-teal">dropped</span> 198.5 ms

<div class="grid grid-cols-2 gap-5 mt-4">

<div class="card hot-edge !py-3.5">
  <div class="flex items-center gap-2">
    <span class="num-badge">01</span>
    <span class="text-xs font-bold uppercase tracking-widest muted">Postgres queries per expiry</span>
  </div>
  <div class="flex items-baseline gap-3 mt-2">
    <span class="text-[2.7rem] leading-none hot" style="font-family: var(--slidev-font-serif)">200</span>
    <span class="chevron-sep !text-2xl">»</span>
    <span class="text-[2.7rem] leading-none lock" style="font-family: var(--slidev-font-serif)">1</span>
  </div>
  <div class="mt-2.5 space-y-1">
    <div class="bar-row"><span class="w-9 muted">base</span><div class="bar-track"><div class="bar-hot" style="width: 100%"></div></div></div>
    <div class="bar-row"><span class="w-9 teal font-bold">lock</span><div class="bar-track"><div class="bar-lock" style="width: 2.5%"></div></div></div>
  </div>
  <div class="text-[0.8rem] muted mt-2">
    Saved: <b class="gold">199 [199, 199]</b> queries (−99.5%) · 0 failed of 40,000 reqs
  </div>
</div>

<div class="card lock-edge !py-3.5">
  <div class="flex items-center gap-2">
    <span class="num-badge">02</span>
    <span class="text-xs font-bold uppercase tracking-widest muted">Burst p95 latency (200 requests)</span>
  </div>
  <div class="flex items-baseline gap-3 mt-2">
    <span class="text-[2.7rem] leading-none hot" style="font-family: var(--slidev-font-serif)">274.3</span>
    <span class="chevron-sep !text-2xl">»</span>
    <span class="text-[2.7rem] leading-none lock" style="font-family: var(--slidev-font-serif)">75.2 <span class="text-xl font-sans font-bold">ms</span></span>
  </div>
  <div class="mt-2.5 space-y-1">
    <div class="bar-row"><span class="w-9 muted">base</span><div class="bar-track"><div class="bar-hot" style="width: 100%"></div></div></div>
    <div class="bar-row"><span class="w-9 teal font-bold">lock</span><div class="bar-track"><div class="bar-lock" style="width: 27.4%"></div></div></div>
  </div>
  <div class="text-[0.8rem] muted mt-2">
    Paired delta: <b class="gold">−198.5 [−205.2, −186.7] ms</b> (IQR −201.3, −197.9)
  </div>
</div>

</div>

<div class="terminal-box mt-4 text-[0.75rem] leading-relaxed">
  <div class="muted text-[0.72rem] mb-0.5"># Excerpt from results/20261202-100146/summary.md (commit 285c371, tag measure-v2)</div>
  <div>| Postgres queries per expiry | <span class="hot font-bold">200 [200, 200] (IQR 200, 200)</span> | <span class="lock font-bold">1 [1, 1] (IQR 1, 1)</span> |</div>
  <div>| p95 latency of the burst, ms | <span class="hot font-bold">274.3 [270.2, 275.3]</span> | <span class="lock font-bold">75.2 [70.0, 83.5]</span> |</div>
</div>

<div class="src">results/20261202-100146/summary.md → Headline (10 runs/mode, ABAB, Linux)</div>
<div class="page-num">07 / 11</div>

<!--
(~45 s) Minh bắt đầu trình bày kết quả chính từ 10 lần chạy mỗi chế độ (ABAB):
- Trái: số truy vấn Postgres mỗi lần hot key hết hạn giảm từ 200 xuống đúng 1 — tiết kiệm 199 truy vấn (99.5%), không có request nào lỗi trên tổng 40.000 request đo.
- Phải: điều bất ngờ là Redis lock KHÔNG làm tăng độ trễ p95 mà còn GIẢM mạnh từ 274.3 ms xuống 75.2 ms (giảm 198.5 ms theo từng cặp ABAB liền kề).
- Bên dưới là trích đoạn trực tiếp từ file summary.md sinh ra sau khi chạy npm run measure ở tag measure-v2.
-->

---

<div class="kicker">Hit rate &amp; why p95 dropped</div>

# Lock shifts 99.5% to L2 and clears the pool

<div class="grid grid-cols-2 gap-5 mt-3">

<div>
  <div class="flex items-center gap-2 mb-2">
    <span class="teal-badge">Burst-window tier share &amp; pool queue</span>
  </div>
  <table class="ref-table">
    <thead>
      <tr>
        <th class="text-left">Metric</th>
        <th class="text-right">Baseline</th>
        <th class="text-right">Lock</th>
      </tr>
    </thead>
    <tbody>
      <tr><td>L1 share *</td><td class="text-right">0.0%</td><td class="text-right">0.0%</td></tr>
      <tr><td>L2 (<code>l2</code> + <code>l2-wait</code>)</td><td class="text-right hot">0.0%</td><td class="text-right lock font-bold">99.5%</td></tr>
      <tr><td>DB (<code>db</code> + <code>db-timeout</code>)</td><td class="text-right hot font-bold">100.0%</td><td class="text-right lock">0.5%</td></tr>
      <tr><td><code>lockTimeouts</code></td><td class="text-right">0</td><td class="text-right lock font-bold">0</td></tr>
      <tr><td class="font-bold"><code>poolWaitPeak</code></td><td class="text-right hot font-bold">40</td><td class="text-right lock font-bold">0</td></tr>
    </tbody>
  </table>
  <div class="text-[0.74rem] leading-snug muted mt-2.5">* L1 is empty at burst start; all 200 reqs check L1 before the first 50 ms DB refill finishes.</div>
</div>

<div>
  <div class="flex items-center gap-2 mb-2">
    <span class="teal-badge" style="background: var(--orange)">Side check: varying PG_POOL_SIZE (same tag)</span>
  </div>
  <table class="ref-table">
    <thead>
      <tr>
        <th class="text-left">Pool / app</th>
        <th class="text-right">WaitPeak</th>
        <th class="text-right">Base p95</th>
        <th class="text-right">Lock p95</th>
        <th class="text-right">Delta</th>
      </tr>
    </thead>
    <tbody>
      <tr><td class="font-bold">10 (main)</td><td class="text-right">40</td><td class="text-right hot">274.3</td><td class="text-right lock font-bold">75.2</td><td class="text-right gold font-bold">−198.5</td></tr>
      <tr><td>13</td><td class="text-right">37</td><td class="text-right">224.1</td><td class="text-right">76.2</td><td class="text-right gold font-bold">−149.0</td></tr>
      <tr><td>17</td><td class="text-right">33</td><td class="text-right">181.5</td><td class="text-right">79.4</td><td class="text-right gold font-bold">−101.0</td></tr>
      <tr><td class="font-bold">50 (no queue)</td><td class="text-right">0</td><td class="text-right">91.0</td><td class="text-right lock font-bold">79.4</td><td class="text-right gold font-bold">−15.8</td></tr>
    </tbody>
  </table>
  <div class="terminal-box !py-2 !px-3 !mt-2.5 text-[0.76rem] leading-snug !font-sans !shadow-none">
    Even with 0 pool queueing (pool 50), lock still lowers p95 by <b class="gold">15.8 ms</b> and saves <b class="lock">199</b> queries.
  </div>
</div>

</div>

<div class="src">results/20261202-100146/summary.md · docs/side-pool-size.md (results/20261206-064110, -063652, -063209)</div>
<div class="page-num">08 / 11</div>

<!--
(~50 s) Giải thích 2 bảng:
- Bảng trái: trong cửa sổ burst, L1 luôn là 0% vì cả 4 L1 đều trống lúc bắt đầu và 200 request đều qua L1 trước khi câu query 50 ms đầu tiên xong. Bật lock chuyển 99.5% (199 request) sang đọc từ L2 (l2-wait), 0 timeout, và đặc biệt xóa sạch hàng đợi connection pool (poolWaitPeak từ 40 về 0).
- Bảng phải (thí nghiệm phụ tăng PG_POOL_SIZE từ 10 lên 13, 17, 50): mỗi đợt xếp hàng bỏ bớt giảm p95 của Baseline ~50 ms (274 → 224 → 181 → 91 ms), còn Lock giữ ổn định 75–79 ms. Bất ngờ là ngay cả khi pool = 50 (không còn xếp hàng pool), Lock vẫn nhanh hơn 15.8 ms và luôn tiết kiệm 199 queries.
-->

---

<div class="kicker">Reproducibility &amp; limits</div>

# Same direction on machine 2; absolute ms vary

<div class="mt-2">
  <div class="flex items-center gap-2 text-xs font-bold teal mb-1.5">
    <carbon:laptop class="text-base orange" /> Cross-machine check: Linux native vs Windows 10 Docker Desktop
  </div>
  <table class="ref-table">
    <thead>
      <tr>
        <th class="text-left">Machine (10 runs/mode)</th>
        <th class="text-right">Queries (base → lock)</th>
        <th class="text-right">p95 ms (base → lock)</th>
        <th class="text-right">p95 delta</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>Linux native (i5-12500H) · <code>20261202-100146</code></td>
        <td class="text-right">200 → <b class="lock">1</b></td>
        <td class="text-right">274.3 → <b class="lock">75.2</b></td>
        <td class="text-right gold font-bold">−198.5 ms</td>
      </tr>
      <tr>
        <td>Win10 WSL2 (i5-1035G1) · <code>20261202-111812</code></td>
        <td class="text-right">161.5 → <b class="lock">1</b> <span class="text-xs muted">(17.1% L2)</span></td>
        <td class="text-right">403.7 → <b class="lock">224.2</b></td>
        <td class="text-right gold font-bold">−179.3 ms</td>
      </tr>
    </tbody>
  </table>
</div>

<div class="grid grid-cols-2 gap-x-4 gap-y-4 mt-5 text-[0.8rem] leading-snug">
  <div class="card-dashed !pt-3 !pb-2">
    <span class="dashed-tag">Simulated expiry</span>
    synchronous delete on L1+L2; real TTLs stagger L1 expiry across instances.
  </div>
  <div class="card-dashed !pt-3 !pb-2">
    <span class="dashed-tag">Burst window only</span>
    steady-state hit rate (mixed keys, warm L1) was not measured.
  </div>
  <div class="card-dashed is-hot !pt-3 !pb-2">
    <span class="dashed-tag">Synthetic DB cost</span>
    <code>pg_sleep(0.05)</code> assumes negligible CPU; pool size &amp; <code>POLL_MS</code> shape p95 heavily.
  </div>
  <div class="card-dashed is-hot !pt-3 !pb-2">
    <span class="dashed-tag">Single host</span>
    all 6 containers share one machine; absolute p95 ranges do not overlap across OSes.
  </div>
</div>

<div class="src">results/20261202-111812/summary.md (commit aec80c1, same code as measure-v2) · REPORT.md → Limits</div>
<div class="page-num">09 / 11</div>

<!--
(~35 s) Đối chiếu trên máy thứ 2 (Windows 10 Docker Desktop, CPU yếu hơn):
- p95 tuyệt đối cao hơn rõ rệt (403.7 → 224.2 ms) và ở Baseline có 17.1% request đến trễ ăn ké L2 (161.5 query thay vì 200), nhưng hướng kết luận hoàn toàn giống nhau: Lock vẫn ghìm về đúng 1 query và giảm p95 đi 179.3 ms.
- 4 giới hạn chính cần lưu ý: hết hạn giả lập đồng bộ, chỉ đo trong cửa sổ burst (chưa đo steady-state), chi phí query giả lập bằng pg_sleep phụ thuộc mạnh vào kích thước pool, và cả 6 container chạy trên cùng 1 máy.
-->

---

<div class="kicker">What the lock actually costs</div>

# Even when p95 improves, the lock is not free

<div class="grid grid-cols-3 gap-5 mt-8">

<div class="step-card h-full">
  <div class="step-pill"><span class="step-num">1</span> Extra Redis traffic</div>
  <ul class="star-list mt-1 text-[0.86rem]">
    <li>Winner: <code>SET NX PX</code> + double-check <code>GET</code> + Lua <code>DEL</code></li>
    <li>199 waiters poll L2 every <code>10 ms</code> until filled</li>
    <li>Cold unique keys pay extra round-trips with zero benefit</li>
  </ul>
</div>

<div class="step-card is-mint h-full">
  <div class="step-pill"><span class="step-num">2</span> Code &amp; tuning</div>
  <ul class="star-list is-teal mt-1 text-[0.86rem]">
    <li>~75 lines of lock, double-check, polling &amp; timeout fallback + Lua script</li>
    <li>Must tune <code>LOCK_TTL_MS</code>, <code>POLL_MS</code>, and <code>WAIT_MAX_MS</code></li>
    <li>Wrong token must never delete a newer holder's lock</li>
  </ul>
</div>

<div class="step-card is-hot h-full">
  <div class="step-pill"><span class="step-num">3</span> Failure modes</div>
  <ul class="star-list mt-1 text-[0.86rem]">
    <li>Winner stalls/crashes → 199 waiters block for <b class="hot">2000 ms</b>, then hit DB together (delayed stampede)</li>
    <li>Single Redis instance is <b class="hot">not safe under failover</b> (async replication)</li>
  </ul>
</div>

</div>

<div class="src">app/src/redis.js · app/src/service.js · docs/sources.md (B2, B3)</div>
<div class="page-num">10 / 11</div>

<!--
(~40 s) Dù p95 giảm trong thí nghiệm, Redis lock vẫn có 3 cái giá thật phải trả:
1. Tải phụ lên Redis: người thắng tốn thêm SET NX, double-check GET và Lua DEL; 199 người chờ poll liên tục mỗi 10 ms.
2. Độ phức tạp code & tinh chỉnh: thêm ~75 dòng code + Lua script và phải canh chuẩn 3 tham số TTL/poll/timeout.
3. Rủi ro khi lỗi: nếu request giữ khóa bị treo hoặc crash quá 2 giây (WAIT_MAX_MS), cả 199 request chờ hết 2 giây rồi cùng lúc fallback xuống DB gây stampede muộn; ngoài ra 1 Redis đơn không an toàn khi failover.
-->

---

<div class="flex items-start justify-between gap-4">
  <div>
    <div class="kicker">Recommendation</div>
    <h1 class="!mb-1">Use for hot, expensive keys — skip it elsewhere</h1>
  </div>
  <img src="/img/mascot-lock.png" alt="Cache lock mascot" class="hero-art w-[4.7rem] h-[4.7rem] -mt-2 shrink-0" />
</div>

<div class="split-cols mt-3">

<div class="card lock-edge card-with-tab">
  <div class="card-tab"><carbon:checkmark-outline /> Use a Redis refill lock when</div>
  <ul class="star-list is-teal mt-1.5 text-[0.94rem]">
    <li><b>Multiple app instances</b> share a hot key</li>
    <li>The DB query is <b>expensive</b> or hits a tight connection pool</li>
    <li>Cutting DB load (<b class="lock">200 → 1</b>) matters more than extra Redis reads</li>
  </ul>
</div>

<div class="split-divider"></div>

<div class="card hot-edge card-with-tab">
  <div class="card-tab is-hot"><carbon:close-outline /> Do NOT use it when</div>
  <ul class="star-list mt-1.5 text-[0.94rem]">
    <li>DB queries are <b>cheap</b> or traffic has no hot keys</li>
    <li>You run a <b>single app instance</b> (in-process singleflight is simpler)</li>
    <li>Latency-critical paths on an uncontested DB cannot tolerate <code>WAIT_MAX_MS</code> failure stalls</li>
  </ul>
</div>

</div>

<div class="card-dashed mt-5 !py-2.5 !pt-3.5 text-[0.83rem]">
  <span class="dashed-tag">Alternatives not measured</span>
  per-instance singleflight (caps 4 instances at 4 queries, no Redis lock) · probabilistic early expiration · stale-while-revalidate
</div>

<div class="src">REPORT.md → Recommendation · github.com/TimTmi/cache-stampede</div>
<div class="page-num">11 / 11</div>

<!--
(~45 s) Chốt khuyến nghị kết bài:
- Nên dùng Redis refill lock khi hệ thống chạy nhiều instance, có hot key thực sự và câu query DB đắt hoặc bị giới hạn connection pool (giảm 99.5% query DB và tránh nghẽn hàng đợi pool).
- KHÔNG nên dùng khi query rẻ, ít key nóng, chỉ có 1 app instance (dùng singleflight trong RAM gọn hơn nhiều), hoặc luồng siêu nhạy latency không chấp nhận rủi ro chờ timeout khi lỗi.
- Các giải pháp thay thế đáng cân nhắc ngoài phạm vi đo: singleflight theo từng instance, refresh sớm theo xác suất, hoặc stale-while-revalidate. Cảm ơn thầy và các bạn đã lắng nghe!
-->
