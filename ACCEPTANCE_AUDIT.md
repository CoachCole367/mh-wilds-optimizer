# Acceptance audit

Scope is the December 17 implementation specification, sections 1–11. This is a source and test audit of the local checkout after `f6f4acf`. The classifications describe demonstrated behavior. A passing test covers its fixture and assertions only.

**Fully implemented** means the specified behavior has direct implementation and relevant automated evidence. **Partial** means some behavior or verification remains. **Missing** means no working implementation was found. **External** means a necessary verified source or environment is unavailable. Partial items list missing and external portions explicitly.

## Requirement-by-requirement verdict

| ID | Verdict | Evidence and remaining work |
| --- | --- | --- |
| UI-01 | Fully implemented | Three columns, two-column and mobile reflow in `style.css`; Playwright checks 1920, 3440, 1024, 390 and 320 widths. Screenshots inspected at desktop and mobile. |
| UI-02 | Partial | Sticky actions, stop, stale state, reset and indeterminate progress exist. Keyboard focus and open details now survive progressive updates. Elapsed time updates on worker messages, so it can pause during long silent work. Full keyboard/focus audit remains. |
| UI-03 | Partial | Shared theme and typed text symbols exist across pages. Slot symbols are text badges. Full contrast, system-theme and assistive-technology verification remains. |
| UI-04 | Partial | Search, aliases, target editing, bonus thresholds, inventory quantities and collapsible controls work. Armor/weapon pickers still use filtered native selects. Equipment filters lack verified acquisition metadata. Long localized-name coverage is limited. |
| UI-05 | Partial | Cards, exact placements, skills, saves, shares, checklists, comparison and staged locks work. Comparison highlights changed values, with numerical deltas mainly for defense. Recorded current loadout now shows item and capped skill changes plus jewel inventory shortfalls. Database-listed recipes and material shortfalls are shown; quest unlock metadata remains unknown. |
| OPT-01 | Fully implemented | `objectives.ts` and `optimizer.ts` score weighted marginal utility during assignment and pruning. Fixed-seed exhaustive tests cover weighted targets and multi-skill jewels. UI persists weights and breakpoints. |
| OPT-02 | Fully implemented | Typed histograms are displayed and ranking counts individually compatible, in-stock jewel types and remaining supported skills before typed slot tie-breaks. This is an opportunity measure, not a simultaneous fit guarantee. |
| OPT-03 | Partial | Diverse mode retains category and bonus/charm representatives during search. Its per-head 4,500-branch budget can truncate discovery. It does not guarantee all Pareto alternatives. |
| OPT-04 | Partial | Shared `compareForMode` is used in retention and merge for the exposed objectives. Oracle tests exercise defense, slots, five resistances, ownership and replacements. Replacement ranking now includes talisman changes and additional jewel copies, with an optional total limit and independent 80-case oracle. |
| PERF-01 | Partial | Frozen baseline, repeated browser measurements, hashes, worker stats and feature matrix in `reports/`. Separate render/transfer measurements, peak memory and a complete browser feature matrix remain missing. Earlier baseline predates the shared-bonus correction. |
| PERF-02 | Partial | Incremental bounds and weighted upper utility exist. Shared bonus IDs now use a conservative upper bound to prevent false pruning. Tighter shared-bonus bounds remain missing. Oracle coverage does not prove all set/group combinations. |
| PERF-03 | Partial | Incremental skill vectors and deferred retained-result materialization reduce work. Full allocation profiling and a lightweight summary before every candidate materialization remain incomplete. |
| PERF-04 | Partial | Typed stock-aware assignment and bounded memoization have independent small-fixture tests. Large-scale memo memory and exhaustive cross-product validation remain unproven. |
| PERF-05 | Partial | Dynamic head tasks, timeout, teardown and isolated runs work. Workers receive the full prepared dataset. Physical mobile and repeated-run memory profiling remain missing. |
| PERF-06 | Fully implemented | Provisional results, cancellation retention, explicit state and bounded reports are tested on both hosting paths. New rendering preserves focused cards and expanded sections. |
| PERF-07 | Partial | One compatible preparation per dataset identity/key is reused. Search-independent compact projections and measured long-run cache memory limits remain incomplete. |
| FEATURE-01 | Partial | Owned talisman evaluation ranks actual contextual builds and preserves unsupported entries. Best retained result supplies the baseline delta. Large-library cancellation and an explicitly chosen baseline lack dedicated browser coverage. Legal-roll verification is external. |
| FEATURE-02 | Partial | Current equipment, inventory import/export, backups, locks and armor replacement limits work. Replacement ranking and limits cover armor, talismans and additional jewel copies. Live comparison shows item and capped skill changes and recorded jewel shortfalls. Weapon identity and acquisition recommendations remain unverified. |
| FEATURE-03 | Partial | Editable named presets for 14 classes and three styles exist. Skill IDs and caps are checked. Weapon compatibility and playstyle claims lack authoritative per-class evidence. Treat templates as suggestions. |
| FEATURE-04 | Partial | Bounded enumeration respects typed slots, stock and existing placements. Apply/undo, prefer and require actions work. Retained outcomes are a subset of searched outcomes. Reoptimization on fixed gear is a separate action. |
| FEATURE-05 | Partial | Bounded verified trials and undo work for missing levels, target reductions, quantities and unlocks. Rarity, rank, specific armor replacement and inclusion trials are available. The first six trials are attempted within five seconds. |
| BUG-01 | Fully implemented | Saved context is captured and restored; legacy saves without targets are labeled. Browser save/share tests and storage validation tests cover snapshots. |
| BUG-02 | Fully implemented | Explicit empty weapon rolls survive rerender and reload in browser tests. Set and group contributions now remain independent even when the group map is omitted. |
| BUG-03 | Partial | Objective-aware filtering and small independent oracle tests exist. Audit found shared set-bonus variants were miscounted. Corrected aggregation by bonus ID and added regression coverage. Broad exhaustive top-K coverage across all bonus and discovery combinations remains missing. |
| BUG-04 | Fully implemented | Multiple lock/exclude edits, conflict handling and undo are exercised in browser flows. |
| DATA-01 | Partial | Versioned fallback, validation, cache and visible status work, including first-visit offline browser test. Normalized index and bonus references are validated. Redistribution permission for the bundled snapshot is unverified. |
| DATA-02 | Partial | Scheduled diff compares normalized entities and emits review artifacts. New raw fields outside the API projection and gameplay changes require manual review. No automatic promotion occurs. |
| DATA-03 | Partial | Manual actual upgrades, reviewed-table variants, HR guard and independent rolls work. Database-listed crafting recipes and whole-set inventory filtering work. Quest/event unlock metadata, reviewed upgrade tables can now be imported and searched with HR guards. Authoritative upgrade and legal-roll tables remain unavailable. Future expansion data remains excluded. |
| Architecture | Partial | Solver, worker, inventory and several views are separated. `main.ts` still owns most controller state and event handling. Strict TypeScript and portable builds pass. |
| Accessibility | Partial | Native controls, focus styles, reduced motion, responsive layouts and keyboard regression exist. Screen-reader, zoom, contrast and RTL audits remain incomplete. |
| Validation and benchmarks | Partial | Unit, oracle, production browser and benchmark commands run. Dedicated browser tests for every specified failure mode, physical devices and complete measurement separation remain missing. |
| Data safety and guardrails | Partial | Typed slots, single talisman, quantities, backups, escaped text, explicit near misses and portable paths are implemented. Stronger nested saved-build validation added. Full legacy migration and storage-quota browser matrix remains incomplete. |

