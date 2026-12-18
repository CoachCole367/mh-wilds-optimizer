# Changelog

## 2026-10-13

- Repair GitHub Pages deployment to publish the production build instead of raw TypeScript; use portable asset, page, manifest and embedded-editor paths.
- Restore a visible Set bonus optimizer with set/group targets and piece-threshold guidance; add set-only search and navigation tests on domain-root and repository-path hosting.

- Fix armor bounds that rejected builds completed by decorations, near-miss handling, and decoration assignment quality.
- Search equipped owned talismans directly instead of adding them on top of craftable talismans.
- Preserve weapon skills, weapon slots, unknown skill IDs and inventory metadata; add backed-up imports and non-destructive editing.
- Enforce typed decoration slots and optional owned quantities, with exact gear placement in results.
- Stop counting conditional set/group skills as innate armor skills. Separate actual Gogma weapon set/group rolls.
- Add equipment locks/exclusions, rank and rarity filters, base defense mode and user-entered upgrade/transcendence values.
- Replace technical controls with an equipment → skills → decorations flow, searchable selections, favorites, accessible level buttons, mobile actions, and explicit incomplete-result labels.
- Add saved builds, comparison, checklists and versioned exact-build links.
- Prepare/prune once per search, cap workers at four, rank consistently, order promising candidates first and add safe defense/slot bounds.
- Harden worker failures, cancellation, settings changes, cache schema validation, API timeouts, imports and rendering.
- Consolidate theme tokens and inventory rules, reduce obsolete UI/CSS, add canonical skill classifications across data languages.
- Update development tools and transitive packages; audit reports zero known vulnerabilities at validation time.
- Add solver/inventory regressions, exhaustive small-fixture feasibility checks, live-data benchmarks and GitHub test/build CI.
- Add approved Playwright browser checks for quantities, owned talismans, editing, sharing, mobile layout, worker equivalence, errors and cancellation.

Remaining data limitations and deferred optimizations are tracked in `IMPLEMENTATION_STATUS.md`.

## 2026-12-17

- Introduce the responsive workspace, weighted targets, typed slot ranking, bounded discovery and progressive results.
- Add dynamic worker tasks, compatible preparation reuse and cancellation retention.
- Preserve saved search context, cleared weapon rolls and owned inventory. Stage multiple gear restrictions before applying.
- Add current equipment, talisman evaluation, editable presets, bounded additional skill fitting and no-match diagnostics.
- Add English offline fallback, data review workflow, benchmark reports and expanded regression tests.

## Acceptance audit fixes

- Count shared set bonuses across armor variants and keep weapon set/group rolls independent.
- Preserve focus, expanded sections and save drafts during result updates.
- Keep edited jewel identities and undo state consistent. Add required-target actions and strengthen saved snapshot validation.
- Record remaining gaps in `ACCEPTANCE_AUDIT.md`.

- Add recorded equipment replacement costs, live skill deltas, and database-listed crafting recipes with whole-set material and zenny constraints.

- Add reviewed mechanics imports for quest unlocks, weapon roll pairs, talisman templates and weapon presets with provenance and backup.

- Unify set and group targets with the skill picker and add selectable talisman comparison baselines.
- Compact worker payloads, scale workers on demand and add raw schema review and allocation profiling.
- Add verified weapon-setting diagnostic trials, reviewed acquisition suggestions and numeric comparison deltas.
- Retain distinct armor sets in discovery mode and add a memo eviction regression.
- Separate reviewed-data controls and extend browser feature benchmarks with repeated edit/cancel heap samples.

- Require reviewed release evidence before admitting armor with unknown or future ranks.
- Verify long localized skill names and stable selection at narrow widths.
- Restore nonempty optimizer benchmark fixtures and compare supported feature cases with the original solver.
- Add independent constrained-search and preferred-only ranking oracles.
