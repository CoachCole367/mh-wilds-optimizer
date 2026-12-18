# Benchmark and data reports

## Current browser comparison

Three repetitions per case on Windows, Ryzen 7 7800X3D, Node 20.19.6 and Chromium 156. The frozen dataset hash is recorded in each JSON report. Worker counts are requested maxima in the current application.

| Case | Maximum workers | Baseline median ms | Final median ms | Final p95 ms |
| --- | --- | --- | --- | --- |
| comfort | 1 | 118.8 | 87.3 | 87.6 |
| comfort | 2 | 112.0 | 90.3 | 94.9 |
| comfort | 4 | 122.7 | 111.2 | 127.1 |
| comfort | 8 | 117.2 | 127.8 | 141.6 |
| combined | 1 | 10606.2 | 7853.5 | 8362.0 |
| combined | 2 | 9567.8 | 5437.3 | 5513.5 |
| combined | 4 | 5246.3 | 3697.5 | 3774.2 |
| combined | 8 | 5543.8 | 3519.3 | 3570.0 |
| comfort-mobile-emulation | 1 | 251.5 | 207.4 | 215.3 |
| comfort-mobile-emulation | 2 | 219.7 | 258.1 | 273.3 |

The historical baseline predates the shared-bonus correction. Fingerprints match for the three single-process cases, not necessarily for mixed bonus variants. The final browser run uses the production build after the reviewed-data controller extraction and armor-rank guard.

Browser wall time includes worker startup and rendering. `postMessageMs` measures synchronous dispatch, and `renderSettleMs` measures two frames after status mutation. First-message latency combines startup and transfer. Heap samples are not total peak memory. Mobile uses 4× CPU throttling and touch emulation on the same desktop.

Short searches with a high worker maximum can regress. Delayed scaling avoids unnecessary worker creation for many short runs; task partitioning still adds overhead. The benchmark records actual worker counts.

## Additional evidence

- `solver-final.json` compares three single-process cases on the frozen dataset.
- `browser-features.json` covers 14 bounded browser scenarios, including 20 edit/cancel cycles with heap samples, ultrawide and throttled mobile. Visible result fingerprints matched across worker counts. The combined and eight-target bounded fixtures found no builds.
- `feature-matrix.json` covers eleven bounded Node worker scenarios at 1/2/4/8 workers. Synthetic owned rolls and a dual-skill jewel are labeled. All per-scenario fingerprints matched across worker counts.
- `solver-profile.json` samples Node allocations at 32 KiB intervals. The profiler changes runtime and reports process-lifetime maximum RSS.
- `mhdb-raw-schema.json` and `raw-schema-diff.json` record the live raw field-shape baseline and comparison. Schema comparison does not detect gameplay changes.

## Bounded feature comparison

The [original solver](feature-baseline.json) and [current solver](feature-matrix.json) use the same frozen input and bounded partitions. The table gives medians of three runs including Node worker startup and transfer. Full 1/2/4/8-worker measurements are in the JSON files. The original solver lacks weighted breakpoints, replacement ranking and diversity, so those baselines are unavailable. Bonus, typed-jewel and talisman semantics may differ between versions. These timings do not establish equivalent results.

| Scenario | 1 worker before / after ms | 4 workers before / after ms |
| --- | --- | --- |
| simple | 108.9 / 90.2 | 141.5 / 122.8 |
| combined | 110.2 / 70.2 | 150.8 / 105.8 |
| eight-targets | 140.6 / 76.8 | 205.0 / 115.1 |
| weighted-breakpoints | Unavailable / 118.0 | Unavailable / 145.7 |
| bonuses | 91.7 / 77.8 | 134.6 / 123.4 |
| large-owned-synthetic | 115.3 / 115.7 | 169.5 / 127.4 |
| scarce-typed | 81.5 / 77.7 | 122.3 / 126.3 |
| locks-ownership | Unavailable / 79.4 | Unavailable / 121.7 |
| impossible | 116.2 / 71.0 | 133.4 / 107.4 |
| near-miss | 107.9 / 103.7 | 133.4 / 128.0 |
| diverse | Unavailable / 127.3 | Unavailable / 144.9 |

## Reproduce

    npm run build
    npm run bench:matrix -- benchmarks/mhdb-en-frozen.json reports/solver-current.json 3
    npm run bench:browser -- dist benchmarks/mhdb-en-frozen.json reports/browser-current.json 3
    npm run bench:features
    $env:WILDS_BENCH_BASELINE = "18955e5"
    npm run bench:features -- benchmarks/mhdb-en-frozen.json reports/feature-baseline.json
    Remove-Item Env:WILDS_BENCH_BASELINE
    $env:WILDS_BROWSER_FEATURES = "1"
    npm run bench:browser -- dist benchmarks/mhdb-en-frozen.json reports/browser-features.json 3
    Remove-Item Env:WILDS_BROWSER_FEATURES
    npm run profile:solver
    npm run data:check -- benchmarks/mhdb-en-frozen.json
    npm run data:schema -- reports/raw-schema-diff.json

Live checks require network access. The weekly workflow creates review artifacts and never promotes data automatically. `--record` deliberately replaces the raw schema baseline and should be used only after review.

## Data limitations

The English snapshot and benchmark fixture derive from MHDB database 2026-04-15. See [coverage](data-coverage.json) for hashes and counts. Redistribution permission and full game patch coverage remain unverified. Reviewed tables require independent source validation. Physical devices, assistive technology and complete game-specific legal-roll data remain external verification needs.