## Detailed scope checks

| Specification area | Verdict | Evidence or gap |
| --- | --- | --- |
| §1 mission and architecture | Fully implemented | Static Vite/TypeScript/worker app remains client-side. |
| §1 preservation and privacy | Partial | Existing storage keys and import backups retained. Invalid nested saved equipment is rejected and backed up on subsequent save. Full legacy corpus unavailable. |
| §1 hosting | Fully implemented | Production browser suite exercises root and repository subpath. |
| §1 data honesty | Partial | Unknown rolls and upgrades are labeled. Patch coverage and redistribution remain unverified. |
| §2 baseline | Partial | Same frozen input and machine reports exist. Baseline predates correctness fixes; no claim of exact equivalence on mixed set variants. |
| §3 responsive workspace | Fully implemented | Layout assertions and inspected screenshots at representative sizes. |
| §3 controls and states | Partial | Stop and stale snapshots work; update cadence and full focus/zoom coverage remain. |
| §3 visual system | Partial | Shared olive/gold theme and accessible text badges. Comprehensive contrast and RTL verification missing. |
| §3 selection | Partial | Search aliases and filters, target editing, independent rolls and quantities exist. Equipment availability metadata missing. |
| §3 result detail and compare | Partial | Exact placements, bonus totals, explanations and comparisons exist. Detailed current-build costs and all metric deltas remain incomplete. |
| §4 weighted and breakpoint utility | Fully implemented | `objectives.ts`, solver oracle and browser persistence test. |
| §4 typed flexibility | Fully implemented | Typed slot counts and individually compatible in-stock target jewels are compared and displayed. Simultaneous fit is not claimed. |
| §4 diversity and ranking | Partial | Category representatives and bounded search; no global Pareto guarantee. |
| §5 performance engineering | Partial | Bounds, memoization and dynamic tasks exist. Compact transfer and full profiling remain. |
| §6 talisman evaluator | Partial | Contextual search and unsupported inventory handling work. Large browser-library profiling and verified roll provenance remain. |
| §6 current build | Partial | Record/edit/import and armor replacement objective work. Armor, talisman and additional jewel-copy replacement costs are optimized; weapon identity and acquisition costs are excluded. |
| §6 presets | Partial | Editable class templates exist. Verified compatibility evidence is incomplete. |
| §6 additional skills | Partial | Legal typed placements and stock checks; bounded retained outcomes. |
| §6 diagnostics | Partial | Actual bounded reruns with reversible changes. Some requested trial types are missing. |
| §7 saved context | Fully implemented | Snapshot regression and new nested validation tests. |
| §7 cleared weapon rolls | Fully implemented | Browser clear/reload test; actual rolls now independent in solver. |
| §7 dominance and alternatives | Partial | Small oracle covers ranking modes. Shared bonus aggregation fixed; dominance-filtered strict mode does not enumerate all variants. |
| §7 multi-lock workflow | Fully implemented | Browser staged edits and undo. |
| §7 state safety | Partial | Validation, escaping, limits and stale-run handling exist. Exhaustive storage failure and legacy cases remain. |
| §8 fallback and status | Partial | English snapshot and cached fallback work. Redistribution permission and full patch coverage remain unverified. |
| §8 change detection | Partial | Normalized diff and scheduled review exist. Raw schema and gameplay review require manual work. |
| §8 acquisition, upgrades and rolls | External | Complete verified quest, upgrade, talisman and Gogma tables unavailable. Reviewed source imports and quest filters are available; authoritative coverage is still unavailable. |
| §8 future content | Partial | Unknown future content is excluded. Expansion ingestion and compatibility await released data. |
| §9 maintainability | Partial | Strict types and focused modules; large controller remains. |
| §9 accessibility | Partial | Browser keyboard and layout tests. Manual assistive technology and full locale audit remain. |
| §10 oracle suite | Partial | Independent fixed-seed rank and jewel tests plus new mixed-variant regression. Set/group thresholds, independent weapon rolls and partitioned top-K now have 20 fixed-seed exhaustive fixtures. Full override combinations remain unenumerated. |
| §10 performance matrix | Partial | Browser comfort/combined and emulated mobile, bounded Node feature cases at 1/2/4/8. Physical mobile, cold-cache and separate render/transfer timings missing. |
| §10 browser QA | Partial | Root/subpath, responsive widths, worker failure, cancellation, saved context and inventory flows pass. Full assistive-technology and storage-quota browser coverage missing. |
| §10 commands and CI | Fully implemented | Install, tests, build, live benchmark, deterministic feature benchmark and browser tests run. Data-review workflow emits artifacts. |
| §11 handoff | Fully implemented | This audit, README, changelog and reports describe implementation, verification and limitations. |

