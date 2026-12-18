# Acceptance audit

Scope is the December 17 implementation specification, sections 1–11. This is a source and test audit of the local checkout through `027554b` and subsequent report preparation. The classifications describe demonstrated behavior. A passing test covers its fixture and assertions only.

**Fully implemented** means the specified behavior has direct implementation and relevant automated evidence. **Partial** means some behavior or verification remains. **Missing** means no working implementation was found. **External** means a necessary verified source or environment is unavailable. Partial items list missing and external portions explicitly.

## Requirement-by-requirement verdict

| ID | Verdict | Evidence and remaining work |
| --- | --- | --- |
| UI-01 | Fully implemented | Three columns, two-column and mobile reflow in `style.css`; Playwright checks 1920, 3440, 1024, 390 and 320 widths. Screenshots inspected at desktop and mobile. |
| UI-02 | Fully implemented | Sticky actions, stop, stale state, reset and indeterminate progress are tested. An independent elapsed timer runs during worker silence. Status announcements are throttled and focused cards and open details survive updates. |
| UI-03 | Partial | Shared olive/gold themes and typed slot symbols cover the workspace. Browser checks contrast for the primary action in both themes and narrow layouts. Full screen-reader, contrast and locale review remains external. |
| UI-04 | Fully implemented | Unified searchable skill and bonus targets, threshold guidance, equipment filters, quest unlocks, aliases, favorites and quantities work. A 320px Japanese-name browser fixture verifies stable ID selection and removal. Broad locale review remains under Accessibility. |
| UI-05 | Fully implemented | Cards, exact placements, skills, saves, shares, checklists and staged locks work. Pinned comparisons show numerical skill, resistance, utility and replacement deltas. Current-loadout comparisons show item and skill changes and recorded jewel shortfalls. |
| OPT-01 | Fully implemented | `objectives.ts` and `optimizer.ts` score weighted marginal utility during assignment and pruning. Fixed-seed exhaustive tests cover weighted targets and multi-skill jewels. UI persists weights and breakpoints. |
| OPT-02 | Fully implemented | Typed histograms are displayed and ranking counts individually compatible, in-stock jewel types and remaining supported skills before typed slot tie-breaks. This is an opportunity measure, not a simultaneous fit guarantee. |
| OPT-03 | Fully implemented | Strict and bounded discovery are labeled. Discovery retains armor-set, talisman, bonus and objective representatives and filters equivalent skill/slot outcomes. A partitioned regression verifies distinct armor retention. |
| OPT-04 | Fully implemented | Shared `compareForMode` is used in retention and merge for exposed objectives. Oracle tests exercise defense, slots, five resistances, ownership and replacements, including talismans and additional jewel copies. Bounded discovery ranks its retained candidate universe. |
| PERF-01 | Partial | Frozen baseline and final browser, solver and feature reports record repeated timings, hashes, stats and environment. Browser records synchronous postMessage cost and post-status frame settling. Historical baseline predates correctness fixes. Full peak-memory and physical-device measurements remain unavailable. |
| PERF-02 | Fully implemented | Incremental bounds include weighted utility. Shared bonus IDs use a conservative upper bound to prevent false pruning. Independent fixed-seed weighted and set/group oracles check the bounds against exhaustive fixtures. |
| PERF-03 | Fully implemented | Incremental skill vectors and early rejection reduce result materialization. Node allocation sampling identifies hot paths in solver-profile.json. Browser allocation attribution remains unmeasured. |
| PERF-04 | Fully implemented | Typed stock-aware assignment and capped memoization have independent oracle coverage. The memo eviction regression verifies the configured bound. Search reports record hits, misses and evictions. |
| PERF-05 | Fully implemented | Dynamic head tasks, timeouts, teardown and delayed worker scaling work. Compact projections and repeated browser edit/cancel runs are measured at 1/2/4/8 requested workers. Physical mobile and total peak-memory verification remain under PERF-01. |
| PERF-06 | Fully implemented | Provisional results, cancellation retention, explicit state and bounded reports are tested on both hosting paths. New rendering preserves focused cards and expanded sections. |
| PERF-07 | Fully implemented | Compatible prepared projections are cached per dataset identity and constraint key, with one entry per dataset. A 20-cycle edit/cancel browser scenario samples heap usage. Samples cannot establish a leak-free runtime. |
| FEATURE-01 | Fully implemented | Contextual owned-talisman evaluation supports a chosen comparison baseline and preserves unsupported entries. Browser tests cover baseline selection and cancellation with 500 entries. Legal roll tables remain an external data limitation. |
| FEATURE-02 | Fully implemented | Current equipment, inventory import/export, backups, locks and replacement limits work. Ranking counts armor, talisman and additional jewel copies. Comparison shows item and skill changes and shortfalls. Reviewed quest associations prioritize recorded accessible acquisition steps. Weapon identity and unknown acquisition costs remain explicitly unknown. |
| FEATURE-03 | Partial | Editable, versioned templates cover 14 classes and three styles. Reviewed presets can be imported with source provenance and skill-cap validation. Independent evidence for complete weapon relevance remains unavailable. |
| FEATURE-04 | Fully implemented | Bounded enumeration respects typed slots, stock and existing placements, with exhaustive/bounded labels. Apply, undo, prefer, require and search on this gear are available. Search on this gear reassigns jewels; normal search reoptimizes gear. |
| FEATURE-05 | Fully implemented | Bounded verified trials cover missing levels, quantities, unlocks, rarity, rank and armor changes. Users can test actual weapon slots and rolls before applying them. Changes are reversible; strict trials reject near misses. |
| BUG-01 | Fully implemented | Saved context is captured and restored; legacy saves without targets are labeled. Browser save/share tests and storage validation tests cover snapshots. |
| BUG-02 | Fully implemented | Explicit empty weapon rolls survive rerender and reload in browser tests. Set and group contributions now remain independent even when the group map is omitted. |
| BUG-03 | Fully implemented | Objective-aware filtering and independent weighted, replacement and set/group oracles cover ranking and partitioned top-K. Mixed set variants and independent weapon rolls have regressions. Strict mode ranks the retained candidate universe and can discard dominated variants. |
| BUG-04 | Fully implemented | Multiple lock/exclude edits, conflict handling and undo are exercised in browser flows. |
| DATA-01 | Partial | Versioned fallback, validation, cache and visible status work, including first-visit offline browser test. Normalized index and bonus references are validated. Redistribution permission for the bundled snapshot is unverified. |
| DATA-02 | Fully implemented | Weekly review compares normalized entities and independently fingerprints raw field shapes. Reports flag added, removed and changed fields and retain source/version hashes. Fixtures test schema changes. Gameplay and legal-roll changes still require manual review. |
| DATA-03 | Partial | Manual actual upgrades, reviewed-table variants, rank guards and independent rolls work. Database-listed crafting recipes and whole-set inventory filtering work. Reviewed quest/event unlock metadata, upgrade tables and roll/preset tables can be imported. Unknown armor ranks require an explicitly reviewed released ID. Authoritative upgrade and legal-roll tables remain unavailable. |
| Architecture | Fully implemented | Strict TypeScript separates solver, coordinator, inventory, persistence, result and skill views, and reviewed-data controls. The main entry point composes views and binds events. Static hosting remains portable. |
| Accessibility | Partial | Native controls, focus preservation, reduced motion, responsive widths, narrow-layout tests and primary-action contrast checks exist. Full screen-reader, contrast, zoom and locale audits remain outstanding. |
| Validation and benchmarks | Partial | 65 unit tests, two schema tests and 54 production Chromium tests passed in the full run. Two additional localized-name browser checks passed on both hosting paths. Frozen browser and Node matrices, live checks and allocation profiles are recorded. Physical devices and total peak memory remain unverified. |
| Data safety and guardrails | Partial | Typed slots, single talisman, quantities, backups, escaping and explicit near misses are implemented. Browser tests cover quota failure and saved data preservation. A complete legacy corpus remains unavailable. |

