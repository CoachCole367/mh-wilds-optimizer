# Benchmark and data reports

The table below is historical and predates the shared-bonus correctness fix. See [audited browser measurements](browser-audited.json) and [acceptance audit](../ACCEPTANCE_AUDIT.md) for current results and comparison limits.

## Browser comparison

Milliseconds, median of three runs. The last column is the after p95. The frozen dataset hash and machine details are in the JSON reports. These measurements precede the final selection and progress-display fixes.

| Case | Workers requested | Before median | After median | After p95 |
| --- | ---: | ---: | ---: | ---: |
| comfort | 1 | 118.8 | 55.3 | 71.9 |
| comfort | 2 | 112.0 | 64.4 | 66.0 |
| comfort | 4 | 122.7 | 64.9 | 81.6 |
| comfort | 8 | 117.2 | 99.6 | 101.0 |
| combined | 1 | 10606.2 | 5874.8 | 6118.2 |
| combined | 2 | 9567.8 | 4846.2 | 4924.4 |
| combined | 4 | 5246.3 | 2354.4 | 2836.1 |
| combined | 8 | 5543.8 | 1596.0 | 2027.7 |
| comfort-mobile-emulation | 1 | 251.5 | 123.3 | 139.7 |
| comfort-mobile-emulation | 2 | 219.7 | 129.3 | 137.5 |

Chromium ran on Windows with a Ryzen 7 7800X3D. Mobile uses touch emulation and 4× CPU throttling on the same desktop. Browser wall time includes UI and worker startup. Separate render time and transfer time were unavailable. First-message latency combines startup and transfer. Heap samples are not peak memory. The reports do not establish performance on physical phones.

## Solver and feature matrix

The solver baseline and after reports use the same frozen input. The feature matrix uses eight heads and two pieces per other armor kind, with synthetic owned IDs and a synthetic dual-skill jewel. It runs three repetitions at 1/2/4/8 Node worker threads. Its bounded pools are intended for correctness and overhead checks, not full-game throughput claims. Candidate groups are merged using the production comparator. Worker startup and transfer are included. Reports record worker stats and sampled main-thread heap. Cold OS cache and total peak memory were not measured.

Run from the repository root


npm run bench:features
npm run bench:matrix -- benchmarks/mhdb-en-frozen.json reports/solver-current.json 3
npm run bench:browser -- dist benchmarks/mhdb-en-frozen.json reports/browser-current.json 3
npm run data:check -- benchmarks/mhdb-en-frozen.json


Build before the browser benchmark. Run the same commands against the original checkout for new comparisons. Browser runs currently cover comfort and combined searches and mobile comfort. Feature cases use Node threads, so browser-specific feature timing and repeated-edit memory profiling remain unverified. Different candidate universes and discovery modes cannot be compared as equivalent strict top-K searches.

## Data

The MHDB snapshot is dated 2026-04-15T01:28:18+00:00. See [data-coverage.json](data-coverage.json) for counts, hashes and limits. MHDB is the source of normalized equipment data. Its public project describes the API as a work in progress. Redistribution permission for the game-derived snapshot has not been independently established. Confirm permission before publishing the snapshot; use a locally obtained cache if permission is unavailable.

The newer 1.043 announcement requires review before claiming patch coverage. The weekly data-review workflow compares normalized records and creates artifacts for manual review. It never promotes a candidate automatically. Check schema, gameplay changes and legal roll tables against authoritative sources before updating coverage claims.