## Defects corrected during audit

- Mixed alpha/beta/gamma armor with the same bonus ID now contributes to one set threshold. Previously each armor-set ID was counted independently. Shared-bonus skills use a conservative bound to avoid pruning valid builds.
- Weapon set and group rolls are independent even when the group field is absent. Actual rolls cannot be silently omitted or combined with multiple rolls of the same type.
- Progressive rendering preserves keyboard focus and expanded sections when the selected build remains the same.
- Edited jewel loadouts receive a new identity and can be undone after selecting another result. Additional skills can be added as explicit required targets.
- Saved snapshot validation checks nested armor identity, slots, resistances and metric shapes.

## Release decision

**Not fully accepted.** The local app is usable and tested, but the partial and external items above remain open. Do not publish the bundled MHDB-derived snapshot until redistribution permission is established. Obtain verified acquisition, upgrade and roll tables, and review the newer 1.043 patch announcement before claiming complete game coverage.

## Additional acceptance audit gaps

The following entries distinguish unavailable evidence from missing application behavior.

| Requirement | Verdict | Follow-up |
| --- | --- | --- |
| Verified acquisition and quest availability sources | External | Obtain authoritative per-item quest, event and rank data. |
| Quest and event ingestion and filtering | Partial | Version-matched reviewed tables, recorded unlocks, rank guards and event filters are implemented and browser-tested. Authoritative source coverage remains external. |
| Automatic upgrade variants | Partial | User-reviewed version-matched tables generate eligible variants. An authoritative released table remains unavailable. |
| Legal talisman and Gogma roll tables | External | Obtain verified legal combinations and probabilities. Manual actual rolls remain supported. |
| Complete legal-roll ingestion | Partial | Reviewed talisman rolls and weapon set/group pairs support validated imports and provenance. Complete authoritative tables and probabilities remain external. |
| Weapon identity and acquisition cost | External | Current replacement counts cover armor, talismans and additional jewel copies. Weapon identity and verified acquisition data are unavailable. |
| Explicit current-loadout skill gains/losses | Fully implemented | Recorded current loadouts are compared against result skill totals and item changes. |
| Physical mobile and assistive-technology verification | External | Run on representative devices and screen readers. |
| Snapshot redistribution permission | External | Obtain permission or replace the bundled data with a user-obtained fallback. |