## Detailed scope checks

| Specification area | Verdict | Evidence or gap |
| --- | --- | --- |
| §1 mission and architecture | Fully implemented | Static Vite/TypeScript/worker app remains client-side. |
| §1 preservation and privacy | Partial | Existing storage keys and import backups retained. Invalid nested saved equipment is rejected and backed up on subsequent save. Full legacy corpus unavailable. |
| §1 hosting | Fully implemented | Production browser suite exercises root and repository subpath. |
| §1 data honesty | Partial | Unknown rolls and upgrades are labeled. Patch coverage and redistribution remain unverified. |
| §2 baseline | Partial | Same frozen input and machine reports exist. Baseline predates correctness fixes; no claim of exact equivalence on mixed set variants. |
| §3 responsive workspace | Fully implemented | Layout assertions and inspected screenshots at representative sizes. |
| §3 controls and states | Fully implemented | Stop, stale snapshots, elapsed updates and focus preservation are covered by browser tests. Manual zoom and assistive-technology review remain under accessibility. |
| §3 visual system | Partial | Shared olive/gold theme and accessible text badges. Comprehensive contrast and RTL verification missing. |
| §3 selection | Fully implemented | Unified target picker, aliases, independent rolls, quantities and reviewed quest filters exist. A long Japanese name is tested at 320px. Full locale review remains under accessibility. |
| §3 result detail and compare | Fully implemented | Exact placements, bonus totals, explanations, current-build changes and numeric comparison deltas are available. |
| §4 weighted and breakpoint utility | Fully implemented | `objectives.ts`, solver oracle and browser persistence test. |
| §4 typed flexibility | Fully implemented | Typed slot counts and individually compatible in-stock target jewels are compared and displayed. Simultaneous fit is not claimed. |
| §4 diversity and ranking | Fully implemented | Deterministic ranking and category representatives operate during search. Bounded discovery identifies its retained universe without claiming a global Pareto frontier. |
| §5 performance engineering | Partial | Bounds, memoization, compact transfer, dynamic tasks and sampled Node allocation profiling exist. Browser allocation attribution and total peak memory remain unmeasured. |
| §6 talisman evaluator | Partial | Contextual search and unsupported inventory handling work. Large browser-library profiling and verified roll provenance remain. |
| §6 current build | Partial | Record/edit/import and armor replacement objective work. Armor, talisman and additional jewel-copy replacement costs are optimized; weapon identity and acquisition costs are excluded. |
| §6 presets | Partial | Editable class templates and reviewed-source imports exist. Verified compatibility evidence is incomplete. |
| §6 additional skills | Fully implemented | Typed placements and stock checks, bounded labels, apply/undo and fixed-gear search are available. |
| §6 diagnostics | Fully implemented | Bounded reversible trials cover levels, quantities, unlocks, rarity, rank, armor changes and user-entered weapon settings. |
| §7 saved context | Fully implemented | Snapshot regression and new nested validation tests. |
| §7 cleared weapon rolls | Fully implemented | Browser clear/reload test; actual rolls now independent in solver. |
| §7 dominance and alternatives | Fully implemented | Independent weighted, replacement and set/group oracles cover ranking and partitioned top-K. Diversity retention is tested separately. Strict mode labels its retained candidate universe. |
| §7 multi-lock workflow | Fully implemented | Browser staged edits and undo. |
| §7 state safety | Partial | Validation, escaping, limits and stale-run handling exist. Exhaustive storage failure and legacy cases remain. |
| §8 fallback and status | Partial | English snapshot and cached fallback work. Redistribution permission and full patch coverage remain unverified. |
| §8 change detection | Fully implemented | Scheduled normalized and raw-schema diffs produce review artifacts. Gameplay and legal-roll review require verified source evidence. |
| §8 acquisition, upgrades and rolls | External | Complete verified quest, upgrade, talisman and Gogma tables unavailable. Reviewed source imports and quest filters are available; authoritative coverage is still unavailable. |
| §8 future content | Partial | Unknown ranks are excluded unless a reviewed released quest or upgrade table attests the armor ID. Expansion compatibility awaits released data. |
| §9 maintainability | Fully implemented | Strict types and focused solver, state, view and data-control modules support the main event bindings. |
| §9 accessibility | Partial | Browser keyboard and layout tests. Manual assistive technology and full locale audit remain. |
| §10 oracle suite | Fully implemented | Independent fixed-seed weighted, replacement and set/group oracles cover typed stock and partitioned ranking. A further 96 constrained cases cover projected custom upgrades, rank/rarity, locks, exclusions and talisman modes. Preferred-only capped utility has a separate regression. These finite fixtures do not prove all inputs. |
| §10 performance matrix | Partial | Browser comfort/combined and emulated mobile, 14 bounded browser scenarios, and 11 bounded Node feature cases at 1/2/4/8. Eight legacy-compatible cases have original-solver comparisons. Physical mobile and cold OS cache remain unverified. Browser dispatch and frame-settling timings are partial measures. |
| §10 browser QA | Partial | Root/subpath, responsive widths, worker failure, cancellation, saved context and inventory flows pass. Manual assistive-technology review remains; browser storage-quota failure is tested. |
| §10 commands and CI | Fully implemented | Install, tests, build, live benchmark, deterministic feature benchmark and browser tests run. Data-review workflow emits artifacts. |
| §11 handoff | Fully implemented | This audit, README, changelog and reports describe implementation, verification and limitations. |

## Defects corrected during audit

- Mixed alpha/beta/gamma armor with the same bonus ID now contributes to one set threshold. Previously each armor-set ID was counted independently. Shared-bonus skills use a conservative bound to avoid pruning valid builds.
- Weapon set and group rolls are independent even when the group field is absent. Actual rolls cannot be silently omitted or combined with multiple rolls of the same type.
- Progressive rendering preserves keyboard focus and expanded sections when the selected build remains the same.
- Edited jewel loadouts receive a new identity and can be undone after selecting another result. Additional skills can be added as explicit required targets.
- Saved snapshot validation checks nested armor identity, slots, resistances and metric shapes.

## Release decision

**Release remains conditional.** The software checks pass for the tested fixtures. Full game-data certification, redistribution permission, physical-device and assistive-technology review remain open. Do not publish the bundled MHDB-derived snapshot until permission is established. Review the newer 1.043 patch announcement and obtain authoritative acquisition, upgrade and roll tables before claiming complete game coverage.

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

## Earlier verification checkpoints

- Unit tests 44 passed, including the fixed-seed exhaustive oracle and mixed-variant regression.
- Chromium 36 passed across root and subpath hosting, including responsive layouts and interactive flows.
- Production build, live benchmark, feature matrix and frozen dataset validation passed.
- Audited browser measurements are in `reports/browser-audited.json`. Combined search medians were 6.33 s with one worker and 2.71 s with four. Earlier baseline medians were 10.61 s and 5.25 s on the same frozen dataset. The shared-bonus correction changes affected results, so earlier fingerprint comparisons do not establish equivalence for all inputs.
- Physical mobile and assistive-technology checks remain unverified. Final reports measure synchronous dispatch and post-status frame settling.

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