## Verification after fixes

- Unit tests 44 passed, including the fixed-seed exhaustive oracle and mixed-variant regression.
- Chromium 36 passed across root and subpath hosting, including responsive layouts and interactive flows.
- Production build, live benchmark, feature matrix and frozen dataset validation passed.
- Audited browser measurements are in `reports/browser-audited.json`. Combined search medians were 6.33 s with one worker and 2.71 s with four. Earlier baseline medians were 10.61 s and 5.25 s on the same frozen dataset. The shared-bonus correction changes affected results, so earlier fingerprint comparisons do not establish equivalence for all inputs.
- Physical mobile, separate rendering/transfer timing and assistive-technology checks remain unverified.

## Replacement checkpoint

- Added replacement-aware jewel assignment, talisman retention, total equipment limits and live current-loadout comparisons. Moving an installed jewel between compatible sockets counts as reuse. Weapon changes are excluded.
- Independent exhaustive oracle checks 80 fixed-seed scarce-stock and typed-slot cases. Current comparison tests reject invalid and duplicate placements.
- 46 unit tests passed before adding the oracle, which passed separately. The affected saved/current browser flow passed on both hosting paths. Production build passed.

## Crafting checkpoint

- Live MHDB projection supplied 714/714 armor recipes, 695 with listed materials, for database 2026-04-15. Source documentation is [MHDB ArmorCrafting](https://docs.wilds.mhdb.io/). Recipes do not establish quest unlocks.
- Recorded material and zenny inventory filters search using the aggregate cost of all unowned armor. Independent tests cover shared-material shortages, ownership and unknown recipes. Browser tests passed on both hosting paths.
- 49 unit tests passed. Live benchmark and production build passed. Offline snapshots without recipes retain unknown status.

## Upgrade checkpoint

- Version-matched user-reviewed tables generate base and eligible upgrade variants. Stable variant IDs preserve base-item ownership, locks and replacement costs. Imported tables require HTTPS provenance, revision, released status and valid IDs/stages. Import keeps a backup.
- Unit tests cover version, source, duplicate and HR validation, variant search and ownership. Browser tests cover import and HR 99/100 on both hosting paths. No authoritative complete upgrade table was supplied.

## Solver and slot checkpoint

- Added independent exhaustive set/group and typed-jewel enumeration across 20 fixed-seed fixtures, including shared set IDs, independent weapon rolls, stock and partitioned top-K metrics.
- Slot ranking now compares individually supported remaining targets and compatible in-stock jewel types before the typed histogram. Results display a labeled socket histogram. Opportunity counts do not assert simultaneous feasibility.
- 53 unit tests and the production build passed.

## Diagnostic and inventory identity checkpoint

- Added reversible rarity, rank, locked-armor replacement and excluded-armor inclusion trials. A browser test verifies a rarity relaxation and undo on both hosting paths.
- Owned talisman replacement comparisons use recorded attributes, so reordering the library cannot change the current talisman identity. A solver regression checks reordered entries.

## Reviewed mechanics checkpoint

- Added version-matched reviewed quest, weapon-roll, talisman and preset imports with HTTPS provenance, ID validation, backup and restore. Quest filtering respects recorded unlocks and hunter rank. The app labels fallback presets and unverified rolls.
- A unit test covers validation and filtering. Browser tests exercise imported quests, talismans and presets on both hosting paths.
- These interfaces validate structure and the user's source attestation. Complete authoritative tables and probabilities remain external gaps.