## Final acceptance evidence

- `npm test` passed 65 tests across 28 files. Independent fixed-seed oracles cover weighted rankings, typed jewel stock, replacement cost and shared set/group thresholds. A 96-case constraint oracle checks projected upgrades, rank/rarity, locks, exclusions and talisman modes.
- `node --test scripts/data-schema.test.mjs` passed two schema-diff tests. Live `npm run data:schema -- reports/raw-schema-diff.json` found no raw field-shape changes for the recorded version.
- `npm run build` passed strict TypeScript and Vite. `npx playwright test --reporter=dot` passed 54 tests across domain-root and repository-subpath hosting. The additional long-localized-name test passed on both paths. Coverage includes cancellation, 500-entry owned libraries, worker scaling, saved-data quota failures, reviewed imports, diagnostics, acquisition steps, contrast and narrow layouts.
- `npm run bench:live` and `npm run data:check -- benchmarks/mhdb-en-frozen.json` passed. Live MHDB supplied 714 armor recipes, 695 with listed materials. This does not establish quest unlocks.
- [Browser measurements](reports/browser-final.json), [solver measurements](reports/solver-final.json), [feature matrix](reports/feature-matrix.json), [browser feature matrix](reports/browser-features.json) and [allocation profile](reports/solver-profile.json) record settings and limits. The final full-dataset and feature browser benchmarks use the production build after the rank guard and controller extraction. The bounded browser matrix covers 14 scenarios, including 20 edit/cancel cycles and sampled heap usage. The bounded Node feature matrix covers 11 scenarios, with eight legacy-compatible baseline cases in [feature-baseline.json](reports/feature-baseline.json).
- Combined browser median was 7.85 s versus 10.61 s with one worker, 3.70 s versus 5.25 s with four, and 3.52 s versus 5.54 s with eight. The historical baseline predates shared-bonus correctness fixes. Single-process comfort, damage and combined ordered fingerprints matched the recorded baseline for these cases only.
- Short searches can still regress with a high worker maximum. Delayed scaling reduces worker startup, but splitting the initial search into tasks can add overhead. See the report table for all medians and p95 values.
- The original fixture benchmark was found to return zero builds after the rank guard. Its fixture ranks are now explicit and it fails on empty results. `npm run bench:optimizer` returned four builds.
- No push or deployment was performed. Remaining external evidence and verification prevent unconditional release acceptance.
